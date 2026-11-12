import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { CreateGymResponse } from '@bjj/shared';
import { CopyLink } from '../../components/CopyLink';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';

interface GymRow {
  id: string;
  slug: string;
  name: string;
  status: string;
}

const GYMS_KEY = ['platform', 'gyms'] as const;

/** Platform superadmin only. The API enforces it; the nav link is merely hidden for others. */
export function PlatformPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const gyms = useQuery({ queryKey: GYMS_KEY, queryFn: () => api<GymRow[]>('/platform/gyms') });
  const [created, setCreated] = useState<CreateGymResponse | null>(null);
  const [form, setForm] = useState({ name: '', slug: '', adminName: '', adminEmail: '' });

  const create = useMutation({
    mutationFn: () =>
      api<CreateGymResponse>('/platform/gyms', {
        method: 'POST',
        body: {
          name: form.name,
          slug: form.slug,
          admin: { displayName: form.adminName, email: form.adminEmail },
        },
      }),
    onSuccess: (res) => {
      setCreated(res);
      void qc.invalidateQueries({ queryKey: GYMS_KEY });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  const field = (key: keyof typeof form, label: string, type = 'text') => (
    <div>
      <label className="label" htmlFor={`gym-${key}`}>
        {label}
      </label>
      <input
        id={`gym-${key}`}
        className="field"
        type={type}
        required
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t('platform.title')}</h1>
      <ErrorMessage error={gyms.error} />
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {gyms.data?.map((g) => (
          <li key={g.id} className="flex items-center gap-3 p-3">
            <span className="mr-auto font-medium">{g.name}</span>
            <span className="font-mono text-sm text-slate-600">{g.slug}</span>
          </li>
        ))}
      </ul>

      {created?.adminSetupUrl && (
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          <h2 className="font-medium">{t('staff.linkTitle')}</h2>
          <p className="text-sm">{t('staff.linkHelp')}</p>
          <CopyLink url={created.adminSetupUrl} />
        </div>
      )}

      <form
        onSubmit={submit}
        className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4"
      >
        <h2 className="font-medium">{t('platform.add')}</h2>
        {field('name', t('platform.gymName'))}
        {field('slug', t('platform.slug'))}
        {field('adminName', t('platform.adminName'))}
        {field('adminEmail', t('platform.adminEmail'), 'email')}
        <ErrorMessage error={create.error} />
        <button className="btn-primary self-start" disabled={create.isPending}>
          {t('actions.create')}
        </button>
      </form>
    </section>
  );
}
