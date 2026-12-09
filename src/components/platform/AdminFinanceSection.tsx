import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw, Search, Wallet } from 'lucide-react';
import { platformAdmin, fmtBRL, fmtDate, PARTNER_KIND_LABEL, PARTNER_STATUS } from '../../services/platformAdmin.service';
import { Alert, Badge, Card, EmptyState, Skeleton, cx, inputCls, Button } from '../ui/kit';
import { BarList, StatGrid, downloadCsv } from './AdminUi';

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const INV_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  pago: 'success',
  pendente: 'warning',
  vencido: 'danger',
  cancelado: 'neutral',
  estornado: 'danger',
};

/* ------------------------------------------------------------------ */
/* Financeiro (Asaas)                                                   */
/* ------------------------------------------------------------------ */
export function AdminFinanceSection() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('todas');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    await platformAdmin.refreshOverdue();
    const r = await platformAdmin.finance(year);
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setData(r.data);
  }, [year]);
  useEffect(() => {
    load();
  }, [load]);

  const k = data?.indicadores || {};
  const invoices: any[] = data?.cobrancas || [];
  const shown = useMemo(
    () =>
      invoices.filter(
        (i) =>
          (filter === 'todas' || i.situacao === filter) &&
          (!search.trim() || [i.parceiro, i.plano, i.asaas].some((v) => String(v || '').toLowerCase().includes(search.trim().toLowerCase()))),
      ),
    [invoices, filter, search],
  );

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Financeiro · conta Asaas do Classium</h3>
            <p className="text-[13px] text-[var(--text-muted)]">Pagamento só conta como recebido depois da confirmação do Asaas. Valores contratados, faturados, recebidos e líquidos separados.</p>
          </div>
          <div className="flex gap-2">
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano" className={cx(inputCls, '!w-auto')}>
              {[0, 1, 2, 3].map((d) => {
                const y = new Date().getFullYear() - d;
                return (
                  <option key={y} value={y}>
                    {y}
                  </option>
                );
              })}
            </select>
            <button type="button" onClick={load} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)]">
              <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
            </button>
          </div>
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Skeleton className="h-64" />
      ) : data ? (
        <>
          <StatGrid
            items={[
              { label: 'Recebido no mês', value: fmtBRL(k.recebido_mes), icon: Wallet, tone: 'success' },
              { label: 'Líquido no mês', value: fmtBRL(k.liquido_mes) },
              { label: `Recebido em ${year}`, value: fmtBRL(k.recebido_ano) },
              { label: `Líquido em ${year}`, value: fmtBRL(k.liquido_ano) },
              { label: 'Receita acumulada (líquida)', value: fmtBRL(k.acumulado) },
              { label: `Faturado em ${year}`, value: fmtBRL(k.faturado_ano) },
              { label: 'Contratado ativo (por mês)', value: fmtBRL(k.contratado_ativo) },
              { label: 'Inadimplência', value: `${Number(k.inadimplencia_pct || 0).toLocaleString('pt-BR')}%`, tone: k.inadimplencia_pct > 10 ? 'danger' : 'neutral' },
              { label: 'Cobranças emitidas', value: k.emitidas },
              { label: 'Pagamentos confirmados', value: k.confirmadas, tone: 'success' },
              { label: 'Cobranças pendentes', value: k.pendentes, tone: k.pendentes ? 'warning' : 'neutral', onClick: () => setFilter('pendente') },
              { label: 'Cobranças vencidas', value: k.vencidas, tone: k.vencidas ? 'danger' : 'neutral', onClick: () => setFilter('vencido') },
              { label: 'Estornos e cancelamentos', value: k.estornos_cancelamentos },
              { label: 'Assinaturas mensais', value: k.assinaturas_mensais },
              { label: 'Assinaturas anuais', value: k.assinaturas_anuais },
              { label: `Novos assinantes / renovações`, value: `${k.novos_assinantes_ano} / ${k.renovacoes_ano}` },
            ]}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Receita líquida por mês ({year})</h3>
              <BarList items={(data.por_mes || []).map((m: any) => ({ label: MONTHS[m.mes - 1], value: Number(m.liquido) }))} format={fmtBRL} />
            </Card>
            <Card>
              <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Receita por plano ({year})</h3>
              <BarList items={(data.por_plano || []).map((p: any) => ({ label: p.plano, value: Number(p.recebido) }))} format={fmtBRL} />
            </Card>
          </div>
          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-4">
              <h3 className="mr-auto text-[14px] font-semibold text-[var(--text-heading)]">Painel de cobranças</h3>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Parceiro, plano ou código Asaas" aria-label="Buscar" className={cx(inputCls, '!w-64 pl-9')} />
              </div>
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Situação" className={cx(inputCls, '!w-auto')}>
                <option value="todas">Todas</option>
                {['pendente', 'pago', 'vencido', 'cancelado', 'estornado'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                icon={Download}
                disabled={!shown.length}
                onClick={() =>
                  downloadCsv(
                    `cobrancas-${year}`,
                    shown.map((i) => ({ Parceiro: i.parceiro, Plano: i.plano, Ciclo: i.ciclo, Valor: i.valor, Liquido: i.liquido ?? '', Emissao: fmtDate(i.emissao), Vencimento: fmtDate(i.vencimento), Forma: i.forma, Situacao: i.situacao, Asaas: i.asaas || '' })),
                  )
                }
              >
                Exportar
              </Button>
            </div>
            {!shown.length ? (
              <div className="p-5">
                <EmptyState compact icon={Wallet} title="Nenhuma cobrança neste filtro" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-[13px]">
                  <thead className="bg-[var(--bg-card-alt)] text-[12px] text-[var(--text-muted)]">
                    <tr>
                      {['Parceiro', 'Plano', 'Ciclo', 'Valor', 'Líquido', 'Emissão', 'Vencimento', 'Forma', 'Situação', 'Asaas'].map((h) => (
                        <th key={h} className="px-4 py-3 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {shown.map((i) => (
                      <tr key={i.id}>
                        <td className="px-4 py-3 font-semibold text-[var(--text-heading)]">{i.parceiro}</td>
                        <td className="px-4 py-3">{i.plano}</td>
                        <td className="px-4 py-3 capitalize">{i.ciclo}</td>
                        <td className="px-4 py-3 tabular-nums">{fmtBRL(i.valor)}</td>
                        <td className="px-4 py-3 tabular-nums">{i.liquido != null ? fmtBRL(i.liquido) : '—'}</td>
                        <td className="px-4 py-3 tabular-nums">{fmtDate(i.emissao)}</td>
                        <td className="px-4 py-3 tabular-nums">{fmtDate(i.vencimento)}</td>
                        <td className="px-4 py-3">{i.forma === 'CREDIT_CARD' ? 'Cartão' : i.forma === 'PIX' ? 'Pix' : i.forma || '—'}</td>
                        <td className="px-4 py-3">
                          <Badge tone={INV_TONE[i.situacao] || 'neutral'}>{i.situacao}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          {i.link ? (
                            <a href={i.link} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] underline">
                              {i.asaas || 'abrir'}
                            </a>
                          ) : (
                            i.asaas || '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Relatórios globais                                                   */
/* ------------------------------------------------------------------ */
export function AdminReportsSection() {
  const [data, setData] = useState<any | null>(null);
  const [fin, setFin] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [r, f] = await Promise.all([platformAdmin.reports(), platformAdmin.finance()]);
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Erro');
    setError(null);
    setData(r.data);
    if (f.ok) setFin(f.data);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <Skeleton className="h-64" />;
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <EmptyState icon={BarChart3} title="Sem dados" />;

  const parceirosPorTipo: Record<string, number> = {};
  const parceirosPorSituacao: Record<string, number> = {};
  (data.parceiros || []).forEach((p: any) => {
    parceirosPorTipo[p.tipo] = (parceirosPorTipo[p.tipo] || 0) + Number(p.total);
    parceirosPorSituacao[p.situacao] = (parceirosPorSituacao[p.situacao] || 0) + Number(p.total);
  });
  const k = fin?.indicadores || {};

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Relatórios globais</h3>
          <Button
            variant="secondary"
            icon={Download}
            onClick={() =>
              downloadCsv('escolas-por-municipio', (data.escolas_por_municipio || []).map((m: any) => ({ Municipio: m.municipio, UF: m.uf, Escolas: m.escolas })))
            }
          >
            Escolas por município (CSV)
          </Button>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Escolas por município</h3>
          <BarList items={(data.escolas_por_municipio || []).slice(0, 12).map((m: any) => ({ label: `${m.municipio}${m.uf ? ` / ${m.uf}` : ''}`, value: Number(m.escolas) }))} />
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Escolas públicas e particulares</h3>
          <BarList
            items={(data.escolas_por_tipo || []).map((t: any) => ({
              label: t.tipo === 'publica' ? 'Públicas' : t.tipo === 'particular' ? 'Particulares' : t.tipo,
              value: Number(t.escolas),
            }))}
          />
          <h3 className="mb-3 mt-5 text-[14px] font-semibold text-[var(--text-heading)]">Pessoas nas escolas</h3>
          <BarList
            items={[
              { label: 'Estudantes', value: Number(data.pessoas.estudantes) },
              { label: 'Famílias', value: Number(data.pessoas.familias) },
              { label: 'Professores', value: Number(data.pessoas.professores) },
              { label: 'Funcionários', value: Number(data.pessoas.funcionarios) },
              { label: 'Turmas', value: Number(data.pessoas.turmas) },
            ]}
          />
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Parceiros por tipo</h3>
          <BarList items={Object.entries(parceirosPorTipo).map(([t, n]) => ({ label: PARTNER_KIND_LABEL[t] || t, value: n }))} />
          <h3 className="mb-3 mt-5 text-[14px] font-semibold text-[var(--text-heading)]">Cadastros por situação</h3>
          <BarList items={Object.entries(parceirosPorSituacao).map(([s, n]) => ({ label: PARTNER_STATUS[s]?.label || s, value: n }))} />
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text-heading)]">Financeiro do ano</h3>
          <BarList
            format={fmtBRL}
            items={[
              { label: 'Faturado', value: Number(k.faturado_ano || 0) },
              { label: 'Recebido', value: Number(k.recebido_ano || 0) },
              { label: 'Líquido (após taxas)', value: Number(k.liquido_ano || 0) },
            ]}
          />
          <p className="mt-3 text-[12px] text-[var(--text-muted)]">
            Assinaturas: {k.assinaturas_mensais || 0} mensais e {k.assinaturas_anuais || 0} anuais · inadimplência {Number(k.inadimplencia_pct || 0).toLocaleString('pt-BR')}% · {k.estornos_cancelamentos || 0} estornos/cancelamentos
          </p>
          <h3 className="mb-3 mt-5 text-[14px] font-semibold text-[var(--text-heading)]">Uso da plataforma</h3>
          <BarList
            items={[
              { label: 'Comunicados enviados', value: Number(data.operacional.comunicados || 0) },
              { label: 'Relatórios gerados', value: Number(data.operacional.relatorios || 0) },
              { label: 'Atividades registradas', value: Number(data.operacional.atividades || 0) },
              ...(data.operacional.arquivos != null ? [{ label: 'Arquivos armazenados', value: Number(data.operacional.arquivos) }] : []),
            ]}
          />
        </Card>
      </div>
    </div>
  );
}