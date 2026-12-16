import { beforeEach, describe, expect, it, vi } from "vitest";
import { AllModelsFailedError } from "@/lib/ai/gemini";
import { TailorError } from "@/lib/ai/tailor";
import { DossierUnavailableError } from "@/lib/dossier/profile";
import { LatexCompileError } from "@/lib/latex/compile";
import type { Profile } from "@/lib/types/profile";
import { describeError } from "./errors";
import { EmptyProfileError, UnknownUserError, generateResume, trimOnce } from "./generate";

const emptyProfile: Profile = {
  basics: { name: "", headline: "", email: "", phone: "", website: "", linkedin: "", city: "", country: "", summary: "" },
  skills: [],
  experience: [],
  projects: [],
  education: [],
  certifications: [],
};
const entry = (id: string, n: number) => ({
  id,
  role: "R",
  company: "C",
  location: "",
  descriptor: "",
  dates: "",
  volunteering: false,
  bullets: Array.from({ length: n }, (_, i) => `b${i}`),
  skills: [],
});
const full = (): Profile => ({
  ...emptyProfile,
  basics: { ...emptyProfile.basics, name: "Ada" },
  experience: [entry("e1", 4), entry("e2", 3)],
  projects: [
    { id: "p1", name: "P1", link: "", dates: "", bullets: ["x"], skills: [] },
    { id: "p2", name: "P2", link: "", dates: "", bullets: ["x"], skills: [] },
  ],
});

const analysis = { jobTitle: "Dev", company: "Co", matchedKeywords: ["a"], missingKeywords: ["b"] };

function deps(pagesSeq: Array<number | null>, profile = full()) {
  const compile = vi.fn();
  for (const p of pagesSeq) compile.mockResolvedValueOnce({ pdf: Buffer.from("pdf"), pages: p });
  const save = vi.fn().mockResolvedValue({ name: "u-1.pdf", url: "/api/files/u-1.pdf" });
  const render = vi.fn((p: Profile) => `tex:${p.projects.length}:${p.experience.map((e) => e.bullets.length).join(",")}`);
  return {
    compile,
    save,
    render,
    isKnownUsername: () => true,
    loadProfile: () => profile,
    tailor: vi.fn(async ({ profile: p }: { profile: Profile; signal?: AbortSignal }) => ({
      resume: p,
      model: "m1",
      attempts: [{ model: "m1", status: "ok" as const, ms: 1 }],
      analysis,
    })),
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("generateResume", () => {
  it("saves a one-page result without trimming", async () => {
    const d = deps([1]);
    const r = await generateResume({ username: "u", jd: "JD text", paper: "letter" }, d);
    expect(d.compile).toHaveBeenCalledTimes(1);
    expect(d.render).toHaveBeenCalledWith(expect.anything(), { paper: "letter" });
    expect(r).toMatchObject({ name: "u-1.pdf", url: "/api/files/u-1.pdf", texUrl: "/api/files/u-1.tex", pages: 1, model: "m1" });
    expect(d.save.mock.calls[0][0].meta).toMatchObject({
      model: "m1",
      jobTitle: "Dev",
      company: "Co",
      jdExcerpt: "JD text",
      matchedKeywords: ["a"],
      missingKeywords: ["b"],
      pages: 1,
    });
  });

  it("trims deterministically while pages > 1, up to 4 passes, without calling the model again", async () => {
    const d = deps([3, 2, 2, 2, 2]);
    const r = await generateResume({ username: "u", jd: "jd" }, d);
    expect(d.compile).toHaveBeenCalledTimes(5);
    expect(d.tailor).toHaveBeenCalledTimes(1);
    // 2 projects dropped, then the last experience loses bullets.
    expect(d.render.mock.results.map((x) => x.value)).toEqual([
      "tex:2:4,3",
      "tex:1:4,3",
      "tex:0:4,3",
      "tex:0:4,2",
      "tex:0:4,1",
    ]);
    expect(r.pages).toBe(2);
  });

  it("passes the signal to the tailor and stops before compile/save when aborted", async () => {
    const ctl = new AbortController();
    const d = deps([1]);
    d.tailor.mockImplementationOnce(async (a: { profile: Profile; signal?: AbortSignal }) => {
      ctl.abort();
      return { resume: a.profile, model: "m1", attempts: [], analysis: { jobTitle: "", company: "", matchedKeywords: [], missingKeywords: [] } };
    });
    await expect(generateResume({ username: "u", jd: "jd", signal: ctl.signal }, d)).rejects.toThrow("aborted");
    expect(d.tailor.mock.calls[0][0].signal).toBe(ctl.signal);
    expect(d.compile).not.toHaveBeenCalled();
    expect(d.save).not.toHaveBeenCalled();
  });

  it("stops trimming as soon as it fits", async () => {
    const d = deps([2, 1]);
    const r = await generateResume({ username: "u", jd: "jd" }, d);
    expect(d.compile).toHaveBeenCalledTimes(2);
    expect(r.pages).toBe(1);
  });

  it("maps unknown users and empty profiles", async () => {
    await expect(
      generateResume({ username: "x", jd: "jd" }, { ...deps([1]), isKnownUsername: () => false }),
    ).rejects.toBeInstanceOf(UnknownUserError);
    await expect(generateResume({ username: "u", jd: "jd" }, deps([1], emptyProfile))).rejects.toBeInstanceOf(
      EmptyProfileError,
    );
  });
});

describe("trimOnce", () => {
  it("returns false when nothing is left to cut", () => {
    const p = { ...full(), projects: [], experience: [entry("e1", 1)] };
    expect(trimOnce(p)).toBe(false);
  });
});

describe("describeError", () => {
  it("maps pipeline errors to statuses", () => {
    expect(describeError(new UnknownUserError("x")).status).toBe(404);
    const empty = describeError(new EmptyProfileError());
    expect(empty.status).toBe(409);
    expect(empty.message).toContain("http://localhost:3002");
    expect(describeError(new DossierUnavailableError("db")).status).toBe(503);
    const all = describeError(new AllModelsFailedError([{ model: "m", status: 503, ms: 1 }]));
    expect(all.status).toBe(503);
    expect(all.extra?.attempts).toHaveLength(1);
    const latex = describeError(new LatexCompileError("failed", "log tail"));
    expect(latex).toMatchObject({ status: 422, extra: { log: "log tail" } });
    expect(describeError(new TailorError("bad")).status).toBe(502);
    expect(describeError(new Error("secret internals")).message).toBe("Resume generation failed");
  });
});
