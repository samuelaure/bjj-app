import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';

export function SetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm.length > 0 && password !== confirm;

  const save = useMutation({
    mutationFn: () =>
      api<void>('/auth/password/complete', { method: 'POST', body: { token, password } }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!mismatch) save.mutate();
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t('setPassword.title')}</h1>
      {save.isSuccess ? (
        <>
          <p>{t('setPassword.done')}</p>
          <Link className="btn-primary" to="/" replace>
            {t('setPassword.goToLogin')}
          </Link>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-slate-600">{t('setPassword.help')}</p>
          <div>
            <label className="label" htmlFor="pw">
              {t('setPassword.password')}
            </label>
            <input
              id="pw"
              className="field"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="pw2">
              {t('setPassword.confirm')}
            </label>
            <input
              id="pw2"
              className="field"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={mismatch}
            />
            {mismatch && <p className="mt-1 text-sm text-red-700">{t('setPassword.mismatch')}</p>}
          </div>
          <ErrorMessage error={save.error} />
          <button className="btn-primary" disabled={save.isPending || mismatch}>
            {t('setPassword.submit')}
          </button>
        </form>
      )}
    </main>
  );
}
