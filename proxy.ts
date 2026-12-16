import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isHostAllowed } from "@/lib/security/hosts";

/**
 * Rejects requests whose Host header is not allowlisted (DNS rebinding).
 * No matcher: it runs for every path, including /api/* and server-action POSTs.
 */
export function proxy(request: NextRequest): NextResponse {
  if (!isHostAllowed(request.headers.get("host"))) {
    return new NextResponse("Misdirected request: host not allowed", {
      status: 421,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return NextResponse.next();
}
