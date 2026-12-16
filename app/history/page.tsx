import { revalidatePath } from "next/cache";
import Link from "next/link";
import { deleteResume, listResumes } from "@/lib/storage/files";
import styles from "./history.module.css";

export const dynamic = "force-dynamic";

async function removeResume(formData: FormData) {
  "use server";
  const name = formData.get("name");
  if (typeof name === "string") await deleteResume(name);
  revalidatePath("/history");
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export default async function HistoryPage() {
  const files = await listResumes();

  return (
    <>
      <h1>History</h1>
      {files.length === 0 ? (
        <div className={`card ${styles.empty}`}>
          <p className="muted">No resumes yet.</p>
          <Link href="/tailor" className="btn btn-primary">
            Tailor your first resume
          </Link>
        </div>
      ) : (
        <div className={`card ${styles.wrap}`}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Target role</th>
                <th>Model</th>
                <th>Size</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {files.map((f) => {
                const base = f.name.replace(/\.pdf$/, "");
                const job = [f.meta?.jobTitle, f.meta?.company].filter(Boolean).join(" @ ");
                return (
                  <tr key={f.name}>
                    <td className={styles.nowrap}>{formatDate(f.createdAt)}</td>
                    <td>{job || <span className="muted">{f.meta?.username ?? "-"}</span>}</td>
                    <td>{f.meta?.model ? <span className="badge">{f.meta.model}</span> : "-"}</td>
                    <td className={styles.nowrap}>{formatSize(f.size)}</td>
                    <td>
                      <div className={styles.actions}>
                        <a className="btn" href={`/api/files/${f.name}`} target="_blank" rel="noreferrer">
                          View
                        </a>
                        <a className="btn" href={`/api/files/${f.name}?download=1`}>
                          Download
                        </a>
                        <a className="btn" href={`/api/files/${base}.tex?download=1`}>
                          .tex
                        </a>
                        <form action={removeResume}>
                          <input type="hidden" name="name" value={base} />
                          <button type="submit" className="btn btn-danger">
                            Delete
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
