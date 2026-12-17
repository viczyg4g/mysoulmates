import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, CheckCircle2, ArrowLeft, MessageCircle, Mail, Send } from 'lucide-react';
import { SUPPORT_EMAIL, getWhatsAppSupportUrl, TELEGRAM_COMMUNITY_URL } from '../../config';

export const ThankYouPlaceholderPage: React.FC = () => {
  return (
    <div className="min-h-svh bg-ivory flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-4xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-display text-xl font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-1">.com.ng</span>
            </span>
          </Link>
        </div>
      </header>

      <main className="max-w-lg mx-auto w-full px-5 py-12 sm:px-6 flex-1 flex flex-col justify-center">
        <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6 text-center">
          <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-700 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-950">
              Thank You for Joining
            </h1>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Your registration has been received by our matchmaking desk. We treat all member details with strict confidentiality.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 text-left space-y-2">
            <p className="font-semibold text-stone-900">What to expect next:</p>
            <p className="leading-relaxed">
              Our matchmaking desk will review your profile. When we have a suitable introduction for you, we will contact you on WhatsApp.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <a
              href={getWhatsAppSupportUrl('Hello MySoulmates Team, I have completed my registration.')}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 text-emerald-300" />
              <span>Chat with the matchmaking desk on WhatsApp</span>
            </a>

            {/* Telegram Community Secondary Button */}
            <div className="space-y-2 pt-1">
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-800 font-semibold text-xs transition-colors cursor-pointer shadow-sm"
              >
                <Send className="w-4 h-4 text-[#229ED9]" />
                <span>Join our community on Telegram</span>
              </a>
              <p className="text-[0.75rem] text-stone-500 leading-relaxed text-center px-1">
                Optional. Please never share your phone number, photos or personal details in the group.
              </p>
            </div>

            <Link
              to="/"
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Homepage</span>
            </Link>
          </div>
        </div>
      </main>

      {/* Public Footer */}
      <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
        <div className="max-w-4xl mx-auto px-5 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
          <div className="flex items-center gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-600">
              {SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-stone-600"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" className="hover:text-stone-600">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" className="hover:text-stone-600">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default ThankYouPlaceholderPage;
