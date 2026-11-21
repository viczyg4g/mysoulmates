import React from 'react';
import { Heart, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getWhatsAppSupportUrl } from '../config';

export const Header: React.FC = () => {
  return (
    <header className="sticky top-0 z-40 bg-[#FAF7F5]/95 backdrop-blur-md border-b border-stone-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2 text-stone-900 group whitespace-nowrap shrink-0"
        >
          <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200 shadow-sm transition-transform group-hover:scale-105">
            <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
          </div>
          <span className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-rose-950">
            MySoulmates<span className="text-amber-700 text-sm font-sans font-semibold ml-0.5">.com.ng</span>
          </span>
        </Link>

        {/* Zone 2: Navigation Links */}
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-stone-700">
          <a
            href="#how-it-works"
            className="hover:text-rose-900 transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <a
            href="#why-pay-first"
            className="hover:text-rose-900 transition-colors whitespace-nowrap shrink-0"
          >
            Why Pay First
          </a>
          <a
            href="#standards"
            className="hover:text-rose-900 transition-colors whitespace-nowrap shrink-0"
          >
            Our Standards
          </a>
          <a
            href="#faq"
            className="hover:text-rose-900 transition-colors whitespace-nowrap shrink-0"
          >
            FAQ
          </a>
        </nav>

        {/* Zone 3: Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/login"
            className="inline-flex items-center px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:text-rose-900 transition-colors whitespace-nowrap"
          >
            Member login
          </Link>
          <a
            href={getWhatsAppSupportUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 hover:text-rose-900 transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span>Support</span>
          </a>
          <a
            href="#get-started"
            className="inline-flex items-center justify-center px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-rose-900 hover:bg-rose-950 active:bg-rose-900 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            Begin Matchmaking
          </a>
        </div>
      </div>
    </header>
  );
};
