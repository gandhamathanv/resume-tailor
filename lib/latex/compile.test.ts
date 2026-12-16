import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LatexCompileError, compileLatex, parsePages } from "./compile";

describe("parsePages", () => {
  it("reads the page count from the TeX log", () => {
    expect(parsePages("Output written on main.pdf (2 pages, 41234 bytes).")).toBe(2);
    expect(parsePages("x\nOutput written on main.pdf (1 page, 999 bytes).\n")).toBe(1);
  });
  it("returns null when the line is missing", () => {
    expect(parsePages("no output")).toBeNull();
  });
});

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("compileLatex process handling", () => {
  const originalPath = process.env.PATH;
  let fake: string | undefined;
  afterEach(() => {
    process.env.PATH = originalPath;
    if (fake) rmSync(fake, { recursive: true, force: true });
    fake = undefined;
  });

  /** Puts a fake `latexmk` first on PATH. */
  function fakeLatexmk(script: (dir: string) => string): string {
    fake = mkdtempSync(path.join(tmpdir(), "fake-latexmk-"));
    writeFileSync(path.join(fake, "latexmk"), `#!/bin/sh\n${script(fake)}\n`);
    chmodSync(path.join(fake, "latexmk"), 0o755);
    process.env.PATH = `${fake}:${originalPath}`;
    return fake;
  }

  it("kills the whole process group on timeout", async () => {
    fakeLatexmk((dir) => `sleep 300 &\necho $! > "${dir}/pid-marker"\nwait`);
    const marker = path.join(fake!, "pid-marker");
    const err = await compileLatex("x", { timeoutMs: 2500 }).catch((e) => e);
    expect(err).toBeInstanceOf(LatexCompileError);
    expect(err.message).toMatch(/timed out/);
    const childPid = Number(readFileSync(marker, "utf8").trim());
    await new Promise((r) => setTimeout(r, 200));
    expect(isAlive(childPid)).toBe(false);
  });

  it("passes a minimal environment (no secrets) to latexmk", async () => {
    process.env.GEMINI_API_KEY = "secret-gemini";
    process.env.API_TOKEN = "secret-token";
    fakeLatexmk(() => `env > main.log\nexit 1`);
    const err = await compileLatex("x", { timeoutMs: 5000 }).catch((e) => e);
    delete process.env.GEMINI_API_KEY;
    delete process.env.API_TOKEN;
    expect(err).toBeInstanceOf(LatexCompileError);
    const log: string = err.log;
    expect(log).not.toContain("secret-");
    expect(log).not.toContain("GEMINI_API_KEY");
    expect(log).toContain("shell_escape=f");
    expect(log).toContain("openout_any=p");
    expect(log).toMatch(/HOME=.*tex-/);
    expect(log).toMatch(/TEXMFVAR=.*\.texmf-var/);
  });
});

const hasLatexmk = (() => {
  try {
    execFileSync("latexmk", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasLatexmk)("compileLatex with a real TeX install", () => {
  it("compiles bullets that start with [ ", async () => {
    const { renderResume } = await import("./template");
    const tex = renderResume({
      basics: { name: "A", headline: "", email: "", phone: "", website: "", linkedin: "", city: "", country: "", summary: "" },
      skills: [{ group: "G", items: ["x"] }, { group: "", items: ["[y]"] }],
      experience: [
        { id: "1", role: "R", company: "C", location: "", descriptor: "", dates: "", volunteering: false, bullets: ["[Led] the team", "[2019 cohort lead"], skills: [] },
      ],
      projects: [],
      education: [],
      certifications: [],
    });
    const r = await compileLatex(tex);
    expect(r.pages).toBe(1);
  }, 60_000);
});
