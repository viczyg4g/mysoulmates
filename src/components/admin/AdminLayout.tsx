import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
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
  Layers,
  Megaphone,
  Image as ImageIcon,
  Lock,
  Wifi,
  Tag
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { InstallAppPrompt } from '../InstallAppPrompt';
import { NotificationBell } from '../member/NotificationBell';
import { getAdminOverview } from '../../services/adminService';
import { getMemberInterestCounts } from '../../services/adminInterests';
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
  const [interestAwaitingCount, setInterestAwaitingCount] = useState<number>(0);
  const [adminUserId, setAdminUserId] = useState<string | null>(null);

  // Admins are Supabase users too, so the same bell serves the console.
  useEffect(() => {
    supabaseAdmin?.auth.getUser().then(({ data }) => {
      setAdminUserId(data?.user?.id ?? null);
    });
  }, []);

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

  useEffect(() => {
    let isMounted = true;
    if (admin) {
      getMemberInterestCounts().then((res) => {
        if (isMounted && res.data) setInterestAwaitingCount(res.data.awaiting);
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
      name: 'Activity',
      path: '/admin/activity',
      icon: Activity,
      isActive: location.pathname.startsWith('/admin/activity'),
    },
    {
      name: 'Matches',
      path: '/admin/matches',
      icon: Sparkles,
      isActive: location.pathname === '/admin/matches',
      badge: mutualReadyCount > 0 ? mutualReadyCount : undefined,
    },
    {
      name: 'Interests',
      path: '/admin/interests',
      icon: Heart,
      isActive: location.pathname.startsWith('/admin/interests'),
      badge: interestAwaitingCount > 0 ? interestAwaitingCount : undefined,
    },
    {
      name: 'Intentions',
      path: '/admin/intentions',
      icon: Tag,
      isActive: location.pathname.startsWith('/admin/intentions'),
    },
    {
      name: 'Responses',
      path: '/admin/responses',
      icon: HeartHandshake,
      isActive: location.pathname.startsWith('/admin/responses'),
      badge: badgeCount > 0 ? badgeCount : undefined,
    },
    {
      name: 'Introductions',
      path: '/admin/introductions',
      icon: HeartHandshake,
      isActive: location.pathname.startsWith('/admin/introductions'),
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
      name: 'Photo health',
      path: '/admin/photo-health',
      icon: ImageIcon,
      isActive: location.pathname.startsWith('/admin/photo-health'),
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
      name: 'Access',
      path: '/admin/access',
      icon: Lock,
      isActive:
        location.pathname.startsWith('/admin/access') ||
        location.pathname.startsWith('/admin/registered-users'),
    },
    {
      name: 'Online',
      path: '/admin/online',
      icon: Wifi,
      isActive: location.pathname.startsWith('/admin/online'),
    },
    {
      name: 'Broadcast',
      path: '/admin/announcements',
      icon: Megaphone,
      isActive: location.pathname.startsWith('/admin/announcements'),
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

  const navClass = (isActive: boolean) =>
    `flex items-center gap-2 rounded-sm px-3 py-2 text-[0.75rem] font-semibold transition-colors ${
      isActive
        ? 'bg-brand text-white'
        : 'text-ivory/65 hover:bg-white/10 hover:text-ivory'
    }`;

  const badgeClass =
    'ml-1 rounded-xs bg-gold px-2 py-px font-mono text-[0.75rem] font-bold tabular-nums text-ink';

  return (
    <div className="app-shell theme-fixed bg-ivory text-ink">
      {/* Ops bar: deliberately dark — the console is a different room from the product */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-ink text-ivory">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link to="/admin/dashboard" className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-gold-soft">
                <Heart className="h-4 w-4 fill-current stroke-none" />
              </span>
              <span className="flex items-baseline gap-2">
                <span className="font-display text-[1.15rem] font-semibold tracking-[-0.02em] text-ivory">
                  MySoulmates
                </span>
                <span className="label-caps rounded-xs border border-white/20 px-2 py-1 text-gold-soft">
                  Admin
                </span>
              </span>
            </Link>

            <nav className="hidden items-center gap-1 lg:flex" aria-label="Admin sections">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.path} to={item.path} className={navClass(item.isActive)}>
                    <Icon className="h-4 w-4" />
                    <span>{item.name}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className={badgeClass}>{item.badge}</span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
          <div className="hidden items-center gap-4 lg:flex">
            {admin && (
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-white/10 font-mono text-[0.75rem] font-bold text-gold-soft">
                  {admin.display_name.charAt(0).toUpperCase()}
                </span>
                <div className="leading-tight">
                  <p className="text-[0.75rem] font-medium text-ivory">{admin.display_name}</p>
                  <p className="max-w-[150px] truncate font-mono text-[0.75rem] text-ivory/50">
                    {admin.email}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="inline-flex items-center gap-2 rounded-sm px-3 py-2 text-[0.75rem] font-semibold text-ivory/55 transition-colors hover:bg-white/10 hover:text-ivory disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>

          {adminUserId && (
            <NotificationBell
              userId={adminUserId}
              buttonClassName="tap-target relative rounded-full text-ivory/70 transition-colors hover:bg-white/10 hover:text-ivory"
            />
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="tap-target text-ivory/70 hover:text-ivory lg:hidden"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-white/10 bg-ink px-4 pb-4 pt-3 lg:hidden">
            <div className="mb-3 flex items-center gap-3 border-b border-white/10 pb-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-white/10 font-mono text-[0.75rem] font-bold text-gold-soft">
                {admin?.display_name.charAt(0).toUpperCase() || 'A'}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[0.75rem] font-semibold text-ivory">
                  {admin?.display_name || 'Admin'}
                </p>
                <p className="truncate font-mono text-[0.75rem] text-ivory/50">{admin?.email}</p>
              </div>
            </div>

            <nav className="grid grid-cols-2 gap-1" aria-label="Admin sections">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-between gap-2 rounded-sm px-3 py-3 text-[0.75rem] font-semibold transition-colors ${
                      item.isActive
                        ? 'bg-brand text-white'
                        : 'bg-white/[0.04] text-ivory/70'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4" />
                      {item.name}
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="rounded-xs bg-gold px-2 font-mono text-[0.75rem] font-bold text-ink">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="mt-3 flex w-full items-center gap-2 rounded-sm px-3 py-3 text-[0.75rem] font-semibold text-ivory/60 hover:bg-white/10 hover:text-ivory"
            >
              <LogOut className="h-4 w-4" />
              <span>{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <InstallAppPrompt className="mb-6" />
        {children}
      </main>

      <footer className="border-t border-hairline bg-raised py-4">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-2 px-4 text-[0.75rem] text-ink-faint sm:flex-row sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} MySoulmates · Confidential admin console</p>
          <div className="flex items-center gap-2 font-mono">
            <Shield className="h-3.5 w-3.5 text-trust" />
            <span>Audit logging active</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
