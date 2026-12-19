'use client';

import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleDashed,
  Clock,
  Info,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { forwardRef, useId } from 'react';
import { ApiError } from '@/lib/api';
import { RUN_STATUS_LABEL } from '@/lib/format';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

// ───────────── botones ─────────────

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary:
    'bg-brand text-ink hover:bg-brand-hover active:bg-brand-press disabled:bg-line disabled:text-ink-subtle border border-transparent',
  secondary:
    'border border-line-input text-ink hover:bg-raised active:bg-well disabled:text-ink-subtle disabled:border-line',
  quiet:
    'border border-transparent text-ink-muted hover:text-ink hover:bg-raised disabled:text-ink-subtle',
  danger:
    'border border-danger/60 text-danger hover:bg-danger/10 active:bg-danger/15 disabled:opacity-50',
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: 'sm' | 'md';
    busy?: boolean;
    icon?: ReactNode;
  }
>(function Button(
  { variant = 'secondary', size = 'md', busy, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={rest.type ?? 'button'}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors duration-150 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-8 px-3 text-label' : 'h-10 px-4 text-[0.875rem]',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

// ───────────── campos ─────────────

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  aside,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor: string;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-label font-medium text-ink">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {error ? (
        <p
          id={`${htmlFor}-error`}
          className="flex items-center gap-1.5 text-meta text-danger"
          role="alert"
        >
          <AlertTriangle aria-hidden className="size-3.5" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-meta text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const fieldBase =
  'w-full border border-line-input bg-well px-3 text-[0.875rem] text-ink transition-colors duration-150 hover:border-ink-subtle focus:border-accent focus:outline-none focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60 aria-[invalid=true]:border-danger';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cx(fieldBase, 'h-10', className)} {...rest} />;
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea ref={ref} className={cx(fieldBase, 'min-h-24 py-2 leading-6', className)} {...rest} />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <select ref={ref} className={cx(fieldBase, 'h-10 appearance-auto', className)} {...rest}>
        {children}
      </select>
    );
  },
);

export function Slider({
  id,
  label,
  value,
  onChange,
  low,
  high,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  low: string;
  high: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-label font-medium">
          {label}
        </label>
        <output htmlFor={id} className="font-mono text-meta text-ink-muted">
          {value}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-[var(--color-brand-hover)]"
        aria-valuetext={`${value} de 100`}
      />
      <div className="flex justify-between text-meta text-ink-subtle">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}

// ───────────── estados ─────────────

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('animate-pulse bg-raised', className)} />;
}

export function LoadingRows({ rows = 4, label = 'Cargando' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 border border-dashed border-line px-6 py-10">
      <p className="text-section font-light">{title}</p>
      {body && <div className="max-w-prose text-ink-muted">{body}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 border border-danger/40 bg-danger/5 px-5 py-4"
    >
      <p className="flex items-center gap-2 font-medium text-danger">
        <XCircle aria-hidden className="size-4" />
        {e?.message ?? 'No se pudo cargar la información.'}
      </p>
      {e?.requestId && (
        <p className="font-mono text-meta text-ink-subtle">requestId {e.requestId}</p>
      )}
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  children: ReactNode;
}) {
  const map = {
    info: { cls: 'border-info/40 text-info', Icon: Info },
    warning: { cls: 'border-warning/40 text-warning', Icon: AlertTriangle },
    danger: { cls: 'border-danger/40 text-danger', Icon: XCircle },
    success: { cls: 'border-success/40 text-success', Icon: CheckCircle2 },
  }[tone];
  return (
    <div
      className={cx('flex items-start gap-2.5 border-l-2 bg-surface px-4 py-3 text-label', map.cls)}
    >
      <map.Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="text-ink-muted [&_strong]:text-ink">{children}</div>
    </div>
  );
}

const RUN_TONE: Record<string, { cls: string; Icon: typeof Clock; spin?: boolean }> = {
  queued: { cls: 'text-ink-muted', Icon: Clock },
  running: { cls: 'text-accent', Icon: Loader2, spin: true },
  succeeded: { cls: 'text-success', Icon: CheckCircle2 },
  failed: { cls: 'text-danger', Icon: XCircle },
  cancelled: { cls: 'text-ink-subtle', Icon: Ban },
  timed_out: { cls: 'text-warning', Icon: AlertTriangle },
  idle: { cls: 'text-ink-subtle', Icon: CircleDashed },
};

export function RunStatusTag({ status }: { status: string }) {
  const t = RUN_TONE[status] ?? RUN_TONE.idle!;
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-label', t.cls)}>
      <t.Icon aria-hidden className={cx('size-3.5', t.spin && 'animate-spin')} />
      {RUN_STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function Tag({
  children,
  tone = 'neutral',
  title,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'brand' | 'warning' | 'info';
  title?: string;
}) {
  const cls = {
    neutral: 'border-line-strong text-ink-muted',
    brand: 'border-brand/70 bg-accent-soft text-accent',
    warning: 'border-warning/50 text-warning',
    info: 'border-info/50 text-info',
  }[tone];
  return (
    <span
      title={title}
      className={cx('inline-flex h-6 items-center gap-1 border px-2 text-meta', cls)}
    >
      {children}
    </span>
  );
}

export function SimulatedTag() {
  return (
    <Tag
      tone="warning"
      title="Respuestas simuladas por el proveedor mock: no provienen de un modelo real."
    >
      Simulado
    </Tag>
  );
}

// ───────────── layout ─────────────

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-line pb-6 md:flex-row md:items-end md:justify-between">
      <div className="flex max-w-3xl flex-col gap-2">
        <h1 className="text-title font-light tracking-[-0.01em]">{title}</h1>
        {description && <p className="text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cx('flex flex-col gap-4', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-section font-light">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

// ───────────── diálogo ─────────────

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-void/70" />
        <RDialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col border border-line-strong bg-surface">
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="flex flex-col gap-1">
              <RDialog.Title className="text-section font-light">{title}</RDialog.Title>
              {description ? (
                <RDialog.Description className="text-label text-ink-muted">
                  {description}
                </RDialog.Description>
              ) : (
                <RDialog.Description className="sr-only">{title}</RDialog.Description>
              )}
            </div>
            <RDialog.Close asChild>
              <button aria-label="Cerrar" className="p-1 text-ink-muted hover:text-ink">
                <X className="size-4" aria-hidden />
              </button>
            </RDialog.Close>
          </div>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
          {footer && (
            <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>
          )}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
