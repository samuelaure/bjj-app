import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  STAFF_ASSIGNABLE_ROLES,
  type CreateStaffRequest,
  type PasswordLinkResponse,
  type StaffMember,
} from '@bjj/shared';
import { CopyLink } from '../../components/CopyLink';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';

const STAFF_KEY = ['staff'] as const;
type StaffRole = (typeof STAFF_ASSIGNABLE_ROLES)[number];

export function StaffPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: STAFF_KEY, queryFn: () => api<StaffMember[]>('/staff') });
  // The link is shown once, right after it is issued; the server keeps only its hash.
  const [link, setLink] = useState<PasswordLinkResponse | null>(null);

  const create = useMutation({
    mutationFn: (body: CreateStaffRequest) =>
      api<PasswordLinkResponse>('/staff', { method: 'POST', body }),
    onSuccess: (res) => {
      setLink(res);
      void qc.invalidateQueries({ queryKey: STAFF_KEY });
    },
  });
  const reissue = useMutation({
    mutationFn: (userId: string) =>
      api<PasswordLinkResponse>(`/staff/${userId}/password-link`, { method: 'POST' }),
    onSuccess: setLink,
  });

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t('staff.title')}</h1>

      {link && (
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          {link.url ? (
            <>
              <h2 className="font-medium">{t('staff.linkTitle')}</h2>
              <p className="text-sm">{t('staff.linkHelp')}</p>
              <CopyLink url={link.url} />
            </>
          ) : (
            <p className="text-sm">{t('staff.linkNone')}</p>
          )}
        </div>
      )}

      <ErrorMessage error={staff.error ?? reissue.error} />
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {staff.data?.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
            <div className="mr-auto">
              <p className="font-medium">{m.displayName}</p>
              <p className="text-sm text-slate-600">{m.email}</p>
            </div>
            <span className="text-sm">{m.roles.map((r) => t(`roles.${r}`)).join(', ')}</span>
            {!m.hasPassword && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs">
                {t('staff.pending')}
              </span>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => reissue.mutate(m.userId)}
            >
              {t('staff.newLink')}
            </button>
          </li>
        ))}
      </ul>

      <CreateStaffForm
        pending={create.isPending}
        error={create.error}
        onSubmit={(body) => create.mutate(body)}
      />
    </section>
  );
}

function CreateStaffForm(props: {
  pending: boolean;
  error: unknown;
  onSubmit: (body: CreateStaffRequest) => void;
}) {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<StaffRole[]>(['reception']);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    props.onSubmit({ displayName, email, roles });
  };
  const toggle = (role: StaffRole) =>
    setRoles((cur) => (cur.includes(role) ? cur.filter((r) => r !== role) : [...cur, role]));

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4"
    >
      <h2 className="font-medium">{t('staff.add')}</h2>
      <div>
        <label className="label" htmlFor="staff-name">
          {t('staff.name')}
        </label>
        <input
          id="staff-name"
          className="field"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="staff-email">
          {t('staff.email')}
        </label>
        <input
          id="staff-email"
          className="field"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <fieldset>
        <legend className="label">{t('staff.roles')}</legend>
        <div className="flex flex-wrap gap-4">
          {STAFF_ASSIGNABLE_ROLES.map((role) => (
            <label key={role} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5"
                checked={roles.includes(role)}
                onChange={() => toggle(role)}
              />
              {t(`roles.${role}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorMessage error={props.error} />
      <button className="btn-primary self-start" disabled={props.pending || roles.length === 0}>
        {t('actions.create')}
      </button>
    </form>
  );
}
