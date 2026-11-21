import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Heart,
  LayoutDashboard,
  Users,
  UserCheck,
  BarChart3,
  LogOut,
  Menu,
  X,
  Shield,
  HeartHandshake,
  Sparkles,
  CreditCard,
  Layers
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { getAdminOverview } from '../../services/adminService';
import { AdminUser } from '../../types/admin';

interface AdminLayoutProps {
  admin: AdminUser | null;
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({ admin, children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [badgeCount, setBadgeCount] = useState<number>(0);
  const [mutualReadyCount, setMutualReadyCount] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;
    if (admin) {
      getAdminOverview().then((res) => {
        if (isMounted && res.data) {
          const count = (res.data.responses_pending || 0) + (res.data.reports_open || 0);
          setBadgeCount(count);
          setMutualReadyCount(res.data.mutual_ready || 0);
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [admin, location.pathname]);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      if (supabaseAdmin) {
        await supabaseAdmin.auth.signOut();
      }
    } catch {
      // Ignore
    } finally {
      setIsSigningOut(false);
      navigate('/admin', { replace: true });
    }
  };

  const navItems = [
    {
      name: 'Dashboard',
      path: '/admin/dashboard',
      icon: LayoutDashboard,
      isActive: location.pathname === '/admin/dashboard',
    },
    {
      name: 'Matches',
      path: '/admin/matches',
      icon: Sparkles,
      isActive: location.pathname === '/admin/matches',
      badge: mutualReadyCount > 0 ? mutualReadyCount : undefined,
    },
    {
      name: 'Responses',
      path: '/admin/responses',
      icon: HeartHandshake,
      isActive: location.pathname.startsWith('/admin/responses'),
      badge: badgeCount > 0 ? badgeCount : undefined,
    },
    {
      name: 'Leads',
      path: '/admin/leads',
      icon: UserCheck,
      isActive: location.pathname.startsWith('/admin/leads'),
    },
    {
      name: 'Profiles',
      path: '/admin/profiles',
      icon: Users,
      isActive: location.pathname.startsWith('/admin/profiles'),
    },
    {
      name: 'Payments',
      path: '/admin/payments',
      icon: CreditCard,
      isActive: location.pathname.startsWith('/admin/payments'),
    },
    {
      name: 'Plans',
      path: '/admin/plans',
      icon: Layers,
      isActive: location.pathname.startsWith('/admin/plans'),
    },
    {
      name: 'Campaigns',
      path: '/admin/campaigns',
      icon: BarChart3,
      isActive: location.pathname.startsWith('/admin/campaigns'),
    },
    {
      name: 'Security',
      path: '/admin/security',
      icon: Shield,
      isActive: location.pathname.startsWith('/admin/security'),
    },
  ];

  return (
    <div className="min-h-screen bg-[#F5F3F0] text-stone-900 flex flex-col font-sans selection:bg-rose-900 selection:text-white">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-40 bg-stone-900 text-stone-100 border-b border-stone-800 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Brand & Badge */}
          <div className="flex items-center gap-6">
            <Link to="/admin/dashboard" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-300 shadow-sm transition-transform group-hover:scale-105">
                <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-serif text-lg font-bold tracking-tight text-white">
                  MySoulmates
                </span>
                <span className="text-[10px] font-mono uppercase tracking-widest bg-amber-400/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-400/30 font-semibold">
                  Admin
                </span>
              </div>
            </Link>

            {/* Desktop Navigation */}
            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                      item.isActive
                        ? 'bg-rose-900 text-white shadow-sm'
                        : 'text-stone-300 hover:text-white hover:bg-stone-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.name}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-400 text-stone-950 font-bold font-mono text-[10px]">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Desktop Right Side: User & Sign Out */}
          <div className="hidden md:flex items-center gap-4">
            {admin && (
              <div className="flex items-center gap-2 text-xs text-stone-300">
                <div className="w-7 h-7 rounded-full bg-stone-800 border border-stone-700 flex items-center justify-center text-amber-300 font-bold font-mono text-[11px]">
                  {admin.display_name.charAt(0).toUpperCase()}
                </div>
                <div className="leading-tight text-left">
                  <p className="font-medium text-stone-200">{admin.display_name}</p>
                  <p className="text-[10px] text-stone-400 font-mono truncate max-w-[140px]">{admin.email}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-400 hover:text-rose-300 hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-50"
              title="Sign out of Admin Console"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isSigningOut ? 'Signing out...' : 'Sign out'}</span>
            </button>
          </div>

          {/* Mobile Menu Button */}
          <div className="md:hidden flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-stone-800 focus:outline-none"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-stone-800 bg-stone-900 px-4 pt-3 pb-4 space-y-3">
            <div className="flex items-center gap-2.5 pb-2 border-b border-stone-800 text-xs text-stone-300">
              <div className="w-8 h-8 rounded-full bg-stone-800 border border-stone-700 flex items-center justify-center text-amber-300 font-bold font-mono">
                {admin?.display_name.charAt(0).toUpperCase() || 'A'}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-white truncate">{admin?.display_name || 'Admin'}</p>
                <p className="text-[11px] text-stone-400 truncate font-mono">{admin?.email}</p>
              </div>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                      item.isActive
                        ? 'bg-rose-900 text-white'
                        : 'text-stone-300 hover:text-white hover:bg-stone-800'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.name}</span>
                    </div>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-400 text-stone-950 font-bold font-mono text-xs">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="pt-2 border-t border-stone-800">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={isSigningOut}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-300 hover:bg-stone-800 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>{isSigningOut ? 'Signing out...' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Body */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {children}
      </main>

      {/* Admin Footer */}
      <footer className="bg-stone-900 text-stone-400 text-xs py-4 border-t border-stone-800 text-center">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>© {new Date().getFullYear()} MySoulmates · Confidential Admin Console</p>
          <div className="flex items-center gap-1.5 text-stone-500 font-mono text-[11px]">
            <Shield className="w-3.5 h-3.5 text-emerald-500" />
            <span>Audit Logging Active</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
