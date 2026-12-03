import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  STAFF_ASSIGNABLE_ROLES,
  type CreateStaffRequest,
  type PasswordLinkResponse,
  type StaffMember,
  type UpdateStaffRequest,
} from '@bjj/shared';
import { CopyLink } from '../../components/CopyLink';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';

const STAFF_KEY = ['staff'] as const;
type StaffRole = (typeof STAFF_ASSIGNABLE_ROLES)[number];

/**
 * The team: roles (any combination of admin, reception, instructor), rename, remove (logical:
 * the account and its history stay), and a new password link. Cards stacked one per person — the
 * old single-row flex wrapped unevenly on phones (reported 2026-12-02).
 */
export function StaffPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: STAFF_KEY, queryFn: () => api<StaffMember[]>('/staff') });
  // The link is shown once, right after it is issued; the server keeps only its hash.
  const [link, setLink] = useState<PasswordLinkResponse | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const create = useMutation({
    mutationFn: (body: CreateStaffRequest) =>
      api<PasswordLinkResponse>('/staff', { method: 'POST', body }),
    onSuccess: (res) => {
      setLink(res);
      setAdding(false);
      void qc.invalidateQueries({ queryKey: STAFF_KEY });
    },
  });
  const reissue = useMutation({
    mutationFn: (userId: string) =>
      api<PasswordLinkResponse>(`/staff/${userId}/password-link`, { method: 'POST' }),
    onSuccess: setLink,
  });

  return (
    <section className="flex flex-col gap-4">
      {!embedded && <h1 className="text-2xl font-semibold">{t('staff.title')}</h1>}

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
      <ul className="flex flex-col gap-2">
        {staff.data?.map((m) => (
          <li key={m.userId} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{m.displayName}</p>
                  <p className="truncate text-sm text-slate-600">{m.email}</p>
                </div>
                {!m.hasPassword && (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs">
                    {t('staff.pending')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {m.roles.map((r) => (
                  <span key={r} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    {t(`roles.${r}`)}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn-secondary text-sm"
                  onClick={() => setEditing(m.userId)}
                >
                  {t('staff.edit')}
                </button>
                <button
                  type="button"
                  className="btn-secondary text-sm"
                  onClick={() => reissue.mutate(m.userId)}
                >
                  {t('staff.newLink')}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <button type="button" className="btn-primary self-start" onClick={() => setAdding(true)}>
        {t('staff.add')}
      </button>
      <Modal open={adding} title={t('staff.addTitle')} onClose={() => setAdding(false)}>
        <CreateStaffForm
          pending={create.isPending}
          error={create.error}
          onSubmit={(body) => create.mutate(body)}
        />
      </Modal>
      <Modal open={editing !== null} title={t('staff.editTitle')} onClose={() => setEditing(null)}>
        {editing !== null && staff.data?.find((x) => x.userId === editing) && (
          <EditStaff
            member={staff.data.find((x) => x.userId === editing)!}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </section>
  );
}

function EditStaff({ member, onDone }: { member: StaffMember; onDone: () => void }) {
  const { t } = useTranslation();
  const { ask, dialog } = useConfirm();
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState(member.displayName);
  const [roles, setRoles] = useState<StaffRole[]>(
    member.roles.filter((r): r is StaffRole =>
      (STAFF_ASSIGNABLE_ROLES as readonly string[]).includes(r),
    ),
  );
  const save = useMutation({
    mutationFn: (body: UpdateStaffRequest) =>
      api<void>(`/staff/${member.userId}`, { method: 'PUT', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: STAFF_KEY });
      onDone();
    },
  });
  const toggle = (role: StaffRole) =>
    setRoles((cur) => (cur.includes(role) ? cur.filter((r) => r !== role) : [...cur, role]));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ displayName, roles });
      }}
    >
      <div>
        <label className="label" htmlFor={`sn-${member.userId}`}>
          {t('staff.name')}
        </label>
        <input
          id={`sn-${member.userId}`}
          className="field"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </div>
      <fieldset>
        <legend className="label">{t('staff.roles')}</legend>
        <div className="flex flex-col gap-1">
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
      {roles.length === 0 && <p className="text-sm text-amber-700">{t('staff.rolesRequired')}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={save.isPending || roles.length === 0}>
          {t('actions.save')}
        </button>
      </div>
      <button
        type="button"
        className="btn-secondary text-red-700"
        disabled={save.isPending}
        onClick={async () => {
          if (
            await ask({
              title: t('staff.remove'),
              body: t('staff.removeConfirm'),
              confirm: t('staff.remove'),
            })
          )
            save.mutate({ displayName, roles: [] });
        }}
      >
        {t('staff.remove')}
      </button>
      <ErrorMessage error={save.error} />
      {dialog}
    </form>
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
    <form onSubmit={submit} className="flex flex-col gap-4">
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
