import type { Profile } from "@/lib/types/profile";
import { escapeLatex as esc, escapeUrl } from "./escape";

export type RenderOptions = {
  paper?: "a4" | "letter";
  fontSize?: 10 | 11;
};

const nonEmpty = (xs: string[]): string[] => xs.filter((x) => esc(x) !== "");

function withScheme(raw: string, kind: "web" | "mail"): string {
  const v = raw.trim();
  if (!v) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
  return kind === "mail" ? `mailto:${v}` : `https://${v}`;
}

/** Visible text for a link: strips scheme and trailing slash. */
function displayUrl(raw: string): string {
  return raw.trim().replace(/^(https?:\/\/|mailto:)(www\.)?/i, "").replace(/\/$/, "");
}

/** \href when the URL is allowed, plain escaped text otherwise. */
function link(url: string, text: string): string {
  const t = esc(text);
  if (!t) return "";
  const safe = escapeUrl(url);
  return safe ? `\\href{${safe}}{${t}}` : t;
}

function bullets(items: string[]): string {
  const xs = nonEmpty(items);
  if (!xs.length) return "";
  return [
    "\\begin{itemize}",
    // `\item{}` keeps a leading `[` in the text from being read as \item's optional argument.
    ...xs.map((b) => `  \\item{} ${esc(b)}`),
    "\\end{itemize}",
  ].join("\n");
}

/** Left text + right-aligned dates on one row. Both arguments are already escaped. */
function row(left: string, right: string): string {
  return `\\entry{${left}}{${right}}`;
}

function section(title: string, body: string[]): string {
  const parts = body.filter(Boolean);
  return parts.length ? `\\section*{${title}}\n${parts.join("\n\n")}` : "";
}

export function renderResume(p: Profile, opts: RenderOptions = {}): string {
  const paper = opts.paper === "letter" ? "letterpaper" : "a4paper";
  const size = opts.fontSize === 11 ? 11 : 10;
  const b = p.basics;

  const contact = [
    b.email ? link(withScheme(b.email, "mail"), b.email) : "",
    esc(b.phone),
    esc([b.city, b.country].filter((x) => esc(x)).join(", ")),
    b.linkedin ? link(withScheme(b.linkedin, "web"), displayUrl(b.linkedin)) : "",
    b.website ? link(withScheme(b.website, "web"), displayUrl(b.website)) : "",
  ].filter(Boolean);

  const header = [
    esc(b.name) ? `{\\LARGE\\bfseries ${esc(b.name)}\\par}` : "",
    esc(b.headline) ? `\\vspace{2pt}{\\large ${esc(b.headline)}\\par}` : "",
    contact.length ? `\\vspace{3pt}{\\small ${contact.join(" \\textbar{} ")}\\par}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const summary = section("Summary", esc(b.summary) ? [esc(b.summary)] : []);

  const skillLines = p.skills
    .map((g) => {
      const items = nonEmpty(g.items).map(esc).join(", ");
      if (!items) return "";
      const name = esc(g.group);
      return name ? `\\textbf{${name}:} ${items}` : items;
    })
    .filter(Boolean);
  const skills = section("Skills", skillLines.length ? [skillLines.join(" \\\\\\relax\n")] : []);

  const jobs = (volunteering: boolean) =>
    p.experience
      .filter((e) => e.volunteering === volunteering)
      .map((e) => {
        const title = [
          esc(e.role) ? `\\textbf{${esc(e.role)}}` : "",
          [esc(e.company), esc(e.location)].filter(Boolean).join(", "),
        ]
          .filter(Boolean)
          .join(" \\textemdash{} ");
        if (!title) return "";
        return [
          row(title, esc(e.dates)),
          esc(e.descriptor) ? `\\textit{${esc(e.descriptor)}}` : "",
          bullets(e.bullets),
        ]
          .filter(Boolean)
          .join("\n");
      })
      .filter(Boolean);

  const projects = section(
    "Projects",
    p.projects
      .map((pr) => {
        if (!esc(pr.name)) return "";
        const name = pr.link ? link(withScheme(pr.link, "web"), pr.name) : esc(pr.name);
        const tech = nonEmpty(pr.skills).map(esc).join(", ");
        return [
          row(`\\textbf{${name}}`, esc(pr.dates)),
          bullets(pr.bullets),
          tech ? `\\textit{Tech:} ${tech}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .filter(Boolean),
  );

  const education = section(
    "Education",
    p.education
      .map((ed) => {
        const left = [esc(ed.degree) ? `\\textbf{${esc(ed.degree)}}` : "", esc(ed.school)]
          .filter(Boolean)
          .join(", ");
        if (!left) return "";
        return [row(left, esc(ed.dates)), esc(ed.notes)].filter(Boolean).join("\n");
      })
      .filter(Boolean),
  );

  const certifications = section(
    "Certifications",
    p.certifications
      .map((c) => {
        const left = [esc(c.name) ? `\\textbf{${esc(c.name)}}` : "", esc(c.issuer)]
          .filter(Boolean)
          .join(", ");
        return left ? row(left, esc(c.date)) : "";
      })
      .filter(Boolean),
  );

  const body = [
    section("Experience", jobs(false)),
    section("Volunteering", jobs(true)),
  ];

  return `\\documentclass[${size}pt,${paper}]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[scaled=.95]{helvet}
\\renewcommand{\\familydefault}{\\sfdefault}
\\usepackage[margin=0.6in]{geometry}
\\usepackage{enumitem}
\\usepackage{titlesec}
\\usepackage{tabularx}
\\usepackage[hidelinks]{hyperref}
\\input{glyphtounicode}
\\pdfgentounicode=1
\\pagestyle{empty}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{2pt}
\\setlength{\\emergencystretch}{3em}
\\raggedbottom
\\titleformat{\\section}{\\large\\bfseries}{}{0pt}{}[\\vspace{-1pt}\\titlerule]
\\titlespacing*{\\section}{0pt}{8pt}{4pt}
\\setlist[itemize]{leftmargin=1.3em,itemsep=1pt,topsep=2pt,parsep=0pt,partopsep=0pt}
\\newcommand{\\entry}[2]{\\noindent\\begin{tabularx}{\\linewidth}{@{}X@{\\hspace{1em}}r@{}}#1 & #2\\end{tabularx}\\par}

\\begin{document}
\\begin{center}
${header}
\\end{center}

${[summary, skills, ...body, projects, education, certifications].filter(Boolean).join("\n\n")}

\\end{document}
`;
}
