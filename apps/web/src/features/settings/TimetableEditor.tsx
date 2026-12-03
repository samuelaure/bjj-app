import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CLASS_AUDIENCES,
  type ClassAudience,
  type StaffMember,
  type TimetableClass,
  type TimetableInput,
} from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';
import { formatMinutes } from '../../lib/format';

const KEY = ['timetable'] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/**
 * Admin: the weekly timetable, grouped by day. "Remove" retires a class (active = false): past
 * attendance keeps pointing at it, and editing it again brings it back.
 */
export function TimetableEditor() {
  const { t } = useTranslation();
  const list = useQuery({ queryKey: KEY, queryFn: () => api<TimetableClass[]>('/timetable') });
  const [editing, setEditing] = useState<string | null>(null);
  const active = (list.data ?? []).filter((c) => c.active);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-medium">{t('timetable.title')}</h2>
      {WEEKDAYS.map((d) => {
        const day = active.filter((c) => c.weekday === d);
        if (day.length === 0) return null;
        return (
          <div key={d}>
            <h3 className="text-sm font-medium text-slate-500">{t(`weekday.${d}`)}</h3>
            <ul className="divide-y divide-slate-100">
              {day.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex w-full items-baseline gap-2 py-2 text-left"
                    onClick={() => setEditing(c.id)}
                  >
                    <span className="w-24 shrink-0 text-sm tabular-nums">
                      {formatMinutes(c.startMinute)}
                      {' – '}
                      {formatMinutes(c.endMinute)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                    <span className="truncate text-xs text-slate-500">
                      {c.instructorName ?? ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <button type="button" className="btn-primary self-start" onClick={() => setEditing('new')}>
        {t('timetable.add')}
      </button>
      <Modal
        open={editing !== null}
        title={editing === 'new' ? t('timetable.add') : t('timetable.edit')}
        onClose={() => setEditing(null)}
      >
        {editing !== null && (
          <ClassForm
            cls={list.data?.find((x) => x.id === editing) ?? null}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
      <ErrorMessage error={list.error} />
    </div>
  );
}

function ClassForm({ cls, onDone }: { cls: TimetableClass | null; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<StaffMember[]>('/staff') });
  const [name, setName] = useState(cls?.name ?? '');
  const [audience, setAudience] = useState<ClassAudience>(cls?.audience ?? 'adults');
  const [weekday, setWeekday] = useState(cls?.weekday ?? 1);
  const [start, setStart] = useState(formatMinutes(cls?.startMinute ?? 19 * 60 + 30));
  const [end, setEnd] = useState(formatMinutes(cls?.endMinute ?? 20 * 60 + 30));
  const [instructorId, setInstructorId] = useState(cls?.instructorId ?? '');
  const [capacity, setCapacity] = useState(cls?.capacity ? String(cls.capacity) : '');
  const done = async () => {
    await qc.invalidateQueries({ queryKey: KEY });
    await qc.invalidateQueries({ queryKey: ['schedule'] });
    await qc.invalidateQueries({ queryKey: ['classes'] });
    onDone();
  };
  const save = useMutation({
    mutationFn: (body: TimetableInput) =>
      cls
        ? api<void>(`/timetable/${cls.id}`, { method: 'PUT', body })
        : api<void>('/timetable', { method: 'POST', body }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/timetable/${cls!.id}/remove`, { method: 'POST' }),
    onSuccess: done,
  });
  const id = cls?.id ?? 'new';
  const { ask, dialog } = useConfirm();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          name,
          audience,
          weekday,
          startMinute: toMinutes(start),
          endMinute: toMinutes(end),
          instructorId: instructorId || null,
          capacity: capacity ? Number(capacity) : null,
        });
      }}
    >
      <label className="label" htmlFor={`cn-${id}`}>
        {t('timetable.name')}
      </label>
      <input
        id={`cn-${id}`}
        className="field"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`cd-${id}`}>
            {t('timetable.weekday')}
          </label>
          <select
            id={`cd-${id}`}
            className="field"
            value={weekday}
            onChange={(e) => setWeekday(Number(e.target.value))}
          >
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                {t(`weekday.${d}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`ca-${id}`}>
            {t('timetable.audience')}
          </label>
          <select
            id={`ca-${id}`}
            className="field"
            value={audience}
            onChange={(e) => setAudience(e.target.value as ClassAudience)}
          >
            {CLASS_AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {t(`attendance.audience.${a}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`cs-${id}`}>
            {t('timetable.start')}
          </label>
          <input
            id={`cs-${id}`}
            className="field"
            type="time"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`ce-${id}`}>
            {t('timetable.end')}
          </label>
          <input
            id={`ce-${id}`}
            className="field"
            type="time"
            required
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`ci-${id}`}>
            {t('timetable.instructor')}
          </label>
          <select
            id={`ci-${id}`}
            className="field"
            value={instructorId}
            onChange={(e) => setInstructorId(e.target.value)}
          >
            <option value="">—</option>
            {staff.data?.map((s) => (
              <option key={s.userId} value={s.userId}>
                {s.displayName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`cc-${id}`}>
            {t('timetable.capacity')}
          </label>
          <input
            id={`cc-${id}`}
            className="field"
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={save.isPending}>
          {t('actions.save')}
        </button>
      </div>
      {cls && (
        <button
          type="button"
          className="btn-secondary text-red-700"
          disabled={remove.isPending}
          onClick={() => {
            void ask({
              title: t('timetable.remove'),
              body: t('timetable.removeConfirm'),
              confirm: t('timetable.remove'),
            }).then((ok) => ok && remove.mutate());
          }}
        >
          {t('timetable.remove')}
        </button>
      )}
      <ErrorMessage error={save.error ?? remove.error ?? staff.error} />
      {dialog}
    </form>
  );
}
