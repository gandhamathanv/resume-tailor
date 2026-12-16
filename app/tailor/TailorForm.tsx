"use client";

import { useActionState, useEffect, useState } from "react";
import { tailorAction } from "./actions";
import type { TailorState } from "./actions";
import styles from "./tailor.module.css";

const DOSSIER_URL = "http://localhost:3002";
const MAX_FILE_BYTES = 200 * 1024;

function Chips({ items, tone }: { items: string[]; tone: "good" | "warn" }) {
  if (items.length === 0) return <span className="muted">None</span>;
  return (
    <div className={styles.chips}>
      {items.map((k) => (
        <span key={k} className={tone === "good" ? styles.chipGood : styles.chipWarn}>
          {k}
        </span>
      ))}
    </div>
  );
}

function Result({ r }: { r: Extract<TailorState, { ok: true }> }) {
  const fellBack = r.attempts.filter((a) => a.status !== "ok" && a.status !== "skipped");
  const job = [r.analysis.jobTitle, r.analysis.company].filter(Boolean).join(" @ ");
  return (
    <section className={styles.result}>
      <div className={`card ${styles.meta}`}>
        <div>
          <h2>{job || "Tailored resume"}</h2>
          <div className={styles.badges}>
            <span className="badge">{r.model}</span>
            <span className="badge">
              {r.pages ?? "?"} page{r.pages === 1 ? "" : "s"}
            </span>
            {fellBack.length > 0 && (
              <span className="badge" title={fellBack.map((a) => `${a.model}: ${a.status}`).join("\n")}>
                {fellBack.length} failed attempt{fellBack.length === 1 ? "" : "s"} before success
              </span>
            )}
          </div>
        </div>
        <div className={styles.actions}>
          <a className="btn btn-primary" href={`${r.url}?download=1`}>
            Download PDF
          </a>
          <a className="btn" href={r.url} target="_blank" rel="noreferrer">
            Open
          </a>
          <a className="btn" href={`${r.texUrl}?download=1`}>
            .tex
          </a>
        </div>
      </div>

      <div className={styles.split}>
        <iframe className={styles.preview} src={r.url} title="Resume preview" />
        <div className={`card ${styles.keywords}`}>
          <h2>Matched keywords</h2>
          <Chips items={r.analysis.matchedKeywords} tone="good" />
          <h2 className={styles.gap}>Missing from your profile</h2>
          <Chips items={r.analysis.missingKeywords} tone="warn" />
        </div>
      </div>
    </section>
  );
}

function ErrorBox({ e }: { e: Extract<TailorState, { ok: false }> }) {
  return (
    <div className={styles.error} role="alert">
      <strong>
        {e.code === "empty_profile" ? "Your profile is empty" : "Could not generate the resume"}
      </strong>
      <p>{e.message}</p>
      {(e.code === "empty_profile" || e.code === "dossier_unavailable") && (
        <a className="btn" href={DOSSIER_URL} target="_blank" rel="noreferrer">
          Open Dossier
        </a>
      )}
    </div>
  );
}

export default function TailorForm({ defaultUsername }: { defaultUsername: string }) {
  const [state, formAction, pending] = useActionState(tailorAction, null);
  const [username, setUsername] = useState(defaultUsername);
  const [jd, setJd] = useState("");
  const [paper, setPaper] = useState("a4");
  const [fileError, setFileError] = useState("");
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!pending) return;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => {
      clearInterval(id);
      setElapsed(0);
    };
  }, [pending]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.(txt|md)$/i.test(file.name)) return setFileError("Choose a .txt or .md file");
    if (file.size > MAX_FILE_BYTES) return setFileError("File is larger than 200 KB");
    setFileError("");
    setJd(await file.text());
  }

  return (
    <>
      <h1>Tailor</h1>
      <p className={`muted ${styles.lead}`}>
        Paste a role description. Your structured profile is tailored to it, compiled to a one-page PDF, and saved
        to History.
      </p>

      <form action={formAction} className={`card ${styles.form}`}>
        <div className={styles.row}>
          <div className={styles.grow}>
            <label className="label" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              name="username"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="paper">
              Paper
            </label>
            <select id="paper" name="paper" className="input" value={paper} onChange={(e) => setPaper(e.target.value)}>
              <option value="a4">A4</option>
              <option value="letter">Letter</option>
            </select>
          </div>
        </div>

        <div>
          <div className={styles.labelRow}>
            <label className="label" htmlFor="jd">
              Role description
            </label>
            <label className={`btn ${styles.upload}`}>
              Upload .txt / .md
              <input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={onFile} hidden />
            </label>
          </div>
          <textarea
            id="jd"
            name="jd"
            className={`input ${styles.jd}`}
            value={jd}
            onChange={(e) => setJd(e.target.value)}
            placeholder="Paste the full role description here..."
            required
          />
          <div className={`muted ${styles.hint}`}>
            {fileError ? <span className={styles.errText}>{fileError}</span> : `${jd.length.toLocaleString()} characters`}
          </div>
        </div>

        <div className={styles.submit}>
          <button type="submit" className="btn btn-primary" disabled={pending || !jd.trim() || !username.trim()}>
            {pending ? "Generating..." : "Generate resume"}
          </button>
          {pending && (
            <span className={styles.pending} aria-live="polite">
              <span className={styles.spinner} aria-hidden /> Tailoring and compiling, {elapsed}s (usually 30 to 90 s)
            </span>
          )}
        </div>
      </form>

      {!pending && state && !state.ok && <ErrorBox e={state} />}
      {!pending && state?.ok && <Result r={state} />}
    </>
  );
}
