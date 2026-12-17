import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Heart, Lock, AlertCircle, MessageCircle, RefreshCw, ArrowLeft, Clock } from 'lucide-react';
import { getWhatsAppSupportUrl, SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../../config';
import { supabaseUrl, supabaseAnonKey } from '../../lib/supabase';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const PaymentSuccessPage: React.FC = () => {
  const { paymentId } = useParams<{ paymentId: string }>();
  const navigate = useNavigate();

  const [isInvalidParam, setIsInvalidParam] = useState(false);
  const [pollStatus, setPollStatus] = useState<'polling' | 'failed_or_expired' | 'timeout' | 'error'>('polling');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);

  // Maximum attempts: 40 * 3s = 120s (2 minutes)
  const MAX_ATTEMPTS = 40;
  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);

  const shortReference = paymentId ? paymentId.substring(0, 8).toUpperCase() : 'UNKNOWN';

  // `verify` asks Bachs directly (and unlocks if Bachs says the charge
  // succeeded, even when the webhook is late). `poll` only reads our own row,
  // so the 3-second loop stays cheap.
  const checkStatus = async (mode: 'verify' | 'poll' = 'verify') => {
    if (!paymentId || !UUID_REGEX.test(paymentId)) {
      setIsInvalidParam(true);
      return;
    }

    if (!supabaseUrl || !supabaseAnonKey) {
      setPollStatus('error');
      setErrorMessage('Database configuration is missing.');
      return;
    }

    const endpoint = `${supabaseUrl}/functions/v1/${mode === 'verify' ? 'verify-payment' : 'payment-status'}`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': supabaseAnonKey,
        },
        body: JSON.stringify({ payment_id: paymentId }),
      });

      if (response.status === 404) {
        setPollStatus('error');
        setErrorMessage('Payment record not found.');
        return;
      }

      if (!response.ok) {
        // Transient network / server glitch; keep polling unless attempts exceed
        return;
      }

      const data = await response.json();

      if (data.status === 'paid' && data.access_token) {
        // Save access token securely in session storage
        try {
          sessionStorage.setItem('mysoulmates_access_token', data.access_token);
        } catch {
          // ignore
        }
        // Redirect directly to the secure token access route
        navigate(`/access/${data.access_token}`, { replace: true });
        return;
      }

      if (data.status === 'failed' || data.status === 'expired') {
        setPollStatus('failed_or_expired');
        return;
      }

      // If pending or needs_review, continue polling
    } catch (err) {
      console.warn('Network issue during payment verification poll:', err);
    }
  };

  useEffect(() => {
    if (!paymentId || !UUID_REGEX.test(paymentId)) {
      setIsInvalidParam(true);
      return;
    }

    // Initial check immediately, straight against Bachs.
    checkStatus('verify');

    // Poll every 3 seconds
    pollTimerRef.current = setInterval(() => {
      setAttempts(prev => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          setPollStatus('timeout');
        } else {
          checkStatus('poll');
        }
        return next;
      });
    }, 3000);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, [paymentId]);

  const handleCheckAgain = () => {
    setPollStatus('polling');
    setAttempts(0);
    checkStatus('verify');

    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(() => {
      setAttempts(prev => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          setPollStatus('timeout');
        } else {
          checkStatus('poll');
        }
        return next;
      });
    }, 3000);
  };

  if (isInvalidParam) {
    return (
      <div className="app-shell items-center justify-center bg-ivory px-5 py-16 sm:px-6">
        <div className="surface mx-auto w-full max-w-md space-y-6 p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">
            <AlertCircle className="h-6 w-6" />
          </span>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
              Invalid payment reference
            </h1>
            <p className="text-[0.875rem] leading-relaxed text-ink-muted">
              The payment reference provided is invalid or corrupted.
            </p>
          </div>
          <Link to="/payment" className="btn-primary w-full">
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to plans
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell bg-ivory paper">
      <header className="app-bar">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-gold-soft">
              <Heart className="h-4 w-4 fill-current stroke-none" />
            </span>
            <span className="font-display text-[1.25rem] font-semibold tracking-[-0.02em] text-ink">
              MySoulmates
            </span>
          </Link>

          <span className="flex items-center gap-2 text-[0.75rem] font-medium text-ink-faint">
            <Lock className="h-3 w-3 text-trust" />
            Secure verification
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="surface animate-settle space-y-6 p-6 text-center sm:p-8">
          {/* POLLING */}
          {pollStatus === 'polling' && (
            <>
              <div className="relative mx-auto flex h-16 w-16 items-center justify-center">
                <span className="absolute inset-0 rounded-full border-4 border-sunken" />
                <span className="absolute inset-0 animate-spin rounded-full border-4 border-brand border-t-transparent" />
                <Lock className="h-6 w-6 text-brand" />
              </div>

              <div className="space-y-2">
                <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
                  Confirming your payment…
                </h1>
                <p className="text-[0.875rem] leading-relaxed text-ink-muted">
                  We are securely confirming your transaction with Bachs. This usually takes just a
                  few seconds.
                </p>
              </div>

              <p className="flex items-center justify-center gap-2 rounded-sm border border-hairline bg-sunken px-4 py-3 text-[0.75rem] text-ink-muted">
                <Clock className="h-3.5 w-3.5 text-ink-faint" />
                Checking payment confirmation… (attempt {attempts + 1})
              </p>
            </>
          )}

          {/* FAILED / EXPIRED */}
          {pollStatus === 'failed_or_expired' && (
            <>
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand">
                <AlertCircle className="h-6 w-6" />
              </span>

              <div className="space-y-2">
                <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
                  Payment not completed
                </h1>
                <p className="text-[0.875rem] leading-relaxed text-ink-muted">
                  The payment session was cancelled, expired, or was not completed. No charges were
                  confirmed.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <Link to="/payment" className="btn-primary w-full">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Choose a plan again
                </Link>

                <a
                  href={getWhatsAppSupportUrl(
                    `Hello MySoulmates Team, my payment with reference ${shortReference} showed not completed.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary w-full"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-trust" />
                  Contact support on WhatsApp
                </a>
              </div>
            </>
          )}

          {/* TIMEOUT */}
          {pollStatus === 'timeout' && (
            <>
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold-soft text-gold">
                <Clock className="h-6 w-6" />
              </span>

              <div className="space-y-2">
                <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
                  Confirmation in progress
                </h1>
                <p className="text-[0.875rem] leading-relaxed text-ink-muted">
                  Your payment is taking longer than usual to confirm. This can take a few minutes
                  depending on bank network speeds.
                </p>
              </div>

              <div className="space-y-2 rounded-md border border-gold-line bg-gold-soft p-4 text-left text-[0.75rem]">
                <p className="font-semibold text-ink">Please do not pay again.</p>
                <p className="leading-relaxed text-ink-soft">
                  If your bank has debited you, message us directly on WhatsApp with this reference
                  code:
                </p>
                <p className="rounded-xs border border-gold-line bg-raised p-2 text-center font-mono text-[0.875rem] font-bold tracking-[0.12em] text-ink">
                  {shortReference}
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <a
                  href={getWhatsAppSupportUrl(
                    `Hello MySoulmates Team, my payment is taking longer to confirm. My reference is ${shortReference}.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary w-full"
                >
                  <MessageCircle className="h-4 w-4" />
                  Message us on WhatsApp ({shortReference})
                </a>

                <button type="button" onClick={handleCheckAgain} className="btn-secondary w-full">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Check again
                </button>
              </div>
            </>
          )}

          {/* ERROR */}
          {pollStatus === 'error' && (
            <>
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand">
                <AlertCircle className="h-6 w-6" />
              </span>

              <div className="space-y-2">
                <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
                  Verification issue
                </h1>
                <p className="text-[0.875rem] leading-relaxed text-ink-muted">
                  {errorMessage || 'Unable to verify payment status.'}
                </p>
              </div>

              <Link to="/payment" className="btn-primary w-full">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to plans
              </Link>
            </>
          )}
        </div>
      </main>

      <footer className="border-t border-hairline bg-raised py-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-between gap-3 px-5 sm:px-6 text-[0.75rem] text-ink-faint sm:flex-row">
          <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
          <div className="flex items-center gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink">
              {SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ink"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
              Privacy
            </Link>
            <span>·</span>
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
