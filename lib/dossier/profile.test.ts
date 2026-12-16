import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DossierUnavailableError,
  formatDateRange,
  isKnownUsername,
  loadProfile,
  mapCertifications,
  mapSkillGroups,
  splitBullets,
} from "./profile";

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "dossier-test-"));
  dbPath = path.join(dir, "dossier.db");
  process.env.DOSSIER_DB_PATH = dbPath;
});
afterEach(() => {
  delete process.env.DOSSIER_DB_PATH;
  delete process.env.PROFILE_USERNAME;
  rmSync(dir, { recursive: true, force: true });
});

function seed() {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE ProfileField (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE Skill (id TEXT PRIMARY KEY, name TEXT, sort INTEGER, "group" TEXT, createdAt INTEGER);
    CREATE TABLE Setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE Experience (id TEXT PRIMARY KEY, role TEXT, company TEXT, location TEXT, descriptor TEXT,
      volunteering INTEGER, startYear INTEGER, startMonth INTEGER, endYear INTEGER, endMonth INTEGER,
      current INTEGER, bullets TEXT, sort INTEGER, createdAt INTEGER);
    CREATE TABLE ExperienceSkill (experienceId TEXT, skillId TEXT);
    CREATE TABLE Project (id TEXT PRIMARY KEY, name TEXT, link TEXT, startYear INTEGER, startMonth INTEGER,
      endYear INTEGER, endMonth INTEGER, current INTEGER, bullets TEXT, sort INTEGER, createdAt INTEGER);
    CREATE TABLE ProjectSkill (projectId TEXT, skillId TEXT);
    CREATE TABLE Education (id TEXT PRIMARY KEY, degree TEXT, school TEXT, startYear INTEGER, startMonth INTEGER,
      endYear INTEGER, endMonth INTEGER, current INTEGER, notes TEXT, sort INTEGER, createdAt INTEGER);
    CREATE TABLE Certification (id TEXT PRIMARY KEY, name TEXT, issuer TEXT, year INTEGER, month INTEGER,
      onResumes INTEGER, sort INTEGER, createdAt INTEGER, expiryYear INTEGER, expiryMonth INTEGER);

    INSERT INTO ProfileField VALUES ('name','Ada'),('email','ada@example.com');
    INSERT INTO Skill VALUES ('s1','Go',2,'Languages',1),('s2','TypeScript',1,'Languages',2),
      ('s3','Docker',0,'Tools',3),('s4','Zed',0,'Languages',4),('s5','Loose',5,'',5);
    INSERT INTO Experience VALUES
      ('e2','Dev','B','Remote','',1,2019,NULL,2021,NULL,0,'x',1,2),
      ('e1','Lead','A','Berlin','Fintech',0,2022,1,NULL,NULL,1,'  one  ' || char(10) || char(10) || 'two' || char(13) || char(10),0,1);
    INSERT INTO ExperienceSkill VALUES ('e1','s1'),('e1','s2');
    INSERT INTO Project VALUES ('p1','Proj','http://x',2020,3,2020,6,0,'b',0,1);
    INSERT INTO ProjectSkill VALUES ('p1','s3');
    INSERT INTO Education VALUES ('d1','BSc','Uni',NULL,NULL,NULL,NULL,0,'',0,1);
    INSERT INTO Certification VALUES ('c1','AWS','Amazon',2024,3,1,0,1,NULL,NULL),('c2','Hidden','X',2023,NULL,0,1,1,NULL,NULL);
  `);
  db.close();
}

describe("formatDateRange", () => {
  it("handles current, month ranges, year-only and missing start", () => {
    expect(formatDateRange({ startYear: 2022, startMonth: 1, current: 1 })).toBe("Jan 2022 – Present");
    expect(formatDateRange({ startYear: 2022, startMonth: 1, endYear: 2023, endMonth: 3, current: 0 })).toBe(
      "Jan 2022 – Mar 2023",
    );
    expect(formatDateRange({ startYear: 2019, startMonth: null, endYear: 2021, endMonth: null, current: 0 })).toBe(
      "2019 – 2021",
    );
    expect(formatDateRange({ startYear: 2019, startMonth: null, endYear: null, current: 0 })).toBe("2019");
    expect(formatDateRange({ startYear: null, endYear: 2020, current: 1 })).toBe("");
  });
});

describe("splitBullets", () => {
  it("trims and drops empties", () => {
    expect(splitBullets("  a \r\n\n b\n  ")).toEqual(["a", "b"]);
    expect(splitBullets("")).toEqual([]);
  });
});

describe("loadProfile", () => {
  it("throws DossierUnavailableError when the file is missing", () => {
    expect(() => loadProfile()).toThrow(DossierUnavailableError);
  });

  it("throws DossierUnavailableError when tables are missing", () => {
    new DatabaseSync(dbPath).close();
    expect(() => loadProfile()).toThrow(DossierUnavailableError);
  });

  it("maps all tables", () => {
    seed();
    const p = loadProfile();
    expect(p.basics.name).toBe("Ada");
    expect(p.basics.email).toBe("ada@example.com");
    expect(p.basics.phone).toBe("");
    // Dossier order: sort then createdAt; ungrouped first, then each group where its first skill is.
    expect(p.skills).toEqual([
      { group: "", items: ["Loose"] },
      { group: "Tools", items: ["Docker"] },
      { group: "Languages", items: ["Zed", "TypeScript", "Go"] },
    ]);
    expect(p.experience.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(p.experience[0]).toMatchObject({
      dates: "Jan 2022 – Present",
      volunteering: false,
      bullets: ["one", "two"],
      skills: ["TypeScript", "Go"],
    });
    expect(p.experience[1]).toMatchObject({ dates: "2019 – 2021", volunteering: true, skills: [] });
    expect(p.projects[0]).toMatchObject({ dates: "Mar 2020 – Jun 2020", skills: ["Docker"] });
    expect(p.education[0]).toMatchObject({ degree: "BSc", dates: "" });
    expect(p.certifications).toEqual([{ id: "c1", name: "AWS", issuer: "Amazon", date: "Mar 2024" }]);
  });
});

describe("entry order (Dossier settings)", () => {
  const insertExperience = (db: DatabaseSync) =>
    db.exec(`
      INSERT INTO Experience (id, role, company, location, descriptor, volunteering, startYear, startMonth, current, bullets, sort, createdAt) VALUES
        ('old','R','A','','',0,2015,1,0,'x',0,1),
        ('new','R','B','','',0,2023,6,1,'x',2,2),
        ('mid','R','C','','',0,2020,NULL,0,'x',1,3),
        ('none','R','D','','',0,NULL,NULL,0,'x',3,4);
    `);

  it("defaults to start date descending, entries without a start last", () => {
    seed();
    const db = new DatabaseSync(dbPath);
    db.exec("DELETE FROM Experience");
    insertExperience(db);
    db.close();
    expect(loadProfile().experience.map((e) => e.id)).toEqual(["new", "mid", "old", "none"]);
  });

  it("uses `sort` when the setting is manual", () => {
    seed();
    const db = new DatabaseSync(dbPath);
    db.exec("DELETE FROM Experience");
    insertExperience(db);
    db.exec(`INSERT INTO Setting VALUES ('experienceOrder','manual'),('projectOrder','date')`);
    db.close();
    expect(loadProfile().experience.map((e) => e.id)).toEqual(["old", "mid", "new", "none"]);
  });

  it("orders projects and education by date too", () => {
    seed();
    const db = new DatabaseSync(dbPath);
    db.exec(`
      DELETE FROM Project; DELETE FROM Education;
      INSERT INTO Project (id, name, link, startYear, startMonth, bullets, sort, createdAt) VALUES ('p-old','a','',2018,1,'',0,1),('p-new','b','',2022,1,'',1,2);
      INSERT INTO Education (id, degree, school, startYear, startMonth, notes, sort, createdAt) VALUES ('e-old','a','',2010,9,'',0,1),('e-new','b','',2016,9,'',1,2);
    `);
    db.close();
    const p = loadProfile();
    expect(p.projects.map((x) => x.id)).toEqual(["p-new", "p-old"]);
    expect(p.education.map((x) => x.id)).toEqual(["e-new", "e-old"]);
  });
});

describe("certifications", () => {
  it("drops expired certifications but keeps open-ended and future ones", () => {
    const now = new Date(Date.UTC(2026, 5, 15)); // June 2026
    const rows = [
      { id: "a", name: "past year", expiryYear: 2025, expiryMonth: null },
      { id: "b", name: "past month", expiryYear: 2026, expiryMonth: 5 },
      { id: "c", name: "this month", expiryYear: 2026, expiryMonth: 6 },
      { id: "d", name: "this year, no month", expiryYear: 2026, expiryMonth: null },
      { id: "e", name: "future", expiryYear: 2027, expiryMonth: 1 },
      { id: "f", name: "never expires", expiryYear: null, expiryMonth: null },
      { id: "g", name: "off", onResumes: 0 },
    ];
    expect(mapCertifications(rows, now).map((c) => c.id)).toEqual(["c", "d", "e", "f"]);
  });
});

describe("mapSkillGroups", () => {
  it("orders by sort then createdAt, ungrouped first, groups by first skill", () => {
    const rows = [
      { name: "b", group: "G", sort: 1, createdAt: 2 },
      { name: "a", group: "G", sort: 1, createdAt: 1 },
      { name: "x", group: " ", sort: 9, createdAt: 1 },
      { name: "h", group: "H", sort: 0, createdAt: 5 },
    ];
    expect(mapSkillGroups(rows)).toEqual([
      { group: "", items: ["x"] },
      { group: "H", items: ["h"] },
      { group: "G", items: ["a", "b"] },
    ]);
  });
});

describe("isKnownUsername", () => {
  it("compares case-insensitively against PROFILE_USERNAME", () => {
    process.env.PROFILE_USERNAME = "jdoe";
    expect(isKnownUsername("JDoe")).toBe(true);
    expect(isKnownUsername("nobody")).toBe(false);
  });
  it("rejects everything when unset", () => {
    expect(isKnownUsername("")).toBe(false);
  });
});
