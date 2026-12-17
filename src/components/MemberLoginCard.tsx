import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { supabaseMember } from '../lib/supabaseMember';
import { trackMetaEvent } from '../lib/metaPixel';
import {
  claimMemberAccount,
  getMemberLinkStatus,
} from '../services/memberAccount';
import { logMemberLogin } from '../services/activity';

interface MemberLoginCardProps {
  token: string;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MemberLoginCard: React.FC<MemberLoginCardProps> = ({ token }) => {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [hasAccount, setHasAccount] = useState(false);
  const [emailHint, setEmailHint] = useState<string | null>(null);

  const [hasMemberSession, setHasMemberSession] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);

  const isSubmittingRef = useRef(false);

  const loadLinkStatus = async () => {
    if (!token) return;
    setLoadingStatus(true);
    setStatusError(null);

    const res = await getMemberLinkStatus(token);
    if (res.ok) {
      setHasAccount(res.has_account);
      setEmailHint(res.email_hint);
    } else {
      setStatusError(res.message || 'Could not load your login status right now.');
    }

    setLoadingStatus(false);
  };

  useEffect(() => {
    loadLinkStatus();
  }, [token]);

  useEffect(() => {
    if (!supabaseMember) return;

    let mounted = true;
    supabaseMember.auth.getSession().then(({ data }) => {
      if (mounted) {
        setHasMemberSession(Boolean(data.session));
      }
    });

    const { data: subscriptionData } = supabaseMember.auth.onAuthStateChange(
      (_event, session) => {
        if (mounted) {
          setHasMemberSession(Boolean(session));
        }
      }
    );

    return () => {
      mounted = false;
      subscriptionData.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    if (!supabaseMember || isSigningOut) return;
    setIsSigningOut(true);
    try {
      await supabaseMember.auth.signOut();
      setHasMemberSession(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleCreateLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setFormError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!BASIC_EMAIL_REGEX.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }

    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const claimRes = await claimMemberAccount({
        token,
        email: trimmedEmail,
        password,
      });

      if (!claimRes.ok) {
        setFormError(claimRes.message || 'Unable to create your login right now.');
        if (claimRes.error === 'account_exists') {
          await loadLinkStatus();
        }
        return;
      }

      // The server created this login, so it is a real account creation.
      trackMetaEvent('CompleteRegistration');

      const rawPassword = password;
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setCreatedEmail(trimmedEmail);
      setHasAccount(true);
      setEmailHint(trimmedEmail);

      if (supabaseMember) {
        const { data: signInData } = await supabaseMember.auth
          .signInWithPassword({
            email: trimmedEmail,
            password: rawPassword,
          })
          .catch(() => ({ data: { session: null } }));

        if (signInData?.session) {
          setHasMemberSession(true);
          void logMemberLogin();
        }
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="member-login-card-title"
      className="bg-white rounded-2xl border border-stone-200 shadow-sm p-6 sm:p-6 space-y-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 text-rose-900 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h2
              id="member-login-card-title"
              className="font-display text-lg font-bold text-stone-950"
            >
              Your login
            </h2>
            <p className="text-xs text-stone-500">
              Stay signed in on your phone without needing your private link every time.
            </p>
          </div>
        </div>

        {hasMemberSession && (
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="inline-flex items-center gap-2 text-xs font-semibold text-stone-600 hover:text-rose-900 transition-colors cursor-pointer shrink-0 pt-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        )}
      </div>

      {loadingStatus ? (
        <div className="py-4 flex items-center gap-3 text-xs text-stone-500">
          <div className="w-4 h-4 border-2 border-rose-900 border-t-transparent rounded-full animate-spin" />
          <span>Checking login status…</span>
        </div>
      ) : statusError ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-1 text-rose-700" />
            <span>{statusError}</span>
          </div>
          <button
            type="button"
            onClick={loadLinkStatus}
            className="ml-6 inline-flex items-center gap-2 font-semibold text-rose-900 hover:text-rose-950 underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : hasAccount ? (
        <div className="space-y-3">
          {createdEmail ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-1 text-emerald-700" />
              <p className="leading-relaxed">
                Login created. Next time, sign in at{' '}
                <Link to="/login" className="font-semibold underline hover:text-emerald-800">
                  /login
                </Link>{' '}
                with <span className="font-semibold">{createdEmail}</span>
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-ivory border border-stone-200 text-xs text-stone-700 leading-relaxed">
              {emailHint ? (
                <p>
                  Login: <span className="font-semibold text-stone-900">{emailHint}</span>. Sign in any time at{' '}
                  <Link to="/login" className="font-semibold text-rose-900 underline hover:text-rose-950">
                    /login
                  </Link>
                  .
                </p>
              ) : (
                <p>
                  Login created. Sign in any time at{' '}
                  <Link to="/login" className="font-semibold text-rose-900 underline hover:text-rose-950">
                    /login
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleCreateLogin} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-1 text-rose-700" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="member-claim-email"
              className="block text-xs font-semibold text-stone-700 mb-2"
            >
              Email
            </label>
            <input
              id="member-claim-email"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="member-claim-password"
                className="block text-xs font-semibold text-stone-700 mb-2"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="member-claim-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  disabled={isSubmitting}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full px-4 py-3 pr-8 rounded-xl border border-stone-200 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900 disabled:bg-stone-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="member-claim-confirm-password"
                className="block text-xs font-semibold text-stone-700 mb-2"
              >
                Confirm password
              </label>
              <div className="relative">
                <input
                  id="member-claim-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  disabled={isSubmitting}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-4 py-3 pr-8 rounded-xl border border-stone-200 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900 disabled:bg-stone-50"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[0.75rem] text-stone-500 leading-relaxed">
            At least 8 characters, no easy passwords. We do not send emails yet, so use an email you will remember.
          </p>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-xs sm:text-sm font-semibold shadow-sm transition-all cursor-pointer ${
              isSubmitting
                ? 'bg-stone-300 text-stone-600 cursor-not-allowed'
                : 'bg-rose-900 hover:bg-rose-950 active:scale-[0.99] text-white'
            }`}
          >
            {isSubmitting ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Creating login…</span>
              </>
            ) : (
              <span>Create my login</span>
            )}
          </button>
        </form>
      )}
    </section>
  );
};
