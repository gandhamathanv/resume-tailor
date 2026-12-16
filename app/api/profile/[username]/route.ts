import { requireToken } from "@/lib/auth";
import { DossierUnavailableError, isKnownUsername, loadProfile } from "@/lib/dossier/profile";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ username: string }> }) {
  const denied = requireToken(req);
  if (denied) return denied;

  const { username } = await ctx.params;
  if (!isKnownUsername(username)) {
    return Response.json({ error: "Unknown user" }, { status: 404 });
  }
  try {
    return Response.json(loadProfile());
  } catch (err) {
    if (err instanceof DossierUnavailableError) {
      return Response.json({ error: "Dossier profile is unavailable" }, { status: 503 });
    }
    throw err;
  }
}
