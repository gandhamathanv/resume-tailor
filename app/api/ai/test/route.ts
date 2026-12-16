import { z } from "zod";
import { requireToken } from "@/lib/auth";
import { AllModelsFailedError, generateWithFallback } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ prompt: z.string().min(1).max(4000) }).strict();

export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const result = await generateWithFallback({ contents: parsed.data.prompt });
    return Response.json(result);
  } catch (err) {
    if (err instanceof AllModelsFailedError) {
      return Response.json({ error: err.message, attempts: err.attempts }, { status: 503 });
    }
    const message = err instanceof Error ? err.message : "Gemini request failed";
    const status = /GEMINI_API_KEY/.test(message) ? 500 : 502;
    return Response.json({ error: message }, { status });
  }
}
