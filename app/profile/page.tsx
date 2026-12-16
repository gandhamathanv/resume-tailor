import type { Profile } from "@/lib/types/profile";
import { DossierUnavailableError, isProfileEmpty, loadProfile } from "@/lib/dossier/profile";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

const DOSSIER_URL = "http://localhost:3002";

function Empty({ reason }: { reason: string }) {
  return (
    <main className={styles.page}>
      <h1>Profile</h1>
      <div className={styles.notice}>
        <p>{reason}</p>
        <ol>
          <li>
            Open <a href={DOSSIER_URL}>Dossier at {DOSSIER_URL}</a> and sign in (the sign-in password is in
            <code> dossier-password.txt</code>).
          </li>
          <li>Fill in your basics, skills, experience, projects, education and certifications.</li>
          <li>Reload this page: the profile is read straight from Dossier&apos;s database.</li>
        </ol>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Bullets({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul>
      {items.map((b, i) => (
        <li key={i}>{b}</li>
      ))}
    </ul>
  );
}

function Tags({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className={styles.tags}>
      {items.map((s) => (
        <span key={s}>{s}</span>
      ))}
    </div>
  );
}

export default function ProfilePage() {
  let profile: Profile;
  try {
    profile = loadProfile();
  } catch (err) {
    if (err instanceof DossierUnavailableError) {
      return <Empty reason="Dossier's database isn't available yet." />;
    }
    throw err;
  }
  if (isProfileEmpty(profile)) return <Empty reason="Your profile in Dossier is still empty." />;

  const { basics: b } = profile;
  const contact = [b.email, b.phone, [b.city, b.country].filter(Boolean).join(", "), b.website, b.linkedin].filter(
    Boolean,
  );
  const paid = profile.experience.filter((e) => !e.volunteering);
  const volunteering = profile.experience.filter((e) => e.volunteering);

  const experienceList = (list: typeof profile.experience) =>
    list.map((e) => (
      <article key={e.id} className={styles.entry}>
        <div className={styles.row}>
          <h3>
            {[e.role, e.company].filter(Boolean).join(" · ")}
          </h3>
          <span>{e.dates}</span>
        </div>
        {(e.location || e.descriptor) && (
          <p className={styles.muted}>{[e.location, e.descriptor].filter(Boolean).join(" — ")}</p>
        )}
        <Bullets items={e.bullets} />
        <Tags items={e.skills} />
      </article>
    ));

  return (
    <main className={styles.page}>
      <header>
        <h1>{b.name || "Unnamed"}</h1>
        {b.headline && <p className={styles.headline}>{b.headline}</p>}
        {contact.length > 0 && <p className={styles.muted}>{contact.join("  |  ")}</p>}
        {b.summary && <p>{b.summary}</p>}
      </header>

      {profile.skills.length > 0 && (
        <Section title="Skills">
          {profile.skills.map((g) => (
            <div key={g.group} className={styles.skillGroup}>
              {g.group && <strong>{g.group}</strong>}
              <Tags items={g.items} />
            </div>
          ))}
        </Section>
      )}

      {paid.length > 0 && <Section title="Experience">{experienceList(paid)}</Section>}
      {volunteering.length > 0 && <Section title="Volunteering">{experienceList(volunteering)}</Section>}

      {profile.projects.length > 0 && (
        <Section title="Projects">
          {profile.projects.map((p) => (
            <article key={p.id} className={styles.entry}>
              <div className={styles.row}>
                <h3>{p.name}</h3>
                <span>{p.dates}</span>
              </div>
              {p.link && <p className={styles.muted}>{p.link}</p>}
              <Bullets items={p.bullets} />
              <Tags items={p.skills} />
            </article>
          ))}
        </Section>
      )}

      {profile.education.length > 0 && (
        <Section title="Education">
          {profile.education.map((e) => (
            <article key={e.id} className={styles.entry}>
              <div className={styles.row}>
                <h3>{[e.degree, e.school].filter(Boolean).join(" · ")}</h3>
                <span>{e.dates}</span>
              </div>
              {e.notes && <p className={styles.muted}>{e.notes}</p>}
            </article>
          ))}
        </Section>
      )}

      {profile.certifications.length > 0 && (
        <Section title="Certifications">
          {profile.certifications.map((c) => (
            <div key={c.id} className={styles.row}>
              <span>{[c.name, c.issuer].filter(Boolean).join(" · ")}</span>
              <span>{c.date}</span>
            </div>
          ))}
        </Section>
      )}
    </main>
  );
}
