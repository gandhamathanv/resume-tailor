import {
  dossierDbStatus,
  firstVersionLine,
  isOutputWritable,
} from "@/lib/system";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const [pdflatex, latexmk, dossierDb, outputWritable] = await Promise.all([
    firstVersionLine("pdflatex"),
    firstVersionLine("latexmk"),
    dossierDbStatus(),
    isOutputWritable(),
  ]);
  return Response.json({ ok: true, pdflatex, latexmk, dossierDb, outputWritable });
}
