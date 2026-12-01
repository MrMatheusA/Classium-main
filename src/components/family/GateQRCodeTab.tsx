import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle,
  Clock,
  Copy,
  Loader2,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { RealtimeSyncBadge } from '../common/RealtimeSyncBadge';
import { supabase } from '../../lib/supabase';
import {
  AccessControlService,
  PickupAuthorizationData,
  formatValidUntil,
  isPendingStatus,
  maskCpfDisplay,
} from '../../services/accessControlService';
import { playNotificationChime } from '../../utils/audioNotification';

interface ChildOption {
  id: string;
  name: string;
  grade: string;
  organizationId: string;
}

const RELATIONS = [
  { value: 'Pai/Mãe', label: 'Pai / mãe' },
  { value: 'Avô/Avó', label: 'Avô / avó' },
  { value: 'Tio/Tia', label: 'Tio / tia' },
  { value: 'Irmão/Irmã maior de idade', label: 'Irmão / irmã maior de idade' },
  { value: 'Transporte escolar', label: 'Transporte escolar / motorista' },
  { value: 'Outra pessoa autorizada', label: 'Outra pessoa autorizada' },
];

function maskCPF(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
}

function isValidCPF(v: string) {
  const c = v.replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(c[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}

function maskPhone(value: string) {
  const raw = value.replace(/\D/g, '').slice(0, 11);
  if (raw.length <= 2) return raw;
  if (raw.length <= 6) return `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
  if (raw.length <= 10) return `(${raw.slice(0, 2)}) ${raw.slice(2, 6)}-${raw.slice(6)}`;
  return `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7)}`;
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function statusInfo(a: PickupAuthorizationData) {
  if (a.status === 'used' || a.status === 'usado') return { label: 'Saída feita', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
  if (a.status === 'denied' || a.status === 'recusado') return { label: 'Recusada na portaria', cls: 'bg-rose-50 text-rose-800 border-rose-300' };
  if (a.status === 'cancelled' || a.status === 'cancelado') return { label: 'Cancelada', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  if (a.expired) return { label: 'Venceu sem uso', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  return { label: 'Válida', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
}

function QrImage({ value, size = 220 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    QRCode.toDataURL(value, { width: size, margin: 1, errorCorrectionLevel: 'M' })
      .then((url: string) => alive && setSrc(url))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [value, size]);
  if (failed) return <p className="text-xs text-slate-500">Não foi possível desenhar o QR Code. Use o código abaixo.</p>;
  if (!src) return <Loader2 className="w-8 h-8 animate-spin text-slate-400" />;
  return <img src={src} width={size} height={size} alt={`QR Code do código ${value}`} className="rounded-xl" />;
}

export function GateQRCodeTab() {
  const [children, setChildren] = useState<ChildOption[]>([]);
  const [childrenLoaded, setChildrenLoaded] = useState(false);

  const [authorizations, setAuthorizations] = useState<PickupAuthorizationData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // formulário
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [retireeName, setRetireeName] = useState('');
  const [retireeCpf, setRetireeCpf] = useState('');
  const [retireePhone, setRetireePhone] = useState('');
  const [retireeRelationship, setRetireeRelationship] = useState(RELATIONS[0].value);
  const [authDate, setAuthDate] = useState(todayLocal());
  const [authTimeEnd, setAuthTimeEnd] = useState('18:00');
  const [reason, setReason] = useState('');
  const [observations, setObservations] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [detailAuth, setDetailAuth] = useState<PickupAuthorizationData | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PickupAuthorizationData | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const [toast, setToast] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);
  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => setToast({ text, type });
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // filhos vinculados
  useEffect(() => {
    let alive = true;
    supabase
      .rpc('classium_family_my_students')
      .then(({ data }) => {
        if (!alive) return;
        const list: ChildOption[] = (Array.isArray(data) ? data : []).map((k: any) => ({
          id: k.student_id || k.id,
          name: k.full_name || k.name || 'Estudante',
          grade: k.class_name || k.grade || '',
          organizationId: k.school_id || k.organization_id || '',
        }));
        setChildren(list);
        setChildrenLoaded(true);
      })
      .then(undefined, () => alive && setChildrenLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const fetchAuthorizations = useCallback(async () => {
    setIsSyncing(true);
    setLoadError(null);
    try {
      setAuthorizations(await AccessControlService.getMyFamilyAuthorizations());
    } catch (err: any) {
      setLoadError(err?.message || 'Não foi possível carregar as autorizações.');
    } finally {
      setIsSyncing(false);
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthorizations();
    const unsub = AccessControlService.subscribeToGateChanges(() => fetchAuthorizations());
    return () => unsub();
  }, [fetchAuthorizations]);

  const active = useMemo(() => authorizations.filter((a) => isPendingStatus(a.status) && !a.expired), [authorizations]);
  const past = useMemo(() => authorizations.filter((a) => !isPendingStatus(a.status) || a.expired), [authorizations]);

  const openCreate = () => {
    setFormError(null);
    setSelectedIds(children.length === 1 ? [children[0].id] : []);
    setRetireeName('');
    setRetireeCpf('');
    setRetireePhone('');
    setRetireeRelationship(RELATIONS[0].value);
    setAuthDate(todayLocal());
    setAuthTimeEnd('18:00');
    setReason('');
    setObservations('');
    setIsCreateOpen(true);
  };

  const toggleChild = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      const org = children.find((c) => c.id === id)?.organizationId;
      // só irmãos da mesma escola no mesmo código
      const sameSchool = prev.filter((x) => children.find((c) => c.id === x)?.organizationId === org);
      return [...sameSchool, id];
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (selectedIds.length === 0) return setFormError('Escolha o estudante.');
    if (retireeName.trim().split(/\s+/).length < 2) return setFormError('Informe o nome completo de quem vai buscar.');
    if (!isValidCPF(retireeCpf)) return setFormError('Confira o CPF de quem vai buscar. A portaria confere no documento.');
    const validUntil = new Date(`${authDate}T${authTimeEnd || '23:59'}:00`); // horário local do aparelho
    if (Number.isNaN(validUntil.getTime())) return setFormError('Confira a data e o horário.');
    if (validUntil.getTime() <= Date.now()) return setFormError('O horário limite já passou. Escolha um horário mais tarde.');

    setFormError(null);
    setIsSubmitting(true);
    try {
      const res = await AccessControlService.createAuthorization({
        studentIds: selectedIds,
        retireeName: retireeName.trim(),
        retireeCpf,
        retireePhone,
        retireeRelationship,
        validUntil: validUntil.toISOString(),
        reason: reason.trim() || undefined,
        observations: observations.trim() || undefined,
      });
      if (!res.success) {
        setFormError(res.error || 'Não foi possível gerar a autorização.');
        return;
      }
      playNotificationChime('success');
      setIsCreateOpen(false);
      await fetchAuthorizations();
      if (res.data) setDetailAuth(res.data);
      showToast('Autorização gerada. Mostre o QR Code ou passe o código para quem vai buscar.');
    } catch (err: any) {
      setFormError(err?.message || 'Não foi possível gerar a autorização.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget || isCancelling) return;
    setIsCancelling(true);
    try {
      const res = await AccessControlService.cancelAuthorization(cancelTarget.id);
      if (!res.success) {
        showToast(res.error || 'Não foi possível cancelar.', 'error');
        return;
      }
      playNotificationChime('warning');
      showToast('Autorização cancelada. O código não vale mais na portaria.', 'info');
      setCancelTarget(null);
      if (detailAuth?.id === cancelTarget.id) setDetailAuth(null);
      await fetchAuthorizations();
    } finally {
      setIsCancelling(false);
    }
  };

  const copyToken = (token: string) => {
    navigator.clipboard?.writeText(token).then(
      () => {
        setCopiedToken(token);
        window.setTimeout(() => setCopiedToken(null), 2500);
      },
      () => showToast('Não foi possível copiar. Anote o código.', 'error'),
    );
  };

  const studentsLabel = (a: PickupAuthorizationData) => a.students_payload.map((s) => s.name).join(', ') || 'Estudante';

  return (
    <div className="space-y-6 text-left animate-fade-in">
      {toast && (
        <div
          role="status"
          className={`p-4 rounded-2xl border shadow-sm flex items-center justify-between gap-3 ${
            toast.type === 'success' ? 'bg-emerald-50 border-emerald-300 text-emerald-950' : toast.type === 'error' ? 'bg-rose-50 border-rose-300 text-rose-950' : 'bg-blue-50 border-blue-300 text-blue-950'
          }`}
        >
          <div className="flex items-center gap-3">
            {toast.type === 'error' ? <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" /> : <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />}
            <span className="text-sm font-semibold">{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} aria-label="Fechar aviso" className="p-1 text-slate-500 hover:text-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 flex items-center justify-center border border-blue-100 shadow-sm">
              <ShieldCheck className="w-5 h-5 text-blue-900" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif text-lg font-bold text-oxford">Autorização de saída</h3>
                <RealtimeSyncBadge moduleName="Portal Família" />
              </div>
              <p className="text-xs text-gray-500">Autorize outra pessoa a buscar seu filho. A portaria confere o código e o documento.</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => fetchAuthorizations()}
              disabled={isSyncing}
              className="p-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-2xl transition-all"
              aria-label="Atualizar lista"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-blue-900' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openCreate}
              disabled={!childrenLoaded || children.length === 0}
              className="px-5 py-2.5 bg-blue-900 hover:bg-blue-950 text-white font-bold text-xs rounded-2xl transition-all shadow-md flex items-center gap-1.5 min-h-[42px] disabled:opacity-50"
            >
              <Plus className="w-4 h-4" /> Nova autorização
            </button>
          </div>
        </div>

        {childrenLoaded && children.length === 0 && (
          <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 text-sm">
            Nenhum estudante vinculado à sua conta. Vincule seu filho em “Estudantes” para gerar autorizações.
          </div>
        )}

        {/* Ativas */}
        <section className="space-y-4">
          <h4 className="font-serif text-base font-bold text-oxford flex items-center gap-2">
            Válidas agora
            <span className="text-xs bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full font-bold">{active.length}</span>
          </h4>

          {isLoading ? (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-blue-900 animate-spin mx-auto" />
              <p className="text-xs font-semibold text-gray-500">Carregando autorizações…</p>
            </div>
          ) : loadError ? (
            <div className="py-10 text-center space-y-3">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">{loadError}</p>
              <button type="button" onClick={() => fetchAuthorizations()} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
                Tentar de novo
              </button>
            </div>
          ) : active.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {active.map((a) => (
                <div key={a.id} className="border-2 border-emerald-300 rounded-3xl p-5 bg-white shadow-sm flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-950 border border-emerald-300 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-emerald-700" /> Vale até {formatValidUntil(a.valid_until)}
                      </span>
                      <button type="button" onClick={() => setCancelTarget(a)} className="p-1 text-slate-400 hover:text-rose-600 transition-colors" aria-label="Cancelar autorização">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Estudante</p>
                      <p className="font-bold text-oxford text-sm">{studentsLabel(a)}</p>
                      {a.students_payload[0]?.grade && <p className="text-xs text-slate-500">{a.students_payload[0].grade}</p>}
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-1 text-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500">Quem vai buscar</p>
                      <p className="font-bold text-slate-900">{a.retiree_name}</p>
                      {a.retiree_relationship && <p>Vínculo: <strong>{a.retiree_relationship}</strong></p>}
                      <p>CPF: <span className="tabular-nums">{maskCpfDisplay(a.retiree_cpf)}</span></p>
                    </div>

                    <div className="p-3 bg-blue-900 text-white rounded-2xl flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-semibold text-blue-200">Código da portaria</p>
                        <p className="font-mono text-base font-black tracking-wider">{a.token_code}</p>
                      </div>
                      <button type="button" onClick={() => copyToken(a.token_code)} className="p-2 bg-blue-800 hover:bg-blue-700 rounded-xl" aria-label="Copiar código">
                        {copiedToken === a.token_code ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailAuth(a)}
                    className="w-full py-2.5 rounded-2xl border border-blue-900 text-blue-900 font-bold text-xs hover:bg-blue-50 flex items-center justify-center gap-1.5"
                  >
                    <QrCode className="w-4 h-4" /> Mostrar QR Code
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 bg-slate-50 border border-slate-200 rounded-3xl text-center space-y-3 p-6">
              <Package className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800">Nenhuma autorização válida agora.</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Outra pessoa vai buscar seu filho? Toque em <strong>Nova autorização</strong>.
              </p>
            </div>
          )}
        </section>

        {/* Histórico */}
        {past.length > 0 && (
          <section className="space-y-4 pt-6 border-t border-gray-100">
            <h4 className="font-serif text-base font-bold text-oxford">Autorizações anteriores</h4>
            <div className="overflow-x-auto border border-gray-200 rounded-2xl">
              <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-gray-200">
                    <th className="p-3">Data</th>
                    <th className="p-3">Estudante</th>
                    <th className="p-3">Quem buscou</th>
                    <th className="p-3">Portaria</th>
                    <th className="p-3 text-center">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {past.map((a) => {
                    const st = statusInfo(a);
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="p-3 text-slate-600 whitespace-nowrap tabular-nums">{a.authorization_date}</td>
                        <td className="p-3 font-bold text-slate-900">{studentsLabel(a)}</td>
                        <td className="p-3 text-slate-800">{a.retiree_name}</td>
                        <td className="p-3 text-slate-600">
                          {a.validated_by ? `${a.portaria_name ? `${a.portaria_name} · ` : ''}${a.validated_by}` : '—'}
                          {a.rejection_reason && <span className="block text-rose-700">Motivo: {a.rejection_reason}</span>}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2.5 py-1 rounded-full font-bold text-[11px] border ${st.cls}`}>{st.label}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Nova autorização */}
      {isCreateOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 text-left space-y-5 border border-gray-200 shadow-2xl relative max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Nova autorização de saída">
            <button type="button" onClick={() => !isSubmitting && setIsCreateOpen(false)} aria-label="Fechar" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100">
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-gray-100 pb-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 flex items-center justify-center border border-blue-100">
                <ShieldCheck className="w-5 h-5 text-blue-900" />
              </div>
              <div>
                <h4 className="font-serif text-base font-bold text-oxford">Autorizar saída</h4>
                <p className="text-xs text-gray-500">Gera um código e um QR Code para apresentar na portaria.</p>
              </div>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 text-xs">
              <fieldset className="space-y-2">
                <legend className="text-[11px] text-gray-600 font-bold mb-2">Estudante *</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                  {children.map((c) => {
                    const on = selectedIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 ${on ? 'border-blue-900 bg-blue-50/60 ring-2 ring-blue-900/20' : 'border-gray-200 bg-white hover:bg-slate-50'}`}
                      >
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleChild(c.id)} />
                        <span className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${on ? 'bg-blue-900 text-white' : 'bg-slate-100 text-slate-600'}`}>
                          {on ? <Check className="w-4 h-4" /> : c.name.charAt(0)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-bold text-oxford truncate text-xs">{c.name}</span>
                          {c.grade && <span className="block text-[11px] text-gray-500">{c.grade}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {children.length > 1 && <p className="text-[11px] text-gray-500">Pode marcar mais de um filho da mesma escola.</p>}
              </fieldset>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="pk-name" className="text-[11px] text-gray-600 font-bold block">Nome completo de quem vai buscar *</label>
                  <input id="pk-name" type="text" required autoComplete="off" value={retireeName} onChange={(e) => setRetireeName(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pk-cpf" className="text-[11px] text-gray-600 font-bold block">CPF de quem vai buscar *</label>
                  <input id="pk-cpf" type="text" inputMode="numeric" required placeholder="000.000.000-00" value={retireeCpf} onChange={(e) => setRetireeCpf(maskCPF(e.target.value))} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford tabular-nums focus:border-blue-900 outline-none" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pk-rel" className="text-[11px] text-gray-600 font-bold block">Vínculo com o estudante</label>
                  <select id="pk-rel" value={retireeRelationship} onChange={(e) => setRetireeRelationship(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none">
                    {RELATIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="pk-phone" className="text-[11px] text-gray-600 font-bold block">Telefone de quem vai buscar</label>
                  <input id="pk-phone" type="tel" inputMode="tel" placeholder="(00) 00000-0000" value={retireePhone} onChange={(e) => setRetireePhone(maskPhone(e.target.value))} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford tabular-nums focus:border-blue-900 outline-none" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pk-date" className="text-[11px] text-gray-600 font-bold block">Dia da saída</label>
                  <input id="pk-date" type="date" min={todayLocal()} value={authDate} onChange={(e) => setAuthDate(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pk-time" className="text-[11px] text-gray-600 font-bold block">Vale até (horário)</label>
                  <input id="pk-time" type="time" value={authTimeEnd} onChange={(e) => setAuthTimeEnd(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none" />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="pk-reason" className="text-[11px] text-gray-600 font-bold block">Motivo da saída</label>
                <input id="pk-reason" type="text" placeholder="Ex.: consulta médica" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none" />
              </div>
              <div className="space-y-1">
                <label htmlFor="pk-obs" className="text-[11px] text-gray-600 font-bold block">Observações para a portaria</label>
                <textarea id="pk-obs" rows={2} placeholder="Ex.: vai de carro prata, placa ABC-1234" value={observations} onChange={(e) => setObservations(e.target.value)} className="w-full bg-slate-50 border border-gray-300 rounded-xl p-3 text-sm text-oxford focus:border-blue-900 outline-none resize-y" />
              </div>

              {formError && (
                <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="flex gap-3 justify-end pt-2 border-t border-gray-100">
                <button type="button" onClick={() => setIsCreateOpen(false)} disabled={isSubmitting} className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl">
                  Cancelar
                </button>
                <button type="submit" disabled={isSubmitting} className="px-5 py-2.5 bg-blue-900 hover:bg-blue-950 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-1.5 disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  {isSubmitting ? 'Gerando…' : 'Gerar autorização'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code */}
      {detailAuth && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in" onClick={() => setDetailAuth(null)}>
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 text-center space-y-4 border border-gray-200 shadow-2xl relative" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="QR Code da autorização">
            <button type="button" onClick={() => setDetailAuth(null)} aria-label="Fechar" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100">
              <X className="w-5 h-5" />
            </button>
            <div className="space-y-1">
              <h4 className="font-serif text-lg font-bold text-oxford">QR Code da portaria</h4>
              <p className="text-xs text-gray-500">Mostre na portaria ou envie o código para quem vai buscar.</p>
            </div>

            <div className="p-4 bg-white rounded-3xl border border-slate-200 flex flex-col items-center gap-3">
              <div className="min-h-[220px] flex items-center justify-center">
                <QrImage value={detailAuth.token_code} />
              </div>
              <button type="button" onClick={() => copyToken(detailAuth.token_code)} className="font-mono text-xl font-black text-slate-900 tracking-wider flex items-center gap-2 hover:text-blue-900">
                {detailAuth.token_code}
                {copiedToken === detailAuth.token_code ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-400" />}
              </button>
            </div>

            <dl className="p-4 bg-slate-50 rounded-2xl text-xs text-left space-y-1.5 border border-gray-200 text-gray-700">
              <div><dt className="inline font-bold">Estudante: </dt><dd className="inline">{studentsLabel(detailAuth)}</dd></div>
              <div><dt className="inline font-bold">Quem vai buscar: </dt><dd className="inline">{detailAuth.retiree_name}</dd></div>
              <div><dt className="inline font-bold">CPF: </dt><dd className="inline tabular-nums">{maskCpfDisplay(detailAuth.retiree_cpf)}</dd></div>
              {detailAuth.valid_until && <div><dt className="inline font-bold">Vale até: </dt><dd className="inline">{formatValidUntil(detailAuth.valid_until)}</dd></div>}
            </dl>

            <button type="button" onClick={() => setDetailAuth(null)} className="w-full py-2.5 bg-blue-900 hover:bg-blue-950 text-white font-bold text-xs rounded-xl">
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Confirmar cancelamento */}
      {cancelTarget && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 text-left space-y-4 border border-gray-200 shadow-2xl" role="alertdialog" aria-modal="true" aria-label="Cancelar autorização">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center">
                <XCircle className="w-5 h-5 text-rose-600" />
              </span>
              <h4 className="font-serif text-base font-bold text-oxford">Cancelar autorização?</h4>
            </div>
            <p className="text-sm text-slate-600">
              O código <strong className="font-mono">{cancelTarget.token_code}</strong> deixa de valer na portaria. {cancelTarget.retiree_name} não poderá buscar com ele.
            </p>
            <div className="flex gap-3 justify-end pt-2">
              <button type="button" onClick={() => setCancelTarget(null)} disabled={isCancelling} className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">
                Voltar
              </button>
              <button type="button" onClick={confirmCancel} disabled={isCancelling} className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 disabled:opacity-50">
                {isCancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                Cancelar autorização
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default GateQRCodeTab;