import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { InstallHint } from '../../components/InstallHint';
import {
  IconBuilding,
  IconCalendar,
  IconChart,
  IconEuro,
  IconGauge,
  IconInbox,
  IconLogout,
  IconMat,
  IconMoon,
  IconPeople,
  IconSettings,
  IconSun,
  IconUser,
} from '../../components/icons';
import { Avatar, Modal } from '../../components/ui';
import { useTheme, type ThemePref } from '../../lib/theme';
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
 * Phone: slim header (gym + account button) and a bottom tab bar within thumb reach, padded for
 * the iPhone home indicator. Desktop (md+): a sidebar grouped into "day to day" and "management".
 * `primary` items go in the bottom bar (max 5); the rest only in the sidebar and in-page links.
 * Session actions (theme, view as member, log out) live in the account sheet on phones — two
 * text buttons in the header wrapped onto two lines at 390 px (UX audit 2026-12-10).
 */
export function Layout() {
  const { t } = useTranslation();
  const me = useSession();
  const setMe = useSetMe();
  const access = useAccess();
  const [account, setAccount] = useState(false);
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
    group: 'day' | 'admin';
  }> = [
    {
      to: '/',
      label: t('nav.attendance'),
      icon: <IconMat />,
      show: access.staff,
      primary: true,
      group: 'day',
    },
    {
      to: '/members',
      label: t('nav.members'),
      icon: <IconPeople />,
      show: access.staff,
      primary: true,
      group: 'day',
    },
    {
      to: '/payments',
      label: t('nav.payments'),
      icon: <IconEuro />,
      show: access.desk,
      primary: true,
      group: 'day',
    },
    {
      to: '/summary',
      label: t('nav.dashboard'),
      icon: <IconGauge />,
      show: access.admin,
      primary: true,
      group: 'admin',
    },
    {
      to: '/finance',
      label: t('nav.finance'),
      icon: <IconChart />,
      show: access.admin,
      primary: false,
      group: 'admin',
    },
    {
      to: '/schedule',
      label: t('nav.schedule'),
      icon: <IconCalendar />,
      show: access.staff,
      primary: false,
      group: 'admin',
    },
    {
      to: '/inbox',
      label: t('attendance.inboxLink'),
      icon: <IconInbox />,
      show: access.admin || access.instructor,
      primary: false,
      group: 'admin',
    },
    {
      to: '/',
      label: t('nav.portal'),
      icon: <IconUser />,
      show: access.member && !access.staff,
      primary: true,
      group: 'day',
    },
    {
      to: '/schedule',
      label: t('nav.schedule'),
      icon: <IconCalendar />,
      show: access.member && !access.staff,
      primary: true,
      group: 'day',
    },
    {
      to: '/settings',
      label: t('nav.settings'),
      icon: <IconSettings />,
      show: access.admin,
      primary: true,
      group: 'admin',
    },
    {
      to: '/platform',
      label: t('nav.platform'),
      icon: <IconBuilding />,
      show: access.platform,
      primary: true,
      group: 'admin',
    },
  ];
  const visible = items.filter((i) => i.show);
  const bottom = visible.filter((i) => i.primary).slice(0, 5);
  const groups = (['day', 'admin'] as const)
    .map((g) => ({ id: g, items: visible.filter((i) => i.group === g) }))
    .filter((g) => g.items.length > 0);
  const link = (active: boolean) =>
    `relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-[0.95rem] font-medium transition-colors ${active ? 'bg-sunken text-ink before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand' : 'text-ink-2 hover:bg-sunken hover:text-ink'}`;
  const gymName = me.gym?.name ?? t('app.name');

  return (
    <div className="min-h-dvh bg-canvas pt-[env(safe-area-inset-top)]">
      <InstallHint />
      <MemberViewBanner />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col gap-4 border-r border-line bg-surface px-3 py-4 md:flex">
        <Brand name={gymName} />
        <nav className="flex flex-1 flex-col gap-5 overflow-y-auto" aria-label={t('ux.nav')}>
          {groups.map((g) => (
            <div key={g.id} className="flex flex-col gap-0.5">
              {groups.length > 1 && <p className="eyebrow px-3 pb-1">{t(`ux.navGroup.${g.id}`)}</p>}
              {g.items.map((i) => (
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
            </div>
          ))}
        </nav>
        <AccountPanel onLogout={() => logout.mutate()} />
      </aside>
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface/90 px-4 py-1.5 backdrop-blur md:hidden">
        <Brand name={gymName} compact />
        <button
          type="button"
          className="ml-auto flex size-11 items-center justify-center rounded-full"
          aria-label={t('ux.account')}
          onClick={() => setAccount(true)}
        >
          <Avatar
            first={me.user.displayName}
            last={me.user.displayName.split(' ')[1] ?? ''}
            size="sm"
          />
        </button>
      </header>
      <Modal open={account} title={t('ux.account')} onClose={() => setAccount(false)}>
        <AccountPanel onLogout={() => logout.mutate()} />
      </Modal>
      <div className="md:pl-64">
        <main className="mx-auto max-w-2xl px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:max-w-6xl md:px-10 md:pt-8 md:pb-12">
          <Outlet />
        </main>
      </div>
      {bottom.length > 0 && (
        <nav
          aria-label={t('ux.nav')}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        >
          <ul className="mx-auto flex max-w-2xl">
            {bottom.map((tab) => (
              <li key={tab.to + tab.label} className="flex-1">
                <NavLink
                  to={tab.to}
                  end={tab.to === '/'}
                  className={({ isActive }) =>
                    `relative flex min-h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold ${isActive ? 'text-ink before:absolute before:top-0 before:h-[3px] before:w-8 before:rounded-b-full before:bg-brand' : 'text-ink-3'}`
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

/** The mark: a belt's black bar with its red tip — the app's one decorative element. */
function Brand({ name, compact = false }: { name: string; compact?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${compact ? '' : 'px-3 pb-2'}`}>
      <span aria-hidden className="flex h-7 w-3 shrink-0 flex-col overflow-hidden rounded-[3px]">
        <span className="flex-[3] bg-ink" />
        <span className="flex-[2] bg-brand" />
      </span>
      <span className="display truncate text-xl">{name}</span>
    </div>
  );
}

function AccountPanel({ onLogout }: { onLogout: () => void }) {
  const { t } = useTranslation();
  const me = useSession();
  const [theme, setTheme] = useTheme();
  const options: Array<{ id: ThemePref; label: string; icon: ReactNode }> = [
    { id: 'system', label: t('ux.themeSystem'), icon: <IconGauge className="size-4" /> },
    { id: 'light', label: t('ux.themeLight'), icon: <IconSun className="size-4" /> },
    { id: 'dark', label: t('ux.themeDark'), icon: <IconMoon className="size-4" /> },
  ];
  return (
    <div className="flex flex-col gap-3 md:border-t md:border-line md:pt-3">
      <div className="flex items-center gap-3 px-1">
        <Avatar
          first={me.user.displayName}
          last={me.user.displayName.split(' ')[1] ?? ''}
          size="sm"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{me.user.displayName}</p>
          {me.gym && (
            <p className="truncate text-xs text-ink-3">
              {me.gym.roles.map((r) => t(`roles.${r}`)).join(' · ')}
            </p>
          )}
        </div>
      </div>
      <div
        role="radiogroup"
        aria-label={t('ux.theme')}
        className="grid grid-cols-3 gap-1 rounded-lg bg-sunken p-1"
      >
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={theme === o.id}
            onClick={() => setTheme(o.id)}
            className={`flex min-h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold ${theme === o.id ? 'bg-surface text-ink shadow-[var(--shadow-card)]' : 'text-ink-3 hover:text-ink'}`}
          >
            {o.icon}
            {o.label}
          </button>
        ))}
      </div>
      <ViewAsMemberButton className="btn-ghost justify-start text-sm" />
      <button type="button" className="btn-ghost justify-start text-sm" onClick={onLogout}>
        <IconLogout className="size-5" />
        {t('actions.logout')}
      </button>
    </div>
  );
}
