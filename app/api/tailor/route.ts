import { requireToken } from "@/lib/auth";
import { BodyTooLargeError } from "@/lib/http/body";
import { describeError } from "@/lib/resume/errors";
import { generateResume } from "@/lib/resume/generate";
import { InputError, parseTailorRequest } from "@/lib/resume/input";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Tailoring can take 30-90 s (model fallbacks included); don't let the platform cut it off.
export const maxDuration = 300;

export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  let input;
  try {
    input = await parseTailorRequest(req);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: e.message }, { status: 413 });
    if (e instanceof InputError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }

  try {
    const r = await generateResume({ ...input, signal: req.signal });
    const meta = {
      name: r.name,
      url: r.url,
      texUrl: r.texUrl,
      model: r.model,
      pages: r.pages,
      attempts: r.attempts,
      analysis: r.analysis,
    };
    if (new URL(req.url).searchParams.get("format") === "json") return Response.json(meta);
    return new Response(new Uint8Array(r.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${r.name}"`,
        "Content-Length": String(r.pdf.length),
        "X-Resume-Url": r.url,
        "X-Resume-Name": r.name,
        "X-Model-Used": r.model,
        "X-Pages": String(r.pages ?? ""),
      },
    });
  } catch (e) {
    const info = describeError(e);
    return Response.json({ error: info.message, code: info.code, ...info.extra }, { status: info.status });
  }
}
