import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Ban, Building2, CheckCircle2, Eye, Megaphone, PauseCircle, Pencil, PlayCircle, RefreshCw, Search, Download } from 'lucide-react';
import { platformAdmin, fmtDate, fmtDateTime, SCHOOL_STATUS, type SchoolStatus } from '../../services/platformAdmin.service';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Skeleton, cx, inputCls } from '../ui/kit';
import { KV, ReasonModal, StatGrid, downloadCsv, useToast } from './AdminUi';

const ACTIONS: { status: SchoolStatus; label: string; icon: any; danger?: boolean; reason?: boolean; text: string }[] = [
  { status: 'ativa', label: 'Aprovar / reativar', icon: PlayCircle, text: 'A escola volta a usar o Classium normalmente.' },
  { status: 'suspensa', label: 'Suspender', icon: PauseCircle, danger: true, reason: true, text: 'Suspensão temporária. Os dados ficam guardados.' },
  { status: 'bloqueada', label: 'Bloquear', icon: Ban, danger: true, reason: true, text: 'Bloqueio com justificativa registrada no histórico.' },
  { status: 'inativa', label: 'Inativar', icon: PauseCircle, text: 'Marca a escola como inativa.' },
  { status: 'arquivada', label: 'Arquivar / iniciar encerramento', icon: Archive, danger: true, reason: true, text: 'Inicia o encerramento. Nada é apagado: a exclusão definitiva é uma operação à parte, com análise de retenção de dados.' },
];

export function AdminSchoolsSection({ initialStatus = 'todas' }: { initialStatus?: string }) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>(initialStatus);
  const [open, setOpen] = useState<any | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [action, setAction] = useState<(typeof ACTIONS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notify, setNotify] = useState({ title: '', body: '' });
  const [editOpen, setEditOpen] = useState(false);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const r = await platformAdmin.schools();
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setItems(r.data?.items || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const openSchool = async (s: any) => {
    setOpen(s);
    setDetail(null);
    const r = await platformAdmin.schoolDetail(s.id);
    if (r.ok) setDetail(r.data);
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { total: items.length };
    items.forEach((i) => (c[i.situacao] = (c[i.situacao] || 0) + 1));
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (status === 'todas' || i.situacao === status) &&
        (!q || [i.nome, i.razao_social, i.documento, i.cidade, i.gestor].some((v) => String(v || '').toLowerCase().includes(q))),
    );
  }, [items, search, status]);

  const doAction = async (reason: string) => {
    if (!open || !action) return;
    setBusy(true);
    setActionError(null);
    const r = await platformAdmin.setSchoolStatus(open.id, action.status, reason);
    setBusy(false);
    if (!r.ok) return setActionError(r.error || 'Erro');
    setAction(null);
    toast.show(`Escola: ${SCHOOL_STATUS[action.status].label.toLowerCase()}.`);
    await load();
    openSchool({ ...open, situacao: action.status });
  };

  const sendNotify = async () => {
    if (!open) return;
    setBusy(true);
    const r = await platformAdmin.notifySchool(open.id, notify.title, notify.body);
    setBusy(false);
    if (!r.ok) return toast.show(r.error || 'Erro', 'danger');
    setNotifyOpen(false);
    setNotify({ title: '', body: '' });
    toast.show(`Aviso enviado para ${(r.data as any)?.recipients ?? 0} pessoa(s) da equipe da escola.`);
  };

  const saveEdit = async () => {
    if (!open) return;
    setBusy(true);
    const r = await platformAdmin.updateSchool(open.id, edit);
    setBusy(false);
    if (!r.ok) return toast.show(r.error || 'Erro', 'danger');
    setEditOpen(false);
    toast.show('Dados da escola salvos.');
    await load();
    openSchool(open);
  };

  return (
    <div className="space-y-5">
      {toast.node}
      <StatGrid
        items={[
          { label: 'Total de escolas', value: counts.total || 0, icon: Building2, onClick: () => setStatus('todas') },
          { label: 'Ativas', value: counts.ativa || 0, tone: 'success', onClick: () => setStatus('ativa') },
          { label: 'Aguardando aprovação', value: counts.aguardando || 0, tone: counts.aguardando ? 'warning' : 'neutral', onClick: () => setStatus('aguardando') },
          { label: 'Suspensas', value: counts.suspensa || 0, tone: counts.suspensa ? 'danger' : 'neutral', onClick: () => setStatus('suspensa') },
          { label: 'Bloqueadas', value: counts.bloqueada || 0, tone: counts.bloqueada ? 'danger' : 'neutral', onClick: () => setStatus('bloqueada') },
          { label: 'Inativas', value: counts.inativa || 0, onClick: () => setStatus('inativa') },
          { label: 'Arquivadas', value: counts.arquivada || 0, onClick: () => setStatus('arquivada') },
        ]}
      />

      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, CNPJ, município ou gestor" aria-label="Buscar escola" className={cx(inputCls, 'pl-9')} />
          </div>
          <div className="flex gap-2">
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação" className={cx(inputCls, '!w-auto')}>
              <option value="todas">Todas as situações</option>
              {Object.entries(SCHOOL_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              icon={Download}
              disabled={!shown.length}
              onClick={() =>
                downloadCsv(
                  'escolas',
                  shown.map((s) => ({ Escola: s.nome, CNPJ: s.documento, Municipio: s.cidade, UF: s.uf, Gestor: s.gestor, Estudantes: s.estudantes, Situacao: SCHOOL_STATUS[s.situacao]?.label, Cadastro: fmtDate(s.created_at) })),
                )
              }
            >
              Exportar
            </Button>
            <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading && !items.length ? (
        <Skeleton className="h-64" />
      ) : !shown.length ? (
        <EmptyState icon={Building2} title="Nenhuma escola neste filtro" />
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead className="bg-[var(--bg-card-alt)] text-[12px] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Instituição</th>
                  <th className="px-4 py-3 font-semibold">CNPJ / identificação</th>
                  <th className="px-4 py-3 font-semibold">Município</th>
                  <th className="px-4 py-3 font-semibold">Gestor</th>
                  <th className="px-4 py-3 text-right font-semibold">Estudantes</th>
                  <th className="px-4 py-3 font-semibold">Situação</th>
                  <th className="px-4 py-3 font-semibold">Cadastro</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {shown.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-[var(--bg-card-alt)]" onClick={() => openSchool(s)}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[var(--text-heading)]">{s.nome}</p>
                      {s.tipo && <p className="text-[12px] text-[var(--text-muted)]">{s.tipo === 'publica' ? 'Pública' : 'Particular'}</p>}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{s.documento || '—'}</td>
                    <td className="px-4 py-3">{[s.cidade, s.uf].filter(Boolean).join(' / ') || '—'}</td>
                    <td className="px-4 py-3">{s.gestor || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{s.estudantes}</td>
                    <td className="px-4 py-3">
                      <Badge tone={SCHOOL_STATUS[s.situacao]?.tone || 'neutral'}>{SCHOOL_STATUS[s.situacao]?.label || s.situacao}</Badge>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{fmtDate(s.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <Eye className="ml-auto h-4 w-4 text-[var(--text-muted)]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Perfil da escola */}
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        size="lg"
        title={open?.nome || ''}
        subtitle={open ? [open.documento, [open.cidade, open.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') : ''}
        footer={
          open && (
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                icon={Pencil}
                onClick={() => {
                  const e = detail?.escola || {};
                  setEdit({ name: e.name || '', trade_name: e.trade_name || '', cnpj: e.cnpj || '', email: e.email || '', phone: e.phone || '', city: e.city || open.cidade || '', state: e.state || open.uf || '', school_kind: e.school_kind || open.tipo || '' });
                  setEditOpen(true);
                }}
              >
                Editar dados
              </Button>
              <Button variant="secondary" icon={Megaphone} onClick={() => setNotifyOpen(true)}>
                Enviar aviso
              </Button>
              {ACTIONS.filter((a) => a.status !== open.situacao).map((a) => (
                <Button key={a.status} size="sm" variant={a.danger ? 'danger' : 'secondary'} icon={a.icon} onClick={() => { setActionError(null); setAction(a); }}>
                  {a.label}
                </Button>
              ))}
            </div>
          )
        }
      >
        {!detail ? (
          <Skeleton className="h-48" />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h3 className="mb-2 text-[13px] font-bold text-[var(--text-heading)]">Resumo institucional</h3>
              <dl>
                <KV label="Situação">
                  <Badge tone={SCHOOL_STATUS[detail.escola.platform_status]?.tone || 'neutral'}>{SCHOOL_STATUS[detail.escola.platform_status]?.label}</Badge>
                </KV>
                {detail.escola.platform_status_reason && <KV label="Motivo">{detail.escola.platform_status_reason}</KV>}
                <KV label="Razão social">{detail.escola.name}</KV>
                <KV label="Criada em">{fmtDate(detail.escola.created_at)}</KV>
                <KV label="Estudantes">{detail.totais.estudantes}</KV>
                <KV label="Professores">{detail.totais.professores}</KV>
                <KV label="Funcionários">{detail.totais.funcionarios}</KV>
                <KV label="Famílias">{detail.totais.familias}</KV>
                <KV label="Turmas">{detail.totais.turmas}</KV>
              </dl>
            </Card>
            <Card>
              <h3 className="mb-2 text-[13px] font-bold text-[var(--text-heading)]">Atividades da instituição</h3>
              <dl>
                <KV label="Comunicados enviados">{detail.atividade.comunicados}</KV>
                <KV label="Relatórios gerados">{detail.atividade.relatorios}</KV>
                <KV label="Atividades pedagógicas">{detail.atividade.atividades_pedagogicas}</KV>
                <KV label="Ocorrências registradas">{detail.atividade.ocorrencias}</KV>
              </dl>
              <h3 className="mb-2 mt-4 text-[13px] font-bold text-[var(--text-heading)]">Histórico administrativo</h3>
              {detail.historico.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">Nenhuma operação registrada.</p>
              ) : (
                <ul className="max-h-48 space-y-1.5 overflow-y-auto text-[12px]">
                  {detail.historico.map((h: any) => (
                    <li key={h.id} className="rounded-xl bg-[var(--bg-card-alt)] px-3 py-2">
                      <strong className="text-[var(--text-heading)]">{h.action}</strong> · {h.actor_name || 'Administração'} · {fmtDateTime(h.created_at)}
                      {h.details?.motivo && <span className="block text-[var(--text-muted)]">Motivo: {h.details.motivo}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Modal>

      <ReasonModal
        open={!!action}
        title={action ? `${action.label}: ${open?.nome || ''}` : ''}
        text={action?.text}
        confirmLabel={action?.label || ''}
        danger={action?.danger}
        requireReason={action?.reason}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onConfirm={doAction}
      />

      <Modal
        open={notifyOpen}
        onClose={() => !busy && setNotifyOpen(false)}
        size="md"
        title="Enviar aviso para a escola"
        subtitle="Chega nos Comunicados da equipe da escola"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNotifyOpen(false)}>
              Cancelar
            </Button>
            <Button icon={Megaphone} loading={busy} disabled={!notify.title.trim() || !notify.body.trim()} onClick={sendNotify}>
              Enviar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Título" required>
            {(id) => <input id={id} value={notify.title} onChange={(e) => setNotify({ ...notify, title: e.target.value })} className={inputCls} />}
          </Field>
          <Field label="Mensagem" required>
            {(id) => <textarea id={id} rows={5} value={notify.body} onChange={(e) => setNotify({ ...notify, body: e.target.value })} className={cx(inputCls, 'resize-y')} />}
          </Field>
        </div>
      </Modal>

      <Modal
        open={editOpen}
        onClose={() => !busy && setEditOpen(false)}
        size="md"
        title="Editar dados da escola"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button icon={CheckCircle2} loading={busy} onClick={saveEdit}>
              Salvar
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['trade_name', 'Nome da escola'],
            ['name', 'Razão social'],
            ['cnpj', 'CNPJ'],
            ['email', 'E-mail'],
            ['phone', 'Telefone'],
            ['city', 'Município'],
            ['state', 'UF'],
          ].map(([k, l]) => (
            <Field key={k} label={l}>
              {(id) => <input id={id} value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} className={inputCls} />}
            </Field>
          ))}
          <Field label="Rede">
            {(id) => (
              <select id={id} value={edit.school_kind || ''} onChange={(e) => setEdit({ ...edit, school_kind: e.target.value })} className={inputCls}>
                <option value="">Não informado</option>
                <option value="publica">Pública</option>
                <option value="particular">Particular</option>
              </select>
            )}
          </Field>
        </div>
      </Modal>
    </div>
  );
}