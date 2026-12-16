import { z } from "zod";
import { requireToken } from "@/lib/auth";
import { BodyTooLargeError, readBodyLimited } from "@/lib/http/body";
import { LatexCompileError, LatexTooLargeError, compileLatex } from "@/lib/latex/compile";
import { saveResume } from "@/lib/storage/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 600 * 1024;

const Body = z.strictObject({ latex: z.string().min(1) });

export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  let json: unknown = null;
  try {
    json = JSON.parse(new TextDecoder().decode(await readBodyLimited(req, MAX_BODY_BYTES)));
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "LaTeX source too large" }, { status: 413 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: 'Body must be {"latex": string}' }, { status: 400 });
  }
  const { latex } = parsed.data;

  try {
    const { pdf } = await compileLatex(latex);
    const saved = await saveResume({ username: "custom", pdf, tex: latex });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${saved.name}"`,
        "X-Resume-Url": saved.url,
      },
    });
  } catch (e) {
    if (e instanceof LatexTooLargeError) {
      return Response.json({ error: e.message }, { status: 413 });
    }
    if (e instanceof LatexCompileError) {
      return Response.json({ error: e.message, log: e.log }, { status: 422 });
    }
    console.error("compile failed", e);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
}
