import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Heart,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  MessageCircle,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { supabaseMember, supabaseMemberConfigError } from '../../lib/supabaseMember';
import { markMemberRegistered } from '../../lib/memberSession';
import { logMemberLogin } from '../../services/activity';
import { getWhatsAppSupportUrl, SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../../config';

function isLikelyNetworkError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('fetch') ||
    lower.includes('network') ||
    lower.includes('failed to connect') ||
    lower.includes('load failed')
  );
}

export const MemberLoginPage: React.FC = () => {
  const navigate = useNavigate();

  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionCanRetry, setSessionCanRetry] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showRetryForm, setShowRetryForm] = useState(false);

  const isSubmittingRef = useRef(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Member Login | MySoulmates';

    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let createdMeta = false;
    const previousRobotsContent = robotsMeta?.getAttribute('content') || null;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
      createdMeta = true;
    }
    robotsMeta.setAttribute('content', 'noindex, nofollow');

    return () => {
      document.title = previousTitle;
      if (createdMeta && robotsMeta && robotsMeta.parentNode) {
        robotsMeta.parentNode.removeChild(robotsMeta);
      } else if (robotsMeta && previousRobotsContent !== null) {
        robotsMeta.setAttribute('content', previousRobotsContent);
      }
    };
  }, []);

  const verifyActiveSession = async () => {
    if (!supabaseMember || supabaseMemberConfigError) {
      setCheckingSession(false);
      return;
    }

    setCheckingSession(true);
    setSessionError(null);
    setSessionCanRetry(false);

    try {
      const { data, error } = await supabaseMember.auth.getSession();

      if (error || !data.session?.access_token) {
        setCheckingSession(false);
        return;
      }

      // A saved session always lands in the member area; the dashboard
      // decides whether the profile or the paywall comes next.
      navigate('/dashboard', { replace: true });
    } catch {
      setSessionError('Unable to reach the server. Please check your connection and try again.');
      setSessionCanRetry(true);
      setCheckingSession(false);
    }
  };

  useEffect(() => {
    verifyActiveSession();
  }, []);

  const handleUseAnotherAccount = async () => {
    if (supabaseMember) {
      await supabaseMember.auth.signOut().catch(() => undefined);
    }
    setSessionError(null);
    setSessionCanRetry(false);
    setFormError(null);
    setShowRetryForm(false);
    setCheckingSession(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setFormError(null);
    setShowRetryForm(false);

    if (!supabaseMember || supabaseMemberConfigError) {
      setFormError(supabaseMemberConfigError || 'Authentication service is unavailable.');
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setFormError('Please enter your email and password.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const { data, error } = await supabaseMember.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error || !data.session?.access_token) {
        if (error && isLikelyNetworkError(error.message)) {
          setFormError('Unable to reach the server. Please check your connection and try again.');
          setShowRetryForm(true);
        } else {
          setFormError('Incorrect email or password.');
        }
        return;
      }

      // Signed in: the member area is the dashboard, profile or free plan.
      markMemberRegistered();
      void logMemberLogin();
      setEmail('');
      setPassword('');
      const next = new URLSearchParams(window.location.search).get('next');
      navigate(next && next.startsWith('/') ? next : '/dashboard', { replace: true });
    } catch {
      setFormError('Unable to reach the server. Please check your connection and try again.');
      setShowRetryForm(true);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleRetrySessionAfterSignIn = async () => {
    if (!supabaseMember || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFormError(null);

    try {
      const { data } = await supabaseMember.auth.getSession();
      if (!data.session?.access_token) {
        setShowRetryForm(false);
        setFormError('Please enter your email and password to sign in.');
        return;
      }

      setEmail('');
      setPassword('');
      navigate('/dashboard', { replace: true });
    } catch {
      setFormError('Unable to reach the server. Please check your connection and try again.');
      setShowRetryForm(true);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-svh bg-ivory flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-4xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/?browse=1" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-display text-xl font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-1">.com.ng</span>
            </span>
          </Link>

          <Link
            to="/?browse=1"
            className="inline-flex items-center gap-2 text-xs font-medium text-stone-600 hover:text-rose-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-16">
        <div className="w-full max-w-md space-y-6">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-md p-6 sm:p-8 space-y-6">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-100 text-rose-900 mx-auto flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-950">
                Member Login
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Sign in to view your confidential profile and introductions.
              </p>
            </div>

            {supabaseMemberConfigError ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-1 text-rose-700" />
                <span>{supabaseMemberConfigError}</span>
              </div>
            ) : checkingSession ? (
              <div className="py-8 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-7 h-7 border-3 border-rose-900 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-medium text-stone-600">
                  Checking your saved session…
                </p>
              </div>
            ) : (
              <>
                {sessionError && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-3">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-1 text-rose-700" />
                      <span className="leading-relaxed">{sessionError}</span>
                    </div>
                    {sessionCanRetry && (
                      <div className="flex flex-wrap items-center gap-3 pl-6">
                        <button
                          type="button"
                          onClick={verifyActiveSession}
                          className="inline-flex items-center gap-2 font-semibold text-rose-900 hover:text-rose-950 underline cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Try again</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleUseAnotherAccount}
                          className="font-medium text-stone-600 hover:text-stone-900 underline cursor-pointer"
                        >
                          Sign in with another account
                        </button>
                      </div>
                    )}
                    {!sessionCanRetry && sessionError.includes('WhatsApp') && (
                      <div className="pl-6">
                        <a
                          href={getWhatsAppSupportUrl(
                            'Hello MySoulmates Team, my member login says no active membership was found.'
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 font-semibold text-emerald-800 hover:text-emerald-900 underline"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Contact us on WhatsApp</span>
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {formError && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-1 text-rose-700" />
                      <span className="leading-relaxed">{formError}</span>
                    </div>
                    {formError.includes('WhatsApp') && (
                      <div className="pl-6">
                        <a
                          href={getWhatsAppSupportUrl(
                            'Hello MySoulmates Team, my member login says no active membership was found.'
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 font-semibold text-emerald-800 hover:text-emerald-900 underline"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Contact us on WhatsApp</span>
                        </a>
                      </div>
                    )}
                    {showRetryForm && (
                      <div className="flex flex-wrap items-center gap-3 pl-6">
                        <button
                          type="button"
                          onClick={handleRetrySessionAfterSignIn}
                          disabled={isSubmitting}
                          className="inline-flex items-center gap-2 font-semibold text-rose-900 hover:text-rose-950 underline cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleUseAnotherAccount}
                          className="font-medium text-stone-600 hover:text-stone-900 underline cursor-pointer"
                        >
                          Reset form
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="member-login-email"
                      className="block text-xs font-semibold text-stone-700 mb-2"
                    >
                      Email address
                    </label>
                    <input
                      id="member-login-email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isSubmitting}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-4 py-3 rounded-xl border border-stone-200 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900 disabled:bg-stone-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="member-login-password"
                      className="block text-xs font-semibold text-stone-700 mb-2"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="member-login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        disabled={isSubmitting}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full px-4 py-3 pr-12 rounded-xl border border-stone-200 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900 disabled:bg-stone-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold shadow-sm transition-all cursor-pointer ${
                      isSubmitting
                        ? 'bg-stone-300 text-stone-600 cursor-not-allowed'
                        : 'bg-rose-900 hover:bg-rose-950 active:scale-[0.99] text-white'
                    }`}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Signing in…</span>
                      </>
                    ) : (
                      <span>Sign in</span>
                    )}
                  </button>
                </form>

                <div className="pt-4 border-t border-stone-100 space-y-3 text-xs text-stone-600 leading-relaxed">
                  <p>No login yet? Open your private link from WhatsApp and create one.</p>
                  <p>
                    Forgot your password?{' '}
                    <Link
                      to="/reset-password"
                      className="font-semibold text-rose-900 hover:text-rose-950 underline"
                    >
                      Reset it by email
                    </Link>
                    , or{' '}
                    <a
                      href={getWhatsAppSupportUrl(
                        'Hello MySoulmates Team, I need help accessing my member login.'
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-rose-900 hover:text-rose-950 underline"
                    >
                      contact us on WhatsApp
                    </a>
                    .
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
        <div className="max-w-4xl mx-auto px-5 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1">
            <span className="inline-flex items-center gap-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-600">
                {SUPPORT_EMAIL}
              </a>
              <span aria-hidden>·</span>
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-stone-600"
              >
                Telegram
              </a>
            </span>
            <span className="inline-flex items-center gap-3">
              <Link to="/privacy" className="hover:text-stone-600">
                Privacy Policy
              </Link>
              <span aria-hidden>·</span>
              <Link to="/terms" className="hover:text-stone-600">
                Terms of Service
              </Link>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
