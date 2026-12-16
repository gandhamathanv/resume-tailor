"use server";

import type { Attempt } from "@/lib/ai/gemini";
import type { TailorAnalysis } from "@/lib/ai/tailor";
import { describeError } from "@/lib/resume/errors";
import { generateResume } from "@/lib/resume/generate";
import { TailorInput } from "@/lib/resume/input";

export type TailorState =
  | null
  | {
      ok: true;
      name: string;
      url: string;
      texUrl: string;
      model: string;
      pages: number | null;
      attempts: Attempt[];
      analysis: TailorAnalysis;
    }
  | { ok: false; code: string; message: string };

/** Local-only UI action (no token): the app is bound to 127.0.0.1. */
export async function tailorAction(_prev: TailorState, formData: FormData): Promise<TailorState> {
  const parsed = TailorInput.safeParse({
    username: formData.get("username") ?? "",
    jd: formData.get("jd") ?? "",
    paper: formData.get("paper") === "letter" ? "letter" : "a4",
  });
  if (!parsed.success) {
    return {
      ok: false,
      code: "invalid_input",
      message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  try {
    const r = await generateResume(parsed.data);
    return {
      ok: true,
      name: r.name,
      url: r.url,
      texUrl: r.texUrl,
      model: r.model,
      pages: r.pages,
      attempts: r.attempts,
      analysis: r.analysis,
    };
  } catch (e) {
    const info = describeError(e);
    return { ok: false, code: info.code, message: info.message };
  }
}
