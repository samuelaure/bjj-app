import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { InstallHint } from '../../components/InstallHint';
import { api } from '../../lib/api';
import { useSession, useSetMe } from '../auth/session';

/** What the current session may see. Only decides what to *show*; the API enforces every route. */
export function useAccess() {
  const me = useSession();
  const roles = me.gym?.roles ?? [];
  const staff = roles.some((r) => r === 'admin' || r === 'reception' || r === 'instructor');
  return {
    staff,
    desk: roles.some((r) => r === 'admin' || r === 'reception'),
    admin: roles.includes('admin'),
    member: roles.includes('member'),
    instructor: roles.includes('instructor'),
    platform: me.user.isPlatformAdmin,
  };
}

/**
 * Phone first: a slim header and a bottom tab bar within thumb reach, padded for the iPhone home
 * indicator (viewport-fit=cover in index.html makes env(safe-area-inset-*) non-zero).
 */
export function Layout() {
  const { t } = useTranslation();
  const me = useSession();
  const setMe = useSetMe();
  const access = useAccess();
  const logout = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => setMe(null),
  });

  const tabs: Array<{ to: string; label: string; icon: ReactNode; show: boolean }> = [
    { to: '/', label: t('nav.attendance'), icon: <IconCheck />, show: access.staff },
    { to: '/members', label: t('nav.members'), icon: <IconPeople />, show: access.staff },
    { to: '/payments', label: t('nav.payments'), icon: <IconEuro />, show: access.desk },
    { to: '/summary', label: t('nav.dashboard'), icon: <IconChart />, show: access.admin },
    { to: '/', label: t('nav.portal'), icon: <IconPeople />, show: access.member && !access.staff },
    {
      to: '/schedule',
      label: t('nav.schedule'),
      icon: <IconCheck />,
      show: access.member && !access.staff,
    },
    { to: '/settings', label: t('nav.settings'), icon: <IconTeam />, show: access.admin },
    { to: '/platform', label: t('nav.platform'), icon: <IconBuilding />, show: access.platform },
  ];
  const visibleTabs = tabs.filter((tab) => tab.show);

  return (
    <div className="min-h-dvh bg-slate-50 pt-[env(safe-area-inset-top)]">
      <InstallHint />
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
        <span className="mr-auto truncate font-semibold">{me.gym?.name ?? t('app.name')}</span>
        <button
          type="button"
          className="min-h-11 px-2 text-sm text-slate-600"
          onClick={() => logout.mutate()}
        >
          {t('actions.logout')}
        </button>
      </header>
      <main className="mx-auto max-w-2xl px-4 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
      {visibleTabs.length > 0 && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
          <ul className="mx-auto flex max-w-2xl">
            {visibleTabs.map((tab) => (
              <li key={tab.to} className="flex-1">
                <NavLink
                  to={tab.to}
                  end={tab.to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium ${isActive ? 'text-slate-900' : 'text-slate-400'}`
                  }
                >
                  {tab.icon}
                  {tab.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

const iconProps = {
  viewBox: '0 0 24 24',
  className: 'size-6',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

const IconCheck = () => (
  <svg {...iconProps}>
    <rect x="3" y="4" width="18" height="17" rx="2" />
    <path d="M8 2v4M16 2v4M8 14l3 3 5-6" />
  </svg>
);
const IconPeople = () => (
  <svg {...iconProps}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
    <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.8 3 2.6 3.5 5.2" />
  </svg>
);
const IconEuro = () => (
  <svg {...iconProps}>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5a4.5 4.5 0 1 0 0 7M7 11h6M7 13.5h6" />
  </svg>
);
const IconChart = () => (
  <svg {...iconProps}>
    <path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />
  </svg>
);
const IconTeam = () => (
  <svg {...iconProps}>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <circle cx="12" cy="10" r="3" />
    <path d="M7.5 18c.7-2.2 2.4-3.5 4.5-3.5s3.8 1.3 4.5 3.5" />
  </svg>
);
const IconBuilding = () => (
  <svg {...iconProps}>
    <path d="M4 21V5l8-3 8 3v16M9 21v-5h6v5M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01" />
  </svg>
);
