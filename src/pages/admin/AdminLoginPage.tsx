import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Heart,
  Lock,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  Copy,
  Check,
  LogOut,
  Smartphone,
  KeyRound
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { getAdminWhoami } from '../../services/adminService';

type AuthStep = 'login' | 'challenge' | 'enroll';

export const AdminLoginPage: React.FC = () => {
  const navigate = useNavigate();

  // Screen / flow state
  const [step, setStep] = useState<AuthStep>('login');
  const [isCheckingInitialSession, setIsCheckingInitialSession] = useState(true);

  // Password login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // MFA Challenge state
  const [factorId, setFactorId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const otpInputRef = useRef<HTMLInputElement | null>(null);

  // MFA Enrollment state
  const [qrCodeUri, setQrCodeUri] = useState<string | null>(null);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  // Double submit guard
  const isSubmittingRef = useRef(false);

  // Clear sensitive temporary state on unmount
  useEffect(() => {
    return () => {
      setQrCodeUri(null);
      setEnrollSecret(null);
      setOtpCode('');
    };
  }, []);

  // Check existing session on load
  useEffect(() => {
    let isMounted = true;

    async function checkExistingSession() {
      if (!supabaseAdmin) {
        if (isMounted) setIsCheckingInitialSession(false);
        return;
      }

      const { data: sessionData } = await supabaseAdmin.auth.getSession();
      if (!sessionData?.session) {
        if (isMounted) setIsCheckingInitialSession(false);
        return;
      }

      // Check MFA Assurance Level
      const { data: mfaData, error: mfaError } =
        await supabaseAdmin.auth.mfa.getAuthenticatorAssuranceLevel();

      if (mfaError || !isMounted) {
        if (isMounted) setIsCheckingInitialSession(false);
        return;
      }

      if (mfaData?.currentLevel === 'aal2') {
        const res = await getAdminWhoami();
        if (res.data && isMounted) {
          navigate('/admin/dashboard', { replace: true });
          return;
        }
        if (isMounted) {
          await supabaseAdmin.auth.signOut().catch(() => {});
          setIsCheckingInitialSession(false);
        }
        return;
      }

      if (mfaData?.currentLevel === 'aal1' && mfaData?.nextLevel === 'aal2') {
        // Factor already exists, prompt for 6-digit code
        const factorsRes = await supabaseAdmin.auth.mfa.listFactors();
        const verifiedFactor = (factorsRes.data?.totp || factorsRes.data?.all || []).find(
          (f) => f.status === 'verified' && f.factor_type === 'totp'
        );

        if (verifiedFactor && isMounted) {
          setFactorId(verifiedFactor.id);
          setStep('challenge');
          setIsCheckingInitialSession(false);
          return;
        }
      }

      if (mfaData?.currentLevel === 'aal1' && mfaData?.nextLevel === 'aal1') {
        // No verified factor, start enrollment flow
        if (isMounted) {
          setStep('enroll');
          setIsCheckingInitialSession(false);
          await initEnrollment();
        }
        return;
      }

      if (isMounted) {
        setIsCheckingInitialSession(false);
      }
    }

    checkExistingSession();

    return () => {
      isMounted = false;
    };
  }, [navigate]);

  // Focus OTP input when challenge or enroll step appears
  useEffect(() => {
    if (step === 'challenge' || step === 'enroll') {
      setTimeout(() => {
        otpInputRef.current?.focus();
      }, 100);
    }
  }, [step]);

  // Clean unverified factors and start enrollment
  const initEnrollment = async () => {
    if (!supabaseAdmin) return;
    setIsEnrolling(true);
    setErrorMessage(null);

    try {
      // 1. Remove any leftover UNVERIFIED totp factors
      const factorsRes = await supabaseAdmin.auth.mfa.listFactors();
      const allFactors = factorsRes.data?.totp || factorsRes.data?.all || [];
      const unverified = allFactors.filter(
        (f) => f.status === 'unverified' && f.factor_type === 'totp'
      );

      for (const factor of unverified) {
        await supabaseAdmin.auth.mfa.unenroll({ factorId: factor.id }).catch(() => {});
      }

      // 2. Enroll a fresh TOTP factor
      const enrollRes = await supabaseAdmin.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Admin Authenticator',
      });

      if (enrollRes.error || !enrollRes.data) {
        setErrorMessage(enrollRes.error?.message || 'Unable to initialize authenticator setup.');
        setIsEnrolling(false);
        return;
      }

      setFactorId(enrollRes.data.id);
      setQrCodeUri(enrollRes.data.totp.qr_code);
      setEnrollSecret(enrollRes.data.totp.secret);
      setIsEnrolling(false);
    } catch {
      setErrorMessage('Failed to configure two-step verification. Please try again.');
      setIsEnrolling(false);
    }
  };

  // Sign out helper for MFA screens
  const handleSignOut = async () => {
    if (!supabaseAdmin) return;
    setIsLoading(true);
    try {
      await supabaseAdmin.auth.signOut();
    } catch {
      // Ignore
    } finally {
      setStep('login');
      setEmail('');
      setPassword('');
      setOtpCode('');
      setFactorId(null);
      setQrCodeUri(null);
      setEnrollSecret(null);
      setErrorMessage(null);
      setIsLoading(false);
      isSubmittingRef.current = false;
    }
  };

  // 1. Password Login Handler
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;

    setErrorMessage(null);
    setIsLoading(true);
    isSubmittingRef.current = true;

    if (!supabaseAdmin) {
      setErrorMessage('Database connection not available.');
      setIsLoading(false);
      isSubmittingRef.current = false;
      return;
    }

    try {
      const { data: authData, error: authError } = await supabaseAdmin.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authError || !authData.session) {
        setErrorMessage('Incorrect email or password.');
        setIsLoading(false);
        isSubmittingRef.current = false;
        return;
      }

      // Check Authenticator Assurance Level
      const { data: mfaData, error: mfaError } =
        await supabaseAdmin.auth.mfa.getAuthenticatorAssuranceLevel();

      if (mfaError) {
        setErrorMessage('Unable to verify security status. Please try again.');
        setIsLoading(false);
        isSubmittingRef.current = false;
        return;
      }

      // Case A: currentLevel is already aal2
      if (mfaData.currentLevel === 'aal2') {
        const whoamiRes = await getAdminWhoami();
        if (whoamiRes.status === 401 || whoamiRes.status === 403 || !whoamiRes.data) {
          await supabaseAdmin.auth.signOut().catch(() => {});
          setErrorMessage('You are not authorized.');
          setIsLoading(false);
          isSubmittingRef.current = false;
          return;
        }
        navigate('/admin/dashboard', { replace: true });
        return;
      }

      // Case B: currentLevel 'aal1' and nextLevel 'aal2' (factor exists)
      if (mfaData.currentLevel === 'aal1' && mfaData.nextLevel === 'aal2') {
        const factorsRes = await supabaseAdmin.auth.mfa.listFactors();
        const verifiedFactor = (factorsRes.data?.totp || factorsRes.data?.all || []).find(
          (f) => f.status === 'verified' && f.factor_type === 'totp'
        );

        if (!verifiedFactor) {
          // If no verified factor found despite nextLevel aal2, route to enrollment
          setStep('enroll');
          setIsLoading(false);
          isSubmittingRef.current = false;
          await initEnrollment();
          return;
        }

        setFactorId(verifiedFactor.id);
        setStep('challenge');
        setIsLoading(false);
        isSubmittingRef.current = false;
        return;
      }

      // Case C: currentLevel 'aal1' and nextLevel 'aal1' (no verified factor yet)
      if (mfaData.currentLevel === 'aal1' && mfaData.nextLevel === 'aal1') {
        setStep('enroll');
        setIsLoading(false);
        isSubmittingRef.current = false;
        await initEnrollment();
        return;
      }

      setIsLoading(false);
      isSubmittingRef.current = false;
    } catch {
      setErrorMessage('Unable to log in. Please check your connection.');
      setIsLoading(false);
      isSubmittingRef.current = false;
    }
  };

  // 2. Verify MFA Code (for both Challenge and Enrollment)
  const verifyMfaCode = async (codeToVerify: string) => {
    if (isVerifyingOtp || isSubmittingRef.current) return;
    if (!supabaseAdmin || !factorId) {
      setErrorMessage('Security session expired. Please sign in again.');
      return;
    }

    const cleanCode = codeToVerify.trim();
    if (cleanCode.length !== 6) return;

    setErrorMessage(null);
    setIsVerifyingOtp(true);
    isSubmittingRef.current = true;

    try {
      // 1. Create challenge
      const challengeRes = await supabaseAdmin.auth.mfa.challenge({ factorId });
      if (challengeRes.error || !challengeRes.data?.id) {
        setErrorMessage('Incorrect code. Try again.');
        setOtpCode('');
        setIsVerifyingOtp(false);
        isSubmittingRef.current = false;
        otpInputRef.current?.focus();
        return;
      }

      // 2. Verify challenge with code
      const verifyRes = await supabaseAdmin.auth.mfa.verify({
        factorId,
        challengeId: challengeRes.data.id,
        code: cleanCode,
      });

      if (verifyRes.error || !verifyRes.data) {
        setErrorMessage('Incorrect code. Try again.');
        setOtpCode('');
        setIsVerifyingOtp(false);
        isSubmittingRef.current = false;
        otpInputRef.current?.focus();
        return;
      }

      // 3. Re-check assurance level (must be aal2)
      const aalRes = await supabaseAdmin.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalRes.error || aalRes.data?.currentLevel !== 'aal2') {
        setErrorMessage('Security verification could not be confirmed. Please try again.');
        setOtpCode('');
        setIsVerifyingOtp(false);
        isSubmittingRef.current = false;
        otpInputRef.current?.focus();
        return;
      }

      // Clear secrets and code from state
      setQrCodeUri(null);
      setEnrollSecret(null);
      setOtpCode('');

      // 4. Verify admin authorization via whoami
      const whoamiRes = await getAdminWhoami();
      if (whoamiRes.status === 401 || whoamiRes.status === 403 || !whoamiRes.data) {
        await supabaseAdmin.auth.signOut().catch(() => {});
        setErrorMessage('You are not authorized.');
        setStep('login');
        setIsVerifyingOtp(false);
        isSubmittingRef.current = false;
        return;
      }

      // Proceed to admin dashboard
      navigate('/admin/dashboard', { replace: true });
    } catch {
      setErrorMessage('Incorrect code. Try again.');
      setOtpCode('');
      setIsVerifyingOtp(false);
      isSubmittingRef.current = false;
      otpInputRef.current?.focus();
    }
  };

  const handleOtpInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
    setOtpCode(val);
    if (val.length === 6 && !isVerifyingOtp && !isSubmittingRef.current) {
      verifyMfaCode(val);
    }
  };

  const handleOtpFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.length === 6) {
      verifyMfaCode(otpCode);
    }
  };

  const handleCopySecret = async () => {
    if (!enrollSecret) return;
    try {
      await navigator.clipboard.writeText(enrollSecret);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // Fallback
    }
  };

  if (isCheckingInitialSession) {
    return (
      <div className="min-h-screen bg-[#F5F3F0] flex items-center justify-center p-4">
        <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F3F0] flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      <div className="flex-1 flex flex-col justify-center items-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6">
          
          {/* Brand Header */}
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-rose-900 flex items-center justify-center text-amber-300 mx-auto shadow-sm">
              <Heart className="w-6 h-6 fill-amber-300 stroke-amber-300" />
            </div>
            <h1 className="font-serif text-2xl font-bold text-stone-950">
              MySoulmates Admin
            </h1>
            <p className="text-xs text-stone-500">
              Confidential matchmaking desk portal
            </p>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 1: EMAIL & PASSWORD LOGIN                                          */}
          {/* ========================================================================= */}
          {step === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@mysoulmates.com.ng"
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className={`w-full py-3.5 px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer ${
                  isLoading
                    ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                    : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-98'
                }`}
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                    <span>Verifying credentials...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 text-amber-300" />
                    <span>Sign In to Admin</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 2: TWO-STEP VERIFICATION (EXISTING FACTOR)                          */}
          {/* ========================================================================= */}
          {step === 'challenge' && (
            <div className="space-y-5">
              <div className="text-center space-y-1">
                <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-900 mx-auto flex items-center justify-center mb-2">
                  <ShieldCheck className="w-5 h-5 text-rose-800" />
                </div>
                <h2 className="font-serif text-lg font-bold text-stone-900">
                  Two-step verification
                </h2>
                <p className="text-xs text-stone-600">
                  Enter the 6-digit code from your authenticator app.
                </p>
              </div>

              <form onSubmit={handleOtpFormSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 text-center">
                    6-Digit Security Code
                  </label>
                  <input
                    ref={otpInputRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={handleOtpInputChange}
                    disabled={isVerifyingOtp}
                    placeholder="000000"
                    className="w-full tracking-[0.4em] text-center font-mono text-2xl py-3 px-4 rounded-xl border border-stone-300 bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 disabled:opacity-50"
                  />
                </div>

                <button
                  type="submit"
                  disabled={otpCode.length !== 6 || isVerifyingOtp}
                  className={`w-full py-3.5 px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md ${
                    otpCode.length !== 6 || isVerifyingOtp
                      ? 'bg-stone-200 text-stone-400 cursor-not-allowed'
                      : 'bg-rose-900 hover:bg-rose-950 text-white cursor-pointer active:scale-98'
                  }`}
                >
                  {isVerifyingOtp ? (
                    <>
                      <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                      <span>Verifying code...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 text-amber-300" />
                      <span>Verify and Continue</span>
                    </>
                  )}
                </button>
              </form>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-rose-900 font-medium transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SCREEN 3: SET UP TWO-STEP VERIFICATION (ENROLLMENT)                        */}
          {/* ========================================================================= */}
          {step === 'enroll' && (
            <div className="space-y-5">
              <div className="text-center space-y-1">
                <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-900 mx-auto flex items-center justify-center mb-2">
                  <Smartphone className="w-5 h-5 text-rose-800" />
                </div>
                <h2 className="font-serif text-lg font-bold text-stone-900">
                  Set up two-step verification
                </h2>
                <p className="text-xs text-stone-600">
                  Protect your matchmaking desk account with an authenticator app.
                </p>
              </div>

              {isEnrolling ? (
                <div className="py-8 text-center space-y-3">
                  <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs text-stone-600">Generating secure two-step factor…</p>
                </div>
              ) : (
                <>
                  {/* Numbered instructions */}
                  <ol className="text-xs text-stone-700 space-y-2 list-decimal list-inside bg-stone-50 p-3.5 rounded-xl border border-stone-200/80">
                    <li className="leading-relaxed">
                      Install <strong className="text-stone-900">Google Authenticator</strong> or{' '}
                      <strong className="text-stone-900">Microsoft Authenticator</strong> on your phone.
                    </li>
                    <li className="leading-relaxed">
                      Scan this QR code.
                    </li>
                    <li className="leading-relaxed">
                      Type the 6-digit code it shows.
                    </li>
                  </ol>

                  {/* QR Code as <img> (never dangerouslySetInnerHTML) */}
                  {qrCodeUri && (
                    <div className="flex flex-col items-center justify-center p-3 bg-white border border-stone-200 rounded-xl shadow-inner">
                      <img
                        src={qrCodeUri}
                        alt="Authenticator QR Code"
                        className="w-48 h-48 object-contain"
                      />
                    </div>
                  )}

                  {/* Setup key in monospace box with Copy button */}
                  {enrollSecret && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-stone-500 font-medium">
                        <span className="flex items-center gap-1">
                          <KeyRound className="w-3 h-3 text-amber-700" />
                          <span>Setup key:</span>
                        </span>
                        <button
                          type="button"
                          onClick={handleCopySecret}
                          className="inline-flex items-center gap-1 text-xs text-rose-900 hover:text-rose-950 font-semibold cursor-pointer"
                        >
                          {copiedKey ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span className="text-emerald-700">Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy key</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="p-2.5 bg-stone-100 rounded-lg border border-stone-300/80 font-mono text-xs text-stone-900 text-center tracking-wider break-all select-all">
                        {enrollSecret}
                      </div>

                      <p className="text-[11px] text-stone-500 leading-snug pt-1">
                        If you cannot scan the code, type this key into the app. Keep a copy of this key in a password manager. It is your backup if you lose your phone.
                      </p>
                    </div>
                  )}

                  {/* 6-digit code form */}
                  <form onSubmit={handleOtpFormSubmit} className="space-y-4 pt-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 text-center">
                        Enter 6-Digit Code
                      </label>
                      <input
                        ref={otpInputRef}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otpCode}
                        onChange={handleOtpInputChange}
                        disabled={isVerifyingOtp}
                        placeholder="000000"
                        className="w-full tracking-[0.4em] text-center font-mono text-2xl py-3 px-4 rounded-xl border border-stone-300 bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 disabled:opacity-50"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={otpCode.length !== 6 || isVerifyingOtp}
                      className={`w-full py-3.5 px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md ${
                        otpCode.length !== 6 || isVerifyingOtp
                          ? 'bg-stone-200 text-stone-400 cursor-not-allowed'
                          : 'bg-rose-900 hover:bg-rose-950 text-white cursor-pointer active:scale-98'
                      }`}
                    >
                      {isVerifyingOtp ? (
                        <>
                          <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                          <span>Verifying factor...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 text-amber-300" />
                          <span>Verify and continue</span>
                        </>
                      )}
                    </button>
                  </form>
                </>
              )}

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-rose-900 font-medium transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}

          {/* Security note */}
          <div className="pt-2 text-center text-[11px] text-stone-400">
            Internal team access only · All actions are audit logged
          </div>
        </div>
      </div>

      <footer className="py-4 text-center text-xs text-stone-400">
        MySoulmates.com.ng · Admin Gateway
      </footer>
    </div>
  );
};

export default AdminLoginPage;
