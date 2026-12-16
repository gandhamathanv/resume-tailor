import { ApiError, GoogleGenAI } from "@google/genai";
import type { ContentListUnion, GenerateContentConfig } from "@google/genai";
import { Semaphore } from "@/lib/semaphore";

export const DEFAULT_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
];
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_DEADLINE_MS = 150_000;
const MAX_CONCURRENT_CALLS = 2;
const RETRY_SLEEP_MS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RATE_LIMIT_SKIP_MS = 60_000;

export type Attempt = {
  model: string;
  status: number | "timeout" | "network" | "skipped" | "empty" | "ok";
  ms: number;
  error?: string;
};

export type GenerateResult = { text: string; model: string; attempts: Attempt[] };

export class AllModelsFailedError extends Error {
  attempts: Attempt[];
  constructor(attempts: Attempt[]) {
    super("All Gemini models failed");
    this.name = "AllModelsFailedError";
    this.attempts = attempts;
  }
}

export class GenerationAbortedError extends Error {
  constructor() {
    super("Request aborted");
    this.name = "GenerationAbortedError";
  }
}

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Gemini request timed out after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

export type GeminiClient = {
  models: {
    generateContent(params: {
      model: string;
      contents: ContentListUnion;
      config?: GenerateContentConfig;
    }): Promise<{ text?: string; candidates?: Array<{ finishReason?: string }> }>;
  };
};

export type GeminiDeps = {
  client?: GeminiClient;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Per-attempt timeout; defaults to GEMINI_TIMEOUT_MS (60000). */
  timeoutMs?: number;
  /** One deadline for the whole chain; defaults to GEMINI_DEADLINE_MS (150000). */
  deadlineMs?: number;
  /** External cancellation (e.g. the HTTP request's signal). */
  signal?: AbortSignal;
};

// Process-wide state: Turbopack can bundle this module more than once.
declare global {
  var __geminiSkips: Map<string, number> | undefined;
  var __geminiSem: Semaphore | undefined;
}
const skipMap = (): Map<string, number> => (globalThis.__geminiSkips ??= new Map());
const callSemaphore = (): Semaphore => (globalThis.__geminiSem ??= new Semaphore(MAX_CONCURRENT_CALLS));

export function getSkippedModels(): Record<string, number> {
  const skipped = skipMap();
  const now = Date.now();
  for (const [m, until] of skipped) if (until <= now) skipped.delete(m);
  return Object.fromEntries(skipped);
}

/** Test-only: clears the skip list. */
export function _resetSkips(): void {
  skipMap().clear();
}

export function getModelChain(): string[] {
  const parsed = (process.env.GEMINI_MODELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_MODELS];
}

export function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  return new GoogleGenAI({ apiKey });
}

function positiveEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const getTimeoutMs = (): number => positiveEnv("GEMINI_TIMEOUT_MS", DEFAULT_TIMEOUT_MS);
export const getDeadlineMs = (): number => positiveEnv("GEMINI_DEADLINE_MS", DEFAULT_DEADLINE_MS);

/** An invalid API key fails every model, so it is the only error that aborts the whole chain. */
function isInvalidKey(status: Attempt["status"], message: string): boolean {
  return status === 401 || /API_KEY_INVALID|API key not valid/i.test(message);
}

function parseRetryDelayMs(message: string): number | null {
  const m = /retryDelay\\?"\s*:\s*\\?"(\d+(?:\.\d+)?)s/.exec(message);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

async function callWithTimeout(
  client: GeminiClient,
  model: string,
  contents: ContentListUnion,
  config: GenerateContentConfig | undefined,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<{ text?: string; candidates?: Array<{ finishReason?: string }> }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError(timeoutMs));
    }, timeoutMs);
    if (signal) {
      onAbort = () => {
        controller.abort();
        reject(new GenerationAbortedError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  try {
    return await Promise.race([
      client.models.generateContent({
        model,
        contents,
        config: { ...config, abortSignal: controller.signal },
      }),
      interrupted,
    ]);
  } finally {
    clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  }
}

export async function generateWithFallback(
  {
    contents,
    config,
    preferModel,
  }: { contents: ContentListUnion; config?: GenerateContentConfig; preferModel?: string },
  deps: GeminiDeps = {},
): Promise<GenerateResult> {
  const client = deps.client ?? getClient();
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const perModelMs = deps.timeoutMs ?? getTimeoutMs();
  const deadline = Date.now() + (deps.deadlineMs ?? getDeadlineMs());
  const signal = deps.signal;
  const skipped = skipMap();
  const attempts: Attempt[] = [];

  const record = (a: Attempt) => {
    attempts.push(a);
    console.log(`[gemini] model=${a.model} status=${a.status} ms=${a.ms}`);
  };

  let chain = getModelChain();
  if (preferModel && chain.includes(preferModel)) chain = [preferModel, ...chain.filter((m) => m !== preferModel)];

  for (const model of chain) {
    const until = skipped.get(model);
    if (until !== undefined && until > now()) {
      record({ model, status: "skipped", ms: 0 });
      continue;
    }

    for (let tryNo = 0; tryNo < 2; tryNo++) {
      if (signal?.aborted) throw new GenerationAbortedError();
      if (deadline - Date.now() <= 0) throw new AllModelsFailedError(attempts);

      let backoff = false;
      await callSemaphore().acquire();
      const start = now();
      try {
        // The queue wait counts against the overall deadline.
        const remaining = deadline - Date.now();
        if (signal?.aborted) throw new GenerationAbortedError();
        if (remaining <= 0) throw new AllModelsFailedError(attempts);

        const res = await callWithTimeout(client, model, contents, config, Math.min(perModelMs, remaining), signal);
        const text = res.text ?? "";
        const finish = res.candidates?.[0]?.finishReason;
        if (!text.trim() || (finish !== undefined && String(finish) !== "STOP")) {
          record({
            model,
            status: "empty",
            ms: now() - start,
            error: text.trim() ? `finishReason=${finish}` : `empty response${finish ? ` (finishReason=${finish})` : ""}`,
          });
          break; // this model can't help; try the next one
        }
        record({ model, status: "ok", ms: now() - start });
        return { text, model, attempts };
      } catch (err) {
        if (err instanceof GenerationAbortedError || err instanceof AllModelsFailedError) throw err;
        const ms = now() - start;
        const message = err instanceof Error ? err.message : String(err);
        const status: Attempt["status"] =
          err instanceof TimeoutError
            ? "timeout"
            : err instanceof ApiError || typeof (err as { status?: unknown })?.status === "number"
              ? (err as { status: number }).status
              : "network";
        record({ model, status, ms, error: message.slice(0, 300) });

        if (isInvalidKey(status, message)) throw err;

        if (status === 429) {
          const skipMs = message.includes("limit: 0")
            ? DAY_MS
            : (parseRetryDelayMs(message) ?? DEFAULT_RATE_LIMIT_SKIP_MS);
          skipped.set(model, now() + skipMs);
          break;
        }
        if (status === 404) {
          skipped.set(model, now() + DAY_MS);
          break;
        }
        // 400/403 are specific to this model or request: skip it for this call only.
        // A timeout is not retried on the same model: it moves on to the next one.
        if (status === 400 || status === 403 || status === "timeout") break;
        const retryable =
          status === "network" ||
          status === 500 ||
          status === 502 ||
          status === 503 ||
          status === 504;
        if (!retryable) break;
        backoff = tryNo === 0;
      } finally {
        callSemaphore().release();
      }
      // Sleep outside the semaphore, and never past the deadline.
      if (backoff) await sleep(Math.min(RETRY_SLEEP_MS, Math.max(0, deadline - Date.now())));
    }
  }
  throw new AllModelsFailedError(attempts);
}
