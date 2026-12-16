import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export type ResumeMeta = {
  createdAt: string;
  username: string;
  model?: string;
  jobTitle?: string;
  company?: string;
  jdExcerpt?: string;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  pages?: number;
};

export type ResumeListItem = {
  name: string; // the .pdf file name
  size: number;
  createdAt: string;
  meta: ResumeMeta | null;
};

const NAME_RE = /^[a-z0-9-]+\.(pdf|tex|json)$/;
const BASE_RE = /^[a-z0-9-]+$/;

export function outputDir(): string {
  return path.join(process.cwd(), "output");
}

async function ensureDir(dir: string): Promise<string> {
  await fs.mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
  return dir;
}

/** Returns the absolute path for a valid file name inside dir, or null (strict name + containment check). */
export function resolveResumePath(name: string, dir: string = outputDir()): string | null {
  if (typeof name !== "string" || !NAME_RE.test(name)) return null;
  const root = path.resolve(/*turbopackIgnore: true*/ dir);
  const full = path.resolve(/*turbopackIgnore: true*/ root, name);
  return full.startsWith(root + path.sep) ? full : null;
}

export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return slug || "resume";
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}

const DEFAULT_MAX_SAVED = 200;
const MAX_NAME_ATTEMPTS = 5;

function maxSavedResumes(): number {
  const n = Number(process.env.MAX_SAVED_RESUMES);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_SAVED;
}

export async function saveResume(args: {
  username: string;
  pdf: Buffer;
  tex: string;
  meta?: Omit<ResumeMeta, "createdAt" | "username">;
  dir?: string;
}): Promise<{ name: string; url: string }> {
  const dir = await ensureDir(args.dir ?? outputDir());
  const now = new Date();
  const meta: ResumeMeta = { ...args.meta, createdAt: now.toISOString(), username: args.username };
  const json = JSON.stringify(meta, null, 2);

  for (let attempt = 0; ; attempt++) {
    const base = `${slugify(args.username)}-${stamp(now)}-${randomBytes(2).toString("hex")}`;
    const written: string[] = [];
    try {
      // .tex and .json first, the PDF last, never overwriting: a listed PDF always has its siblings.
      for (const [ext, data] of [
        ["tex", args.tex],
        ["json", json],
        ["pdf", args.pdf],
      ] as const) {
        const file = path.join(/*turbopackIgnore: true*/ dir, `${base}.${ext}`);
        await fs.writeFile(file, data, { flag: "wx", ...(ext === "pdf" ? {} : { encoding: "utf8" as const }) });
        written.push(file);
      }
    } catch (err) {
      await Promise.all(written.map((f) => fs.unlink(/*turbopackIgnore: true*/ f).catch(() => {})));
      if ((err as NodeJS.ErrnoException).code === "EEXIST" && attempt + 1 < MAX_NAME_ATTEMPTS) continue;
      throw err;
    }
    await pruneResumes(maxSavedResumes(), dir).catch((e) => console.warn("[storage] pruning failed", e));
    return { name: `${base}.pdf`, url: `/api/files/${base}.pdf` };
  }
}

/** Keeps the newest `keep` resumes (by createdAt) and deletes the older .pdf/.tex/.json trios. Returns how many were removed. */
export async function pruneResumes(keep: number, dir: string = outputDir()): Promise<number> {
  const items = await listResumes(dir);
  let removed = 0;
  for (const item of items.slice(keep)) {
    if (await deleteResume(item.name, dir)) removed++;
  }
  return removed;
}

export async function listResumes(dir: string = outputDir()): Promise<ResumeListItem[]> {
  await ensureDir(dir);
  const items: ResumeListItem[] = [];
  for (const file of await fs.readdir(/*turbopackIgnore: true*/ dir)) {
    const pdfPath = file.endsWith(".pdf") ? resolveResumePath(file, dir) : null;
    if (!pdfPath) continue;
    const stat = await fs.stat(/*turbopackIgnore: true*/ pdfPath).catch(() => null);
    if (!stat) continue;
    let meta: ResumeMeta | null = null;
    try {
      const jsonPath = resolveResumePath(file.replace(/\.pdf$/, ".json"), dir);
      if (jsonPath) meta = JSON.parse(await fs.readFile(/*turbopackIgnore: true*/ jsonPath, "utf8")) as ResumeMeta;
    } catch {
      meta = null;
    }
    items.push({
      name: file,
      size: stat.size,
      createdAt: meta?.createdAt ?? stat.mtime.toISOString(),
      meta,
    });
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Returns the file contents, or null if the name is invalid or the file does not exist. */
export async function readResumeFile(name: string, dir: string = outputDir()): Promise<Buffer | null> {
  const full = resolveResumePath(name, dir);
  if (!full) return null;
  return fs.readFile(/*turbopackIgnore: true*/ full).catch(() => null);
}

/** Deletes the .pdf/.tex/.json trio for a base name (an extension, if given, is ignored). */
export async function deleteResume(base: string, dir: string = outputDir()): Promise<boolean> {
  const stem = base.replace(/\.(pdf|tex|json)$/, "");
  if (!BASE_RE.test(stem)) return false;
  let deleted = false;
  for (const ext of ["pdf", "tex", "json"]) {
    const full = resolveResumePath(`${stem}.${ext}`, dir);
    if (!full) continue;
    try {
      await fs.unlink(/*turbopackIgnore: true*/ full);
      deleted = true;
    } catch {
      // already gone
    }
  }
  return deleted;
}
