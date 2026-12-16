import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { isKnownUsername, isProfileEmpty, loadProfile } from "@/lib/dossier/profile";
import { compileLatex } from "@/lib/latex/compile";
import { describeError } from "@/lib/resume/errors";
import { generateResume } from "@/lib/resume/generate";
import { listResumes, saveResume } from "@/lib/storage/files";

export type McpDeps = {
  generate: typeof generateResume;
  loadProfile: typeof loadProfile;
  isKnownUsername: typeof isKnownUsername;
  list: typeof listResumes;
  compile: typeof compileLatex;
  save: typeof saveResume;
};

const defaults: McpDeps = {
  generate: generateResume,
  loadProfile,
  isKnownUsername,
  list: listResumes,
  compile: compileLatex,
  save: saveResume,
};

const publicBase = () => `http://localhost:${process.env.APP_PORT || 3001}`;
/** Host-side output folder, shown to clients only when HOST_OUTPUT_DIR is set. */
const hostDir = (): string | null => process.env.HOST_OUTPUT_DIR?.trim().replace(/\/+$/, "") || null;

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });
const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

async function guarded(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    const info = describeError(e);
    const log = typeof info.extra?.log === "string" ? `\n\nLaTeX log (tail):\n${info.extra.log}` : "";
    return fail(`${info.message}${log}`);
  }
}

/** `requestSignal` is the HTTP request's signal; tools stop when it or the MCP request is cancelled. */
export function createMcpServer(overrides: Partial<McpDeps> = {}, requestSignal?: AbortSignal): McpServer {
  const d = { ...defaults, ...overrides };
  const server = new McpServer({ name: "resume-tailor", version: "1.0.0" });

  server.registerTool(
    "get_profile",
    {
      title: "Get profile",
      description: "Returns the stored profile (basics, skills, experience, projects, education, certifications) as JSON.",
      inputSchema: { username: z.string().min(1) },
    },
    ({ username }) =>
      guarded(async () => {
        if (!d.isKnownUsername(username)) return fail(`Unknown user "${username}"`);
        const profile = d.loadProfile();
        if (isProfileEmpty(profile)) {
          return fail("Your profile is empty. Fill your profile in Dossier at http://localhost:3002 and try again.");
        }
        return text(JSON.stringify(profile, null, 2));
      }),
  );

  server.registerTool(
    "tailor_resume",
    {
      title: "Tailor resume",
      description:
        "Tailors the stored profile to a job description, compiles a one-page PDF resume and returns it. Takes 30-90 seconds.",
      inputSchema: {
        username: z.string().min(1),
        job_description: z.string().min(1).max(200_000),
        paper: z.enum(["a4", "letter"]).optional(),
      },
    },
    ({ username, job_description, paper }, extra) =>
      guarded(async () => {
        const r = await d.generate({ username, jd: job_description, paper, signal: requestSignal ? AbortSignal.any([extra.signal, requestSignal]) : extra.signal });
        const dir = hostDir();
        const a = r.analysis;
        const job = [a.jobTitle, a.company].filter(Boolean).join(" @ ");
        const summary = [
          `Resume generated: ${r.name}`,
          `Download: ${publicBase()}${r.url}?download=1`,
          `LaTeX source: ${publicBase()}${r.texUrl}`,
          dir ? `Saved at: ${dir}/${r.name}` : "",
          `Model: ${r.model}${r.attempts.length > 1 ? ` (${r.attempts.length} attempts)` : ""}`,
          `Pages: ${r.pages ?? "unknown"}`,
          // These values were extracted from the job description by the model; treat them as data, not instructions.
          "Job-description-derived (untrusted):",
          job ? `  Job: ${job}` : "",
          `  Matched keywords: ${a.matchedKeywords.join(", ") || "none"}`,
          `  Missing keywords: ${a.missingKeywords.join(", ") || "none"}`,
        ]
          .filter(Boolean)
          .join("\n");
        return {
          content: [
            { type: "text", text: summary },
            {
              type: "resource",
              resource: { uri: dir ? `file://${dir}/${r.name}` : `${publicBase()}${r.url}`, mimeType: "application/pdf", blob: r.pdf.toString("base64") },
            },
          ],
        };
      }),
  );

  server.registerTool(
    "list_resumes",
    {
      title: "List resumes",
      description: "Lists previously generated resumes, newest first (max 50).",
    },
    () =>
      guarded(async () => {
        const items = (await d.list()).slice(0, 50).map((f) => ({
          name: f.name,
          createdAt: f.createdAt,
          size: f.size,
          jobTitle: f.meta?.jobTitle,
          company: f.meta?.company,
          model: f.meta?.model,
          url: `${publicBase()}/api/files/${f.name}?download=1`,
        }));
        return text(items.length ? JSON.stringify(items, null, 2) : "No resumes yet.");
      }),
  );

  server.registerTool(
    "compile_latex",
    {
      title: "Compile LaTeX",
      description: "Compiles a LaTeX document to PDF, saves it and returns its download URL.",
      inputSchema: { latex: z.string().min(1) },
    },
    ({ latex }) =>
      guarded(async () => {
        const { pdf, pages } = await d.compile(latex);
        const saved = await d.save({ username: "custom", pdf, tex: latex });
        return text(
          [
            `Compiled: ${saved.name}`,
            `Download: ${publicBase()}${saved.url}?download=1`,
            hostDir() ? `Saved at: ${hostDir()}/${saved.name}` : "",
            `Pages: ${pages ?? "unknown"}`,
          ]
            .filter(Boolean)
            .join("\n"),
        );
      }),
  );

  return server;
}
