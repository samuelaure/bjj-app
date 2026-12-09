import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Member, MemberKind, PaymentStatus } from '@bjj/shared';
import { BeltBadge } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { SortSelect, useSort } from '../../components/SortSelect';
import { EmptyState, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDate, matches, sortPeople } from '../../lib/format';
import { useSession } from '../auth/session';
import { MEMBERS_KEY, MemberEditor } from './MemberEditor';
import { SignupRequests } from '../signup/SignupPages';

export { MEMBERS_KEY };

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

/**
 * The roster. Phone: a list of cards. Desktop: a table with a sticky header (the usual layout of
 * gym management apps). "New member" opens the editor in an overlay; `/members/new` opens it too.
 */
export function MembersPage({ creating = false }: { creating?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useSession();
  const canEdit = me.gym?.roles.some((r) => r === 'admin' || r === 'reception') ?? false;
  const isAdmin = me.gym?.roles.includes('admin') ?? false;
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
      sortPeople(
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
        sort,
      ),
    [members.data, filter, query, sort],
  );

  const filters: Array<[Filter, string]> = [
    ['all', t('members.filterAll')],
    ['adult', t('members.filterAdults')],
    ['kid', t('members.filterKids')],
  ];

  return (
    <section className="flex flex-col gap-3">
      <PageHeader
        title={archived ? t('members.archived') : t('members.title')}
        subtitle={members.data && t('members.count', { count: visible.length })}
        actions={
          <>
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={() => setParams(archived ? {} : { archived: '1' }, { replace: true })}
            >
              {archived ? t('members.showActive') : t('members.showArchived')}
            </button>
            {isAdmin && !archived && (
              <Link to="/members/import" className="btn-secondary text-sm">
                {t('members.import')}
              </Link>
            )}
            {canEdit && (
              <Link to="/members/new" className="btn-primary hidden md:inline-flex">
                {t('members.new')}
              </Link>
            )}
          </>
        }
      />
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-slate-50/95 px-4 py-2 backdrop-blur md:static md:mx-0 md:flex-row md:items-center md:px-0">
        <input
          type="search"
          className="field md:max-w-sm"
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
        </div>
      </div>

      {canEdit && !archived && <SignupRequests />}
      <ErrorMessage error={members.error} />
      {members.isPending && <Loading />}
      {members.data && visible.length === 0 && (
        <EmptyState
          title={members.data.length === 0 ? t('members.empty') : t('members.noResults')}
          action={
            canEdit && members.data.length === 0 ? (
              <Link to="/members/new" className="btn-primary">
                {t('members.new')}
              </Link>
            ) : undefined
          }
        />
      )}

      {visible.length > 0 && (
        <>
          {/* Phone */}
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white md:hidden">
            {visible.map((m) => (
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
          {/* Desktop */}
          <div className="hidden max-h-[calc(100dvh-14rem)] overflow-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-100 text-xs tracking-wide text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">{t('members.colName')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.kind')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.belt')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.plan')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.colStatus')}</th>
                  <th className="px-4 py-3 font-medium">{t('portal.nextDue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((m) => (
                  <tr
                    key={m.id}
                    className="cursor-pointer hover:bg-slate-50"
                    onClick={() => void navigate(`/members/${m.id}`)}
                  >
                    <td className="px-4 py-2.5">
                      <Link to={`/members/${m.id}`} className="font-medium hover:underline">
                        {m.firstName} {m.lastName}
                      </Link>
                      {m.kind === 'kid' && m.guardian && (
                        <span className="block text-xs text-slate-500">
                          {t('members.guardianShort', {
                            name: `${m.guardian.firstName} ${m.guardian.lastName}`,
                          })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {m.kind === 'kid' ? t('members.kindKid') : t('members.kindAdult')}
                    </td>
                    <td className="px-4 py-2.5">
                      <BeltBadge belt={m.belt} stripes={m.stripes} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {m.planName ?? t('members.noPlan')}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={`size-2.5 rounded-full ${STATUS_DOT[m.paymentStatus]}`}
                          aria-hidden
                        />
                        {t(`payStatus.${m.paymentStatus}`)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                      {m.nextDue ? formatDate(m.nextDue) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canEdit && (
        <Link
          to="/members/new"
          aria-label={t('members.new')}
          className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg active:bg-slate-700 md:hidden"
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
      <MemberEditor
        open={creating}
        onClose={() => void navigate('/members', { replace: true })}
        onSaved={(m) => void navigate(`/members/${m.id}`, { replace: true })}
      />
    </section>
  );
}
