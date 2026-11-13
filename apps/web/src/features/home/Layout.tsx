import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { InstallHint } from '../../components/InstallHint';
import { api } from '../../lib/api';
import { useSession, useSetMe } from '../auth/session';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `btn ${isActive ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-200'}`;

export function Layout() {
  const { t } = useTranslation();
  const me = useSession();
  const setMe = useSetMe();
  const logout = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => setMe(null),
  });
  // Only decides what to *show*; every one of these routes is enforced again by the API.
  const isAdmin = me.gym?.roles.includes('admin') ?? false;

  return (
    <div className="min-h-dvh">
      <InstallHint />
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
        <span className="mr-auto font-semibold">{me.gym?.name ?? t('app.name')}</span>
        <nav className="flex gap-1">
          <NavLink to="/" end className={navClass}>
            {t('nav.home')}
          </NavLink>
          {isAdmin && (
            <NavLink to="/staff" className={navClass}>
              {t('nav.staff')}
            </NavLink>
          )}
          {me.user.isPlatformAdmin && (
            <NavLink to="/platform" className={navClass}>
              {t('nav.platform')}
            </NavLink>
          )}
        </nav>
        <button type="button" className="btn-secondary" onClick={() => logout.mutate()}>
          {t('actions.logout')}
        </button>
      </header>
      <main className="mx-auto max-w-4xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
