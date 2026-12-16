// Shared contract between the Dossier loader (lib/dossier), the Gemini tailor
// (lib/ai/tailor) and the LaTeX template (lib/latex/template).
// A tailored resume has the same shape as the full profile: the tailor returns
// a selected, reordered and reworded subset of it.

export type Basics = {
  name: string;
  headline: string;
  email: string;
  phone: string;
  website: string;
  linkedin: string;
  city: string;
  country: string;
  summary: string;
};

export type SkillGroup = {
  /** The heading it's printed under, e.g. "Languages"; "" for ungrouped. */
  group: string;
  items: string[];
};

export type ExperienceEntry = {
  id: string;
  role: string;
  company: string;
  location: string;
  /** One line about the company or role, may be "". */
  descriptor: string;
  /** Preformatted, e.g. "Jan 2022 – Present" or "2019 – 2021"; may be "". */
  dates: string;
  volunteering: boolean;
  bullets: string[];
  skills: string[];
};

export type ProjectEntry = {
  id: string;
  name: string;
  link: string;
  dates: string;
  bullets: string[];
  skills: string[];
};

export type EducationEntry = {
  id: string;
  degree: string;
  school: string;
  dates: string;
  notes: string;
};

export type CertificationEntry = {
  id: string;
  name: string;
  issuer: string;
  /** Preformatted, e.g. "Mar 2024"; may be "". */
  date: string;
};

export type Profile = {
  basics: Basics;
  skills: SkillGroup[];
  experience: ExperienceEntry[];
  projects: ProjectEntry[];
  education: EducationEntry[];
  certifications: CertificationEntry[];
};
