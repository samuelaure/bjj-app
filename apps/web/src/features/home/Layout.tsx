import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { InstallHint } from '../../components/InstallHint';
import { api } from '../../lib/api';
import { useSession, useSetMe } from '../auth/session';
import { MemberViewBanner, ViewAsMemberButton } from './ViewAsMember';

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
 * Phone: slim header + bottom tab bar within thumb reach, padded for the iPhone home indicator
 * (viewport-fit=cover makes env(safe-area-inset-*) non-zero). Desktop (md+): a fixed sidebar with
 * every section for the role, the usual layout of gym management apps — the phone column
 * stretched to 1280 px with a bottom bar looked broken (screenshots, 2026-12-02).
 * `primary` items go in the bottom bar (max 5); the rest only in the sidebar and in-page links.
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

  const items: Array<{
    to: string;
    label: string;
    icon: ReactNode;
    show: boolean;
    primary: boolean;
  }> = [
    { to: '/', label: t('nav.attendance'), icon: <IconCheck />, show: access.staff, primary: true },
    {
      to: '/members',
      label: t('nav.members'),
      icon: <IconPeople />,
      show: access.staff,
      primary: true,
    },
    {
      to: '/payments',
      label: t('nav.payments'),
      icon: <IconEuro />,
      show: access.desk,
      primary: true,
    },
    {
      to: '/summary',
      label: t('nav.dashboard'),
      icon: <IconChart />,
      show: access.admin,
      primary: true,
    },
    {
      to: '/finance',
      label: t('nav.finance'),
      icon: <IconChart />,
      show: access.admin,
      primary: false,
    },
    {
      to: '/schedule',
      label: t('nav.schedule'),
      icon: <IconCheck />,
      show: access.staff,
      primary: false,
    },
    {
      to: '/inbox',
      label: t('attendance.inboxLink'),
      icon: <IconTeam />,
      show: access.admin || access.instructor,
      primary: false,
    },
    {
      to: '/',
      label: t('nav.portal'),
      icon: <IconPeople />,
      show: access.member && !access.staff,
      primary: true,
    },
    {
      to: '/schedule',
      label: t('nav.schedule'),
      icon: <IconCheck />,
      show: access.member && !access.staff,
      primary: true,
    },
    {
      to: '/settings',
      label: t('nav.settings'),
      icon: <IconTeam />,
      show: access.admin,
      primary: true,
    },
    {
      to: '/platform',
      label: t('nav.platform'),
      icon: <IconBuilding />,
      show: access.platform,
      primary: true,
    },
  ];
  const visible = items.filter((i) => i.show);
  const bottom = visible.filter((i) => i.primary).slice(0, 5);
  const link = (active: boolean) =>
    `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium ${active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`;

  return (
    <div className="min-h-dvh bg-slate-50 pt-[env(safe-area-inset-top)]">
      <InstallHint />
      <MemberViewBanner />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-1 border-r border-slate-200 bg-white p-3 md:flex">
        <p className="truncate px-3 py-3 font-semibold">{me.gym?.name ?? t('app.name')}</p>
        <nav className="flex flex-1 flex-col gap-1">
          {visible.map((i) => (
            <NavLink
              key={i.to + i.label}
              to={i.to}
              end={i.to === '/'}
              className={({ isActive }) => link(isActive)}
            >
              {i.icon}
              {i.label}
            </NavLink>
          ))}
        </nav>
        <ViewAsMemberButton className="btn-ghost justify-start text-sm" />
        <p className="truncate px-3 text-xs text-slate-500">{me.user.displayName}</p>
        <button
          type="button"
          className="btn-ghost justify-start text-sm"
          onClick={() => logout.mutate()}
        >
          {t('actions.logout')}
        </button>
      </aside>
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 md:hidden">
        <span className="mr-auto truncate font-semibold">{me.gym?.name ?? t('app.name')}</span>
        <ViewAsMemberButton className="min-h-11 px-2 text-sm text-slate-600" />
        <button
          type="button"
          className="min-h-11 px-2 text-sm text-slate-600"
          onClick={() => logout.mutate()}
        >
          {t('actions.logout')}
        </button>
      </header>
      <div className="md:pl-60">
        <main className="mx-auto max-w-2xl px-4 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:max-w-5xl md:px-8 md:pt-6 md:pb-10">
          <Outlet />
        </main>
      </div>
      {bottom.length > 0 && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          <ul className="mx-auto flex max-w-2xl">
            {bottom.map((tab) => (
              <li key={tab.to + tab.label} className="flex-1">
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
