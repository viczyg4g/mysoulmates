import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, ArrowLeft, Shield, Calendar, Mail, MessageCircle, ChevronRight } from 'lucide-react';
import { LegalDocument } from '../content/legal';
import { SUPPORT_EMAIL, getWhatsAppSupportUrl, TELEGRAM_COMMUNITY_URL } from '../config';

interface LegalPageProps {
  doc: LegalDocument;
}

export const LegalPage: React.FC<LegalPageProps> = ({ doc }) => {
  return (
    <div className="app-shell bg-ivory">
      <header className="app-bar">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-gold-soft">
              <Heart className="h-4 w-4 fill-current stroke-none" />
            </span>
            <span className="font-serif text-[1.25rem] font-semibold tracking-[-0.02em] text-ink">
              MySoulmates
            </span>
          </Link>

          <Link to="/" className="btn-quiet">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-10 sm:px-6 sm:py-14">
        {/* Document header */}
        <div className="surface space-y-4 p-6 sm:p-8">
          <p className="eyebrow flex items-center gap-2">
            <Shield className="h-3.5 w-3.5" />
            Transparency &amp; trust
          </p>

          <h1 className="font-serif text-[clamp(1.85rem,5vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.025em] text-ink">
            {doc.title}
          </h1>

          <p className="flex items-center gap-2 text-[0.72rem] text-ink-faint">
            <Calendar className="h-3.5 w-3.5" />
            <span>Last updated: {doc.lastUpdated}</span>
          </p>

          <p className="measure border-t border-hairline pt-4 text-[0.875rem] leading-relaxed text-ink-muted">
            {doc.summary}
          </p>
        </div>

        {/* Contents */}
        <nav aria-label="Table of contents" className="surface-flat space-y-3 p-5 sm:p-6">
          <p className="label-caps text-ink-soft">Contents</p>
          <ol className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
            {doc.sections.map(section => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="group flex items-center gap-1.5 rounded-xs py-1 text-[0.8rem] text-ink-muted transition-colors hover:text-brand"
                >
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-faint group-hover:text-brand" />
                  <span className="truncate">{section.heading}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {/* Sections */}
        <div className="space-y-5">
          {doc.sections.map(section => (
            <article
              key={section.id}
              id={section.id}
              className="surface scroll-mt-24 space-y-4 p-6 sm:p-8"
            >
              <h2 className="border-b border-hairline pb-3 font-serif text-[1.3rem] font-semibold leading-snug tracking-[-0.015em] text-ink">
                {section.heading}
              </h2>

              <div className="space-y-3 text-[0.85rem] leading-relaxed text-ink-soft">
                {(section.bulletPoints && section.bulletPoints.length > 0
                  ? section.paragraphs.slice(0, 1)
                  : section.paragraphs
                ).map((para, pIdx) => (
                  <p key={pIdx}>{para}</p>
                ))}
              </div>

              {section.bulletPoints && section.bulletPoints.length > 0 && (
                <ul className="space-y-2 pl-1 text-[0.85rem] leading-relaxed text-ink-soft">
                  {section.bulletPoints.map((point, bIdx) => (
                    <li key={bIdx} className="flex gap-2.5">
                      <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-brand-line" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              )}

              {section.bulletPoints &&
                section.bulletPoints.length > 0 &&
                section.paragraphs.length > 1 && (
                  <div className="space-y-3 pt-1 text-[0.85rem] leading-relaxed text-ink-soft">
                    {section.paragraphs.slice(1).map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                  </div>
                )}
            </article>
          ))}
        </div>

        <p className="rounded-md border border-gold-line bg-gold-soft p-4 text-center text-[0.78rem] text-ink-soft">
          This document is provided in good faith for transparency. It is not legal advice.
        </p>
      </main>

      <footer className="border-t border-hairline bg-night py-8 text-night-ink/60">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center justify-between gap-4 px-4 text-[0.75rem] sm:flex-row sm:px-6">
          <div className="text-center sm:text-left">
            <p className="font-semibold text-night-ink">MySoulmates (mysoulmates.com.ng)</p>
            <p className="mt-0.5 text-[0.7rem] text-night-ink/45">
              Operated by G4G Digital Hub · Abuja, Nigeria
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex items-center gap-1.5 transition-colors hover:text-night-ink"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>{SUPPORT_EMAIL}</span>
            </a>
            <span>·</span>
            <a
              href={getWhatsAppSupportUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 transition-colors hover:text-night-ink"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>WhatsApp support</span>
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-night-ink"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" className="transition-colors hover:text-night-ink">
              Privacy
            </Link>
            <span>·</span>
            <Link to="/terms" className="transition-colors hover:text-night-ink">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LegalPage;
