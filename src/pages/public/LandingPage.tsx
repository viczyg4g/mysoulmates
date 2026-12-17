import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield,
  Users,
  CheckCircle2,
  Lock,
  ChevronDown,
  Loader2,
  MessageCircle,
} from 'lucide-react';
import { hasMemberRegistration, useMemberSession } from '../../lib/memberSession';
import { Header } from '../../components/Header';
import { Footer } from '../../components/Footer';
import { Reveal } from '../../components/Reveal';
import { MobileDock } from '../../components/MobileDock';
import { storageService } from '../../services/storage';
import { SeekingGender, FaqItem, Testimonial } from '../../types';

// Bundled image imports for production builds
import { InstallAppPrompt } from '../../components/InstallAppPrompt';
import heroCoupleImg from '../../assets/images/hero_nigerian_couple.webp';
import traditionalCoupleImg from '../../assets/images/traditional_elegance.webp';

/*
 * Constraint brief (Refactoring UI workflow B)
 * Hierarchy  — primary: the two intention choices. Secondary: proof (why pay
 *              first, standards). Tertiary: FAQ, footer. One filled button per
 *              view; the fork cards carry the brand accent instead of two slabs.
 * Tokens     — section rhythm from .section, container from .shell, prose from
 *              .measure, surfaces from .surface / hairline, ink ramp of four
 *              stops only, gold reserved for accents, depth from --shadow-raise.
 * Spacing    — outer > inner: 24px between groups, 8–12px within.
 * Motion     — reveal on entry, 180–620ms, quintic ease, reduced-motion safe.
 */

/* Two vector glyphs so each fork names the person the member is looking for:
 * a man for "Find my husband", a woman for "Find my wife". */
const ManGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <circle cx="12" cy="7.6" r="3.5" fill="currentColor" />
    <path
      d="M3.9 20.6c0-3.9 3.6-6.8 8.1-6.8s8.1 2.9 8.1 6.8c0 .4-.3.7-.7.7H4.6a.7.7 0 0 1-.7-.7Z"
      fill="currentColor"
    />
  </svg>
);

const WomanGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      d="M12 2.2c3.5 0 5.9 2 5.9 5.6 0 1.4-.3 2.7-.8 3.7-.4.8-.9 1.5-1.5 2.1l-1 1H7.4l-1-1c-.6-.6-1.1-1.3-1.5-2.1-.5-1-.8-2.3-.8-3.7 0-3.6 2.4-5.6 5.9-5.6Z"
      fill="currentColor"
      opacity="0.35"
    />
    <circle cx="12" cy="8" r="3" fill="currentColor" />
    <path
      d="M12 14.4c3.4 0 6.2 2.5 6.5 5.9.1.4-.3.8-.7.8H6.2c-.4 0-.8-.4-.7-.8.3-3.4 3.1-5.9 6.5-5.9Z"
      fill="currentColor"
    />
  </svg>
);

/* A short, one-time drift of tiny hearts around the hero headline. Positions
 * are percentages of the headline box, so they hold on phones and desktops. */
const HERO_HEARTS = [
  { left: '1%', top: '4%', size: 13, delay: 0.2, duration: 2.2, drift: '10px', soft: false },
  { left: '93%', top: '0%', size: 9, delay: 0.55, duration: 2.0, drift: '-11px', soft: true },
  { left: '97%', top: '44%', size: 11, delay: 0.4, duration: 2.35, drift: '-7px', soft: false },
  { left: '18%', top: '96%', size: 8, delay: 0.9, duration: 1.95, drift: '-8px', soft: true },
  { left: '54%', top: '-12%', size: 10, delay: 0.7, duration: 2.1, drift: '12px', soft: false },
];

const HeroHearts: React.FC = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0">
    {HERO_HEARTS.map((heart) => (
      <svg
        key={`${heart.left}-${heart.top}`}
        viewBox="0 0 24 24"
        className="hero-heart"
        style={
          {
            left: heart.left,
            top: heart.top,
            width: heart.size,
            height: heart.size,
            color: heart.soft ? 'var(--color-brand-line)' : 'var(--color-brand)',
            '--heart-drift': heart.drift,
            '--heart-delay': `${heart.delay}s`,
            '--heart-duration': `${heart.duration}s`,
          } as React.CSSProperties
        }
      >
        <path
          d="M12 21s-7.3-4.7-9.5-9.1A5.6 5.6 0 0 1 12 5.4a5.6 5.6 0 0 1 9.5 6.5C19.3 16.3 12 21 12 21Z"
          fill="currentColor"
        />
      </svg>
    ))}
  </div>
);

/* The one intention control used both at the top and at the foot of the page. */
const IntentionButtons: React.FC<{
  onSelect: (gender: SeekingGender) => void;
  className?: string;
}> = ({ onSelect, className = '' }) => (
  <div className={`flex flex-col gap-3 sm:flex-row ${className}`}>
    <button
      type="button"
      onClick={() => onSelect('husband')}
      className="btn-primary cta-pop w-full sm:flex-1"
    >
      <ManGlyph className="h-[18px] w-[18px] text-white/90" />
      Find my husband
    </button>
    <button
      type="button"
      onClick={() => onSelect('wife')}
      className="btn-secondary cta-pop w-full sm:flex-1"
    >
      <WomanGlyph className="h-[18px] w-[18px] text-brand" />
      Find my wife
    </button>
  </div>
);

const PILLARS = [
  {
    icon: Shield,
    tone: 'bg-brand-soft text-brand',
    title: 'Filters out time-wasters',
    body: 'Anyone can spend five minutes filling a free form with fake details. By requiring a paid commitment first, every introduction is with someone who has invested financially in their search.',
  },
  {
    icon: Lock,
    tone: 'bg-gold-soft text-gold',
    title: 'Protects your privacy',
    body: 'Your picture, phone number and personal story should never be searchable on an open internet catalogue. Because access is gated, your details are only seen by potential matches introduced through our desk.',
  },
  {
    icon: Users,
    tone: 'bg-trust-soft text-trust',
    title: 'Dedicated human matchmakers',
    body: 'We don’t use algorithms that leave you swiping for months. Our matchmaking desk reviews your genotype, location, background and goals to arrange real, meaningful introductions.',
  },
];

const STEPS = [
  {
    n: '01',
    title: 'Readiness quiz',
    body: 'Answer 5–7 quick questions clarifying your marriage timeline, age range, location and past relationship lessons.',
  },
  {
    n: '02',
    title: 'Choose your plan',
    body: 'Select a matchmaking tier in Naira (₦) and complete secure checkout via Bachs. Paid membership shows commitment.',
  },
  {
    n: '03',
    title: 'Private profile form',
    body: 'Unlocked right after payment. Provide your state of origin, occupation, genotype, religion, clear photo and partner criteria.',
  },
  {
    n: '04',
    title: 'Curated matches',
    body: 'Our matchmaking team reviews compatible preferences and arranges mutual introductions directly on WhatsApp.',
  },
];

const STANDARDS = [
  {
    title: 'Age 21 and above',
    body: 'Legally and emotionally ready for marriage obligations.',
  },
  {
    title: 'Single, divorced or widowed',
    body: 'We ask every member to confirm their status. Zero tolerance for married individuals seeking side relationships.',
  },
  {
    title: 'Stable income or gainful occupation',
    body: 'Independent professionals, business owners and career individuals.',
  },
  {
    title: 'Marriage timeline of 6–18 months',
    body: 'Not for indefinite dating; for those ready to build a home.',
  },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { loading: sessionLoading, session } = useMemberSession();
  const [openFaq, setOpenFaq] = useState<string | null>('faq-1');

  // "?browse=1" is the deliberate way back to the marketing site for a member.
  const browseRequested = new URLSearchParams(window.location.search).has('browse');
  const returningMember = hasMemberRegistration();

  // A signed-in member belongs in the app, and a member whose session expired
  // belongs on the sign-in screen — not back at the top of the funnel. Someone
  // who has never created an account still gets the home page and the quiz.
  useEffect(() => {
    if (sessionLoading) return;
    if (session) {
      navigate('/dashboard', { replace: true });
      return;
    }
    if (!browseRequested && returningMember) {
      navigate('/login', { replace: true });
    }
  }, [sessionLoading, session, browseRequested, returningMember, navigate]);

  // Hold the marketing page back while we decide where a known member goes.
  if (returningMember && sessionLoading) {
    return (
      <div className="app-shell items-center justify-center bg-ivory">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
      </div>
    );
  }

  const handleSelectSeeking = (gender: SeekingGender) => {
    storageService.startFreshQuiz(gender);
    navigate('/quiz');
  };

  const toggleFaq = (id: string) => {
    setOpenFaq((prev) => (prev === id ? null : id));
  };

  // Structured placeholder list for member stories (ready to receive real stories with couples' permission)
  const SHOW_TESTIMONIALS = false;
  const testimonials: Testimonial[] = [
    {
      id: 'story-slot-1',
      coupleNames: 'Member Story Slot #1',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote:
        "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true,
    },
    {
      id: 'story-slot-2',
      coupleNames: 'Member Story Slot #2',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote:
        "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true,
    },
    {
      id: 'story-slot-3',
      coupleNames: 'Member Story Slot #3',
      location: 'Nigeria / Diaspora',
      timeline: 'Matrimonial Registry',
      quote:
        "Real member stories coming soon. We only publish stories with the couple's written permission.",
      isPlaceholder: true,
    },
  ];

  const faqItems: FaqItem[] = [
    {
      id: 'faq-1',
      question: 'Why do I have to pay before filling my full profile form?',
      answer:
        'Standard dating apps are crowded with thousands of inactive profiles, people casually browsing, and individuals who register out of boredom. By requiring membership first, we help filter for people willing to invest in their search for a spouse. Furthermore, it safeguards your privacy—your profile is never exposed to casual browsers or open search.',
    },
    {
      id: 'faq-2',
      question: 'Will my pictures or personal details be posted publicly?',
      answer:
        'No. Never. MySoulmates is not an open directory or a social network. There are zero public search galleries. Your photographs, age, state of origin, and partner preferences remain strictly confidential with our human matchmaking desk and are only shared reciprocally when a mutual match is proposed.',
    },
    {
      id: 'faq-3',
      question: 'Do you match people across all Nigerian states and in the Diaspora?',
      answer:
        'We match across Nigeria and the diaspora. Whether you reside in Lagos, Abuja, other Nigerian states, or abroad (such as the UK, US, Canada), we connect singles seeking partners of Nigerian heritage.',
    },
    {
      id: 'faq-4',
      question: 'How do you handle genotype (AA, AS, SS) and religious compatibility?',
      answer:
        'Genotype and faith alignment are non-negotiable fundamentals in our matching process. In your private profile form, you specify your genotype and religious values (Christian denomination, Muslim practices, etc.), and we never propose introductions that violate your medical or spiritual criteria.',
    },
    {
      id: 'faq-5',
      question: 'What happens immediately after I complete my payment?',
      answer:
        'Your payment is confirmed securely through Bachs. Once confirmed, your private Profile & Partner Preference Form opens. In case you close the tab, the secure access link is also delivered directly to your WhatsApp and email so you can complete your details anytime.',
    },
  ];

  return (
    <div className="app-shell bg-ivory text-ink">
      <Header />

      {/* Install-app prompt: appears as soon as the browser offers an install */}
      <div className="shell pt-3">
        <InstallAppPrompt />
      </div>

      <main className="flex-1">
        {/* ===================================================================== */}
        {/* HERO                                                                  */}
        {/* ===================================================================== */}
        <section className="relative paper overflow-hidden pt-8 pb-12 sm:pt-16 sm:pb-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-gradient-to-b from-brand-soft/50 via-transparent to-transparent"
          />

          <div className="shell relative">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-8">
              {/* Value proposition + funnel fork */}
              <div className="space-y-6 lg:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-full border border-hairline-strong bg-raised/70 px-3 py-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-trust" aria-hidden="true" />
                  <span className="label-caps text-ink-muted">Marriage-ready · Nigeria &amp; diaspora</span>
                </div>

                <div className="relative">
                  <HeroHearts />
                  <h1 className="font-display text-[clamp(2.05rem,5.4vw,3.45rem)] font-semibold leading-[1.06] tracking-[-0.022em] text-ink">
                    Connect with someone ready for{' '}
                    <span className="whitespace-nowrap italic text-brand">marriage</span>
                    , not endless chatting.
                  </h1>
                </div>

                <p className="measure text-[1.0625rem] leading-[1.65] text-ink-muted">
                  Free apps bring non-serious games, ghosting, and time-wasters. MySoulmates connects
                  marriage-ready Nigerian singles who want a spouse within the next 6 to 18 months and
                  show commitment through paid membership.
                </p>

                {/* The fork is the page's primary action */}
                <div id="get-started" className="scroll-mt-24 space-y-3 pt-1">
                  <p className="eyebrow">Choose your intention</p>

                  <IntentionButtons onSelect={handleSelectSeeking} className="max-w-md" />

                  <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[0.75rem] text-ink-faint">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
                      100% confidential
                    </li>
                    <li className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                      Zero public directory
                    </li>
                    <li>2-minute qualification quiz</li>
                  </ul>
                </div>
              </div>

              {/* Visual */}
              <div className="relative lg:col-span-5">
                <div className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-sunken shadow-lift">
                  <img
                    src={heroCoupleImg}
                    alt="Nigerian couple in contemporary and traditional attire"
                    width={800}
                    height={600}
                    fetchPriority="high"
                    decoding="async"
                    className="h-full w-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.02]"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.style.display = 'none';
                    }}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-scrim/55 via-scrim/5 to-transparent" />

                  <div className="absolute inset-x-4 top-4 text-white">
                    <div className="label-caps mb-1 text-gold-soft">Real commitment</div>
                    <p className="text-sm font-medium leading-snug text-white/90">
                      Introductions built on mutual values, genotype and timeline.
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex max-w-xs items-center gap-3 rounded-md bg-raised p-3 shadow-lift sm:absolute sm:-bottom-5 sm:-left-5 sm:mt-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-trust-soft text-trust">
                    <Shield className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-semibold text-ink">Serious intent focus</p>
                    <p className="mt-1 text-[0.75rem] leading-snug text-ink-muted">
                      Paid membership shows commitment and filters out non-serious applicants.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* WHY WE CHARGE UPFRONT                                                 */}
        {/* ===================================================================== */}
        <section id="why-pay-first" className="section rule-top bg-raised scroll-mt-20">
          <div className="shell-narrow">
            <Reveal>
              <div className="mb-8 max-w-xl sm:mb-12">
                <span className="eyebrow">Our foundational philosophy</span>
                <h2 className="mt-2 font-display text-[clamp(1.6rem,3.4vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-ink">
                  Why you pay before you fill your profile
                </h2>
                <p className="measure mt-3 text-[0.875rem] leading-relaxed text-ink-muted">
                  Most platforms let everyone register for free, creating thousands of dormant
                  profiles, scammers, and people who are &quot;just looking.&quot; We chose a
                  different model.
                </p>
              </div>
            </Reveal>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {PILLARS.map((pillar, index) => {
                const Icon = pillar.icon;
                return (
                  <Reveal key={pillar.title} delay={index * 70}>
                    <div className="h-full space-y-3 rounded-lg border border-hairline bg-ivory p-6">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-sm ${pillar.tone}`}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="text-[1.05rem] font-semibold leading-snug text-ink">
                        {pillar.title}
                      </h3>
                      <p className="text-[0.875rem] leading-relaxed text-ink-muted">{pillar.body}</p>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* HOW IT WORKS — editorial rail, no boxes                              */}
        {/* ===================================================================== */}
        <section id="how-it-works" className="section rule-top bg-ivory scroll-mt-20">
          <div className="shell">
            <Reveal>
              <div className="mb-12 flex flex-col gap-4 sm:mb-12 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <span className="eyebrow">The process</span>
                  <h2 className="mt-2 font-display text-[clamp(1.6rem,3.4vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-ink">
                    How MySoulmates works
                  </h2>
                </div>
                <p className="measure-tight text-[0.875rem] leading-relaxed text-ink-muted sm:text-right">
                  A structured, discreet four-step path from readiness check to your first curated
                  introduction.
                </p>
              </div>
            </Reveal>

            <div className="grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step, index) => (
                <Reveal key={step.n} delay={index * 60}>
                  <div className="relative border-t border-hairline-strong pt-6">
                    <span className="font-mono text-[0.75rem] font-medium tracking-[0.16em] text-gold">
                      {step.n}
                    </span>
                    <h3 className="mt-2 text-[0.875rem] font-semibold text-ink">{step.title}</h3>
                    <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">{step.body}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* STANDARDS & ELIGIBILITY                                              */}
        {/* ===================================================================== */}
        <section id="standards" className="section rule-top bg-raised scroll-mt-20">
          <div className="shell">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
              <Reveal className="lg:col-span-6">
                <div className="space-y-6">
                  <div>
                    <span className="eyebrow">Quality standards</span>
                    <h2 className="mt-2 font-display text-[clamp(1.6rem,3.4vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-ink">
                      Who we accept into MySoulmates
                    </h2>
                    <p className="measure mt-3 text-[0.875rem] leading-relaxed text-ink-muted">
                      Because we focus on lasting marriages, we maintain clear standards for all male
                      and female applicants.
                    </p>
                  </div>

                  <ul className="divide-y divide-hairline border-y border-hairline">
                    {STANDARDS.map((item) => (
                      <li key={item.title} className="flex items-start gap-3 py-4">
                        <CheckCircle2 className="mt-1 h-[1.15rem] w-[1.15rem] shrink-0 text-trust" aria-hidden="true" />
                        <div>
                          <h3 className="text-[0.875rem] font-semibold text-ink">{item.title}</h3>
                          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                            {item.body}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>

              <Reveal className="lg:col-span-6" delay={80}>
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-sunken shadow-lift">
                  <img
                    src={traditionalCoupleImg}
                    alt="Celebration of traditional Nigerian marriage union"
                    width={800}
                    height={600}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover object-center"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.style.display = 'none';
                    }}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim/75 via-transparent to-transparent" />
                  <div className="absolute inset-x-4 bottom-4 text-white">
                    <p className="label-caps text-gold-soft">Intention matters</p>
                    <p className="mt-1 text-sm font-medium leading-snug text-white/90">
                      When both individuals join with genuine marital intent, real love takes root
                      quickly.
                    </p>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* HONEST TESTIMONIAL SLOTS (CLEARLY MARKED PLACEHOLDERS ONLY)          */}
        {/* ===================================================================== */}
        {SHOW_TESTIMONIALS && (
          <section className="section rule-top bg-ivory">
            <div className="shell">
              <div className="mb-8 max-w-xl">
                <span className="eyebrow">Member experiences</span>
                <h2 className="mt-2 font-display text-[clamp(1.6rem,3.4vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-ink">
                  Stories from intentional couples
                </h2>
                <p className="mt-2 text-xs text-ink-faint">
                  Real member stories coming soon. We only publish stories with the couple&apos;s
                  written permission.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {testimonials.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between space-y-4 rounded-lg border border-hairline bg-raised p-6"
                  >
                    <div className="space-y-3">
                      <span className="inline-block rounded-xs bg-sunken px-2 py-1 font-mono text-[0.75rem] font-medium text-ink-faint">
                        {item.coupleNames}
                      </span>
                      <p className="text-[0.875rem] italic leading-relaxed text-ink-muted">
                        &ldquo;{item.quote}&rdquo;
                      </p>
                    </div>
                    <div className="border-t border-hairline pt-3 text-[0.75rem] text-ink-faint">
                      <span>{item.location}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ===================================================================== */}
        {/* FAQ                                                                   */}
        {/* ===================================================================== */}
        <section id="faq" className="section rule-top bg-raised scroll-mt-20">
          <div className="shell-narrow">
            <Reveal>
              <div className="mb-8 max-w-xl">
                <span className="eyebrow">Got questions?</span>
                <h2 className="mt-2 font-display text-[clamp(1.6rem,3.4vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-ink">
                  Frequently asked questions
                </h2>
                <p className="measure mt-3 text-[0.875rem] leading-relaxed text-ink-muted">
                  Transparent answers regarding our process, privacy and payment verification.
                </p>
              </div>
            </Reveal>

            <div className="border-t border-hairline">
              {faqItems.map((item) => {
                const isOpen = openFaq === item.id;
                return (
                  <div key={item.id} className="border-b border-hairline">
                    <button
                      type="button"
                      onClick={() => toggleFaq(item.id)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-6 py-4 text-left transition-colors hover:text-brand cursor-pointer"
                    >
                      <span className="text-[0.875rem] font-medium leading-snug text-ink sm:text-[0.875rem]">
                        {item.question}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-brand' : 'text-ink-faint'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen && (
                      <div className="measure pb-6 pr-8 text-[0.875rem] leading-relaxed text-ink-muted animate-fade-up">
                        {item.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* CLOSING ACTION — one primary, one secondary                          */}
        {/* ===================================================================== */}
        <section className="section rule-top paper">
          <div className="shell">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-[clamp(1.7rem,3.8vw,2.5rem)] font-semibold leading-[1.12] tracking-[-0.02em] text-ink">
                Ready to meet your intentional life partner?
              </h2>
              <p className="mx-auto mt-3 max-w-md text-[0.875rem] leading-relaxed text-ink-muted">
                Take the 2-minute readiness quiz today. Choose your intention below to begin.
              </p>

              <IntentionButtons
                onSelect={handleSelectSeeking}
                className="mx-auto mt-6 max-w-md"
              />

              <p className="mt-6 flex items-center justify-center gap-2 text-[0.75rem] text-ink-faint">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Confidential · Commitment-filtered singles · mysoulmates.com.ng
              </p>
            </div>
          </div>
        </section>
      </main>

      <MobileDock />
      <Footer />
    </div>
  );
};
