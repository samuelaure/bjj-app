import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { IconSearch } from './icons';

/**
 * The few building blocks every screen uses, so the app reads as one product (requested
 * 2026-12-02: consistent headers, empty/loading/error states, primary vs secondary buttons,
 * confirmation on destructive actions, editing in overlays).
 */

export function PageHeader(props: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** A small line above the title (the date, the section) — context, not content. */
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
      <div className="mr-auto min-w-0">
        {props.eyebrow && <p className="eyebrow mb-1">{props.eyebrow}</p>}
        <h1 className="display truncate text-[2rem] md:text-[2.5rem]">{props.title}</h1>
        {props.subtitle && <div className="mt-1 text-sm text-ink-3">{props.subtitle}</div>}
      </div>
      {props.actions && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
    </div>
  );
}

/**
 * Empty states say what will appear here and offer the one action that fills it (NN/g): an
 * empty list is a starting point, not a dead end.
 */
export function EmptyState(props: {
  title: string;
  hint?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-line-strong/50 bg-surface px-4 py-10 text-center">
      {props.icon && (
        <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-sunken text-ink-3">
          {props.icon}
        </span>
      )}
      <p className="font-semibold text-ink">{props.title}</p>
      {props.hint && <p className="max-w-sm text-sm text-ink-3">{props.hint}</p>}
      {props.action && <div className="mt-2">{props.action}</div>}
    </div>
  );
}

/** Placeholder rows while loading: the layout does not jump when data arrives. */
export function Loading({
  rows = 4,
  variant = 'rows',
}: {
  rows?: number;
  variant?: 'rows' | 'kpis';
}) {
  const { t } = useTranslation();
  if (variant === 'kpis') {
    return (
      <div
        role="status"
        aria-label={t('ui.loading')}
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-[var(--radius-card)] bg-sunken" />
        ))}
      </div>
    );
  }
  return (
    <div role="status" aria-label={t('ui.loading')} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex h-16 items-center gap-3 rounded-[var(--radius-card)] bg-surface px-3"
        >
          <span className="size-10 shrink-0 animate-pulse rounded-full bg-sunken" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3 w-2/5 animate-pulse rounded bg-sunken" />
            <span className="h-2.5 w-1/4 animate-pulse rounded bg-sunken" />
          </span>
        </div>
      ))}
    </div>
  );
}

export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral' | 'brand';

const TONE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  neutral: 'bg-sunken text-ink-2',
  brand: 'bg-brand-soft text-brand',
};

/**
 * A status with colour, a glyph and words — never colour alone (WCAG 1.4.1): the earlier dots
 * told a colour-blind teacher nothing.
 */
export function StatusPill(props: {
  tone: Tone;
  children: ReactNode;
  icon?: ReactNode;
  size?: 'sm' | 'md';
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-semibold whitespace-nowrap ${props.size === 'md' ? 'px-2.5 py-1 text-sm' : 'px-2 py-0.5 text-xs'} ${TONE[props.tone]}`}
    >
      {props.icon}
      {props.children}
    </span>
  );
}

/** Initials in a circle; the ring takes the belt's colour so the roster reads by rank too. */
export function Avatar(props: {
  first: string;
  last: string;
  ring?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const initials = `${props.first.charAt(0)}${props.last.charAt(0)}`.toUpperCase();
  const size =
    props.size === 'lg'
      ? 'size-16 text-xl'
      : props.size === 'sm'
        ? 'size-9 text-xs'
        : 'size-11 text-sm';
  return (
    <span
      aria-hidden
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-sunken font-semibold text-ink-2 ${size}`}
      style={
        props.ring
          ? { boxShadow: `0 0 0 2.5px var(--color-surface), 0 0 0 4.5px ${props.ring}` }
          : undefined
      }
    >
      {initials}
    </span>
  );
}

/**
 * A key figure: label small and quiet, the number large (Refactoring UI: emphasise by
 * de-emphasising). Optional context line and a link to the list behind the number.
 */
export function Kpi(props: {
  label: string;
  value: ReactNode;
  context?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
  to?: string;
  linkLabel?: string;
}) {
  const accent: Record<Tone, string> = {
    ok: 'text-ok',
    warn: 'text-warn',
    danger: 'text-danger',
    info: 'text-info',
    neutral: 'text-ink-3',
    brand: 'text-brand',
  };
  const body = (
    <>
      <span className="flex items-center gap-2">
        {props.icon && <span className={accent[props.tone ?? 'neutral']}>{props.icon}</span>}
        <span className="text-sm font-medium text-ink-3">{props.label}</span>
      </span>
      <span className="display num text-[2.5rem] text-ink">{props.value}</span>
      {props.context && <span className="text-sm text-ink-2">{props.context}</span>}
    </>
  );
  const cls =
    'flex min-h-32 flex-col gap-1.5 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]';
  if (props.to?.startsWith('#')) {
    return (
      <a
        href={props.to}
        aria-label={props.linkLabel}
        className={`${cls} transition-colors hover:border-line-strong/60 active:bg-sunken`}
      >
        {body}
      </a>
    );
  }
  return props.to ? (
    <Link
      to={props.to}
      aria-label={props.linkLabel}
      className={`${cls} transition-colors hover:border-line-strong/60 active:bg-sunken`}
    >
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Filter chips with counts; one is always selected (aria-pressed). Scrolls sideways on phones. */
export function FilterChips<T extends string>(props: {
  options: Array<{ id: T; label: string; count?: number; tone?: Tone }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** Run to the screen edges on phones (when the row has nothing beside it). */
  bleed?: boolean;
}) {
  const dot: Record<Tone, string> = {
    ok: 'bg-ok',
    warn: 'bg-warn',
    danger: 'bg-danger',
    info: 'bg-info',
    neutral: 'bg-ink-3',
    brand: 'bg-brand',
  };
  return (
    <div
      role="group"
      aria-label={props.label}
      className={`flex gap-2 overflow-x-auto pb-1 ${props.bleed === false ? '' : '-mx-4 px-4 md:mx-0 md:px-0'}`}
    >
      {props.options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={props.value === o.id}
          onClick={() => props.onChange(o.id)}
          className="chip"
        >
          {o.tone && <span aria-hidden className={`size-2 rounded-full ${dot[o.tone]}`} />}
          {o.label}
          {o.count !== undefined && <span className="num opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A search box with its glyph; type=search gives the clear button on mobile keyboards. */
export function SearchField(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <label className={`relative block ${props.className ?? ''}`}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-3">
        <IconSearch className="size-5" />
      </span>
      <input
        type="search"
        className="field pl-10"
        placeholder={props.placeholder}
        aria-label={t('actions.search')}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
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
      className={`modal m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-2xl bg-surface p-0 shadow-[var(--shadow-pop)] md:m-auto md:rounded-2xl ${props.wide ? 'md:max-w-3xl' : 'md:max-w-lg'}`}
      onClose={props.onClose}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      {props.open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="display mr-auto text-2xl">{props.title}</h2>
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
        <div className="text-sm text-ink-2">{state?.body}</div>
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
    <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4">
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={props.value === tab.id}
          onClick={() => props.onChange(tab.id)}
          className={`min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium ${props.value === tab.id ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
