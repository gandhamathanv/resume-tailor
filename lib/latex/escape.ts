// LaTeX escaping for pdflatex with [utf8]{inputenc} + [T1]{fontenc}.
// Every character is handled in a single pass, so replacements are never
// re-escaped (the backslash replacement contains braces/backslashes).

const SPECIALS: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&": "\\&",
  "#": "\\#",
  "^": "\\textasciicircum{}",
  _: "\\_",
  "%": "\\%",
  "~": "\\textasciitilde{}",
};

// Unicode punctuation mapped to safe ASCII / LaTeX equivalents (applied before escaping).
const PUNCT: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "‚": ",",
  "‛": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "--",
  "—": "---",
  "−": "-",
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "―": "---",
  "…": "...",
  "•": "\\textbullet{}",
  "·": "\\textperiodcentered{}",
  "●": "\\textbullet{}",
  "▪": "\\textbullet{}",
  "→": "->",
  "←": "<-",
  "×": "x",
  "÷": "/",
  "©": "\\textcopyright{}",
  "®": "\\textregistered{}",
  "™": "\\texttrademark{}",
  "°": "\\textdegree{}",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  "　": " ",
};

/** Characters pdflatex (utf8 + T1) renders safely: ASCII printable, Latin-1 letters, Latin Extended-A. */
function isRenderable(cp: number): boolean {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xc0 && cp <= 0x17f) return cp !== 0xd7 && cp !== 0xf7;
  return false;
}

function normalize(s: string): string {
  return s
    .normalize("NFC")
    // whitespace incl. newlines/tabs collapses to single spaces
    .replace(/[\r\n\t\v\f\u2028\u2029]+/g, " ")
    // remaining control chars, zero-width and BOM/bidi marks, soft hyphen
    .replace(/[\u0000-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤﻿]/g, "");
}

export function escapeLatex(input: string): string {
  if (typeof input !== "string" || input === "") return "";
  let out = "";
  for (const ch of normalize(input)) {
    const cp = ch.codePointAt(0)!;
    if (ch in SPECIALS) out += SPECIALS[ch];
    else if (ch in PUNCT) out += PUNCT[ch];
    else if (isRenderable(cp)) out += ch;
    // else: emoji, astral-plane and other unsupported characters are dropped
  }
  return out.replace(/ {2,}/g, " ").trim();
}

/** Makes a URL safe as the first argument of \href. Only http, https and mailto are allowed. */
export function escapeUrl(input: string): string {
  if (typeof input !== "string") return "";
  const u = input.trim();
  if (!/^(https?:\/\/|mailto:)\S+$/i.test(u) || /[\u0000-\u001F\u007F-\u009F]/.test(u)) return "";
  // Percent-encode anything outside the URL-safe set (braces, backslash, ^, $, quotes, non-ASCII...).
  const encoded = Array.from(u)
    .map((ch) => {
      if (/[A-Za-z0-9\-._~:/?#[\]@!&'()*+,;=%]/.test(ch)) return ch;
      return Array.from(new TextEncoder().encode(ch))
        .map((b) => "%" + b.toString(16).toUpperCase().padStart(2, "0"))
        .join("");
    })
    .join("");
  return encoded.replace(/[%#&_~]/g, (c) => "\\" + c);
}
