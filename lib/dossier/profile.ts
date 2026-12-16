import { DatabaseSync } from "node:sqlite";
import type {
  Basics,
  CertificationEntry,
  EducationEntry,
  ExperienceEntry,
  Profile,
  ProjectEntry,
  SkillGroup,
} from "@/lib/types/profile";

export class DossierUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DossierUnavailableError";
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : null);
const bool = (v: unknown): boolean => Number(v) === 1 || v === true;

/** "Mar 2024", "2024" when the month is missing/invalid, "" when there is no year. */
export function formatMonthYear(year: unknown, month: unknown): string {
  const y = num(year);
  if (y === null) return "";
  const m = num(month);
  return m !== null && m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : String(y);
}

export function formatDateRange(r: Row): string {
  const start = formatMonthYear(r.startYear, r.startMonth);
  if (!start) return "";
  const end = bool(r.current) ? "Present" : formatMonthYear(r.endYear, r.endMonth);
  return end ? `${start} – ${end}` : start;
}

export function splitBullets(text: unknown): string[] {
  return str(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

const BASICS_KEYS = ["name", "headline", "email", "phone", "website", "linkedin", "city", "country", "summary"] as const;

export function mapBasics(rows: Row[]): Basics {
  const map = new Map(rows.map((r) => [str(r.key), str(r.value)]));
  const out = {} as Basics;
  for (const k of BASICS_KEYS) out[k] = map.get(k) ?? "";
  return out;
}

/** Compares Dossier's `createdAt` values (integer ms or ISO text, depending on the column). */
function cmpCreated(a: unknown, b: unknown): number {
  const na = num(a);
  const nb = num(b);
  if (na !== null && nb !== null) return na - nb;
  return str(a).localeCompare(str(b));
}

/**
 * Skills as Dossier orders them (`sort`, then `createdAt`), printed as Profile → Skills shows them:
 * skills without a group first, then each group where its first skill is.
 */
export function mapSkillGroups(rows: Row[]): SkillGroup[] {
  const sorted = [...rows].sort((a, b) => (num(a.sort) ?? 0) - (num(b.sort) ?? 0) || cmpCreated(a.createdAt, b.createdAt));
  const groups = new Map<string, string[]>();
  for (const r of sorted) {
    const g = str(r.group).trim();
    const items = groups.get(g) ?? [];
    items.push(str(r.name));
    groups.set(g, items);
  }
  const all = [...groups].map(([group, items]) => ({ group, items }));
  return [...all.filter((g) => !g.group), ...all.filter((g) => g.group)];
}

export type EntryOrder = "date" | "manual";

/**
 * Orders experience, projects or education like Dossier's `inEntryOrder`: "manual" by `sort`, otherwise newest
 * start date first (entries without a start year last), ties by `sort`. Rows arrive pre-sorted by (sort, createdAt),
 * which the stable sort keeps for remaining ties.
 */
export function orderEntries(rows: Row[], order: EntryOrder): Row[] {
  const sort = (r: Row) => num(r.sort) ?? 0;
  const key = (r: Row) => {
    const y = num(r.startYear);
    return y === null ? -Infinity : y * 12 + (num(r.startMonth) ?? 0);
  };
  return [...rows].sort(
    order === "manual" ? (a, b) => sort(a) - sort(b) : (a, b) => (key(b) === key(a) ? 0 : key(b) > key(a) ? 1 : -1) || sort(a) - sort(b),
  );
}

export function mapExperience(rows: Row[], skillsById: Map<string, string[]>): ExperienceEntry[] {
  return rows.map((r) => ({
    id: str(r.id),
    role: str(r.role),
    company: str(r.company),
    location: str(r.location),
    descriptor: str(r.descriptor),
    dates: formatDateRange(r),
    volunteering: bool(r.volunteering),
    bullets: splitBullets(r.bullets),
    skills: skillsById.get(str(r.id)) ?? [],
  }));
}

export function mapProjects(rows: Row[], skillsById: Map<string, string[]>): ProjectEntry[] {
  return rows.map((r) => ({
    id: str(r.id),
    name: str(r.name),
    link: str(r.link),
    dates: formatDateRange(r),
    bullets: splitBullets(r.bullets),
    skills: skillsById.get(str(r.id)) ?? [],
  }));
}

export function mapEducation(rows: Row[]): EducationEntry[] {
  return rows.map((r) => ({
    id: str(r.id),
    degree: str(r.degree),
    school: str(r.school),
    dates: formatDateRange(r),
    notes: str(r.notes),
  }));
}

/** True when the certification's expiry (year, optional month; end of the period) is before `now`. */
export function isExpired(r: Row, now: Date): boolean {
  const y = num(r.expiryYear);
  if (y === null) return false;
  const m = num(r.expiryMonth);
  const cy = now.getUTCFullYear();
  const cm = now.getUTCMonth() + 1;
  return y < cy || (m !== null && m >= 1 && m <= 12 && y === cy && m < cm);
}

/** Certifications switched off for resumes ("onResumes" = 0) and expired ones are left out. */
export function mapCertifications(rows: Row[], now: Date = new Date()): CertificationEntry[] {
  return rows
    .filter((r) => (r.onResumes === undefined || bool(r.onResumes)) && !isExpired(r, now))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      issuer: str(r.issuer),
      date: formatMonthYear(r.year, r.month),
    }));
}

function skillMap(rows: Row[], ownerCol: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of rows) {
    const k = str(r[ownerCol]);
    const list = m.get(k) ?? [];
    list.push(str(r.name));
    m.set(k, list);
  }
  return m;
}

export function dossierDbPath(): string {
  return process.env.DOSSIER_DB_PATH ?? "/dossier/dossier.db";
}

const orderOf = (v: unknown): EntryOrder => (v === "manual" ? "manual" : "date");

/** Dossier's per-section ordering settings (Setting table); a missing table/row means its default, "date". */
function readOrders(db: DatabaseSync): Record<"experience" | "projects" | "education", EntryOrder> {
  const map = new Map<string, string>();
  try {
    const rows = db
      .prepare(`SELECT "key", "value" FROM "Setting" WHERE "key" IN ('experienceOrder','projectOrder','educationOrder')`)
      .all() as Row[];
    for (const r of rows) map.set(str(r.key), str(r.value));
  } catch {
    // no Setting table: defaults
  }
  return {
    experience: orderOf(map.get("experienceOrder")),
    projects: orderOf(map.get("projectOrder")),
    education: orderOf(map.get("educationOrder")),
  };
}

/** Reads the whole profile from an already open (read-only) database. */
export function readProfile(db: DatabaseSync, now: Date = new Date()): Profile {
  const all = (sql: string): Row[] => db.prepare(sql).all() as Row[];
  const link = (table: string, ownerCol: string) =>
    skillMap(
      all(
        `SELECT l."${ownerCol}" AS "${ownerCol}", s."name" AS name FROM "${table}" l
         JOIN "Skill" s ON s."id" = l."skillId" ORDER BY s."sort", s."createdAt"`,
      ),
      ownerCol,
    );
  const orders = readOrders(db);
  return {
    basics: mapBasics(all(`SELECT "key", "value" FROM "ProfileField"`)),
    skills: mapSkillGroups(all(`SELECT "name", "group", "sort", "createdAt" FROM "Skill" ORDER BY "sort", "createdAt"`)),
    experience: mapExperience(
      orderEntries(all(`SELECT * FROM "Experience" ORDER BY "sort", "createdAt"`), orders.experience),
      link("ExperienceSkill", "experienceId"),
    ),
    projects: mapProjects(
      orderEntries(all(`SELECT * FROM "Project" ORDER BY "sort", "createdAt"`), orders.projects),
      link("ProjectSkill", "projectId"),
    ),
    education: mapEducation(orderEntries(all(`SELECT * FROM "Education" ORDER BY "sort", "createdAt"`), orders.education)),
    certifications: mapCertifications(all(`SELECT * FROM "Certification" ORDER BY "sort", "createdAt"`), now),
  };
}

/** Opens Dossier's SQLite file read-only, reads the profile, and closes it. */
export function loadProfile(): Profile {
  const dbPath = dossierDbPath();
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(/* turbopackIgnore: true */ dbPath, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 3000");
    return readProfile(db);
  } catch (err) {
    throw new DossierUnavailableError(
      `Could not read the Dossier database: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  } finally {
    db?.close();
  }
}

export function isKnownUsername(u: string): boolean {
  const expected = process.env.PROFILE_USERNAME?.trim();
  return !!expected && u.trim().toLowerCase() === expected.toLowerCase();
}

export function isProfileEmpty(p: Profile): boolean {
  return (
    !p.basics.name &&
    p.skills.length === 0 &&
    p.experience.length === 0 &&
    p.projects.length === 0 &&
    p.education.length === 0
  );
}
