import { Clock, MessageCircle } from 'lucide-react';
import { horaTermino, WHATSAPP_POR_MINUTO, type PlanoWhatsApp } from '../../../services/whatsapp/whatsappEmMassa';
import { cx } from '../../ui/kit';

/** Opção "Enviar também pelo WhatsApp (ClarixZap)" — começa desmarcada. */
export function WhatsAppOpcao({
  checked,
  onChange,
  plano,
  hasAudience,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  plano: PlanoWhatsApp;
  hasAudience: boolean;
}) {
  const hint = !hasAudience
    ? 'Escolha o público para ver quantos números recebem.'
    : plano.total === 0
      ? 'Nenhum responsável deste público tem celular cadastrado.'
      : plano.escalonado
        ? `${plano.total} números · sai em ${plano.partes.length} partes, uma por minuto`
        : `${plano.total} ${plano.total === 1 ? 'número' : 'números'} de responsáveis`;

  return (
    <label
      className={cx(
        'flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors',
        checked ? 'border-[#128C4A] bg-[#ECFDF3]' : 'border-[var(--border)] bg-[var(--bg-card)]',
      )}
    >
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#128C4A1A] text-[#128C4A]">
        <MessageCircle className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-[var(--text-heading)]">Enviar também pelo WhatsApp (ClarixZap)</span>
        <span className="block text-[12px] text-[var(--text-muted)]">{hint}</span>
        {checked && plano.semCelular > 0 && (
          <span className="mt-0.5 block text-[12px] text-[#A15C07]">
            {plano.semCelular} {plano.semCelular === 1 ? 'estudante sem' : 'estudantes sem'} celular de responsável: recebem só pelo portal.
          </span>
        )}
      </span>
      <span
        aria-hidden
        className={cx('mt-1 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', checked ? 'bg-[#128C4A]' : 'bg-[var(--border)]')}
      >
        <span className={cx('h-4 w-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
    </label>
  );
}

/** Confirmação extra para envio em grande escala (vai no modal de confirmação). */
export function ConfirmacaoGrandeEscala({
  plano,
  confirmado,
  onConfirmado,
}: {
  plano: PlanoWhatsApp;
  confirmado: boolean;
  onConfirmado: (v: boolean) => void;
}) {
  if (!plano.escalonado) return null;
  const porTurma = plano.partes.some((p) => !p.rotulo.startsWith('Parte '));
  return (
    <div className="space-y-2.5 rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-3.5 text-[13px] text-[#93370D]">
      <p className="flex items-start gap-2 font-semibold">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" />
        Envio em grande escala: {plano.total} mensagens de WhatsApp
      </p>
      <p className="leading-relaxed">
        Para o número da escola não ser bloqueado, o envio sai em {plano.partes.length} partes,{' '}
        {porTurma ? 'uma turma por minuto' : `${WHATSAPP_POR_MINUTO} mensagens por minuto`}. A primeira sai agora e a última por volta das{' '}
        <strong>{horaTermino(plano.minutos)}</strong>. Todas as famílias recebem a mesma mensagem.
      </p>
      {porTurma && (
        <p className="text-[12px] leading-relaxed opacity-90">
          Ordem: {plano.partes.slice(0, 8).map((p) => p.rotulo).join(', ')}
          {plano.partes.length > 8 ? ` e mais ${plano.partes.length - 8}` : ''}.
        </p>
      )}
      <label className="flex cursor-pointer items-center gap-2 font-semibold">
        <input type="checkbox" checked={confirmado} onChange={(e) => onConfirmado(e.target.checked)} className="h-4 w-4 accent-[#B54708]" />
        Confirmo o envio em partes
      </label>
    </div>
  );
}