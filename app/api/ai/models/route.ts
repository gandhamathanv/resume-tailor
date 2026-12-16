import { requireToken } from "@/lib/auth";
import { getClient, getModelChain, getSkippedModels } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  try {
    const pager = await getClient().models.list({ config: { pageSize: 100 } });
    const available: string[] = [];
    for await (const m of pager) {
      if (m.name && m.supportedActions?.includes("generateContent")) {
        available.push(m.name.replace(/^models\//, ""));
      }
    }
    available.sort();
    return Response.json({
      chain: getModelChain(),
      skipped: getSkippedModels(),
      available,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list models";
    return Response.json({ error: message }, { status: 502 });
  }
}
