import React from 'react';
import { Heart, MessageCircle, ShieldCheck, Lock, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getWhatsAppSupportUrl, SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../config';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-stone-900 text-stone-300 pt-16 pb-12 border-t border-stone-800">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-12">
          {/* Col 1: Brand & Ethos */}
          <div className="md:col-span-2 space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-rose-950 border border-rose-800/50 flex items-center justify-center text-amber-300">
                <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
              </div>
              <span className="font-display text-2xl font-bold tracking-tight text-stone-100">
                MySoulmates<span className="text-amber-400 text-sm font-sans font-medium ml-1">.com.ng</span>
              </span>
            </div>
            <p className="text-sm text-stone-400 max-w-md leading-relaxed">
              Intentional matchmaking for marriage-ready singles across Nigeria and the diaspora. Private, confidential, and facilitated by human matchmakers. Operated by G4G Digital Hub, Abuja.
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-stone-400 pt-2">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Commitment-Filtered Members
              </span>
              <span className="inline-flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                Zero Public Profiles
              </span>
            </div>
          </div>

          {/* Col 2: Navigation */}
          <div>
            <h4 className="text-xs font-semibold text-stone-100 uppercase tracking-wider mb-4">
              Explore
            </h4>
            <ul className="space-y-3 text-sm">
              <li>
                <a href="#how-it-works" className="hover:text-amber-300 transition-colors">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#why-pay-first" className="hover:text-amber-300 transition-colors">
                  Why Pay First Policy
                </a>
              </li>
              <li>
                <a href="#standards" className="hover:text-amber-300 transition-colors">
                  Applicant Standards
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-amber-300 transition-colors">
                  Frequently Asked Questions
                </a>
              </li>
              <li>
                <Link to="/login" className="hover:text-amber-300 transition-colors">
                  Member login
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 3: Assistance & Legal */}
          <div>
            <h4 className="text-xs font-semibold text-stone-100 uppercase tracking-wider mb-4">
              Concierge Support
            </h4>
            <p className="text-xs text-stone-400 mb-3">
              Have questions prior to joining? Speak with our matchmaking coordinator directly on WhatsApp or email.
            </p>
            <div className="space-y-2">
              <a
                href={getWhatsAppSupportUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-2 px-4 py-2 rounded-lg bg-stone-800 text-stone-200 hover:bg-stone-700 hover:text-white text-xs font-medium border border-stone-700 transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                WhatsApp Helpdesk
              </a>
              <div>
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="inline-flex max-w-full min-w-0 items-center gap-2 text-xs text-stone-400 hover:text-amber-300 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                  <span className="min-w-0 truncate">{SUPPORT_EMAIL}</span>
                </a>
              </div>
            </div>

            <div className="pt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-stone-300 transition-colors cursor-pointer"
              >
                Telegram
              </a>
              <span>·</span>
              <Link
                to="/privacy"
                className="hover:text-stone-300 transition-colors cursor-pointer"
              >
                Privacy Policy
              </Link>
              <span>·</span>
              <Link
                to="/terms"
                className="hover:text-stone-300 transition-colors cursor-pointer"
              >
                Terms of Service
              </Link>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-stone-800/80 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500">
          <p>
            © {new Date().getFullYear()} MySoulmates (mysoulmates.com.ng). Operated by G4G Digital Hub, Abuja. All rights reserved.
          </p>
          <div className="flex items-center gap-4 text-stone-500">
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-stone-400 transition-colors cursor-pointer"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" className="hover:text-stone-400 transition-colors">
              Privacy
            </Link>
            <span>·</span>
            <Link to="/terms" className="hover:text-stone-400 transition-colors">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
