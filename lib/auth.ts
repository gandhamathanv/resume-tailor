import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (s: string): Buffer => createHash("sha256").update(s).digest();

/** Returns an error Response if the request is not authorized, else null. */
export function requireToken(req: Request): Response | null {
  const expected = process.env.API_TOKEN;
  if (!expected || expected === "change-me") {
    return Response.json({ error: "Server API_TOKEN is not configured" }, { status: 500 });
  }
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  // Fixed-length digests: no early exit on a length mismatch.
  if (!match || !timingSafeEqual(sha256(match[1]), sha256(expected))) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );
  }
  return null;
}
