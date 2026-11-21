import React from 'react';
import { Link } from 'react-router-dom';
import {
  Heart,
  ArrowLeft,
  Shield,
  FileText,
  Calendar,
  Mail,
  MessageCircle,
  ChevronRight
} from 'lucide-react';
import { LegalDocument } from '../content/legal';
import { SUPPORT_EMAIL, getWhatsAppSupportUrl, TELEGRAM_COMMUNITY_URL } from '../config';

interface LegalPageProps {
  doc: LegalDocument;
}

export const LegalPage: React.FC<LegalPageProps> = ({ doc }) => {
  return (
    <div className="min-h-screen bg-[#FAF7F5] flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-[#FAF7F5]/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200 transition-transform group-hover:scale-105">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-serif text-xl font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-0.5">.com.ng</span>
            </span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-950 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-10 sm:py-14 flex-1 space-y-8">
        {/* Document Header Card */}
        <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-rose-900 text-xs font-mono font-semibold uppercase tracking-wider">
            <Shield className="w-4 h-4" />
            <span>Transparency & Trust</span>
          </div>

          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-stone-950">
            {doc.title}
          </h1>

          <div className="flex items-center gap-2 text-xs text-stone-500 font-mono">
            <Calendar className="w-3.5 h-3.5 text-stone-400" />
            <span>Last updated: {doc.lastUpdated}</span>
          </div>

          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed pt-2 border-t border-stone-100">
            {doc.summary}
          </p>
        </div>

        {/* Table of Contents Box */}
        <nav
          aria-label="Table of contents"
          className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-700">
            <FileText className="w-4 h-4 text-rose-900" />
            <span>Table of Contents</span>
          </div>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
            {doc.sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="flex items-center gap-1.5 text-stone-700 hover:text-rose-900 transition-colors py-1 group"
                >
                  <ChevronRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-rose-900 shrink-0" />
                  <span className="truncate">{section.heading}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {/* Sections Content */}
        <div className="space-y-6">
          {doc.sections.map((section) => (
            <article
              key={section.id}
              id={section.id}
              className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-sm space-y-4 scroll-mt-20"
            >
              <h2 className="font-serif text-xl sm:text-2xl font-bold text-stone-950 border-b border-stone-100 pb-3">
                {section.heading}
              </h2>

              {/* Intro paragraph(s) before bullet points */}
              <div className="space-y-3 text-xs sm:text-sm text-stone-700 leading-relaxed">
                {(section.bulletPoints && section.bulletPoints.length > 0
                  ? section.paragraphs.slice(0, 1)
                  : section.paragraphs
                ).map((para, pIdx) => (
                  <p key={pIdx}>{para}</p>
                ))}
              </div>

              {section.bulletPoints && section.bulletPoints.length > 0 && (
                <ul className="space-y-2 text-xs sm:text-sm text-stone-700 list-disc pl-5 pt-1">
                  {section.bulletPoints.map((point, bIdx) => (
                    <li key={bIdx} className="leading-relaxed">
                      {point}
                    </li>
                  ))}
                </ul>
              )}

              {/* Concluding paragraph(s) after bullet points */}
              {section.bulletPoints &&
                section.bulletPoints.length > 0 &&
                section.paragraphs.length > 1 && (
                  <div className="space-y-3 text-xs sm:text-sm text-stone-700 leading-relaxed pt-2">
                    {section.paragraphs.slice(1).map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                  </div>
                )}
            </article>
          ))}
        </div>

        {/* Good Faith Legal Disclaimer Note */}
        <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-stone-700 text-xs text-center">
          <p className="font-medium text-amber-950">
            This document is provided in good faith for transparency. It is not legal advice.
          </p>
        </div>
      </main>

      {/* Public Footer */}
      <footer className="bg-stone-900 text-stone-400 text-xs py-8 border-t border-stone-800">
        <div className="max-w-4xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <p className="text-stone-300 font-semibold">
              MySoulmates (mysoulmates.com.ng)
            </p>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Operated by G4G Digital Hub · Abuja, Nigeria
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="hover:text-amber-300 transition-colors flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{SUPPORT_EMAIL}</span>
            </a>
            <span>·</span>
            <a
              href={getWhatsAppSupportUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-amber-300 transition-colors flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>WhatsApp Support</span>
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-stone-200 transition-colors"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" className="hover:text-stone-200 transition-colors">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" className="hover:text-stone-200 transition-colors">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LegalPage;
