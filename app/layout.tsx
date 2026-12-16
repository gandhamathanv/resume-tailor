import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Resume Tailor — AI LaTeX resume generator",
  description: "Generate a tailored, ATS-friendly one-page LaTeX resume PDF from structured profile data and a role brief.",
};

const links = [
  { href: "/tailor", label: "Tailor" },
  { href: "/history", label: "History" },
  { href: "/profile", label: "Profile" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="nav">
          <div className="nav-inner">
            <Link href="/tailor" className="brand">
              Resume Tailor
            </Link>
            <nav className="nav-links">
              {links.map((l) => (
                <Link key={l.href} href={l.href}>
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
