import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { getAdminWhoami } from '../../services/adminService';
import { AdminLayout } from './AdminLayout';
import { AdminUser } from '../../types/admin';

interface AdminAuthGuardProps {
  children: (admin: AdminUser) => React.ReactNode;
}

export const AdminAuthGuard: React.FC<AdminAuthGuardProps> = ({ children }) => {
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(true);
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function checkAuth() {
      if (!supabaseAdmin) {
        if (isMounted) {
          setAuthError('Supabase client not initialized.');
          setIsLoading(false);
        }
        return;
      }

      const { data: sessionData } = await supabaseAdmin.auth.getSession();
      if (!sessionData?.session) {
        if (isMounted) {
          navigate('/admin', { replace: true });
        }
        return;
      }

      // MFA requirement: Current session must be at level 'aal2'
      const { data: mfaData, error: mfaError } =
        await supabaseAdmin.auth.mfa.getAuthenticatorAssuranceLevel();

      if (mfaError || mfaData?.currentLevel !== 'aal2') {
        if (isMounted) {
          navigate('/admin', { replace: true });
        }
        return;
      }

      // Check admin status against admin-api
      const res = await getAdminWhoami();
      if (!isMounted) return;

      if (res.status === 401 || res.status === 403 || !res.data) {
        await supabaseAdmin.auth.signOut().catch(() => {});
        setAuthError('You are not authorized.');
        setIsLoading(false);
        return;
      }

      setAdmin(res.data);
      setIsLoading(false);
    }

    checkAuth();

    // Subscribe to auth state changes to detect sign-out or session invalidation
    const { data: authListener } = supabaseAdmin?.auth.onAuthStateChange(
      (event) => {
        if (!isMounted) return;
        if (event === 'SIGNED_OUT') {
          navigate('/admin', { replace: true });
        } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          checkAuth();
        }
      }
    ) || { data: null };

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F5F3F0] flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm text-center space-y-4 max-w-sm w-full">
          <div className="w-10 h-10 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider">
            Verifying Admin Authorization…
          </p>
        </div>
      </div>
    );
  }

  if (authError || !admin) {
    return (
      <div className="min-h-screen bg-[#F5F3F0] flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 border border-rose-200 shadow-md text-center space-y-5 max-w-md w-full">
          <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-2xl font-bold text-stone-950">
              Access Restricted
            </h1>
            <p className="text-xs sm:text-sm text-stone-600">
              {authError || 'You are not authorized.'}
            </p>
          </div>
          <Link
            to="/admin"
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-stone-900 hover:bg-stone-950 text-white font-semibold text-xs transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Admin Login</span>
          </Link>
        </div>
      </div>
    );
  }

  return <AdminLayout admin={admin}>{children(admin)}</AdminLayout>;
};

export default AdminAuthGuard;
