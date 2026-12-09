import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import {
  IMPORT_COLUMNS,
  importTemplateCsv,
  type ImportIssue,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportResult,
} from '@bjj/shared';
import { BeltBadge } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { PageHeader, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDate, formatMonth } from '../../lib/format';
import { useAccess } from '../home/Layout';
import { MEMBERS_KEY } from './MemberEditor';

/** Same cap the API enforces (importRequestSchema): about a thousand rows. */
const MAX_CHARS = 95_000;

const STATUS_STYLE: Record<ImportPreviewRow['status'], string> = {
  new: 'bg-emerald-100 text-emerald-800',
  existing: 'bg-slate-100 text-slate-700',
  error: 'bg-red-100 text-red-800',
};

/**
 * Bulk load of the paper notebook (admin only). Download the template → fill it in a spreadsheet →
 * choose the file → read the preview (every row: new, already exists, or what is wrong) →
 * confirm. The server repeats the whole check on confirm; nothing is written before that.
 */
export function ImportPage() {
  const { t } = useTranslation();
  const access = useAccess();
  const queryClient = useQueryClient();
  const { ask, dialog } = useConfirm();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [tooBig, setTooBig] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);

  const preview = useMutation({
    mutationFn: (f: { name: string; csv: string }) =>
      api<ImportPreview>('/members/import/preview', {
        method: 'POST',
        body: { fileName: f.name, csv: f.csv },
      }),
  });
  const commit = useMutation({
    mutationFn: (p: ImportPreview) =>
      api<ImportResult>('/members/import', {
        method: 'POST',
        body: { fileName: file!.name, csv: file!.csv, fileHash: p.fileHash },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: MEMBERS_KEY }),
  });

  if (!access.admin) return <Navigate to="/members" replace />;

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    preview.reset();
    commit.reset();
    const csv = await f.text();
    setTooBig(csv.length > MAX_CHARS);
    if (csv.length > MAX_CHARS) {
      setFile(null);
      return;
    }
    setFile({ name: f.name, csv });
    preview.mutate({ name: f.name, csv });
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([importTemplateCsv()], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = t('import.templateFile');
    a.click();
    URL.revokeObjectURL(url);
  };

  const p = preview.data;
  const confirm = async () => {
    if (!p) return;
    const ok = await ask({
      title: t('import.confirmTitle'),
      body: t('import.confirmBody', { count: p.counts.new, skipped: p.counts.existing }),
      confirm: t('import.confirmAction', { count: p.counts.new }),
      danger: false,
    });
    if (ok) commit.mutate(p);
  };
  const rows = (p?.rows ?? []).filter(
    (r) => !onlyProblems || r.status === 'error' || r.warnings.length > 0,
  );

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title={t('import.title')}
        subtitle={t('import.subtitle')}
        actions={
          <Link to="/members" className="btn-ghost text-sm">
            {t('import.back')}
          </Link>
        }
      />

      <div className="card">
        <h2 className="font-semibold">{t('import.step1')}</h2>
        <p className="text-sm text-slate-600">{t('import.step1Hint')}</p>
        <div>
          <button type="button" className="btn-secondary" onClick={download}>
            {t('import.downloadTemplate')}
          </button>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-slate-700">
            {t('import.columnsTitle')}
          </summary>
          <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
            {IMPORT_COLUMNS.map((c) => (
              <div key={c} className="contents">
                <dt className="font-mono text-xs text-slate-900 sm:pt-0.5">{c}</dt>
                <dd className="mb-2 text-slate-600 sm:mb-0">
                  {t(`import.col.${c}` as 'import.col.nombre')}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      <div className="card">
        <h2 className="font-semibold">{t('import.step2')}</h2>
        <label className="btn-primary w-fit cursor-pointer">
          {t('import.chooseFile')}
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => void choose(e)}
          />
        </label>
        {file && (
          <p className="text-sm text-slate-600">{t('import.fileName', { name: file.name })}</p>
        )}
        {tooBig && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {t('import.tooBig')}
          </p>
        )}
        <ErrorMessage error={preview.error} />
        {preview.isPending && <p className="text-sm text-slate-600">{t('import.checking')}</p>}
      </div>

      {p && !commit.data && (
        <div className="card">
          <h2 className="font-semibold">{t('import.step3')}</h2>
          {p.importedBefore && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {t('import.importedBefore', { date: formatDate(p.importedBefore.slice(0, 10)) })}
            </p>
          )}
          {p.fileError && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {t(`import.fileError.${p.fileError}` as 'import.fileError.empty', {
                columns: p.missingColumns.join(', '),
              })}
            </p>
          )}
          {p.unknownColumns.length > 0 && (
            <p className="text-sm text-slate-600">
              {t('import.unknownColumns', { columns: p.unknownColumns.join(', ') })}
            </p>
          )}
          {!p.fileError && (
            <>
              <ul className="flex flex-wrap gap-2 text-sm">
                {(['new', 'existing', 'error'] as const).map((s) => (
                  <li key={s} className={`rounded-full px-3 py-1 font-medium ${STATUS_STYLE[s]}`}>
                    {t(`import.count.${s}`, { count: p.counts[s] })}
                  </li>
                ))}
              </ul>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={onlyProblems}
                  onChange={(e) => setOnlyProblems(e.target.checked)}
                />
                {t('import.onlyProblems')}
              </label>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {rows.map((r) => (
                  <PreviewRow key={r.line} row={r} />
                ))}
              </ul>
              {p.counts.error > 0 ? (
                <p className="text-sm font-medium text-red-800">{t('import.fixFirst')}</p>
              ) : p.counts.new === 0 ? (
                <p className="text-sm text-slate-600">{t('import.nothingNew')}</p>
              ) : null}
              <ErrorMessage error={commit.error} />
              <div>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={p.counts.error > 0 || p.counts.new === 0 || commit.isPending}
                  onClick={() => void confirm()}
                >
                  {t('import.confirmAction', { count: p.counts.new })}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {commit.data && (
        <div className="card" role="status">
          <h2 className="font-semibold">{t('import.doneTitle')}</h2>
          <p className="text-sm text-slate-700">
            {t('import.done', {
              count: commit.data.created,
              skipped: commit.data.skipped,
              guardians: commit.data.guardiansCreated,
            })}
          </p>
          <div>
            <Link to="/members" className="btn-primary">
              {t('import.seeMembers')}
            </Link>
          </div>
        </div>
      )}
      {dialog}
    </section>
  );
}

function PreviewRow({ row: r }: { row: ImportPreviewRow }) {
  const { t } = useTranslation();
  const issue = (kind: 'error' | 'warning', i: ImportIssue) => {
    const msg = t(`import.${kind}.${i.code}` as 'import.error.required', {
      defaultValue: t(`import.${kind}.generic` as 'import.error.generic'),
    });
    return i.field ? `${i.field}: ${msg}` : msg;
  };
  return (
    <li className="flex flex-col gap-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="w-14 shrink-0 text-xs text-slate-500 tabular-nums">
          {t('import.line', { line: r.line })}
        </span>
        <span className="min-w-0 flex-1 font-medium">{r.name || '—'}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}>
          {t(`import.status.${r.status}`)}
        </span>
      </div>
      {r.status !== 'error' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-16 text-slate-600">
          <span>{r.kind === 'kid' ? t('members.kindKid') : t('members.kindAdult')}</span>
          {r.belt && <BeltBadge belt={r.belt} stripes={r.stripes} />}
          <span>{r.planName ?? t('members.noPlan')}</span>
          {r.paidThrough && (
            <span>{t('import.paidThrough', { month: formatMonth(r.paidThrough) })}</span>
          )}
          {r.guardianName && <span>{t('members.guardianShort', { name: r.guardianName })}</span>}
          {r.existingId && (
            <Link to={`/members/${r.existingId}`} className="underline">
              {t('import.openExisting')}
            </Link>
          )}
        </div>
      )}
      {r.errors.map((i, k) => (
        <p key={`e${k}`} className="pl-16 text-red-800">
          {issue('error', i)}
        </p>
      ))}
      {r.warnings.map((i, k) => (
        <p key={`w${k}`} className="pl-16 text-amber-800">
          {issue('warning', i)}
        </p>
      ))}
    </li>
  );
}
