import { spawn } from "node:child_process";
import { accessSync, constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Semaphore } from "@/lib/semaphore";

export const MAX_TEX_BYTES = 512 * 1024;
const TIMEOUT_MS = 30_000;
const MAX_CONCURRENT = 2;
const MAX_OUTPUT_BYTES = 1024 * 1024;

export class LatexCompileError extends Error {
  constructor(
    message: string,
    public readonly log: string,
  ) {
    super(message);
    this.name = "LatexCompileError";
  }
}

export class LatexTooLargeError extends Error {
  constructor() {
    super(`LaTeX source exceeds ${MAX_TEX_BYTES} bytes`);
    this.name = "LatexTooLargeError";
  }
}

// Process-wide: Turbopack can bundle this module more than once.
declare global {
  var __texCompileSem: Semaphore | undefined;
}
const semaphore = (): Semaphore => (globalThis.__texCompileSem ??= new Semaphore(MAX_CONCURRENT));

const LATEXMK_ARGS = ["-pdf", "-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape", "-file-line-error", "main.tex"];
const PRLIMIT_ARGS = ["--cpu=30", "--fsize=52428800", "--as=2000000000"];

let prlimitPath: string | null | undefined;
/** Absolute path of util-linux prlimit, or null when it isn't installed (e.g. macOS dev machines). */
function findPrlimit(): string | null {
  if (prlimitPath !== undefined) return prlimitPath;
  prlimitPath = null;
  for (const p of ["/usr/bin/prlimit", "/bin/prlimit"]) {
    try {
      accessSync(p, constants.X_OK);
      prlimitPath = p;
      break;
    } catch {
      // try the next one
    }
  }
  return prlimitPath;
}

type RunResult = { output: string; error: Error | null; timedOut: boolean };

/**
 * Runs latexmk in its own process group. On timeout the whole group (latexmk, pdflatex, kpathsea
 * helpers) gets SIGKILL. Resolves only after the child's `close` event, so callers can safely
 * remove the working directory and release the concurrency slot afterwards.
 */
function run(cwd: string, timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    const env = {
      PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: cwd,
      TEXMFVAR: path.join(cwd, ".texmf-var"),
      openin_any: "p",
      openout_any: "p",
      shell_escape: "f",
      LANG: "C.UTF-8",
    };
    const prlimit = findPrlimit();
    const [cmd, args] = prlimit ? [prlimit, [...PRLIMIT_ARGS, "--", "latexmk", ...LATEXMK_ARGS]] : ["latexmk", LATEXMK_ARGS];
    const child = spawn(cmd, args, { cwd, detached: true, env: env as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });

    let output = "";
    const collect = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT_BYTES) output += chunk.toString("utf8");
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        // the group is already gone
      }
    }, timeoutMs);

    let settled = false;
    const settle = (error: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ output, error, timedOut });
    };
    // A spawn failure (ENOENT) emits `error` and never `close`.
    child.on("error", (err) => {
      if (child.pid === undefined) settle(err);
    });
    child.on("close", (code, signal) => {
      settle(code === 0 ? null : new Error(`latexmk exited with ${signal ?? code}`));
    });
  });
}

async function readLog(cwd: string, fallback: string): Promise<string> {
  try {
    return await fs.readFile(path.join(cwd, "main.log"), "utf8");
  } catch {
    return fallback;
  }
}

const tail = (log: string): string => log.split("\n").slice(-60).join("\n");

/** Page count from "Output written on main.pdf (N pages, ...)", or null if absent. */
export function parsePages(log: string): number | null {
  const m = /Output written on main\.pdf \((\d+) pages?/.exec(log);
  return m ? Number(m[1]) : null;
}

export async function compileLatex(
  tex: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ pdf: Buffer; log: string; pages: number | null }> {
  if (Buffer.byteLength(tex, "utf8") > MAX_TEX_BYTES) throw new LatexTooLargeError();
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;

  const sem = semaphore();
  await sem.acquire();
  let cwd: string | undefined;
  try {
    cwd = await fs.mkdtemp(path.join(os.tmpdir(), "tex-"));
    await fs.writeFile(path.join(cwd, "main.tex"), tex, "utf8");
    const { output, error, timedOut } = await run(cwd, timeoutMs);
    if (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("latexmk is not installed on this machine");
      throw new LatexCompileError(
        timedOut ? `LaTeX compilation timed out after ${timeoutMs / 1000}s` : "LaTeX compilation failed",
        tail(await readLog(cwd, output)),
      );
    }
    const pdf = await fs.readFile(path.join(cwd, "main.pdf"));
    const fullLog = await readLog(cwd, output);
    return { pdf, log: tail(fullLog), pages: parsePages(fullLog) };
  } finally {
    // run() resolves only after the child closed, so nothing can still be writing here.
    if (cwd) await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
    sem.release();
  }
}
