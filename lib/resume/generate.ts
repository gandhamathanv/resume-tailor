import { isKnownUsername, isProfileEmpty, loadProfile } from "@/lib/dossier/profile";
import { tailorResume } from "@/lib/ai/tailor";
import type { TailorAnalysis, TailorResult } from "@/lib/ai/tailor";
import { GenerationAbortedError } from "@/lib/ai/gemini";
import type { Attempt } from "@/lib/ai/gemini";
import { compileLatex } from "@/lib/latex/compile";
import { renderResume } from "@/lib/latex/template";
import { saveResume } from "@/lib/storage/files";
import type { Profile } from "@/lib/types/profile";

export const MAX_TRIM_PASSES = 4;

export class UnknownUserError extends Error {
  constructor(username: string) {
    super(`Unknown user "${username}"`);
    this.name = "UnknownUserError";
  }
}

export class EmptyProfileError extends Error {
  constructor() {
    super("Your profile is empty. Fill your profile in Dossier at http://localhost:3002 and try again.");
    this.name = "EmptyProfileError";
  }
}

export type GenerateDeps = {
  isKnownUsername: typeof isKnownUsername;
  loadProfile: typeof loadProfile;
  tailor: (args: { profile: Profile; jd: string; signal?: AbortSignal }) => Promise<TailorResult>;
  render: typeof renderResume;
  compile: (tex: string) => Promise<{ pdf: Buffer; pages: number | null }>;
  save: typeof saveResume;
};

const defaults: GenerateDeps = {
  isKnownUsername,
  loadProfile,
  tailor: (a) => tailorResume(a),
  render: renderResume,
  compile: compileLatex,
  save: saveResume,
};

export type GenerateResult = {
  pdf: Buffer;
  name: string;
  url: string;
  texUrl: string;
  model: string;
  attempts: Attempt[];
  analysis: TailorAnalysis;
  pages: number | null;
};

/** One deterministic trimming step; returns false when there is nothing left to cut. */
export function trimOnce(p: Profile): boolean {
  if (p.projects.length > 0) {
    p.projects.pop();
    return true;
  }
  for (let i = p.experience.length - 1; i >= 0; i--) {
    if (p.experience[i].bullets.length > 1) {
      p.experience[i].bullets.pop();
      return true;
    }
  }
  if (p.experience.length > 1) {
    p.experience.pop();
    return true;
  }
  return false;
}

export async function generateResume(
  { username, jd, paper, signal }: { username: string; jd: string; paper?: "a4" | "letter"; signal?: AbortSignal },
  overrides: Partial<GenerateDeps> = {},
): Promise<GenerateResult> {
  const d = { ...defaults, ...overrides };
  if (!d.isKnownUsername(username)) throw new UnknownUserError(username);
  const profile = d.loadProfile();
  if (isProfileEmpty(profile)) throw new EmptyProfileError();

  const stopIfAborted = () => {
    if (signal?.aborted) throw new GenerationAbortedError();
  };

  const tailored = await d.tailor({ profile, jd, signal });
  stopIfAborted();
  const resume = structuredClone(tailored.resume);

  let tex = d.render(resume, { paper });
  let compiled = await d.compile(tex);
  for (let pass = 0; pass < MAX_TRIM_PASSES && (compiled.pages ?? 1) > 1; pass++) {
    stopIfAborted();
    if (!trimOnce(resume)) break;
    tex = d.render(resume, { paper });
    compiled = await d.compile(tex);
  }

  stopIfAborted();
  const { analysis, model, attempts } = tailored;
  const saved = await d.save({
    username,
    pdf: compiled.pdf,
    tex,
    meta: {
      model,
      jobTitle: analysis.jobTitle,
      company: analysis.company,
      jdExcerpt: jd.trim().slice(0, 300),
      matchedKeywords: analysis.matchedKeywords,
      missingKeywords: analysis.missingKeywords,
      pages: compiled.pages ?? undefined,
    },
  });
  return {
    pdf: compiled.pdf,
    name: saved.name,
    url: saved.url,
    texUrl: saved.url.replace(/\.pdf$/, ".tex"),
    model,
    attempts,
    analysis,
    pages: compiled.pages,
  };
}
