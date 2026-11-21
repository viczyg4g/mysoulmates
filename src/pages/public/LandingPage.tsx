import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Heart,
  Shield,
  Users,
  CheckCircle2,
  Lock,
  ChevronDown,
  ArrowRight,
  Clock,
  MessageCircle
} from 'lucide-react';
import { Header } from '../../components/Header';
import { Footer } from '../../components/Footer';
import { storageService } from '../../services/storage';
import { SeekingGender, FaqItem, Testimonial } from '../../types';

// Bundled image imports for production builds
import heroCoupleImg from '../../assets/images/hero_nigerian_couple_1793276245924.jpg';
import traditionalCoupleImg from '../../assets/images/traditional_elegance_moment_1793276246575.jpg';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [openFaq, setOpenFaq] = useState<string | null>('faq-1');

  const handleSelectSeeking = (gender: SeekingGender) => {
    storageService.startFreshQuiz(gender);
    navigate('/quiz');
  };

  const toggleFaq = (id: string) => {
    setOpenFaq(prev => (prev === id ? null : id));
  };

  // Structured placeholder list for member stories (ready to receive real stories with couples' permission)
  const SHOW_TESTIMONIALS = false;
  const testimonials: Testimonial[] = [
    {
      id: 'story-slot-1',
      coupleNames: 'Member Story Slot #1',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote: "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true
    },
    {
      id: 'story-slot-2',
      coupleNames: 'Member Story Slot #2',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote: "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true
    },
    {
      id: 'story-slot-3',
      coupleNames: 'Member Story Slot #3',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote: "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true
    }
  ];

  const faqItems: FaqItem[] = [
    {
      id: 'faq-1',
      question: 'Why do I have to pay before filling my full profile form?',
      answer:
        'Standard dating apps are crowded with thousands of inactive profiles, people casually browsing, and individuals who register out of boredom. By requiring membership first, we help filter for people willing to invest in their search for a spouse. Furthermore, it safeguards your privacy—your profile is never exposed to casual browsers or open search.'
    },
    {
      id: 'faq-2',
      question: 'Will my pictures or personal details be posted publicly?',
      answer:
        'No. Never. MySoulmates is not an open directory or a social network. There are zero public search galleries. Your photographs, age, state of origin, and partner preferences remain strictly confidential with our human matchmaking desk and are only shared reciprocally when a mutual match is proposed.'
    },
    {
      id: 'faq-3',
      question: 'Do you match people across all Nigerian states and in the Diaspora?',
      answer:
        'We match across Nigeria and the diaspora. Whether you reside in Lagos, Abuja, other Nigerian states, or abroad (such as the UK, US, Canada), we connect singles seeking partners of Nigerian heritage.'
    },
    {
      id: 'faq-4',
      question: 'How do you handle genotype (AA, AS, SS) and religious compatibility?',
      answer:
        'Genotype and faith alignment are non-negotiable fundamentals in our matching process. In your private profile form, you specify your genotype and religious values (Christian denomination, Muslim practices, etc.), and we never propose introductions that violate your medical or spiritual criteria.'
    },
    {
      id: 'faq-5',
      question: 'What happens immediately after I complete my payment?',
      answer:
        'Your payment is confirmed securely through Bachs. Once confirmed, your private Profile & Partner Preference Form opens. In case you close the tab, the secure access link is also delivered directly to your WhatsApp and email so you can complete your details anytime.'
    }
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F5] text-stone-900 selection:bg-rose-900 selection:text-white">
      <Header />

      <main className="flex-1">
        {/* ========================================================================= */}
        {/* HERO SECTION */}
        {/* ========================================================================= */}
        <section className="relative pt-8 pb-16 sm:pt-14 sm:pb-24 border-b border-stone-200/80 overflow-hidden">
          {/* Subtle warm ambient background glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[450px] bg-gradient-to-b from-rose-100/40 via-amber-50/30 to-transparent blur-3xl -z-10 pointer-events-none" />

          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              {/* Left Column: Core Value Proposition & Marquee Choices */}
              <div className="lg:col-span-7 space-y-6 text-left">
                <h1 className="font-serif text-3xl sm:text-5xl lg:text-[3.25rem] font-bold text-stone-950 leading-[1.15] tracking-tight">
                  Connect with someone who is ready for{' '}
                  <span className="text-rose-900 underline decoration-amber-400 decoration-wavy decoration-1 underline-offset-8">
                    marriage
                  </span>
                  , not endless chatting.
                </h1>

                <p className="text-base sm:text-lg text-stone-700 leading-relaxed max-w-xl">
                  Free apps bring non-serious games, ghosting, and time-wasters. MySoulmates connects marriage-ready Nigerian singles who want a spouse within the next 6 to 18 months and show commitment through paid membership.
                </p>

                {/* Core Funnel Entry Point: Two Distinct Gender Buttons */}
                <div id="get-started" className="pt-2 space-y-3">
                  <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Select your goal to begin readiness qualification:
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Choice 1: Connect with Husband */}
                    <button
                      type="button"
                      onClick={() => handleSelectSeeking('husband')}
                      className="group relative flex flex-col items-start p-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white shadow-md hover:shadow-lg transition-all duration-150 border border-rose-800 text-left cursor-pointer active:scale-[0.99]"
                    >
                      <div className="w-full flex items-center justify-between mb-1.5">
                        <span className="font-semibold text-base sm:text-lg text-amber-200">
                          Connect me with my husband
                        </span>
                        <ArrowRight className="w-5 h-5 text-amber-300 transition-transform group-hover:translate-x-1" />
                      </div>
                      <span className="text-xs text-rose-100/90 leading-snug">
                        For women ready to meet serious, stable, and purpose-driven men.
                      </span>
                    </button>

                    {/* Choice 2: Connect with Wife */}
                    <button
                      type="button"
                      onClick={() => handleSelectSeeking('wife')}
                      className="group relative flex flex-col items-start p-4 rounded-xl bg-stone-900 hover:bg-stone-950 text-white shadow-md hover:shadow-lg transition-all duration-150 border border-stone-800 text-left cursor-pointer active:scale-[0.99]"
                    >
                      <div className="w-full flex items-center justify-between mb-1.5">
                        <span className="font-semibold text-base sm:text-lg text-amber-200">
                          Connect me with my wife
                        </span>
                        <ArrowRight className="w-5 h-5 text-amber-300 transition-transform group-hover:translate-x-1" />
                      </div>
                      <span className="text-xs text-stone-300 leading-snug">
                        For men ready to meet intentional, family-oriented women.
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-500 pt-1">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      100% Confidential
                    </span>
                    <span className="text-stone-300">·</span>
                    <span className="flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      Zero Public Directory
                    </span>
                    <span className="text-stone-300">·</span>
                    <span>2-Minute Qualification Quiz</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Hero Visual with Fallback */}
              <div className="lg:col-span-5 relative">
                <div className="relative rounded-2xl overflow-hidden border border-stone-200 shadow-xl bg-stone-100 aspect-[4/3]">
                  <img
                    src={heroCoupleImg}
                    alt="Nigerian couple in contemporary and traditional attire"
                    width={800}
                    height={600}
                    className="w-full h-full object-cover object-center transition-transform duration-700 hover:scale-102"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-stone-950/70 via-stone-950/10 to-transparent pointer-events-none" />

                  <div className="absolute bottom-4 left-4 right-4 text-white">
                    <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-0.5">
                      Real Commitment
                    </div>
                    <p className="text-sm font-medium leading-snug text-stone-100">
                      Introductions built on mutual values, genotype, and timeline.
                    </p>
                  </div>
                </div>

                {/* Floating micro-trust highlight */}
                <div className="mt-3 sm:absolute sm:-bottom-5 sm:-left-5 bg-white rounded-xl p-3 border border-stone-200/90 shadow-md flex items-center gap-3 max-w-xs">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-bold text-stone-900">Serious Intent Focus</p>
                    <p className="text-[11px] text-stone-500">Paid membership shows commitment and filters out non-serious applicants.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* WHY WE CHARGE UPFRONT (HONEST PERSUASION SECTION) */}
        {/* ========================================================================= */}
        <section id="why-pay-first" className="py-16 sm:py-20 bg-white border-b border-stone-200">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Our Foundational Philosophy
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold text-stone-950 mt-2 mb-4">
                Why you pay before you fill your profile
              </h2>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                Most platforms let everyone register for free, creating thousands of dormant profiles, scammers, and people who are &quot;just looking.&quot; We chose a different model.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Pillar 1 */}
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-lg bg-rose-100 text-rose-900 flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">
                  1. Filters Out Time-Wasters
                </h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Anyone can spend 5 minutes filling out a free form with fake details. By requiring a paid commitment first, every introduction is with someone who has invested financially in their search.
                </p>
              </div>

              {/* Pillar 2 */}
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-900 flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">
                  2. Protects Your Privacy
                </h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Your picture, phone number, and personal life story should never be searchable on an open internet catalog. Because access is gated, your details are only seen by potential matches introduced through our matchmaking desk.
                </p>
              </div>

              {/* Pillar 3 */}
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-900 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">
                  3. Dedicated Human Matchmakers
                </h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  We don&apos;t use algorithms that leave you swiping for months. Our human matchmaking desk reviews your genotype, location, background, and goals to arrange real, meaningful introductions.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* HOW IT WORKS (FOUR STREAMLINED STEPS) */}
        {/* ========================================================================= */}
        <section id="how-it-works" className="py-16 sm:py-20 bg-[#FAF7F5] border-b border-stone-200">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                The Process
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold text-stone-950 mt-2 mb-4">
                How MySoulmates works
              </h2>
              <p className="text-sm sm:text-base text-stone-600">
                A structured, discreet 4-step path from readiness check to your first curated introduction.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {/* Step 1 */}
              <div className="relative p-5 rounded-xl bg-white border border-stone-200 shadow-sm space-y-3">
                <span className="text-xs font-mono font-bold text-amber-700 uppercase">Step 01</span>
                <h4 className="text-base font-bold text-stone-950">Readiness Quiz</h4>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Answer 5–7 quick questions clarifying your marriage timeline, age range, location, and past relationship lessons.
                </p>
              </div>

              {/* Step 2 */}
              <div className="relative p-5 rounded-xl bg-white border border-stone-200 shadow-sm space-y-3">
                <span className="text-xs font-mono font-bold text-rose-800 uppercase">Step 02</span>
                <h4 className="text-base font-bold text-stone-950">Choose Your Plan</h4>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Select a matchmaking tier in Naira (₦) and complete secure checkout via Bachs. Paid membership shows commitment.
                </p>
              </div>

              {/* Step 3 */}
              <div className="relative p-5 rounded-xl bg-white border border-stone-200 shadow-sm space-y-3">
                <span className="text-xs font-mono font-bold text-amber-700 uppercase">Step 03</span>
                <h4 className="text-base font-bold text-stone-950">Private Profile Form</h4>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Unlocked right after payment. Provide your state of origin, occupation, genotype, religion, clear photo, and partner criteria.
                </p>
              </div>

              {/* Step 4 */}
              <div className="relative p-5 rounded-xl bg-white border border-stone-200 shadow-sm space-y-3">
                <span className="text-xs font-mono font-bold text-emerald-700 uppercase">Step 04</span>
                <h4 className="text-base font-bold text-stone-950">Curated Matches</h4>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Our matchmaking team reviews compatible preferences and arranges mutual introductions directly on WhatsApp.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* STANDARDS & ELIGIBILITY */}
        {/* ========================================================================= */}
        <section id="standards" className="py-16 sm:py-20 bg-white border-b border-stone-200">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-5">
                <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                  Quality Standards
                </span>
                <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                  Who we accept into MySoulmates
                </h2>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Because we focus on lasting marriages, we maintain clear standards for all male and female applicants.
                </p>

                <div className="space-y-3 pt-2">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-stone-900">Age 21 and above</h4>
                      <p className="text-xs text-stone-500">Legally and emotionally ready for marriage obligations.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-stone-900">Single, Divorced, or Widowed</h4>
                      <p className="text-xs text-stone-500">We ask every member to confirm they are single, divorced, or widowed. Zero tolerance for married individuals seeking side relationships.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-stone-900">Stable Income or Gainful Occupation</h4>
                      <p className="text-xs text-stone-500">Independent professionals, business owners, and career individuals.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-stone-900">Marriage Timeline of 6–18 Months</h4>
                      <p className="text-xs text-stone-500">Not for indefinite dating; for those ready to build a home.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Second visual proof image */}
              <div className="lg:col-span-6">
                <div className="relative rounded-2xl overflow-hidden border border-stone-200 shadow-lg bg-stone-100 aspect-[4/3]">
                  <img
                    src={traditionalCoupleImg}
                    alt="Celebration of traditional Nigerian marriage union"
                    width={800}
                    height={600}
                    loading="lazy"
                    className="w-full h-full object-cover object-center"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-stone-950/70 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute bottom-4 left-4 right-4 text-white">
                    <p className="text-xs font-semibold text-amber-300">Intention Matters</p>
                    <p className="text-sm font-medium text-stone-100">
                      When both individuals join with genuine marital intent, real love takes root quickly.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* HONEST TESTIMONIAL SLOTS (CLEARLY MARKED PLACEHOLDERS ONLY) */}
        {/* ========================================================================= */}
        {SHOW_TESTIMONIALS && (
          <section className="py-16 sm:py-20 bg-[#FAF7F5] border-b border-stone-200">
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <div className="text-center max-w-2xl mx-auto mb-12">
                <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                  Member Experiences
                </span>
                <h2 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold text-stone-950 mt-2 mb-3">
                  Stories from intentional couples
                </h2>
                <p className="text-xs text-stone-500">
                  Real member stories coming soon. We only publish stories with the couple&apos;s written permission.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {testimonials.map((item) => (
                  <div
                    key={item.id}
                    className="p-6 rounded-xl bg-white border border-stone-200/90 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <span className="inline-block text-[11px] font-mono font-medium text-stone-400 bg-stone-100 px-2 py-0.5 rounded">
                        {item.coupleNames}
                      </span>
                      <p className="text-sm text-stone-600 italic leading-relaxed">
                        &ldquo;{item.quote}&rdquo;
                      </p>
                    </div>
                    <div className="pt-3 border-t border-stone-100 text-xs text-stone-400">
                      <span>{item.location}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ========================================================================= */}
        {/* FREQUENTLY ASKED QUESTIONS */}
        {/* ========================================================================= */}
        <section id="faq" className="py-16 sm:py-20 bg-white border-b border-stone-200">
          <div className="max-w-3xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-12">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Got Questions?
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 mt-2 mb-3">
                Frequently asked questions
              </h2>
              <p className="text-sm text-stone-600">
                Transparent answers regarding our process, privacy, and payment verification.
              </p>
            </div>

            <div className="space-y-3">
              {faqItems.map((item) => {
                const isOpen = openFaq === item.id;
                return (
                  <div
                    key={item.id}
                    className="border border-stone-200 rounded-xl overflow-hidden bg-stone-50/50 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFaq(item.id)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-stone-900 hover:text-rose-950 transition-colors cursor-pointer"
                    >
                      <span className="text-sm sm:text-base leading-snug">{item.question}</span>
                      <ChevronDown
                        className={`w-5 h-5 text-stone-500 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-rose-900' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 pt-1 text-sm text-stone-600 leading-relaxed border-t border-stone-200/60 bg-white">
                        {item.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* BOTTOM ACTION ANCHOR (REPEATING GENDER CHOICES FOR MOBILE USERS) */}
        {/* ========================================================================= */}
        <section className="py-16 sm:py-20 bg-gradient-to-b from-[#FAF7F5] to-rose-50/60 border-t border-stone-200">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6">
            <h2 className="font-serif text-2xl sm:text-4xl font-bold text-stone-950 tracking-tight">
              Ready to meet your intentional life partner?
            </h2>
            <p className="text-sm sm:text-base text-stone-600 max-w-xl mx-auto">
              Take the 2-minute readiness quiz today. Choose your intention below to begin.
            </p>

            <div className="max-w-md mx-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
              <button
                type="button"
                onClick={() => handleSelectSeeking('husband')}
                className="w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-sm shadow-md transition-all cursor-pointer active:scale-95"
              >
                <span>Find My Husband</span>
                <ArrowRight className="w-4 h-4 text-amber-300" />
              </button>

              <button
                type="button"
                onClick={() => handleSelectSeeking('wife')}
                className="w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-stone-900 hover:bg-stone-950 text-white font-semibold text-sm shadow-md transition-all cursor-pointer active:scale-95"
              >
                <span>Find My Wife</span>
                <ArrowRight className="w-4 h-4 text-amber-300" />
              </button>
            </div>

            <p className="text-xs text-stone-500 pt-2">
              Confidential · Commitment-Filtered Singles · mysoulmates.com.ng
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};
