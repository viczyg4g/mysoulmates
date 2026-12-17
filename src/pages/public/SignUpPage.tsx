import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Heart, Lock, Mail, ShieldCheck } from 'lucide-react';
import { signUpMember, useMemberSession } from '../../lib/memberSession';
import { storageService } from '../../services/storage';
import { sendWelcomeEmail } from '../../services/notify';
import { getWhatsAppSupportUrl } from '../../config';
import { trackMetaEvent } from '../../lib/metaPixel';

export const SignUpPage: React.FC = () => {
  const navigate = useNavigate();
  const { loading, session } = useMemberSession();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  /**
   * True from the moment "Create account" is pressed. The session effect below
   * must not send a brand-new member to /dashboard: the account has no profile
   * yet, and the access gate would then bounce it to the /plans paywall instead
   * of the profile form. Only a member who arrives already signed in is moved.
   */
  const signingUpRef = useRef(false);

  const firstName = storageService.getFirstName();
  const seekingGender = storageService.getSeekingGender();

  useEffect(() => {
    document.title = 'Create your account | MySoulmates';
  }, []);

  // Already signed in? Straight to the member area. Never during sign-up: the
  // member just created this session and belongs on /profile-setup.
  useEffect(() => {
    if (loading || !session) return;
    if (signingUpRef.current) return;
    navigate('/dashboard', { replace: true });
  }, [loading, session, navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    if (!accepted) {
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }

    setSubmitting(true);
    signingUpRef.current = true;
    const result = await signUpMember(email, password);
    setSubmitting(false);

    if (!result.ok) {
      signingUpRef.current = false;
      setError(result.error || 'Could not create your account. Please try again.');
      return;
    }

    // Every new member gets a welcome email, whether or not the project asks
    // them to confirm their address first.
    // The server has created the account (with or without a pending email
    // confirmation), so this is the one true registration moment — never the
    // button click and never the error branch above.
    trackMetaEvent('CompleteRegistration');

    sendWelcomeEmail(email);

    if (result.needsConfirmation) {
      setNeedsConfirmation(true);
      return;
    }

    navigate('/profile-setup', { replace: true });
  };

  if (needsConfirmation) {
    return (
      <div className="app-shell items-center justify-center bg-ivory px-5 py-16 sm:px-6">
        <div className="mx-auto w-full max-w-md rounded-xl border border-hairline bg-raised p-6 shadow-raise">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-md bg-trust-soft text-trust">
            <Mail className="h-5 w-5" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-ink">Check your inbox</h1>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
            We sent a confirmation link to <strong className="text-ink">{email}</strong>. Open it to
            activate your account, then come back and sign in — your profile form is waiting.
          </p>
          <Link to="/login" className="btn-primary mt-6 w-full">
            Go to sign in
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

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
          <p className="eyebrow">Step 2 of 3</p>
          <h1 className="mt-2 font-display text-[clamp(1.7rem,5vw,2.1rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
            {firstName ? `Welcome, ${firstName}.` : 'Create your free account.'}
          </h1>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
            No payment needed. Create your login and your profile form opens immediately.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="mb-2 block text-[0.75rem] font-semibold text-ink">
                Email address
              </label>
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-2 block text-[0.75rem] font-semibold text-ink">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  className="h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 pr-12 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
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
              <label htmlFor="confirm" className="mb-2 block text-[0.75rem] font-semibold text-ink">
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="Type it again"
                className="h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-3 pt-1 text-[0.75rem] leading-relaxed text-ink-muted">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--color-brand)]"
              />
              <span>
                I accept the{' '}
                <Link to="/terms" className="underline decoration-hairline-strong underline-offset-2">
                  Terms
                </Link>{' '}
                and{' '}
                <Link to="/privacy" className="underline decoration-hairline-strong underline-offset-2">
                  Privacy Policy
                </Link>
                .
              </span>
            </label>

            {error && (
              <p role="alert" className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                {error}
              </p>
            )}

            <button type="submit" disabled={submitting} className="btn-primary w-full disabled:opacity-60">
              {submitting ? 'Creating your account…' : 'Create account'}
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>

            <p className="flex items-center justify-center gap-2 text-[0.75rem] text-ink-faint">
              <Lock className="h-3 w-3" />
              Private by default · never listed publicly
            </p>
          </form>

          <div className="mt-6 border-t border-hairline pt-6 text-center text-[0.75rem] text-ink-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-brand">
              Sign in
            </Link>
          </div>

          {seekingGender && (
            <p className="mt-4 flex items-center justify-center gap-2 text-[0.75rem] text-ink-faint">
              <ShieldCheck className="h-3.5 w-3.5 text-trust" />
              Your quiz answers are saved — we&apos;ll use them for your profile.
            </p>
          )}

          <p className="mt-6 text-center text-[0.75rem] text-ink-faint">
            Need help?{' '}
            <a
              href={getWhatsAppSupportUrl()}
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
