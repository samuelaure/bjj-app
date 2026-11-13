import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { MeResponse } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { useSession, useSetMe } from '../auth/session';

export function HomePage() {
  const { t } = useTranslation();
  const me = useSession();
  const setMe = useSetMe();
  const switchGym = useMutation({
    mutationFn: (gymId: string) =>
      api<MeResponse>('/auth/switch-gym', { method: 'POST', body: { gymId } }),
    onSuccess: setMe,
  });
  const otherGyms = me.gyms.filter((g) => g.id !== me.gym?.id);

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {t('home.greeting', { name: me.user.displayName })}
      </h1>
      {me.gym && (
        <ul className="flex flex-wrap gap-2">
          {me.gym.roles.map((r) => (
            <li key={r} className="rounded-full bg-slate-200 px-3 py-1 text-sm">
              {t(`roles.${r}`)}
            </li>
          ))}
        </ul>
      )}
      <p className="text-slate-600">{t('home.comingSoon')}</p>
      {otherGyms.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="font-medium">{t('home.switchGym')}</h2>
          {otherGyms.map((g) => (
            <button
              key={g.id}
              type="button"
              className="btn-secondary justify-start"
              onClick={() => switchGym.mutate(g.id)}
            >
              {g.name}
            </button>
          ))}
          <ErrorMessage error={switchGym.error} />
        </div>
      )}
    </section>
  );
}
