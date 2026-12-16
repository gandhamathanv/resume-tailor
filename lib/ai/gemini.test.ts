import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@google/genai";
import {
  AllModelsFailedError,
  GenerationAbortedError,
  _resetSkips,
  generateWithFallback,
  getSkippedModels,
} from "./gemini";

const apiErr = (status: number, message = "boom") =>
  new ApiError({ message, status });

type Handler = (model: string) => Promise<{ text?: string }>;
function mockClient(handler: Handler) {
  const generateContent = vi.fn(({ model }: { model: string }) => handler(model));
  return { client: { models: { generateContent } }, generateContent };
}
const sleep = vi.fn(async () => {});
const calledModels = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map((c) => (c[0] as { model: string }).model);

beforeEach(() => {
  process.env.GEMINI_MODELS = "m1,m2,m3";
  _resetSkips();
  sleep.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("generateWithFallback", () => {
  it("retries a 503 model once then falls to the next", async () => {
    const { client, generateContent } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(503);
      return { text: "OK" };
    });
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(r.model).toBe("m2");
    expect(r.text).toBe("OK");
    expect(calledModels(generateContent)).toEqual(["m1", "m1", "m2"]);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(r.attempts.map((a) => a.status)).toEqual([503, 503, "ok"]);
  });

  it("skips a model with limit: 0 for later calls", async () => {
    const { client, generateContent } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(429, "quota exceeded, limit: 0");
      return { text: "OK" };
    });
    await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(getSkippedModels()).toHaveProperty("m1");
    generateContent.mockClear();
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(calledModels(generateContent)).toEqual(["m2"]);
    expect(r.attempts[0]).toMatchObject({ model: "m1", status: "skipped" });
  });

  it("parses retryDelay for 429 skips", async () => {
    const { client } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(429, '{"retryDelay":"37s"}');
      return { text: "OK" };
    });
    const now = Date.now();
    await generateWithFallback({ contents: "hi" }, { client, sleep, now: () => now });
    expect(getSkippedModels().m1).toBe(now + 37_000);
  });

  it.each([400, 403, 404])("skips a model that answers %i and continues with the next", async (status) => {
    const { client, generateContent } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(status);
      return { text: "OK" };
    });
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(r.model).toBe("m2");
    expect(calledModels(generateContent)).toEqual(["m1", "m2"]);
    expect(r.attempts.map((a) => a.status)).toEqual([status, "ok"]);
  });

  it("a 400 or 403 does not poison later calls, a 404 does", async () => {
    const { client } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(400);
      if (m === "m2") throw apiErr(404);
      return { text: "OK" };
    });
    await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(Object.keys(getSkippedModels())).toEqual(["m2"]);
  });

  it.each([
    ["401", apiErr(401, "unauthorized")],
    ["API_KEY_INVALID on a 400", apiErr(400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}')],
    ["'API key not valid'", apiErr(400, "API key not valid. Please pass a valid API key.")],
  ])("aborts the whole chain on an invalid key (%s)", async (_label, error) => {
    const { client, generateContent } = mockClient(async () => {
      throw error;
    });
    await expect(generateWithFallback({ contents: "hi" }, { client, sleep })).rejects.toBe(error);
    expect(calledModels(generateContent)).toEqual(["m1"]);
  });

  it("treats empty text as a per-model failure and falls back", async () => {
    const { client, generateContent } = mockClient(async (m) => (m === "m1" ? { text: "  " } : { text: "OK" }));
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(r.model).toBe("m2");
    expect(calledModels(generateContent)).toEqual(["m1", "m2"]);
    expect(r.attempts.map((a) => a.status)).toEqual(["empty", "ok"]);
  });

  it("treats a non-STOP finishReason as a per-model failure", async () => {
    const { client } = mockClient(async (m) =>
      m === "m1" ? { text: '{"cut', candidates: [{ finishReason: "MAX_TOKENS" }] } : { text: "OK", candidates: [{ finishReason: "STOP" }] },
    );
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(r.model).toBe("m2");
    expect(r.attempts[0]).toMatchObject({ model: "m1", status: "empty" });
  });

  it("starts with preferModel when it is in the chain", async () => {
    const { client, generateContent } = mockClient(async () => ({ text: "OK" }));
    const r = await generateWithFallback({ contents: "hi", preferModel: "m3" }, { client, sleep });
    expect(r.model).toBe("m3");
    expect(calledModels(generateContent)).toEqual(["m3"]);
  });

  it("stops at the overall deadline and caps each attempt by the time remaining", async () => {
    const { client, generateContent } = mockClient(async () => new Promise(() => {}));
    const started = Date.now();
    const err = await generateWithFallback(
      { contents: "hi" },
      { client, sleep, timeoutMs: 5_000, deadlineMs: 60 },
    ).catch((e) => e);
    expect(err).toBeInstanceOf(AllModelsFailedError);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(calledModels(generateContent)).toEqual(["m1"]);
    expect(err.attempts.map((a: { status: unknown }) => a.status)).toEqual(["timeout"]);
  });

  it("rejects with GenerationAbortedError when the external signal aborts mid-call", async () => {
    const { client, generateContent } = mockClient(async () => new Promise(() => {}));
    const ctl = new AbortController();
    const p = generateWithFallback({ contents: "hi" }, { client, sleep, signal: ctl.signal });
    setTimeout(() => ctl.abort(), 10);
    await expect(p).rejects.toBeInstanceOf(GenerationAbortedError);
    expect(calledModels(generateContent)).toEqual(["m1"]);
  });

  it("does not call the model when the signal is already aborted", async () => {
    const { client, generateContent } = mockClient(async () => ({ text: "OK" }));
    const ctl = new AbortController();
    ctl.abort();
    await expect(generateWithFallback({ contents: "hi" }, { client, sleep, signal: ctl.signal })).rejects.toBeInstanceOf(
      GenerationAbortedError,
    );
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("keeps the skip list on globalThis", async () => {
    const { client } = mockClient(async (m) => {
      if (m === "m1") throw apiErr(429, "limit: 0");
      return { text: "OK" };
    });
    await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(globalThis.__geminiSkips?.has("m1")).toBe(true);
  });

  it("runs at most 2 model calls at once", async () => {
    let running = 0;
    let peak = 0;
    const { client } = mockClient(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 20));
      running--;
      return { text: "OK" };
    });
    await Promise.all(Array.from({ length: 6 }, () => generateWithFallback({ contents: "hi" }, { client, sleep })));
    expect(peak).toBe(2);
  });

  it("throws AllModelsFailedError with attempts when everything fails", async () => {
    const { client } = mockClient(async () => {
      throw apiErr(503);
    });
    const err = await generateWithFallback({ contents: "hi" }, { client, sleep }).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(AllModelsFailedError);
    expect(err.attempts).toHaveLength(6);
  });

  it("retries a network error once on the same model", async () => {
    const { client, generateContent } = mockClient(async (m) => {
      if (m === "m1") throw new Error("ECONNRESET");
      return { text: "OK" };
    });
    const r = await generateWithFallback({ contents: "hi" }, { client, sleep });
    expect(calledModels(generateContent)).toEqual(["m1", "m1", "m2"]);
    expect(r.attempts.map((a) => a.status)).toEqual(["network", "network", "ok"]);
  });

  it("moves straight to the next model on a timeout (no same-model retry)", async () => {
    const { client, generateContent } = mockClient(async (m) => {
      if (m === "m1") return new Promise(() => {});
      return { text: "OK" };
    });
    const r = await generateWithFallback(
      { contents: "hi" },
      { client, sleep, timeoutMs: 10 },
    );
    expect(r.model).toBe("m2");
    expect(calledModels(generateContent)).toEqual(["m1", "m2"]);
    expect(r.attempts.map((a) => a.status)).toEqual(["timeout", "ok"]);
    expect(sleep).not.toHaveBeenCalled();
  });
});
