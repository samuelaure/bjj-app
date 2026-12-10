import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Member, MemberKind } from '@bjj/shared';
import { BeltBadge, beltColor } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { IconPeople, IconPlus } from '../../components/icons';
import { PayStatusPill } from '../../components/PayStatus';
import { SortSelect, useSort } from '../../components/SortSelect';
import {
  Avatar,
  EmptyState,
  FilterChips,
  Loading,
  PageHeader,
  SearchField,
} from '../../components/ui';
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

/**
 * The roster. Phone: a list of cards. Desktop: a table with a sticky header (the usual layout of
 * gym management apps). "New member" opens the editor in an overlay; `/members/new` opens it too.
 */
export function MembersPage({ creating = false }: { creating?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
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

  const all = members.data ?? [];
  const filters: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: t('members.filterAll'), count: all.length },
    {
      id: 'adult',
      label: t('members.filterAdults'),
      count: all.filter((m) => m.kind === 'adult').length,
    },
    {
      id: 'kid',
      label: t('members.filterKids'),
      count: all.filter((m) => m.kind === 'kid').length,
    },
  ];
  const owing = all.filter((m) => m.paymentStatus === 'overdue').length;

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title={archived ? t('members.archived') : t('members.title')}
        subtitle={
          members.data && (
            <>
              {t('members.count', { count: visible.length })}
              {!archived && owing > 0 && (
                <>
                  {' · '}
                  <Link
                    to="/payments?filter=overdue"
                    className="font-semibold text-danger underline-offset-2 hover:underline"
                  >
                    {t('ux.overdueCount', { count: owing })}
                  </Link>
                </>
              )}
            </>
          )
        }
        actions={
          <>
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={() => setParams(archived ? {} : { archived: '1' }, { replace: true })}
            >
              {archived ? t('members.showActive') : t('members.showArchived')}
            </button>
            {canEdit && (
              <Link to="/members/new" className="btn-primary hidden md:inline-flex">
                <IconPlus className="size-5" />
                {t('members.new')}
              </Link>
            )}
          </>
        }
      />
      <div className="sticky-bar z-10 -mx-4 flex flex-col gap-2 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur md:static md:mx-0 md:flex-row md:items-center md:border-0 md:bg-transparent md:px-0 md:py-0">
        <SearchField
          className="md:w-80"
          value={query}
          onChange={setQuery}
          placeholder={t('members.searchPlaceholder')}
        />
        <div className="flex min-w-0 items-center gap-2 md:flex-1">
          <div className="min-w-0 flex-1">
            <FilterChips
              bleed={false}
              label={t('ux.filterKind')}
              options={filters}
              value={filter}
              onChange={setFilter}
            />
          </div>
          <SortSelect value={sort} onChange={setSort} />
        </div>
      </div>

      {canEdit && !archived && <SignupRequests />}
      <ErrorMessage error={members.error} onRetry={() => void members.refetch()} />
      {members.isPending && <Loading />}
      {members.data && visible.length === 0 && (
        <EmptyState
          icon={<IconPeople />}
          title={members.data.length === 0 ? t('members.empty') : t('members.noResults')}
          hint={members.data.length > 0 ? t('ux.noResultsHint') : undefined}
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
          {/* Phone: name first; the belt reads from the ring and the badge; status only when it
              needs attention (paid is the normal case and stays quiet). */}
          <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface md:hidden">
            {visible.map((m) => (
              <li key={m.id} className="border-b border-line last:border-b-0">
                <Link
                  to={`/members/${m.id}`}
                  className="flex min-h-18 items-center gap-3 px-3 py-2.5 active:bg-sunken"
                >
                  <Avatar first={m.firstName} last={m.lastName} ring={beltColor(m.belt)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {m.firstName} {m.lastName}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-ink-3">
                      <BeltBadge belt={m.belt} stripes={m.stripes} size="sm" />
                      <span className="truncate">
                        {m.kind === 'kid' && m.guardian
                          ? t('members.guardianShort', {
                              name: `${m.guardian.firstName} ${m.guardian.lastName}`,
                            })
                          : (m.planName ?? t('members.noPlan'))}
                      </span>
                    </span>
                  </span>
                  {m.paymentStatus !== 'paid' && <PayStatusPill status={m.paymentStatus} />}
                </Link>
              </li>
            ))}
          </ul>
          {/* Desktop */}
          <div className="hidden max-h-[calc(100dvh-15rem)] overflow-auto rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)] md:block">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-line">
                  <th className="eyebrow px-4 py-3 whitespace-nowrap">{t('members.colName')}</th>
                  <th className="eyebrow px-4 py-3 whitespace-nowrap">{t('members.belt')}</th>
                  <th className="eyebrow px-4 py-3 whitespace-nowrap">{t('members.plan')}</th>
                  <th className="eyebrow px-4 py-3 whitespace-nowrap">{t('members.colStatus')}</th>
                  <th className="eyebrow px-4 py-3 whitespace-nowrap text-right">
                    {t('portal.nextDue')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => (
                  <tr
                    key={m.id}
                    className="cursor-pointer border-b border-line last:border-b-0 hover:bg-sunken"
                    onClick={() => void navigate(`/members/${m.id}`)}
                  >
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-3">
                        <Avatar first={m.firstName} last={m.lastName} size="sm" />
                        <span className="min-w-0">
                          <Link
                            to={`/members/${m.id}`}
                            className="block font-semibold hover:underline"
                          >
                            {m.firstName} {m.lastName}
                          </Link>
                          <span className="block text-xs text-ink-3">
                            {m.kind === 'kid' && m.guardian
                              ? t('members.guardianShort', {
                                  name: `${m.guardian.firstName} ${m.guardian.lastName}`,
                                })
                              : m.kind === 'kid'
                                ? t('members.kindKid')
                                : t('members.kindAdult')}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <BeltBadge belt={m.belt} stripes={m.stripes} />
                        <span className="text-ink-2">
                          {t(`belts.${m.belt}`)}
                          {m.stripes > 0 && <span className="text-ink-3">{` · ${m.stripes}`}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-2">{m.planName ?? t('members.noPlan')}</td>
                    <td className="px-4 py-2.5">
                      <PayStatusPill status={m.paymentStatus} />
                    </td>
                    <td className="num px-4 py-2.5 text-right text-ink-2">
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
          className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-2xl bg-ink text-surface shadow-[var(--shadow-pop)] active:bg-ink/80 md:hidden"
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
