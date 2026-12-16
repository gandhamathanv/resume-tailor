import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteResume, listResumes, pruneResumes, readResumeFile, resolveResumePath, saveResume, slugify } from "./files";

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "files-test-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("resolveResumePath", () => {
  it("accepts valid names", () => {
    expect(resolveResumePath("john-20260101-120000-ab12.pdf", dir)).toBe(path.join(dir, "john-20260101-120000-ab12.pdf"));
  });
  it.each(["../etc/passwd", "a/b.pdf", "..%2f.pdf", "A.pdf", "a.pdf.exe", "a b.pdf", ".pdf", "a.txt", "a\\b.pdf", "a\0.pdf", ""])(
    "rejects %j",
    (n) => {
      expect(resolveResumePath(n, dir)).toBeNull();
    },
  );
});

describe("storage round trip", () => {
  it("saves, lists (newest first), reads and deletes", async () => {
    const a = await saveResume({ username: "Ga Ndha!", pdf: Buffer.from("%PDF-a"), tex: "a", meta: { jobTitle: "Dev", model: "m" }, dir });
    expect(a.name).toMatch(/^ga-ndha-\d{8}-\d{6}-[0-9a-f]{4}\.pdf$/);
    expect(a.url).toBe(`/api/files/${a.name}`);
    await new Promise((r) => setTimeout(r, 5));
    const b = await saveResume({ username: "custom", pdf: Buffer.from("%PDF-b"), tex: "b", dir });

    const list = await listResumes(dir);
    expect(list.map((x) => x.name)).toEqual([b.name, a.name]);
    expect(list[1].meta?.jobTitle).toBe("Dev");
    expect(list[1].size).toBe(6);

    expect((await readResumeFile(a.name, dir))?.toString()).toBe("%PDF-a");
    expect(await readResumeFile("../x.pdf", dir)).toBeNull();
    expect(await readResumeFile("missing-1.pdf", dir)).toBeNull();

    expect(await deleteResume(a.name, dir)).toBe(true);
    expect(await deleteResume("../../etc", dir)).toBe(false);
    expect((await listResumes(dir)).map((x) => x.name)).toEqual([b.name]);
    expect(await fs.readdir(dir)).toHaveLength(3);
  });

  it("slugifies to [a-z0-9-]", () => {
    expect(slugify("Ünï Cødé/..")).toMatch(/^[a-z0-9-]+$/);
    expect(slugify("***")).toBe("resume");
  });

  it("prunes to the newest N resumes after saving (MAX_SAVED_RESUMES)", async () => {
    process.env.MAX_SAVED_RESUMES = "2";
    try {
      const names: string[] = [];
      for (let i = 0; i < 4; i++) {
        names.push((await saveResume({ username: "u", pdf: Buffer.from("p"), tex: "t", dir })).name);
        await new Promise((r) => setTimeout(r, 5));
      }
      const left = (await listResumes(dir)).map((x) => x.name);
      expect(left).toEqual([names[3], names[2]]);
      expect(await fs.readdir(dir)).toHaveLength(6); // two trios
    } finally {
      delete process.env.MAX_SAVED_RESUMES;
    }
  });

  it("pruneResumes removes whole trios and reports the count", async () => {
    for (let i = 0; i < 3; i++) {
      await saveResume({ username: "u", pdf: Buffer.from("p"), tex: "t", dir });
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(await pruneResumes(1, dir)).toBe(2);
    expect(await fs.readdir(dir)).toHaveLength(3);
  });
});
