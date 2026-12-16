import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { requireToken } from "@/lib/auth";
import { createMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// tailor_resume can run for 30-90 s.
export const maxDuration = 300;

/** Stateless Streamable HTTP: a fresh server + transport per request. */
async function handle(req: Request): Promise<Response> {
  const denied = requireToken(req);
  if (denied) return denied;

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const server = createMcpServer({}, req.signal);
  await server.connect(transport);
  return transport.handleRequest(req);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
