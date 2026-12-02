import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { Member, MemberKind, PaymentStatus } from '@bjj/shared';
import { BeltBadge } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { matches, sortPeople } from '../../lib/format';
import { SortSelect, useSort } from '../../components/SortSelect';
import { useSession } from '../auth/session';

export const MEMBERS_KEY = ['members'] as const;

export function useMembers() {
  return useQuery({ queryKey: MEMBERS_KEY, queryFn: () => api<Member[]>('/members') });
}

type Filter = 'all' | MemberKind;

export const STATUS_DOT: Record<PaymentStatus, string> = {
  paid: 'bg-emerald-500',
  pending: 'bg-amber-500',
  overdue: 'bg-red-600',
  inactive: 'bg-slate-500',
  no_plan: 'bg-slate-300',
};

export function MembersPage() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = me.gym?.roles.some((r) => r === 'admin' || r === 'reception') ?? false;
  const [params, setParams] = useSearchParams();
  const archived = params.get('archived') === '1';
  const active = useMembers();
  const gone = useQuery({
    queryKey: [...MEMBERS_KEY, 'archived'],
    queryFn: () => api<Member[]>('/members?archived=1'),
    enabled: archived,
  });
  const members = archived ? gone : active;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useSort('members');

  const visible = useMemo(
    () =>
      (members.data ?? []).filter(
        (m) =>
          (filter === 'all' || m.kind === filter) &&
          matches(
            query,
            m.firstName,
            m.lastName,
            m.phone,
            m.email,
            m.guardian?.firstName,
            m.guardian?.lastName,
            m.guardian?.phone,
          ),
      ),
    [members.data, filter, query],
  );
  const sorted = useMemo(() => sortPeople(visible, sort), [visible, sort]);

  const filters: Array<[Filter, string]> = [
    ['all', t('members.filterAll')],
    ['adult', t('members.filterAdults')],
    ['kid', t('members.filterKids')],
  ];

  return (
    <section className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-slate-50/95 px-4 pt-1 pb-2 backdrop-blur">
        <div className="flex items-baseline gap-2">
          <h1 className="text-2xl font-semibold">
            {archived ? t('members.archived') : t('members.title')}
          </h1>
          <button
            type="button"
            className="ml-auto text-sm text-slate-600 underline"
            onClick={() => setParams(archived ? {} : { archived: '1' }, { replace: true })}
          >
            {archived ? t('members.showActive') : t('members.showArchived')}
          </button>
        </div>
        <input
          type="search"
          className="field"
          placeholder={t('members.searchPlaceholder')}
          aria-label={t('actions.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex items-center gap-2">
          {filters.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`min-h-9 rounded-full px-3 text-sm font-medium ${filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
            >
              {label}
            </button>
          ))}
          <SortSelect value={sort} onChange={setSort} />
          <span className="ml-auto text-sm text-slate-500">
            {t('members.count', { count: visible.length })}
          </span>
        </div>
      </div>

      <ErrorMessage error={members.error} />

      {members.data && visible.length === 0 && (
        <p className="py-8 text-center text-slate-500">
          {members.data.length === 0 ? t('members.empty') : t('members.noResults')}
        </p>
      )}

      <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {sorted.map((m) => (
          <li key={m.id}>
            <Link
              to={`/members/${m.id}`}
              className="flex min-h-16 items-center gap-3 px-3 py-2 active:bg-slate-100"
            >
              <span
                className={`size-2.5 shrink-0 rounded-full ${STATUS_DOT[m.paymentStatus]}`}
                role="img"
                aria-label={t(`payStatus.${m.paymentStatus}`)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {m.firstName} {m.lastName}
                </span>
                <span className="block truncate text-sm text-slate-500">
                  {m.kind === 'kid' && m.guardian
                    ? t('members.guardianShort', {
                        name: `${m.guardian.firstName} ${m.guardian.lastName}`,
                      })
                    : (m.planName ?? t('members.noPlan'))}
                </span>
              </span>
              <BeltBadge belt={m.belt} stripes={m.stripes} />
            </Link>
          </li>
        ))}
      </ul>

      {canEdit && (
        <Link
          to="/members/new"
          aria-label={t('members.new')}
          className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg active:bg-slate-700"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
        </Link>
      )}
    </section>
  );
}
