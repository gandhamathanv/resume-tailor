import { requireToken } from "@/lib/auth";
import { deleteResume, readResumeFile, resolveResumePath } from "@/lib/storage/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  tex: "text/plain; charset=utf-8",
  json: "application/json; charset=utf-8",
};

/**
 * Auth rule for reads: a valid bearer token, OR a browser request whose
 * `Sec-Fetch-Site` is `same-origin` / `none` (a navigation from the local UI or
 * the address bar). Browsers set that header themselves and page scripts cannot
 * forge it, so other websites are rejected; non-browser clients can send it
 * trivially, so this is only suitable for a locally-run UI, not as real auth.
 */
function allowRead(req: Request): Response | null {
  const denied = requireToken(req);
  if (!denied) return null;
  const site = req.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none" ? null : denied;
}

export async function GET(req: Request, ctx: RouteContext<"/api/files/[name]">) {
  const denied = allowRead(req);
  if (denied) return denied;
  const { name } = await ctx.params;
  if (!resolveResumePath(name)) return Response.json({ error: "Invalid file name" }, { status: 400 });
  const data = await readResumeFile(name);
  if (!data) return Response.json({ error: "Not found" }, { status: 404 });

  const ext = name.slice(name.lastIndexOf(".") + 1);
  const attachment = new URL(req.url).searchParams.get("download") === "1";
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPES[ext],
      "Content-Disposition": `${attachment ? "attachment" : "inline"}; filename="${name}"`,
      "Content-Length": String(data.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/files/[name]">) {
  const denied = requireToken(req);
  if (denied) return denied;
  const { name } = await ctx.params;
  if (!resolveResumePath(name)) return Response.json({ error: "Invalid file name" }, { status: 400 });
  const ok = await deleteResume(name);
  return ok ? Response.json({ deleted: true }) : Response.json({ error: "Not found" }, { status: 404 });
}
