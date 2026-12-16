import { AllModelsFailedError, GenerationAbortedError } from "@/lib/ai/gemini";
import { TailorError } from "@/lib/ai/tailor";
import { DossierUnavailableError } from "@/lib/dossier/profile";
import { LatexCompileError, LatexTooLargeError } from "@/lib/latex/compile";
import { EmptyProfileError, UnknownUserError } from "./generate";

export type ErrorInfo = {
  status: number;
  code: string;
  message: string;
  /** Extra fields (attempts, log tail) for API clients. */
  extra?: Record<string, unknown>;
};

/** Maps a pipeline error to an HTTP-style description shared by the API, the UI and MCP. */
export function describeError(err: unknown): ErrorInfo {
  if (err instanceof UnknownUserError) return { status: 404, code: "unknown_user", message: err.message };
  if (err instanceof EmptyProfileError) return { status: 409, code: "empty_profile", message: err.message };
  if (err instanceof DossierUnavailableError) {
    return { status: 503, code: "dossier_unavailable", message: err.message };
  }
  if (err instanceof GenerationAbortedError) return { status: 499, code: "aborted", message: err.message };
  if (err instanceof AllModelsFailedError) {
    return {
      status: 503,
      code: "all_models_failed",
      message: "All Gemini models failed or are rate limited. Try again in a minute.",
      extra: { attempts: err.attempts },
    };
  }
  if (err instanceof TailorError) {
    return { status: 502, code: "tailor_failed", message: err.message, extra: { attempts: err.attempts } };
  }
  if (err instanceof LatexTooLargeError) return { status: 413, code: "latex_too_large", message: err.message };
  if (err instanceof LatexCompileError) {
    return { status: 422, code: "latex_failed", message: err.message, extra: { log: err.log } };
  }
  const message = err instanceof Error ? err.message : "Unexpected error";
  if (/API_KEY_INVALID|API key not valid/i.test(message)) {
    return { status: 500, code: "not_configured", message: "The Gemini API key is invalid" };
  }
  if (/GEMINI_API_KEY/.test(message)) return { status: 500, code: "not_configured", message };
  console.error("[resume] unexpected error", err);
  return { status: 502, code: "upstream_error", message: "Resume generation failed" };
}
