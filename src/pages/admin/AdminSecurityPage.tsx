import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Smartphone,
  Plus,
  Trash2,
  AlertCircle,
  Copy,
  Check,
  X,
  KeyRound,
  ShieldAlert,
  Clock,
  RefreshCw
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';

interface TotpFactor {
  id: string;
  friendly_name?: string;
  factor_type: string;
  status: 'verified' | 'unverified';
  created_at: string;
  updated_at?: string;
}

export const AdminSecurityPage: React.FC = () => {
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Add Device Modal / Enrollment State
  const [isAddingDevice, setIsAddingDevice] = useState(false);
  const [enrollFriendlyName, setEnrollFriendlyName] = useState('');
  const [enrollFactorId, setEnrollFactorId] = useState<string | null>(null);
  const [enrollQrUri, setEnrollQrUri] = useState<string | null>(null);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [isInitializingEnrollment, setIsInitializingEnrollment] = useState(false);
  const [enrollOtpCode, setEnrollOtpCode] = useState('');
  const [isVerifyingEnrollOtp, setIsVerifyingEnrollOtp] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const isSubmittingEnrollRef = useRef(false);

  // Factor Removal Confirmation State
  const [factorToDelete, setFactorToDelete] = useState<TotpFactor | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Load factors on mount
  const loadFactors = async () => {
    if (!supabaseAdmin) return;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await supabaseAdmin.auth.mfa.listFactors();
      if (res.error) {
        setErrorMessage(res.error.message || 'Unable to load security factors.');
        setIsLoading(false);
        return;
      }

      const all = (res.data?.totp || res.data?.all || []) as TotpFactor[];
      // Keep only verified totp factors in list
      const verified = all.filter(
        (f) => f.status === 'verified' && f.factor_type === 'totp'
      );
      setFactors(verified);
      setIsLoading(false);
    } catch {
      setErrorMessage('Failed to load authenticator devices.');
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadFactors();
  }, []);

  // Clear secrets on unmount or modal close
  useEffect(() => {
    return () => {
      setEnrollQrUri(null);
      setEnrollSecret(null);
      setEnrollOtpCode('');
    };
  }, []);

  // Focus input when enrollment is ready
  useEffect(() => {
    if (enrollFactorId && isAddingDevice) {
      setTimeout(() => {
        otpInputRef.current?.focus();
      }, 100);
    }
  }, [enrollFactorId, isAddingDevice]);

  // Start "Add another device" flow
  const handleStartAddDevice = async () => {
    if (!supabaseAdmin) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsAddingDevice(true);
    setIsInitializingEnrollment(true);
    setEnrollFriendlyName(
      factors.length === 0
        ? 'Primary Authenticator'
        : `Backup Authenticator ${factors.length + 1}`
    );

    try {
      // 1. Clean up leftover unverified factors first
      const listRes = await supabaseAdmin.auth.mfa.listFactors();
      const all = (listRes.data?.totp || listRes.data?.all || []) as TotpFactor[];
      const unverified = all.filter((f) => f.status === 'unverified');

      for (const f of unverified) {
        await supabaseAdmin.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
      }

      // 2. Call enroll
      const friendlyName =
        factors.length === 0
          ? 'Primary Authenticator'
          : `Backup Authenticator ${factors.length + 1}`;

      const enrollRes = await supabaseAdmin.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName,
      });

      if (enrollRes.error || !enrollRes.data) {
        setErrorMessage(enrollRes.error?.message || 'Unable to begin device enrollment.');
        setIsAddingDevice(false);
        setIsInitializingEnrollment(false);
        return;
      }

      setEnrollFactorId(enrollRes.data.id);
      setEnrollQrUri(enrollRes.data.totp.qr_code);
      setEnrollSecret(enrollRes.data.totp.secret);
      setIsInitializingEnrollment(false);
    } catch {
      setErrorMessage('Could not initiate device setup.');
      setIsAddingDevice(false);
      setIsInitializingEnrollment(false);
    }
  };

  const handleCancelAddDevice = async () => {
    // If factor was enrolled but unverified, clean it up
    if (supabaseAdmin && enrollFactorId) {
      await supabaseAdmin.auth.mfa.unenroll({ factorId: enrollFactorId }).catch(() => {});
    }
    setIsAddingDevice(false);
    setEnrollFactorId(null);
    setEnrollQrUri(null);
    setEnrollSecret(null);
    setEnrollOtpCode('');
    isSubmittingEnrollRef.current = false;
  };

  // Verify code for new device
  const verifyEnrollmentCode = async (codeToVerify: string) => {
    if (isVerifyingEnrollOtp || isSubmittingEnrollRef.current) return;
    if (!supabaseAdmin || !enrollFactorId) return;

    const cleanCode = codeToVerify.trim();
    if (cleanCode.length !== 6) return;

    setErrorMessage(null);
    setIsVerifyingEnrollOtp(true);
    isSubmittingEnrollRef.current = true;

    try {
      // 1. Challenge
      const challengeRes = await supabaseAdmin.auth.mfa.challenge({
        factorId: enrollFactorId,
      });

      if (challengeRes.error || !challengeRes.data?.id) {
        setErrorMessage('Incorrect code. Try again.');
        setEnrollOtpCode('');
        setIsVerifyingEnrollOtp(false);
        isSubmittingEnrollRef.current = false;
        otpInputRef.current?.focus();
        return;
      }

      // 2. Verify
      const verifyRes = await supabaseAdmin.auth.mfa.verify({
        factorId: enrollFactorId,
        challengeId: challengeRes.data.id,
        code: cleanCode,
      });

      if (verifyRes.error || !verifyRes.data) {
        setErrorMessage('Incorrect code. Try again.');
        setEnrollOtpCode('');
        setIsVerifyingEnrollOtp(false);
        isSubmittingEnrollRef.current = false;
        otpInputRef.current?.focus();
        return;
      }

      // Success: Clear secrets from state immediately
      setEnrollQrUri(null);
      setEnrollSecret(null);
      setEnrollOtpCode('');
      setIsAddingDevice(false);
      setIsVerifyingEnrollOtp(false);
      isSubmittingEnrollRef.current = false;
      setSuccessMessage('Authenticator device registered successfully.');

      // Refresh factors
      await loadFactors();
    } catch {
      setErrorMessage('Incorrect code. Try again.');
      setEnrollOtpCode('');
      setIsVerifyingEnrollOtp(false);
      isSubmittingEnrollRef.current = false;
      otpInputRef.current?.focus();
    }
  };

  const handleEnrollOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
    setEnrollOtpCode(val);
    if (val.length === 6 && !isVerifyingEnrollOtp && !isSubmittingEnrollRef.current) {
      verifyEnrollmentCode(val);
    }
  };

  const handleEnrollFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (enrollOtpCode.length === 6) {
      verifyEnrollmentCode(enrollOtpCode);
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

  // Factor Removal Flow
  const handleInitiateRemove = (factor: TotpFactor) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    // Rule: Block removal of the ONLY verified factor
    if (factors.length <= 1) {
      setErrorMessage('You cannot remove your only authenticator. Add another device first.');
      return;
    }

    setFactorToDelete(factor);
  };

  const handleConfirmRemove = async () => {
    if (!supabaseAdmin || !factorToDelete) return;
    if (factors.length <= 1) {
      setErrorMessage('You cannot remove your only authenticator. Add another device first.');
      setFactorToDelete(null);
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const res = await supabaseAdmin.auth.mfa.unenroll({
        factorId: factorToDelete.id,
      });

      if (res.error) {
        setErrorMessage(res.error.message || 'Unable to remove authenticator device.');
        setIsDeleting(false);
        setFactorToDelete(null);
        return;
      }

      setSuccessMessage(`Device "${factorToDelete.friendly_name || 'Authenticator'}" removed.`);
      setFactorToDelete(null);
      setIsDeleting(false);
      await loadFactors();
    } catch {
      setErrorMessage('Failed to remove device.');
      setIsDeleting(false);
      setFactorToDelete(null);
    }
  };

  const formatFactorDate = (isoString: string) => {
    try {
      return new Date(isoString).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
            Security & Authentication
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
            Two-Step Verification
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Manage your registered authenticator devices for high-assurance admin access.
          </p>
        </div>

        <button
          type="button"
          onClick={loadFactors}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
          title="Refresh factor list"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Global Alerts */}
      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-start gap-3 shadow-sm">
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{errorMessage}</div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-500 hover:text-rose-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-3 shadow-sm">
          <Check className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{successMessage}</div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-500 hover:text-emerald-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Security Status Card */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-stone-100">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-stone-900 text-base">
                  Two-step verification:
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                  On
                </span>
              </div>
              <p className="text-xs text-stone-500 mt-0.5">
                All admin sessions require time-based authenticator codes (TOTP AAL2).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartAddDevice}
            disabled={isAddingDevice}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs sm:text-sm font-semibold transition-all shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4 text-amber-300" />
            <span>Add another device</span>
          </button>
        </div>

        {/* Factors List */}
        <div className="space-y-3 pt-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-600">
            Registered Authenticator Devices ({factors.length})
          </h2>

          {isLoading ? (
            <div className="py-8 text-center text-xs text-stone-500">
              <div className="w-6 h-6 border-2 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              <span>Loading authenticator devices…</span>
            </div>
          ) : factors.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-stone-50 border border-stone-200 text-stone-500 text-xs">
              No verified factors found.
            </div>
          ) : (
            <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 overflow-hidden">
              {factors.map((factor, idx) => (
                <div
                  key={factor.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-stone-50/50 transition-colors"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700 shrink-0">
                      <Smartphone className="w-5 h-5 text-rose-900" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-stone-900">
                          {factor.friendly_name || `Authenticator #${idx + 1}`}
                        </span>
                        {idx === 0 && (
                          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200">
                            Primary
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-stone-500 mt-0.5">
                        <Clock className="w-3.5 h-3.5 text-stone-400" />
                        <span>Added {formatFactorDate(factor.created_at)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={() => handleInitiateRemove(factor)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 hover:text-rose-900 hover:bg-rose-50 transition-colors cursor-pointer border border-rose-200/80"
                      title={
                        factors.length <= 1
                          ? 'You cannot remove your only authenticator'
                          : 'Remove this device'
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* MODAL: ADD ANOTHER DEVICE (ENROLLMENT) */}
      {isAddingDevice && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-xl space-y-5 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-900 text-amber-300 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Register Backup Authenticator
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCancelAddDevice}
                className="text-stone-400 hover:text-stone-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isInitializingEnrollment ? (
              <div className="py-10 text-center space-y-3">
                <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-stone-600">Generating device pairing key…</p>
              </div>
            ) : (
              <>
                <ol className="text-xs text-stone-700 space-y-2 list-decimal list-inside bg-stone-50 p-3.5 rounded-xl border border-stone-200/80">
                  <li>
                    Open <strong className="text-stone-900">Google Authenticator</strong> or{' '}
                    <strong className="text-stone-900">Microsoft Authenticator</strong> on your phone.
                  </li>
                  <li>Scan this QR code with the app.</li>
                  <li>Enter the 6-digit verification code below.</li>
                </ol>

                {enrollQrUri && (
                  <div className="flex flex-col items-center justify-center p-3 bg-white border border-stone-200 rounded-xl shadow-inner">
                    <img
                      src={enrollQrUri}
                      alt="Authenticator QR Code"
                      className="w-44 h-44 object-contain"
                    />
                  </div>
                )}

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

                    <p className="text-[11px] text-stone-500 leading-snug">
                      If you cannot scan the code, type this key into the app. Keep a copy of this key in a password manager. It is your backup if you lose your phone.
                    </p>
                  </div>
                )}

                <form onSubmit={handleEnrollFormSubmit} className="space-y-4 pt-1">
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
                      value={enrollOtpCode}
                      onChange={handleEnrollOtpChange}
                      disabled={isVerifyingEnrollOtp}
                      placeholder="000000"
                      className="w-full tracking-[0.4em] text-center font-mono text-2xl py-3 px-4 rounded-xl border border-stone-300 bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 disabled:opacity-50"
                    />
                  </div>

                  <div className="flex items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={handleCancelAddDevice}
                      disabled={isVerifyingEnrollOtp}
                      className="flex-1 py-3 px-4 rounded-xl font-semibold text-xs border border-stone-300 text-stone-700 hover:bg-stone-50 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={enrollOtpCode.length !== 6 || isVerifyingEnrollOtp}
                      className={`flex-1 py-3 px-4 rounded-xl font-semibold text-xs text-white flex items-center justify-center gap-1.5 transition-all shadow-md ${
                        enrollOtpCode.length !== 6 || isVerifyingEnrollOtp
                          ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                          : 'bg-rose-900 hover:bg-rose-950 cursor-pointer active:scale-98'
                      }`}
                    >
                      {isVerifyingEnrollOtp ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                          <span>Verifying…</span>
                        </>
                      ) : (
                        <span>Verify & save device</span>
                      )}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM REMOVAL */}
      {factorToDelete && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 border border-stone-200 shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-700 mx-auto flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-lg font-bold text-stone-900">
                Remove Authenticator Device?
              </h3>
              <p className="text-xs text-stone-600">
                Are you sure you want to remove{' '}
                <strong className="text-stone-900">
                  {factorToDelete.friendly_name || 'this device'}
                </strong>
                ? You will no longer be able to use it to sign in to the matchmaking desk.
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setFactorToDelete(null)}
                disabled={isDeleting}
                className="flex-1 py-3 px-4 rounded-xl font-semibold text-xs border border-stone-300 text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemove}
                disabled={isDeleting}
                className="flex-1 py-3 px-4 rounded-xl font-semibold text-xs bg-rose-900 hover:bg-rose-950 text-white transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isDeleting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Removing…</span>
                  </>
                ) : (
                  <span>Yes, Remove Device</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminSecurityPage;
