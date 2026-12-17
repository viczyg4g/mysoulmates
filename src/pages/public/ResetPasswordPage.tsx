import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Heart, KeyRound, Loader2, Mail } from 'lucide-react';
import { supabaseMember, supabaseMemberConfigError } from '../../lib/supabaseMember';
import { getWhatsAppSupportUrl } from '../../config';

/**
 * Password recovery.
 *
 * Supabase can deliver a recovery link in three shapes, so this page accepts
 * all of them before showing the form:
 *   1. implicit   — `#access_token=…&refresh_token=…&type=recovery`
 *   2. PKCE       — `?code=…`
 *   3. email OTP  — `?token_hash=…&type=recovery`
 * `supabaseMember` runs with `detectSessionInUrl: false`, so nothing is parsed
 * for us; the token is exchanged here, then scrubbed from the address bar.
 *
 * Visiting the page without a token turns it into the "email me a link" form,
 * which is what the login screen points at.
 */

type Stage = 'resolving' | 'form' | 'invalid' | 'request' | 'sent';

const inputClass =
  'h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none';

const labelClass = 'mb-2 block text-[0.75rem] font-semibold text-ink';

function friendlyError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('expired') || lower.includes('invalid')) {
    return 'This reset link has expired or was already used. Request a new one below.';
  }
  if (lower.includes('password should be at least')) {
    return 'Please use a password with at least 8 characters.';
  }
  if (lower.includes('auth session missing')) {
    return 'This reset link is no longer valid. Request a new one below.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('fetch') || lower.includes('network')) {
    return 'Network problem. Check your connection and try again.';
  }
  return message;
}

function scrubUrl() {
  if (window.location.hash || window.location.search) {
    window.history.replaceState({}, '', window.location.pathname);
  }
}

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();

  const [stage, setStage] = useState<Stage>('resolving');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolved = useRef(false);

  useEffect(() => {
    document.title = 'Reset your password | MySoulmates';
  }, []);

  useEffect(() => {
    if (!supabaseMember || supabaseMemberConfigError) {
      setStage('invalid');
      setError(supabaseMemberConfigError || 'Member accounts are not configured.');
      return;
    }
    if (resolved.current) return;
    resolved.current = true;

    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);

    const linkError = hash.get('error_description') || hash.get('error');
    if (linkError) {
      scrubUrl();
      setStage('invalid');
      setError('This reset link has expired or was already used. Request a new one below.');
      return;
    }

    const accessToken = hash.get('access_token');
    const refreshToken = hash.get('refresh_token');
    const code = query.get('code');
    const tokenHash = query.get('token_hash');

    const acceptSession = () => {
      scrubUrl();
      setStage('form');
    };

    (async () => {
      try {
        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabaseMember.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionError) {
            scrubUrl();
            setStage('invalid');
            setError(friendlyError(sessionError.message));
            return;
          }
          acceptSession();
          return;
        }

        if (code) {
          const { error: exchangeError } = await supabaseMember.auth.exchangeCodeForSession(code);
          if (exchangeError) {
            scrubUrl();
            setStage('invalid');
            setError(friendlyError(exchangeError.message));
            return;
          }
          acceptSession();
          return;
        }

        if (tokenHash) {
          const { error: otpError } = await supabaseMember.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'recovery',
          });
          if (otpError) {
            scrubUrl();
            setStage('invalid');
            setError(friendlyError(otpError.message));
            return;
          }
          acceptSession();
          return;
        }

        // No token: a signed-in member may still change their password here,
        // otherwise offer to send the link.
        const { data } = await supabaseMember.auth.getSession();
        setStage(data.session ? 'form' : 'request');
      } catch {
        setStage('invalid');
        setError('We could not verify that link. Request a new one below.');
      }
    })();
  }, []);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!supabaseMember) return;
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setSubmitting(true);
    const { error: updateError } = await supabaseMember.auth.updateUser({ password });
    setSubmitting(false);

    if (updateError) {
      setError(friendlyError(updateError.message));
      return;
    }

    setPassword('');
    setConfirm('');
    navigate('/dashboard', { replace: true });
  };

  const handleRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!supabaseMember) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    const { error: resetError } = await supabaseMember.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      { redirectTo: `${window.location.origin}/reset-password` }
    );
    setSubmitting(false);

    if (resetError) {
      setError(friendlyError(resetError.message));
      return;
    }

    setStage('sent');
  };

  return (
    <div className="app-shell bg-ivory">
      <header className="app-bar">
        <div className="shell flex h-16 items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-gold-soft">
              <Heart className="h-4 w-4 fill-current stroke-none" />
            </span>
            <span className="font-display text-[1.3rem] font-semibold tracking-[-0.02em] text-ink">
              MySoulmates
            </span>
          </Link>
          <Link to="/login" className="btn-quiet">
            Sign in
          </Link>
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-md">
          {stage === 'resolving' && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-brand" />
              <p className="text-[0.875rem] text-ink-muted">Checking your reset link…</p>
            </div>
          )}

          {stage === 'form' && (
            <div className="animate-settle">
              <span className="flex h-11 w-11 items-center justify-center rounded-md bg-brand-soft text-brand">
                <KeyRound className="h-5 w-5" />
              </span>
              <h1 className="mt-4 font-display text-[clamp(1.7rem,5vw,2.1rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                Choose a new password.
              </h1>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
                Your reset link is valid. Set a password you have not used here before, and
                you&apos;ll go straight to your matches.
              </p>

              <form onSubmit={handleSave} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="new-password" className={labelClass}>
                    New password
                  </label>
                  <div className="relative">
                    <input
                      id="new-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="At least 8 characters"
                      className={`${inputClass} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-faint"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirm-password" className={labelClass}>
                    Confirm new password
                  </label>
                  <input
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder="Type it again"
                    className={inputClass}
                  />
                </div>

                {error && (
                  <p role="alert" className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                    {error}
                  </p>
                )}

                <button type="submit" disabled={submitting} className="btn-primary w-full disabled:opacity-60">
                  {submitting ? 'Saving…' : 'Save password'}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>
            </div>
          )}

          {stage === 'invalid' && (
            <div className="animate-settle">
              <span className="flex h-11 w-11 items-center justify-center rounded-md bg-gold-soft text-gold">
                <Mail className="h-5 w-5" />
              </span>
              <h1 className="mt-4 font-display text-[clamp(1.7rem,5vw,2.1rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                That link did not work.
              </h1>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
                {error || 'Reset links expire after a short while and only work once.'} Enter your
                email and we&apos;ll send a fresh one.
              </p>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStage('request');
                }}
                className="btn-primary mt-6 w-full"
              >
                Request a new link
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {stage === 'request' && (
            <div className="animate-settle">
              <span className="flex h-11 w-11 items-center justify-center rounded-md bg-brand-soft text-brand">
                <Mail className="h-5 w-5" />
              </span>
              <h1 className="mt-4 font-display text-[clamp(1.7rem,5vw,2.1rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                Reset your password.
              </h1>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
                Enter the email you signed up with and we&apos;ll send a link that lets you set a
                new password.
              </p>

              <form onSubmit={handleRequest} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="reset-email" className={labelClass}>
                    Email address
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    className={inputClass}
                  />
                </div>

                {error && (
                  <p role="alert" className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                    {error}
                  </p>
                )}

                <button type="submit" disabled={submitting} className="btn-primary w-full disabled:opacity-60">
                  {submitting ? 'Sending…' : 'Send reset link'}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <div className="mt-6 border-t border-hairline pt-6 text-center text-[0.75rem] text-ink-muted">
                Remembered it?{' '}
                <Link to="/login" className="font-semibold text-brand">
                  Sign in
                </Link>
              </div>
            </div>
          )}

          {stage === 'sent' && (
            <div className="animate-settle rounded-xl border border-hairline bg-raised p-6 shadow-raise">
              <span className="flex h-11 w-11 items-center justify-center rounded-md bg-trust-soft text-trust">
                <Mail className="h-5 w-5" />
              </span>
              <h1 className="mt-4 font-display text-2xl font-semibold text-ink">Check your inbox</h1>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
                If an account exists for <strong className="text-ink">{email}</strong>, a reset link
                is on its way. Open it on this device to set a new password.
              </p>
              <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-faint">
                Nothing arrived? Check spam, or send it again in a few minutes.
              </p>
              <Link to="/login" className="btn-primary mt-6 w-full">
                Back to sign in
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          <p className="mt-6 text-center text-[0.75rem] text-ink-faint">
            Need help?{' '}
            <a
              href={getWhatsAppSupportUrl('Hello MySoulmates Team, I am trying to reset my password.')}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-trust"
            >
              Chat with us on WhatsApp
            </a>
          </p>
        </div>
      </main>
    </div>
  );
};
