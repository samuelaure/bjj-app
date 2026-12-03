import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The few building blocks every screen uses, so the app reads as one product (requested
 * 2026-12-02: consistent headers, empty/loading/error states, primary vs secondary buttons,
 * confirmation on destructive actions, editing in overlays).
 */

export function PageHeader(props: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <h1 className="truncate text-2xl font-semibold">{props.title}</h1>
        {props.subtitle && <div className="text-sm text-slate-500">{props.subtitle}</div>}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2">{props.actions}</div>}
    </div>
  );
}

export function EmptyState(props: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
      <p className="font-medium text-slate-700">{props.title}</p>
      {props.hint && <p className="max-w-sm text-sm text-slate-500">{props.hint}</p>}
      {props.action}
    </div>
  );
}

/** Placeholder rows while loading: the layout does not jump when data arrives. */
export function Loading({ rows = 4 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t('ui.loading')} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-200/70" />
      ))}
    </div>
  );
}

/**
 * Editing overlay on the native <dialog> (focus trap, Esc to close, inert background for free).
 * Bottom sheet on phones, centred panel from md up. The page behind does not change while open.
 */
export function Modal(props: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  return (
    <dialog
      ref={ref}
      className={`modal m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-2xl bg-white p-0 md:m-auto md:rounded-2xl ${props.wide ? 'md:max-w-3xl' : 'md:max-w-lg'}`}
      onClose={props.onClose}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      {props.open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
            <h2 className="mr-auto text-lg font-semibold">{props.title}</h2>
            <CloseButton onClick={props.onClose} />
          </div>
          <div className="overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {props.children}
          </div>
        </div>
      )}
    </dialog>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="btn-ghost px-2"
      aria-label={t('actions.close')}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/**
 * Confirmation for destructive or irreversible actions, replacing window.confirm (which blocks
 * the page, cannot be styled and says nothing about consequences).
 */
export function useConfirm() {
  const { t } = useTranslation();
  const [state, setState] = useState<{
    title: string;
    body: ReactNode;
    confirm: string;
    danger: boolean;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const ask = (o: { title: string; body: ReactNode; confirm: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => setState({ ...o, danger: o.danger ?? true, resolve }));
  const close = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
  };
  const dialog = (
    <Modal open={state !== null} title={state?.title ?? ''} onClose={() => close(false)}>
      <div className="flex flex-col gap-4">
        <div className="text-sm text-slate-700">{state?.body}</div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={() => close(false)}>
            {t('actions.cancel')}
          </button>
          <button
            type="button"
            className={state?.danger ? 'btn-danger' : 'btn-primary'}
            onClick={() => close(true)}
          >
            {state?.confirm}
          </button>
        </div>
      </div>
    </Modal>
  );
  return { ask, dialog };
}

/** Tabs bound to a URL search param, so a tab can be linked to and survives reloads. */
export function Tabs<T extends string>(props: {
  tabs: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4">
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={props.value === tab.id}
          onClick={() => props.onChange(tab.id)}
          className={`min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium ${props.value === tab.id ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
