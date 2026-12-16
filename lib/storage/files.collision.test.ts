import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seq = vi.hoisted(() => ({ values: [] as string[] }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return {
    ...real,
    randomBytes: (n: number) => {
      const next = seq.values.shift();
      return next ? Buffer.from(next, "hex") : real.randomBytes(n);
    },
  };
});

import { saveResume } from "./files";

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "files-collide-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("saveResume collisions", () => {
  it("never overwrites: on EEXIST it picks a new suffix and retries, writing the PDF last", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T03:04:05Z"));
    try {
      seq.values = ["abcd", "abcd", "ef01"];
      const first = await saveResume({ username: "u", pdf: Buffer.from("first"), tex: "t1", dir });
      const second = await saveResume({ username: "u", pdf: Buffer.from("second"), tex: "t2", dir });
      expect(first.name).toBe("u-20260102-030405-abcd.pdf");
      expect(second.name).toBe("u-20260102-030405-ef01.pdf");
      expect((await fs.readFile(path.join(dir, first.name))).toString()).toBe("first");
      expect((await fs.readFile(path.join(dir, second.name))).toString()).toBe("second");
    } finally {
      vi.useRealTimers();
    }
  });
});
