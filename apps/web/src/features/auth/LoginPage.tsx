import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { GymSummary, LoginResponse } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { useSetMe } from './session';

export function LoginPage() {
  const { t } = useTranslation();
  const setMe = useSetMe();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [gyms, setGyms] = useState<GymSummary[] | null>(null);

  const login = useMutation({
    mutationFn: (gymId?: string) =>
      api<LoginResponse>('/auth/login', { method: 'POST', body: { email, password, gymId } }),
    onSuccess: (res) => (res.status === 'ok' ? setMe(res.me) : setGyms(res.gyms)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(undefined);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t('app.name')}</h1>
      {gyms ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">{t('login.chooseGym')}</h2>
          {gyms.map((g) => (
            <button
              key={g.id}
              type="button"
              className="btn-secondary justify-start"
              onClick={() => login.mutate(g.id)}
            >
              {g.name}
            </button>
          ))}
          <ErrorMessage error={login.error} />
        </section>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <h2 className="text-lg font-medium">{t('login.title')}</h2>
          <div>
            <label className="label" htmlFor="email">
              {t('login.email')}
            </label>
            <input
              id="email"
              className="field"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="password">
              {t('login.password')}
            </label>
            <input
              id="password"
              className="field"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <ErrorMessage error={login.error} />
          <button className="btn-primary" disabled={login.isPending}>
            {t('login.submit')}
          </button>
        </form>
      )}
      <ForgotPassword />
    </main>
  );
}

/**
 * "Forgot password": always the same answer (the API does not reveal whether the address exists).
 * While e-mail is off nothing is sent, so the message also points to the desk.
 */
function ForgotPassword() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const send = useMutation({
    mutationFn: () => api<void>('/auth/password/forgot', { method: 'POST', body: { email } }),
  });
  if (!open) {
    return (
      <button
        type="button"
        className="mt-4 self-center text-sm text-slate-600 underline"
        onClick={() => setOpen(true)}
      >
        {t('login.forgot')}
      </button>
    );
  }
  return send.isSuccess ? (
    <p className="mt-4 rounded-lg bg-slate-100 p-3 text-sm">{t('login.forgotSent')}</p>
  ) : (
    <form
      className="mt-4 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate();
      }}
    >
      <label className="label" htmlFor="fp-email">
        {t('login.forgotEmail')}
      </label>
      <input
        id="fp-email"
        className="field"
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button className="btn-secondary" disabled={send.isPending}>
        {t('login.forgotSend')}
      </button>
      <ErrorMessage error={send.error} />
    </form>
  );
}
