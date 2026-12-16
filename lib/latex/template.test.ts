import { describe, expect, it } from "vitest";
import type { Profile } from "@/lib/types/profile";
import { renderResume } from "./template";

const empty: Profile = {
  basics: { name: "", headline: "", email: "", phone: "", website: "", linkedin: "", city: "", country: "", summary: "" },
  skills: [],
  experience: [],
  projects: [],
  education: [],
  certifications: [],
};

const HOSTILE = "50% & $x_1 \\input{/etc/passwd}";

describe("renderResume", () => {
  it("escapes hostile input everywhere", () => {
    const p: Profile = {
      basics: { ...empty.basics, name: HOSTILE, headline: HOSTILE, summary: HOSTILE, email: "a_b@x.com", website: "https://x.com/\\input{y}" },
      skills: [{ group: HOSTILE, items: [HOSTILE] }],
      experience: [
        { id: "1", role: HOSTILE, company: HOSTILE, location: HOSTILE, descriptor: HOSTILE, dates: HOSTILE, volunteering: false, bullets: [HOSTILE], skills: [] },
      ],
      projects: [{ id: "p", name: HOSTILE, link: "https://p.com/#a_b", dates: HOSTILE, bullets: [HOSTILE], skills: [HOSTILE] }],
      education: [{ id: "e", degree: HOSTILE, school: HOSTILE, dates: HOSTILE, notes: HOSTILE }],
      certifications: [{ id: "c", name: HOSTILE, issuer: HOSTILE, date: HOSTILE }],
    };
    const tex = renderResume(p);
    const body = tex.slice(tex.indexOf("\\begin{document}"));
    expect(body).not.toMatch(/(?<!textbackslash\{\})\\input/);
    expect(body).not.toContain("\\input{/etc/passwd}");
    expect(body).toContain("50\\% \\& \\$x\\_1 \\textbackslash{}input\\{/etc/passwd\\}");
    expect(body).toContain("\\href{https://p.com/\\#a\\_b}");
    expect(body).toContain("\\%5Cinput\\%7By\\%7D");
  });

  it("omits empty sections and renders a valid skeleton", () => {
    const tex = renderResume({ ...empty, basics: { ...empty.basics, name: "Ada" } });
    expect(tex).toContain("\\begin{document}");
    expect(tex).toContain("\\end{document}");
    for (const s of ["Summary", "Skills", "Experience", "Volunteering", "Projects", "Education", "Certifications"]) {
      expect(tex).not.toContain(`\\section*{${s}}`);
    }
  });

  it("orders sections and separates volunteering", () => {
    const base = { id: "x", role: "R", company: "C", location: "", descriptor: "", dates: "", bullets: ["b"], skills: [] };
    const tex = renderResume({
      ...empty,
      basics: { ...empty.basics, summary: "s" },
      skills: [{ group: "", items: ["Go"] }],
      experience: [base, { ...base, volunteering: true }].map((e, i) => ({ ...e, volunteering: i === 1 })),
      projects: [{ id: "p", name: "P", link: "", dates: "", bullets: [], skills: ["TS"] }],
      education: [{ id: "e", degree: "BS", school: "U", dates: "", notes: "" }],
      certifications: [{ id: "c", name: "Cert", issuer: "", date: "" }],
    });
    const order = ["Summary", "Skills", "Experience", "Volunteering", "Projects", "Education", "Certifications"].map((s) =>
      tex.indexOf(`\\section*{${s}}`),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(tex).toContain("\\textit{Tech:} TS");
  });

  it("supports letter paper and 11pt", () => {
    expect(renderResume(empty, { paper: "letter", fontSize: 11 })).toContain("\\documentclass[11pt,letterpaper]{article}");
    expect(renderResume(empty)).toContain("\\documentclass[10pt,a4paper]{article}");
  });

  it("keeps leading [ in bullets and skill lines from being parsed as optional arguments", () => {
    const p: Profile = {
      ...empty,
      skills: [
        { group: "Lang", items: ["Go"] },
        { group: "", items: ["[x]"] },
      ],
      experience: [
        { id: "1", role: "R", company: "C", location: "", descriptor: "", dates: "", volunteering: false, bullets: ["[Led] the team", "[2019 cohort lead"], skills: [] },
      ],
    };
    const tex = renderResume(p);
    expect(tex).toContain("\\item{} [Led] the team");
    expect(tex).toContain("\\item{} [2019 cohort lead");
    expect(tex).not.toMatch(/\\item \[/);
    expect(tex).toContain("Go \\\\\\relax\n[x]");
  });
});
