import { requireToken } from "@/lib/auth";
import { listResumes } from "@/lib/storage/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  const files = await listResumes();
  return Response.json({
    files: files.map((f) => ({ ...f, url: `/api/files/${f.name}` })),
  });
}
