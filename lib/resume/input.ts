import { z } from "zod";
import { readBodyLimited } from "@/lib/http/body";

export const MAX_JD_FILE_BYTES = 200 * 1024;
export const MAX_TAILOR_BODY_BYTES = 300 * 1024;

export const TailorInput = z.strictObject({
  username: z.string().trim().min(1).max(100),
  jd: z.string().trim().min(1, "jd is empty").max(200_000),
  paper: z.enum(["a4", "letter"]).optional(),
});
export type TailorInput = z.infer<typeof TailorInput>;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

/** Reads a .txt/.md upload as UTF-8, enforcing the size and extension limits. */
export async function readJdFile(file: File): Promise<string> {
  if (!/\.(txt|md)$/i.test(file.name)) throw new InputError("The JD file must be a .txt or .md file");
  if (file.size > MAX_JD_FILE_BYTES) throw new InputError("The JD file is larger than 200 KB");
  return new TextDecoder("utf-8").decode(await file.arrayBuffer());
}

/**
 * Parses a JSON or multipart request body into a validated TailorInput.
 * The body is stream-read with a byte limit first (throws BodyTooLargeError).
 */
export async function parseTailorRequest(req: Request): Promise<TailorInput> {
  const type = req.headers.get("content-type") ?? "";
  const bytes = await readBodyLimited(req, MAX_TAILOR_BODY_BYTES);
  let raw: Record<string, unknown>;
  if (type.includes("multipart/form-data")) {
    const form = await new Response(bytes as BodyInit, { headers: { "content-type": type } })
      .formData()
      .catch(() => null);
    if (!form) throw new InputError("Invalid multipart body");
    const file = form.get("jd");
    const jdFile = form.get("file");
    let jd = "";
    if (file instanceof File) jd = await readJdFile(file);
    else if (jdFile instanceof File) jd = await readJdFile(jdFile);
    else if (typeof file === "string") jd = file;
    raw = { username: form.get("username") ?? undefined, jd };
    const paper = form.get("paper");
    if (typeof paper === "string" && paper) raw.paper = paper;
  } else {
    let body: unknown = null;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new InputError('Body must be JSON {"username", "jd", "paper"?} or multipart/form-data');
    }
    raw = body as Record<string, unknown>;
  }
  const r = TailorInput.safeParse(raw);
  if (!r.success) {
    throw new InputError(
      r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
    );
  }
  return r.data;
}
