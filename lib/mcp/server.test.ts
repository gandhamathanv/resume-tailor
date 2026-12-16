import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { EmptyProfileError } from "@/lib/resume/generate";
import { createMcpServer } from "./server";

async function connect(overrides: Parameters<typeof createMcpServer>[0]) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(overrides).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return client;
}

describe("MCP server", () => {
  it("lists the four tools", async () => {
    const client = await connect({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["compile_latex", "get_profile", "list_resumes", "tailor_resume"]);
  });

  it("tailor_resume returns a summary and the PDF as an embedded resource", async () => {
    const generate = vi.fn().mockResolvedValue({
      pdf: Buffer.from("%PDF-test"),
      name: "u-1.pdf",
      url: "/api/files/u-1.pdf",
      texUrl: "/api/files/u-1.tex",
      model: "m1",
      attempts: [],
      pages: 1,
      analysis: { jobTitle: "Dev", company: "Co", matchedKeywords: ["ts"], missingKeywords: ["rust"] },
    });
    const client = await connect({ generate });
    const res = await client.callTool({ name: "tailor_resume", arguments: { username: "u", job_description: "jd" } });
    const content = res.content as Array<Record<string, unknown>>;
    expect(content[0].text).toContain("/api/files/u-1.pdf");
    expect(content[0].text).toContain("rust");
    expect(content[1]).toMatchObject({
      type: "resource",
      resource: { mimeType: "application/pdf", blob: Buffer.from("%PDF-test").toString("base64") },
    });
  });

  it("labels JD-derived text as untrusted and omits the host path when HOST_OUTPUT_DIR is unset", async () => {
    delete process.env.HOST_OUTPUT_DIR;
    const generate = vi.fn().mockResolvedValue({
      pdf: Buffer.from("%PDF-test"),
      name: "u-1.pdf",
      url: "/api/files/u-1.pdf",
      texUrl: "/api/files/u-1.tex",
      model: "m1",
      attempts: [],
      pages: 1,
      analysis: { jobTitle: "Dev", company: "Co", matchedKeywords: ["ts"], missingKeywords: ["rust"] },
    });
    const client = await connect({ generate });
    const res = await client.callTool({ name: "tailor_resume", arguments: { username: "u", job_description: "jd" } });
    const content = res.content as Array<{ text: string; resource?: { uri: string } }>;
    const t = content[0].text;
    expect(t).toContain("Job-description-derived (untrusted):");
    expect(t.indexOf("Job-description-derived (untrusted):")).toBeLessThan(t.indexOf("Matched keywords"));
    expect(t).not.toContain("Saved at");
    expect(t).not.toContain("/Users/");
    expect((content[1] as { resource: { uri: string } }).resource.uri).toBe("http://localhost:3001/api/files/u-1.pdf");
    expect(generate.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  });

  it("shows the host path when HOST_OUTPUT_DIR is set", async () => {
    process.env.HOST_OUTPUT_DIR = "/data/out/";
    try {
      const generate = vi.fn().mockResolvedValue({
        pdf: Buffer.from("x"), name: "u-1.pdf", url: "/api/files/u-1.pdf", texUrl: "/api/files/u-1.tex",
        model: "m", attempts: [], pages: 1, analysis: { jobTitle: "", company: "", matchedKeywords: [], missingKeywords: [] },
      });
      const client = await connect({ generate });
      const res = await client.callTool({ name: "tailor_resume", arguments: { username: "u", job_description: "jd" } });
      expect((res.content as Array<{ text: string }>)[0].text).toContain("Saved at: /data/out/u-1.pdf");
    } finally {
      delete process.env.HOST_OUTPUT_DIR;
    }
  });

  it("returns pipeline errors as isError results", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const generate = vi.fn().mockRejectedValue(new EmptyProfileError());
    const client = await connect({ generate });
    const res = await client.callTool({ name: "tailor_resume", arguments: { username: "u", job_description: "jd" } });
    expect(res.isError).toBe(true);
    expect((res.content as Array<{ text: string }>)[0].text).toContain("Dossier");
  });
});
