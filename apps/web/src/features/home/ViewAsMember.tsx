import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { MeResponse } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { useSession, useSetMe } from '../auth/session';

/**
 * Staff who train switch the whole app to their real member view (book classes, report payments,
 * see their belt). The server enforces it: the session acts with the member role only, on their
 * own record. Staff without a record are offered to create one.
 */
export function useViewAsMember() {
  const setMe = useSetMe();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (on: boolean) =>
      api<MeResponse>('/auth/view-as-member', { method: 'POST', body: { on } }),
    onSuccess: (me) => {
      setMe(me);
      void navigate('/');
    },
  });
}

export function ViewAsMemberButton({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const me = useSession();
  const view = useViewAsMember();
  const [creating, setCreating] = useState(false);
  if (!me.staff || me.viewingAsMember) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => (me.hasMemberRecord ? view.mutate(true) : setCreating(true))}
      >
        {t('viewAs.button')}
      </button>
      <ErrorMessage error={view.error} />
      <CreateRecord
        open={creating}
        onClose={() => setCreating(false)}
        onDone={() => view.mutate(true)}
      />
    </>
  );
}

function CreateRecord(props: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const me = useSession();
  const [first, ...rest] = me.user.displayName.split(' ');
  const [firstName, setFirstName] = useState(first ?? '');
  const [lastName, setLastName] = useState(rest.join(' '));
  const create = useMutation({
    mutationFn: () =>
      api<void>('/auth/member-record', { method: 'POST', body: { firstName, lastName } }),
    onSuccess: () => {
      props.onClose();
      props.onDone();
    },
  });
  return (
    <Modal open={props.open} title={t('viewAs.createTitle')} onClose={props.onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <p className="text-sm text-slate-600">{t('viewAs.createHelp')}</p>
        <label className="label" htmlFor="vr-first">
          {t('members.firstName')}
        </label>
        <input
          id="vr-first"
          className="field"
          required
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
        />
        <label className="label" htmlFor="vr-last">
          {t('members.lastName')}
        </label>
        <input
          id="vr-last"
          className="field"
          required
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
        />
        <ErrorMessage error={create.error} />
        <button className="btn-primary" disabled={create.isPending}>
          {t('viewAs.create')}
        </button>
      </form>
    </Modal>
  );
}

/** Fixed bar while in member view, with the way back. */
export function MemberViewBanner() {
  const { t } = useTranslation();
  const me = useSession();
  const view = useViewAsMember();
  if (!me.viewingAsMember) return null;
  return (
    <div className="sticky top-0 z-40 flex items-center gap-3 border-b-2 border-brand bg-ink px-4 py-2 text-sm text-surface">
      <span className="mr-auto">{t('viewAs.banner')}</span>
      <button
        type="button"
        className="min-h-9 rounded-lg bg-surface/15 px-3 font-medium hover:bg-surface/25"
        disabled={view.isPending}
        onClick={() => view.mutate(false)}
      >
        {t('viewAs.back')}
      </button>
    </div>
  );
}
