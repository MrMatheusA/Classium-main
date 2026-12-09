import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Alert, Button, Field, Modal, cx, inputCls } from '../ui/kit';

/** Peças pequenas do Painel Administrativo */

export function StatGrid({ items }: { items: { label: string; value: React.ReactNode; icon?: LucideIcon; tone?: 'danger' | 'warning' | 'success' | 'neutral'; onClick?: () => void }[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--border)] sm:grid-cols-3 xl:grid-cols-4">
      {items.map((m) => {
        const Icon = m.icon;
        const color =
          m.tone === 'danger' ? '#B42318' : m.tone === 'warning' ? '#A15C07' : m.tone === 'success' ? '#067647' : 'var(--text-heading)';
        const Tag: any = m.onClick ? 'button' : 'div';
        return (
          <Tag
            key={m.label}
            type={m.onClick ? 'button' : undefined}
            onClick={m.onClick}
            className={cx('bg-[var(--bg-card)] px-5 py-4 text-left', m.onClick && 'transition-colors hover:bg-[var(--bg-card-alt)]')}
          >
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)]">
              {Icon && <Icon className="h-3.5 w-3.5" />}
              {m.label}
            </p>
            <p className="mt-1 font-serif text-[26px] font-semibold leading-none tabular-nums" style={{ color }}>
              {m.value}
            </p>
          </Tag>
        );
      })}
    </div>
  );
}

export function BarList({ items, format }: { items: { label: string; value: number; hint?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-[13px] text-[var(--text-muted)]">Sem dados ainda.</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="truncate text-[var(--text-body)]">{i.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-[var(--text-heading)]">{format ? format(i.value) : i.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-card-alt)]">
            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function useToast() {
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);
  const node = toast ? (
    <Alert tone={toast.tone} action={<Button size="sm" variant="ghost" onClick={() => setToast(null)}>Fechar</Button>}>
      {toast.text}
    </Alert>
  ) : null;
  return { show: (text: string, tone: 'success' | 'danger' = 'success') => setToast({ text, tone }), node };
}

/** Confirmação com justificativa (obrigatória ou não) */
export function ReasonModal({
  open,
  title,
  text,
  confirmLabel,
  danger,
  requireReason,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  text?: string;
  confirmLabel: string;
  danger?: boolean;
  requireReason?: boolean;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title={title}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={requireReason && !reason.trim()} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {text && <p className="text-[14px] leading-relaxed text-[var(--text-body)]">{text}</p>}
        <Field label={requireReason ? 'Justificativa' : 'Observação (opcional)'} required={requireReason}>
          {(id) => <textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, 'resize-none')} />}
        </Field>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}

export function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-[var(--border)] py-2 text-[13px] last:border-0">
      <dt className="text-[var(--text-muted)]">{label}</dt>
      <dd className="text-right font-medium text-[var(--text-heading)]">{children ?? '—'}</dd>
    </div>
  );
}

/** exporta uma lista como CSV (abre no Excel) */
export function downloadCsv(name: string, rows: Record<string, any>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n');
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}