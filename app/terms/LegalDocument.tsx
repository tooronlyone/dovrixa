import Image from "next/image";
import Link from "next/link";
import { TERMS_EFFECTIVE_DATE } from "@/lib/legal";

type Section = { id: string; title: string; body: React.ReactNode };

/** Plain document layout shared by the Terms of Service and the Privacy Policy. */
export default function LegalDocument({ title, intro, sections }: { title: string; intro: React.ReactNode; sections: Section[] }) {
  return (
    <main className="legal-page">
      <header className="legal-header">
        <Link href="/" aria-label="Dovrixa home">
          <Image src="/brand/dovrixa-logo.svg" alt="Dovrixa" width={116} height={35} unoptimized priority />
        </Link>
        <nav aria-label="Legal documents">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/login">Sign in</Link>
        </nav>
      </header>
      <article className="legal-body">
        <h1>{title}</h1>
        <p className="legal-date">Last updated: {TERMS_EFFECTIVE_DATE}</p>
        {intro}
        <nav className="legal-contents" aria-labelledby="legal-contents-title">
          <h2 id="legal-contents-title">Contents</h2>
          <ol>
            {sections.map((section) => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}
          </ol>
        </nav>
        {sections.map((section, index) => (
          <section key={section.id} id={section.id}>
            <h2>{index + 1}. {section.title}</h2>
            {section.body}
          </section>
        ))}
      </article>
    </main>
  );
}
