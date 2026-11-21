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

  const checkStatus = async () => {
    if (!paymentId || !UUID_REGEX.test(paymentId)) {
      setIsInvalidParam(true);
      return;
    }

    if (!supabaseUrl || !supabaseAnonKey) {
      setPollStatus('error');
      setErrorMessage('Database configuration is missing.');
      return;
    }

    const endpoint = `${supabaseUrl}/functions/v1/payment-status`;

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

    // Initial check immediately
    checkStatus();

    // Poll every 3 seconds
    pollTimerRef.current = setInterval(() => {
      setAttempts(prev => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          setPollStatus('timeout');
        } else {
          checkStatus();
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
    checkStatus();

    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(() => {
      setAttempts(prev => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          setPollStatus('timeout');
        } else {
          checkStatus();
        }
        return next;
      });
    }, 3000);
  };

  if (isInvalidParam) {
    return (
      <div className="min-h-screen bg-[#FAF7F5] flex flex-col justify-center items-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl p-8 border border-stone-200 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
          <h2 className="font-serif text-2xl font-bold text-stone-900">Invalid Payment Reference</h2>
          <p className="text-xs sm:text-sm text-stone-600">
            The payment reference provided is invalid or corrupted.
          </p>
          <Link
            to="/payment"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-900 text-white font-semibold text-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Plans</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F5] flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#FAF7F5]/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-serif text-xl font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-0.5">.com.ng</span>
            </span>
          </Link>

          <span className="text-xs font-medium text-stone-500 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>Secure Verification</span>
          </span>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-md mx-auto w-full px-4 py-12 flex-1 flex flex-col justify-center">
        <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6 text-center">
          {/* POLLING STATE */}
          {pollStatus === 'polling' && (
            <>
              <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-4 border-amber-100" />
                <div className="absolute inset-0 rounded-full border-4 border-rose-900 border-t-transparent animate-spin" />
                <Lock className="w-6 h-6 text-rose-950" />
              </div>

              <div className="space-y-2">
                <h1 className="font-serif text-2xl font-bold text-stone-950">
                  Confirming your payment…
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  We are securely confirming your transaction with Bachs. This usually takes just a few seconds.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-stone-500 text-xs flex items-center justify-center gap-2">
                <Clock className="w-3.5 h-3.5 text-stone-400" />
                <span>Checking payment confirmation… (Attempt {attempts + 1})</span>
              </div>
            </>
          )}

          {/* FAILED OR EXPIRED STATE */}
          {pollStatus === 'failed_or_expired' && (
            <>
              <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h1 className="font-serif text-2xl font-bold text-stone-950">
                  Payment Not Completed
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  The payment session was cancelled, expired, or was not completed. No charges were confirmed.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <Link
                  to="/payment"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Choose a plan again</span>
                </Link>

                <a
                  href={getWhatsAppSupportUrl(`Hello MySoulmates Team, my payment with reference ${shortReference} showed not completed.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-stone-200 text-stone-700 font-semibold text-xs hover:bg-stone-50 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Contact support on WhatsApp</span>
                </a>
              </div>
            </>
          )}

          {/* TIMEOUT STATE (> 2 minutes) */}
          {pollStatus === 'timeout' && (
            <>
              <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-800 mx-auto flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h1 className="font-serif text-2xl font-bold text-stone-950">
                  Confirmation In Progress
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Your payment is taking longer than usual to confirm. This can take a few minutes depending on bank network speeds.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 text-stone-800 text-xs text-left space-y-2">
                <p className="font-semibold text-amber-950">
                  Please do not pay again.
                </p>
                <p className="text-stone-700 leading-relaxed">
                  If your bank has debited you, message us directly on WhatsApp with this reference code:
                </p>
                <p className="font-mono font-bold text-sm bg-white p-2 rounded border border-amber-200 text-center text-stone-950 tracking-wider">
                  {shortReference}
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <a
                  href={getWhatsAppSupportUrl(
                    `Hello MySoulmates Team, my payment is taking longer to confirm. My reference is ${shortReference}.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors"
                >
                  <MessageCircle className="w-4 h-4 text-emerald-300" />
                  <span>Message Us on WhatsApp ({shortReference})</span>
                </a>

                <button
                  type="button"
                  onClick={handleCheckAgain}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-stone-200 text-stone-700 font-semibold text-xs hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Check again</span>
                </button>
              </div>
            </>
          )}

          {/* GENERIC ERROR STATE */}
          {pollStatus === 'error' && (
            <>
              <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h1 className="font-serif text-2xl font-bold text-stone-950">
                  Verification Issue
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  {errorMessage || 'Unable to verify payment status.'}
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <Link
                  to="/payment"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 text-white font-semibold text-xs"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Plans</span>
                </Link>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
        <div className="max-w-4xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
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
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
