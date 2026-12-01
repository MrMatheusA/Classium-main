import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Filter,
  Image as ImageIcon,
  Info,
  Loader2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { useFamilyContext } from '../../contexts/FamilyContext';
import { supabase } from '../../lib/supabase';
import { playNotificationChime, isAudioMuted, setAudioMuted } from '../../utils/audioNotification';
import { acknowledgeCommunication } from '../../services/communicationRpcService';

export interface NoticeAttachment {
  id?: string;
  name: string;
  url?: string;
  type: 'medical' | 'photo' | 'document' | 'pdf';
  size?: string;
}

export interface UrgentNoticeItem {
  id: string;
  type: 'emergency' | 'warning' | 'info';
  severityLabel: string;
  title: string;
  sender: string;
  date: string;
  time: string;
  rawDate?: string;
  body: string;
  requiresAck: boolean;
  acknowledged: boolean;
  acknowledgedAt?: string;
  /** estudantes da família a quem o recado se refere; vazio = recado geral */
  studentIds: string[];
  attachments: NoticeAttachment[];
}

interface UrgentNoticesTabProps {
  externalFilterStudent?: string;
  onFilterChange?: (studentId: string) => void;
  onAcknowledgeSuccess?: () => void;
}

interface ChildOption {
  id: string;
  name: string;
}

function parseMeta(c: any): Record<string, any> {
  if (c?.metadata && typeof c.metadata === 'object' && Object.keys(c.metadata).length > 0) return c.metadata;
  if (typeof c?.attachment_url === 'string' && c.attachment_url.startsWith('{')) {
    try {
      return JSON.parse(c.attachment_url);
    } catch {
      return {};
    }
  }
  return {};
}

function parseJson(v: any): Record<string, any> {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string' && v.startsWith('{')) {
    try {
      return JSON.parse(v);
    } catch {
      return {};
    }
  }
  return {};
}

function isUrgent(c: any, meta: Record<string, any>): boolean {
  const typeCode = String(meta.type_code || c.type_code || '').toLowerCase();
  if (typeCode) return typeCode === 'urgent';
  const cat = String(c.category || '').toLowerCase();
  const prio = String(c.priority || '').toUpperCase();
  const sev = String(meta.severity || c.severity || '').toUpperCase();
  return cat.includes('urg') || prio.includes('URG') || prio.includes('EMERG') || sev.includes('EMERG');
}

function severityType(label: string): UrgentNoticeItem['type'] {
  const s = label.toUpperCase();
  if (s.includes('EMERG') || s.includes('URG') || s.includes('ALTA')) return 'emergency';
  if (s.includes('ATEN') || s.includes('WARN')) return 'warning';
  return 'info';
}

function formatDateTime(iso?: string | null) {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  return {
    date: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  };
}

function attachmentKind(name: string, mime?: string): NoticeAttachment['type'] {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic)$/.test(n)) return 'photo';
  if (m.includes('pdf') || n.endsWith('.pdf')) return 'pdf';
  return 'document';
}

function sizeLabel(v: any): string | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'string' && /[a-z]/i.test(v)) return v;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function mapAttachments(c: any, meta: Record<string, any>): NoticeAttachment[] {
  const rows: any[] = Array.isArray(c.communication_attachments) && c.communication_attachments.length > 0
    ? c.communication_attachments
    : Array.isArray(meta.attachments) ? meta.attachments : [];
  return rows
    .map((a: any) => {
      const name = a.file_name || a.name || 'Anexo';
      const url = a.file_url || a.url || a.public_url || undefined;
      return { id: a.id, name, url, type: attachmentKind(name, a.file_type || a.mime_type), size: sizeLabel(a.file_size ?? a.size) } as NoticeAttachment;
    })
    .filter((a) => a.url);
}

export const UrgentNoticesTab: React.FC<UrgentNoticesTabProps> = ({ externalFilterStudent, onFilterChange, onAcknowledgeSuccess }) => {
  const { familyStudents: contextStudents, selectFamilyStudent } = usePlatform() as any;
  const { guardian } = useFamilyContext() as any;

  const children: ChildOption[] = useMemo(
    () =>
      (Array.isArray(contextStudents) ? contextStudents : [])
        .filter((s: any) => s?.id)
        .map((s: any) => ({ id: String(s.id), name: s.name || s.full_name || 'Estudante' })),
    [contextStudents],
  );
  const childIds = useMemo(() => new Set(children.map((c) => c.id)), [children]);
  const childName = useCallback((id: string) => children.find((c) => c.id === id)?.name || '', [children]);

  const [selectedStudentFilter, setSelectedStudentFilter] = useState<string>(externalFilterStudent || 'all');
  const [muted, setMuted] = useState<boolean>(isAudioMuted());
  const [openAttachment, setOpenAttachment] = useState<NoticeAttachment | null>(null);
  const [notices, setNotices] = useState<UrgentNoticeItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (externalFilterStudent !== undefined) setSelectedStudentFilter(externalFilterStudent || 'all');
  }, [externalFilterStudent]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadNotices = useCallback(async () => {
    setLoadError(null);
    const { data, error } = await supabase
      .from('communications')
      .select('*, communication_attachments(*), communication_recipients(*)')
      .order('created_at', { ascending: false });

    if (error) {
      setLoadError('Não foi possível carregar os recados. Toque em atualizar ou tente de novo em instantes.');
      setLoading(false);
      return;
    }

    const now = Date.now();
    const list: UrgentNoticeItem[] = (data || [])
      .filter((c: any) => {
        const meta = parseMeta(c);
        if (!isUrgent(c, meta)) return false;
        const st = String(c.status || 'published').toLowerCase();
        if (st === 'draft' || st === 'rascunho' || st === 'cancelled' || st === 'cancelado') return false;
        if (c.scheduled_at && new Date(c.scheduled_at).getTime() > now) return false;
        return true;
      })
      .map((c: any) => {
        const meta = parseMeta(c);
        const recipients: any[] = Array.isArray(c.communication_recipients) ? c.communication_recipients : [];

        // estudantes da família citados no recado
        const fromRecipients = recipients.map((r) => r.student_id).filter(Boolean).map(String);
        const fromColumns = [
          ...(Array.isArray(c.student_ids) ? c.student_ids : []),
          meta.target_student_id,
        ].filter(Boolean).map(String);
        const ids = Array.from(new Set([...fromRecipients, ...fromColumns])).filter((id) => childIds.has(id));
        const isGeneral = ['all', 'family', 'classes'].includes(String(c.target_mode || c.target_type || '').toLowerCase()) && ids.length === 0;

        // ciência: vale a de qualquer linha de destinatário da família
        let acknowledged = false;
        let ackAt: string | null = null;
        for (const r of recipients) {
          const sig = parseJson(r.signature_data);
          if (r.acknowledged_at || sig.acknowledged || r.is_acknowledged) {
            acknowledged = true;
            ackAt = r.acknowledged_at || sig.acknowledged_at || r.read_at || null;
            break;
          }
        }
        const ack = formatDateTime(ackAt);
        const sent = formatDateTime(c.published_at || c.sent_at || c.scheduled_at || c.created_at);
        const severityLabel = String(meta.severity || c.severity || 'URGENTE').toUpperCase();

        return {
          id: c.id,
          type: severityType(severityLabel),
          severityLabel,
          title: c.title || 'Recado da escola',
          sender: [c.sender_name, c.sender_role].filter(Boolean).join(' · ') || 'Escola',
          date: sent.date,
          time: sent.time,
          rawDate: c.created_at,
          body: c.content || '',
          requiresAck: c.requires_acknowledgment !== false,
          acknowledged,
          acknowledgedAt: ackAt ? `${ack.date} às ${ack.time}` : undefined,
          studentIds: isGeneral ? [] : ids,
          attachments: mapAttachments(c, meta),
        } as UrgentNoticeItem;
      });

    setNotices(list);
    setLoading(false);
  }, [childIds]);

  useEffect(() => {
    loadNotices();
    const channel = supabase
      .channel('family_urgent_notices_rt')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'communications' }, (payload: any) => {
        const row = payload?.new || {};
        if (isUrgent(row, parseMeta(row))) playNotificationChime('urgency');
        loadNotices();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'communications' }, () => loadNotices())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'communications' }, () => loadNotices())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'communication_recipients' }, () => loadNotices())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadNotices]);

  const handleAcknowledge = async (id: string) => {
    if (acknowledgingId) return;
    setAcknowledgingId(id);
    try {
      const res = await acknowledgeCommunication(id, guardian?.name || guardian?.full_name || undefined);
      if (!res.success) {
        setNotice({ tone: 'error', text: res.error || 'Não foi possível registrar a ciência. Tente de novo.' });
        return;
      }
      // só marca depois de gravado
      const now = formatDateTime(new Date().toISOString());
      setNotices((prev) => prev.map((n) => (n.id === id ? { ...n, acknowledged: true, acknowledgedAt: `${now.date} às ${now.time}` } : n)));
      playNotificationChime('info');
      setNotice({ tone: 'success', text: 'Ciência registrada. A escola já pode ver.' });
      onAcknowledgeSuccess?.();
    } catch (err: any) {
      setNotice({ tone: 'error', text: err?.message || 'Não foi possível registrar a ciência. Tente de novo.' });
    } finally {
      setAcknowledgingId(null);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
    if (!next) playNotificationChime('info');
  };

  const theme = (type: UrgentNoticeItem['type']) => {
    switch (type) {
      case 'emergency':
        return { border: 'border-red-400', badge: 'bg-red-600 text-white', iconBox: 'bg-red-50 border border-red-200', icon: <AlertCircle className="w-5 h-5 text-red-600" /> };
      case 'warning':
        return { border: 'border-amber-400', badge: 'bg-amber-500 text-slate-950', iconBox: 'bg-amber-50 border border-amber-200', icon: <AlertTriangle className="w-5 h-5 text-amber-600" /> };
      default:
        return { border: 'border-emerald-400', badge: 'bg-emerald-600 text-white', iconBox: 'bg-emerald-50 border border-emerald-200', icon: <Info className="w-5 h-5 text-emerald-600" /> };
    }
  };

  const filtered = notices.filter((n) => selectedStudentFilter === 'all' || n.studentIds.length === 0 || n.studentIds.includes(selectedStudentFilter));

  const labelFor = (n: UrgentNoticeItem) => {
    if (n.studentIds.length === 0) return 'Para: toda a família';
    const names = n.studentIds.map((id) => childName(id).split(' ')[0]).filter(Boolean);
    return names.length ? `Para: ${names.join(', ')}` : '';
  };

  return (
    <div className="space-y-6 text-left">
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center border border-red-100">
              <AlertCircle className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <h3 className="font-serif text-lg font-bold text-oxford">Recados urgentes</h3>
              <p className="text-xs text-gray-500">Avisos importantes da escola sobre seus filhos. Chegam na hora.</p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {children.length > 1 && (
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <label htmlFor="urgent-filter" className="text-[11px] font-semibold text-slate-500">Estudante</label>
                <select
                  id="urgent-filter"
                  value={selectedStudentFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedStudentFilter(val);
                    onFilterChange?.(val);
                    if (val !== 'all' && selectFamilyStudent) selectFamilyStudent(val);
                  }}
                  className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer"
                >
                  <option value="all">Todos</option>
                  {children.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={toggleMute}
              className={`p-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                muted ? 'bg-slate-100 text-slate-500 border-slate-200' : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
              title={muted ? 'Som dos avisos desligado' : 'Som dos avisos ligado'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-amber-600" />}
              <span className="hidden sm:inline">{muted ? 'Som desligado' : 'Som ligado'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
              notice.tone === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="p-1 rounded hover:bg-black/5">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-8 h-8 animate-spin text-bordeaux" />
              <p className="text-xs font-semibold">Carregando recados…</p>
            </div>
          ) : loadError ? (
            <div className="py-10 text-center space-y-3">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">{loadError}</p>
              <button type="button" onClick={() => { setLoading(true); loadNotices(); }} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
                Tentar de novo
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <CheckCircle className="w-12 h-12 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-600">Nenhum recado urgente.</p>
              <p className="text-xs">Quando a escola enviar um, ele aparece aqui na hora.</p>
            </div>
          ) : (
            filtered.map((n) => {
              const t = theme(n.type);
              const busy = acknowledgingId === n.id;
              const forLabel = labelFor(n);
              return (
                <article key={n.id} className={`p-5 rounded-2xl border-2 ${t.border} bg-white shadow-sm`}>
                  <div className="flex items-start gap-3 sm:gap-4">
                    <div className={`p-2.5 rounded-xl shrink-0 ${t.iconBox}`}>{t.icon}</div>

                    <div className="flex-1 space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap text-xs">
                          <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${t.badge}`}>{n.severityLabel}</span>
                          <span className="text-xs text-slate-600 font-semibold">{n.sender}</span>
                          {forLabel && <span className="text-[10px] bg-blue-50 text-blue-900 font-bold px-2 py-0.5 rounded border border-blue-200">{forLabel}</span>}
                        </div>
                        {n.date && (
                          <span className="text-xs text-slate-400 font-medium tabular-nums">
                            {n.date} às {n.time}
                          </span>
                        )}
                      </div>

                      <h4 className="font-serif text-base font-bold text-slate-900">{n.title}</h4>
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{n.body.replace(/<[^>]*>?/gm, '')}</p>

                      {n.attachments.length > 0 && (
                        <div className="pt-2 flex flex-wrap gap-2">
                          {n.attachments.map((a, i) => (
                            <button
                              key={a.id || `${n.id}-${i}`}
                              type="button"
                              onClick={() => setOpenAttachment(a)}
                              className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-200 hover:border-bordeaux/50 rounded-xl text-xs font-medium text-slate-900 transition-all cursor-pointer"
                            >
                              {a.type === 'photo' ? <ImageIcon className="w-4 h-4 text-emerald-600" /> : <FileText className="w-4 h-4 text-bordeaux" />}
                              <span className="underline font-semibold text-slate-800 max-w-[220px] truncate">{a.name}</span>
                              {a.size && <span className="text-[10px] text-slate-400">({a.size})</span>}
                              <Eye className="w-3.5 h-3.5 text-slate-400 ml-1" />
                            </button>
                          ))}
                        </div>
                      )}

                      {n.requiresAck && (
                        <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                          {n.acknowledged ? (
                            <div className="flex items-center gap-2 text-xs text-emerald-900 font-bold bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-300">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Ciente{n.acknowledgedAt ? ` em ${n.acknowledgedAt}` : ''}</span>
                            </div>
                          ) : (
                            <>
                              <p className="text-[11px] text-gray-500">Confirme que leu para a escola saber.</p>
                              <button
                                type="button"
                                onClick={() => handleAcknowledge(n.id)}
                                disabled={busy}
                                className="px-6 py-2.5 bg-[#1b264f] hover:bg-[#131d40] text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all shadow-md cursor-pointer flex items-center gap-2 disabled:opacity-50"
                              >
                                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                Li e estou ciente
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {openAttachment && (
        <div className="fixed inset-0 z-50 bg-oxford/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setOpenAttachment(null)}>
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 text-left" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={openAttachment.name}>
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                {openAttachment.type === 'photo' ? <ImageIcon className="w-5 h-5 text-emerald-600 shrink-0" /> : <FileText className="w-5 h-5 text-bordeaux shrink-0" />}
                <h4 className="font-bold text-oxford text-sm truncate">{openAttachment.name}</h4>
              </div>
              <button type="button" onClick={() => setOpenAttachment(null)} aria-label="Fechar" className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
              {openAttachment.type === 'photo' ? (
                <img src={openAttachment.url} alt={openAttachment.name} className="w-full max-h-[60vh] object-contain bg-white" />
              ) : openAttachment.type === 'pdf' ? (
                <iframe src={openAttachment.url} title={openAttachment.name} className="w-full h-[60vh] bg-white" />
              ) : (
                <div className="py-10 flex flex-col items-center gap-2">
                  <FileText className="w-12 h-12 text-bordeaux" />
                  <p className="text-xs text-slate-600">Abra ou baixe o arquivo para ver.</p>
                </div>
              )}
            </div>

            <div className="flex gap-2 justify-end">
              <a
                href={openAttachment.url}
                target="_blank"
                rel="noopener noreferrer"
                download={openAttachment.name}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" /> Baixar{openAttachment.size ? ` (${openAttachment.size})` : ''}
              </a>
              <button type="button" onClick={() => setOpenAttachment(null)} className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-slate-50 rounded-xl text-xs font-bold transition-colors cursor-pointer">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UrgentNoticesTab;