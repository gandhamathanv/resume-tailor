import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";

const EXEC_TIMEOUT_MS = 5000;

/** Returns the first line of `<cmd> --version`, or null if unavailable. */
export function firstVersionLine(cmd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      ["--version"],
      { timeout: EXEC_TIMEOUT_MS, encoding: "utf8" },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve(stdout.split(/\r?\n/)[0]?.trim() || null);
      },
    );
  });
}

export async function dossierDbStatus(): Promise<"found" | "missing"> {
  const dbPath = process.env.DOSSIER_DB_PATH ?? "/dossier/dossier.db";
  try {
    await access(dbPath);
    return "found";
  } catch {
    return "missing";
  }
}

export async function isOutputWritable(): Promise<boolean> {
  try {
    await access(path.join(process.cwd(), "output"), constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
