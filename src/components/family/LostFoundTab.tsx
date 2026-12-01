import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  Clock,
  Eye,
  Filter,
  Loader2,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Shirt,
  Tag,
  User,
  X,
} from 'lucide-react';
import { RealtimeSyncBadge } from '../common/RealtimeSyncBadge';
import { supabase } from '../../lib/supabase';
import { LostAndFoundService, LostAndFoundDbItem } from '../../services/lostFoundService';
import { integrationHub } from '../../lib/integrationHub';
import { playNotificationChime } from '../../utils/audioNotification';

export interface LinkedStudentOption {
  id: string;
  name: string;
  grade: string;
  organizationId: string;
  schoolName?: string;
}

const CATEGORIES = ['Todas', 'Vestuário', 'Material Escolar', 'Acessórios/Eletrônicos', 'Garrafas/Utensílios', 'Outros'];

function matchesCategory(itemCategory: string, selected: string) {
  if (selected === 'Todas') return true;
  const c = (itemCategory || '').toLowerCase();
  const s = selected.toLowerCase();
  if (c === s) return true;
  if (s === 'vestuário') return /vestu|roupa|moletom|casaco|blusa|camis|tênis|sapato|bon[eé]/.test(c);
  if (s === 'material escolar') return /material|estojo|caderno|mochila|livro|bolsa/.test(c);
  if (s === 'garrafas/utensílios') return /garrafa|lancheira|utens|copo|t[eé]rmica|pote/.test(c);
  if (s === 'acessórios/eletrônicos') return /acess|eletr|fone|[óo]culos|rel[óo]gio|celular|carregador/.test(c);
  return s === 'outros' && c === 'outros';
}

function maskPhone(value: string) {
  const raw = value.replace(/\D/g, '').slice(0, 11);
  if (raw.length <= 2) return raw;
  if (raw.length <= 6) return `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
  if (raw.length <= 10) return `(${raw.slice(0, 2)}) ${raw.slice(2, 6)}-${raw.slice(6)}`;
  return `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7)}`;
}

function ItemPhoto({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-slate-300 ${className || ''}`} aria-label="Objeto sem foto">
        <Package className="w-12 h-12" />
      </div>
    );
  }
  return <img src={src} alt={alt} onError={() => setBroken(true)} className={className} referrerPolicy="no-referrer" />;
}

export function LostFoundTab() {
  const [items, setItems] = useState<LostAndFoundDbItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');

  const [children, setChildren] = useState<LinkedStudentOption[]>([]);
  const [childrenLoaded, setChildrenLoaded] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');

  const [claimingItem, setClaimingItem] = useState<LostAndFoundDbItem | null>(null);
  const [detailItem, setDetailItem] = useState<LostAndFoundDbItem | null>(null);
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [successReservation, setSuccessReservation] = useState<{ itemName: string; studentName: string; guardianName: string } | null>(null);

  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');

  // escolas dos filhos (um responsável pode ter filhos em mais de uma escola)
  const orgIds = useMemo(() => Array.from(new Set(children.map((c) => c.organizationId).filter(Boolean))), [children]);
  const multiSchool = orgIds.length > 1;

  // 1. filhos vinculados + dados do responsável
  useEffect(() => {
    let alive = true;
    (async () => {
      const [{ data: kids }, { data: auth }] = await Promise.all([
        supabase.rpc('classium_family_my_students'),
        supabase.auth.getUser(),
      ]);
      if (!alive) return;

      const list: LinkedStudentOption[] = (Array.isArray(kids) ? kids : []).map((k: any) => ({
        id: k.student_id || k.id,
        name: k.full_name || k.name || 'Estudante',
        grade: k.class_name || k.grade || '',
        organizationId: k.school_id || k.organization_id || '',
        schoolName: k.school_name || undefined,
      }));
      setChildren(list);
      setSelectedStudentId((prev) => prev || list[0]?.id || '');
      setChildrenLoaded(true);

      const uid = auth?.user?.id;
      if (uid) {
        const { data: prof } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
        if (!alive) return;
        setGuardianName((prev) => prev || prof?.full_name || prof?.name || auth.user?.user_metadata?.full_name || '');
        setGuardianPhone((prev) => prev || (prof?.phone ? maskPhone(String(prof.phone)) : ''));
      }
    })().catch(() => {
      if (alive) setChildrenLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 2. objetos das escolas dos filhos
  const fetchItems = useCallback(async () => {
    if (orgIds.length === 0) {
      setItems([]);
      setIsLoading(false);
      return;
    }
    setIsSyncing(true);
    setLoadError(null);
    try {
      const lists = await Promise.all(orgIds.map((id) => LostAndFoundService.getItems(id)));
      setItems(lists.flat());
    } catch (err: any) {
      setLoadError(err?.message || 'Não foi possível carregar os objetos.');
    } finally {
      setIsSyncing(false);
      setIsLoading(false);
    }
  }, [orgIds]);

  useEffect(() => {
    if (!childrenLoaded) return;
    fetchItems();
  }, [childrenLoaded, fetchItems]);

  // 3. tempo real: objeto novo, reservado ou entregue aparece sozinho
  useEffect(() => {
    if (orgIds.length === 0) return;
    const channel = supabase
      .channel(`lost_found_family_${orgIds.join('_')}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lost_and_found_items' }, (payload: any) => {
        if (orgIds.includes(payload?.new?.organization_id)) playNotificationChime('info');
        fetchItems();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lost_and_found_items' }, () => fetchItems())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'lost_and_found_items' }, () => fetchItems())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lost_and_found_reservations' }, () => fetchItems())
      .subscribe();

    const unsubHub = integrationHub.subscribe((event: any) => {
      if (event?.entity === 'achados_perdidos') fetchItems();
    });

    return () => {
      supabase.removeChannel(channel);
      unsubHub();
    };
  }, [orgIds, fetchItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return items.filter((item) => {
      if (item.status === 'arquivado' || item.status === 'discarded') return false;
      if (!matchesCategory(item.category, selectedCategory)) return false;
      if (!q) return true;
      return [item.name, item.description, item.location_found, item.setor, item.category].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [items, selectedCategory, searchQuery]);

  const childIds = useMemo(() => new Set(children.map((c) => c.id)), [children]);
  const schoolNameOf = (orgId?: string) => children.find((c) => c.organizationId === orgId)?.schoolName;

  // filhos que podem reservar este objeto (mesma escola)
  const eligibleFor = (item: LostAndFoundDbItem | null) => (item ? children.filter((c) => c.organizationId === item.organization_id) : []);

  const openClaim = (item: LostAndFoundDbItem) => {
    const eligible = eligibleFor(item);
    setClaimError(null);
    setSelectedStudentId(eligible.find((c) => c.id === selectedStudentId)?.id || eligible[0]?.id || '');
    setClaimingItem(item);
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimingItem || isSubmittingClaim) return;

    const child = eligibleFor(claimingItem).find((c) => c.id === selectedStudentId);
    if (!child) return setClaimError('Escolha de qual filho é o objeto.');
    if (guardianName.trim().length < 3) return setClaimError('Informe o seu nome.');
    if (guardianPhone.replace(/\D/g, '').length < 10) return setClaimError('Informe um telefone com DDD para a escola avisar.');

    setIsSubmittingClaim(true);
    setClaimError(null);
    try {
      const res = await LostAndFoundService.reserveItem({
        itemId: claimingItem.id,
        studentId: child.id,
        responsibleName: guardianName.trim(),
        studentName: child.name,
        studentGrade: child.grade,
        responsiblePhone: guardianPhone,
      });
      if (!res.success) {
        setClaimError(res.error || 'Não foi possível reservar. Tente de novo.');
        return;
      }
      playNotificationChime('info');
      setSuccessReservation({ itemName: claimingItem.name, studentName: child.name, guardianName: guardianName.trim() });
      setClaimingItem(null);
      await fetchItems();
    } catch (err: any) {
      setClaimError(err?.message || 'Não foi possível reservar. Tente de novo.');
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  const noChildren = childrenLoaded && children.length === 0;

  return (
    <div className="space-y-6 text-left animate-fade-in">
      <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 flex items-center justify-center border border-blue-100 shadow-sm">
              <Shirt className="w-5 h-5 text-blue-900" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif text-lg font-bold text-oxford">Achados e Perdidos</h3>
                <RealtimeSyncBadge moduleName="Portal Família" />
              </div>
              <p className="text-xs text-gray-500">Esqueceu algo na escola? Veja os objetos encontrados e reserve para seu filho.</p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => fetchItems()}
              disabled={isSyncing || orgIds.length === 0}
              className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-all disabled:opacity-50"
              title="Atualizar"
              aria-label="Atualizar lista"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-blue-900' : ''}`} />
            </button>
            <div className="relative flex-1 sm:w-80">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Buscar objeto"
                placeholder="Buscar por casaco, garrafa, local..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-gray-200 rounded-2xl pl-10 pr-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-blue-900 transition-all"
              />
            </div>
          </div>
        </div>

        {/* Categorias */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mr-1 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-600" /> Categoria:
          </span>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              aria-pressed={selectedCategory === cat}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer ${
                selectedCategory === cat ? 'bg-blue-900 text-white border-blue-900 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Lista */}
        {isLoading || !childrenLoaded ? (
          <div className="py-20 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-blue-900 animate-spin mx-auto" />
            <p className="text-xs font-semibold text-gray-500">Carregando objetos…</p>
          </div>
        ) : noChildren ? (
          <div className="py-16 text-center space-y-2">
            <Package className="w-12 h-12 text-gray-300 mx-auto" />
            <p className="font-semibold text-gray-700 text-sm">Nenhum estudante vinculado à sua conta.</p>
            <p className="text-xs text-gray-500">Vincule seu filho em “Estudantes” para ver os objetos da escola dele.</p>
          </div>
        ) : loadError ? (
          <div className="py-16 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">{loadError}</p>
            <button type="button" onClick={() => fetchItems()} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
              Tentar de novo
            </button>
          </div>
        ) : filteredItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredItems.map((item) => {
              const isAvailable = item.status === 'disponivel' || item.status === 'available';
              const isReserved = item.status === 'reservado' || item.status === 'reserved';
              const isReturned = item.status === 'entregue' || item.status === 'returned';
              const reservedForMine = isReserved && !!item.reservation?.student_id && childIds.has(item.reservation.student_id);
              const canReserve = isAvailable && eligibleFor(item).length > 0;
              const location = [item.location_found, item.setor].filter(Boolean).join(' · ');

              return (
                <div
                  key={item.id}
                  className={`border rounded-3xl overflow-hidden bg-white shadow-sm hover:shadow-md transition-all flex flex-col ${
                    isReserved ? 'border-amber-300' : isReturned ? 'border-emerald-200' : 'border-gray-200 hover:border-blue-900/30'
                  }`}
                >
                  <div className="relative">
                    <div className="absolute top-3 right-3 z-10">
                      <span
                        className={`text-[11px] font-bold px-3 py-1 rounded-full border shadow-sm flex items-center gap-1.5 ${
                          isAvailable ? 'bg-emerald-50 text-emerald-900 border-emerald-300' : isReserved ? 'bg-amber-100 text-amber-950 border-amber-400' : 'bg-blue-50 text-blue-950 border-blue-200'
                        }`}
                      >
                        {isAvailable ? (
                          <>
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-700" /> Disponível
                          </>
                        ) : isReserved ? (
                          <>
                            <Clock className="w-3.5 h-3.5 text-amber-700" /> Reservado
                          </>
                        ) : (
                          <>
                            <CheckCircle className="w-3.5 h-3.5 text-blue-700" /> Entregue
                          </>
                        )}
                      </span>
                    </div>
                    <button type="button" className="block w-full h-48 relative overflow-hidden group" onClick={() => setDetailItem(item)} aria-label={`Ver detalhes: ${item.name}`}>
                      <ItemPhoto src={item.photo_url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      {item.category && (
                        <span className="absolute bottom-3 left-3 bg-slate-950/80 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg">{item.category}</span>
                      )}
                    </button>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <h4 className="text-base font-bold text-slate-900 leading-snug line-clamp-2">{item.name}</h4>
                      {item.description && <p className="text-sm text-slate-600 line-clamp-2">{item.description}</p>}
                      <div className="space-y-1 text-xs text-slate-700 pt-2 border-t border-gray-100">
                        {location && (
                          <p className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-blue-900 shrink-0" /> <span>Local: <strong>{location}</strong></span>
                          </p>
                        )}
                        {item.found_date && (
                          <p className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-blue-900 shrink-0" /> <span>Encontrado em: <strong>{item.found_date}</strong></span>
                          </p>
                        )}
                        {multiSchool && schoolNameOf(item.organization_id) && <p className="text-slate-500">{schoolNameOf(item.organization_id)}</p>}
                      </div>

                      {reservedForMine && item.reservation && (
                        <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-950 space-y-1">
                          <p className="font-bold flex items-center gap-1.5 text-amber-900">
                            <Clock className="w-3.5 h-3.5 text-amber-700" /> Reservado para {item.reservation.student_name || 'seu filho'}
                          </p>
                          {item.reservation.reservation_date && (
                            <p>
                              Pedido em {item.reservation.reservation_date}
                              {item.reservation.reservation_time ? ` às ${item.reservation.reservation_time}` : ''}. Retire na secretaria.
                            </p>
                          )}
                        </div>
                      )}

                      {isReturned && (item.delivered_date || item.delivered_by_staff) && (
                        <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-950 space-y-1">
                          {item.delivered_date && <p>Entregue em <strong>{item.delivered_date}</strong></p>}
                          {item.delivered_by_staff && <p>Atendido por <strong>{item.delivered_by_staff}</strong></p>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-2xl text-xs font-bold transition-colors cursor-pointer min-h-[42px]"
                        aria-label="Ver detalhes"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {canReserve && (
                        <button
                          type="button"
                          onClick={() => openClaim(item)}
                          className="flex-1 py-2.5 bg-blue-900 hover:bg-blue-950 text-white rounded-2xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer min-h-[42px]"
                        >
                          <Tag className="w-3.5 h-3.5 text-amber-300" /> É do meu filho — reservar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-20 text-center text-gray-500 space-y-2">
            <Package className="w-12 h-12 text-gray-300 mx-auto" />
            <p className="font-semibold text-gray-700 text-sm">{items.length === 0 ? 'Nenhum objeto cadastrado pela escola.' : 'Nenhum objeto encontrado.'}</p>
            <p className="text-xs text-gray-400">
              {items.length === 0 ? 'Quando a escola cadastrar um objeto, ele aparece aqui na hora.' : 'Tente outro termo ou outra categoria.'}
            </p>
          </div>
        )}
      </div>

      {/* Reservar */}
      {claimingItem && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 text-left space-y-5 border border-gray-200 shadow-2xl relative max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Reservar objeto">
            <button type="button" onClick={() => !isSubmittingClaim && setClaimingItem(null)} aria-label="Fechar" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100">
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-gray-100 pb-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 flex items-center justify-center border border-blue-100">
                <Tag className="w-5 h-5 text-blue-900" />
              </div>
              <div>
                <h4 className="font-serif text-base font-bold text-oxford">Reservar objeto</h4>
                <p className="text-xs text-gray-500">A secretaria separa o objeto no nome do seu filho.</p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-2xl border border-gray-200 flex gap-3.5 items-center">
              <ItemPhoto src={claimingItem.photo_url} alt={claimingItem.name} className="w-16 h-16 rounded-xl object-cover border border-gray-200 shrink-0" />
              <div className="text-xs space-y-0.5 text-gray-700 min-w-0">
                <p className="font-bold text-oxford text-sm truncate">{claimingItem.name}</p>
                {claimingItem.category && <p className="text-gray-500">{claimingItem.category}</p>}
                {claimingItem.location_found && <p className="text-gray-500">Encontrado em: {claimingItem.location_found}</p>}
              </div>
            </div>

            <form onSubmit={handleClaimSubmit} className="space-y-4 text-xs">
              <fieldset className="space-y-2">
                <legend className="text-[11px] text-gray-600 font-bold mb-2">De qual filho é o objeto? *</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {eligibleFor(claimingItem).map((c) => (
                    <label
                      key={c.id}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 ${
                        selectedStudentId === c.id ? 'border-blue-900 bg-blue-50/60 ring-2 ring-blue-900/20' : 'border-gray-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input type="radio" name="lf-child" className="sr-only" checked={selectedStudentId === c.id} onChange={() => setSelectedStudentId(c.id)} />
                      <span className="w-9 h-9 rounded-full bg-blue-900 text-white flex items-center justify-center text-sm font-bold shrink-0">{c.name.charAt(0)}</span>
                      <span className="min-w-0">
                        <span className="block font-bold text-oxford truncate text-xs">{c.name}</span>
                        {c.grade && <span className="block text-[11px] text-gray-500">{c.grade}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="space-y-1">
                <label htmlFor="lf-name" className="text-[11px] text-gray-600 font-bold block">Seu nome *</label>
                <div className="flex items-center bg-slate-50 border border-gray-300 rounded-xl px-3 py-2">
                  <User className="w-4 h-4 text-gray-400 mr-2" />
                  <input id="lf-name" type="text" required value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="w-full bg-transparent outline-none text-sm text-oxford" />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="lf-phone" className="text-[11px] text-gray-600 font-bold block">Telefone para a escola avisar *</label>
                <div className="flex items-center bg-slate-50 border border-gray-300 rounded-xl px-3 py-2">
                  <Phone className="w-4 h-4 text-gray-400 mr-2" />
                  <input
                    id="lf-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    placeholder="(00) 00000-0000"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(maskPhone(e.target.value))}
                    className="w-full bg-transparent outline-none text-sm text-oxford tabular-nums"
                  />
                </div>
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200 text-blue-900 rounded-2xl text-[11px] leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>O objeto fica guardado na secretaria no nome do estudante. Leve um documento com foto na hora de retirar.</span>
              </div>

              {claimError && (
                <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold">
                  {claimError}
                </div>
              )}

              <div className="flex gap-3 justify-end pt-2 border-t border-gray-100">
                <button type="button" onClick={() => setClaimingItem(null)} disabled={isSubmittingClaim} className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl">
                  Cancelar
                </button>
                <button type="submit" disabled={isSubmittingClaim} className="px-5 py-2.5 bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-1.5 disabled:opacity-50">
                  {isSubmittingClaim ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4 text-amber-300" />}
                  {isSubmittingClaim ? 'Reservando…' : 'Confirmar reserva'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detalhes */}
      {detailItem && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in" onClick={() => setDetailItem(null)}>
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 text-left space-y-5 border border-gray-200 shadow-2xl relative" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={detailItem.name}>
            <button type="button" onClick={() => setDetailItem(null)} aria-label="Fechar" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100 z-10">
              <X className="w-5 h-5" />
            </button>
            <h4 className="font-serif text-base font-bold text-oxford pr-8">{detailItem.name}</h4>

            <div className="h-64 bg-slate-100 rounded-2xl overflow-hidden border border-gray-200">
              <ItemPhoto src={detailItem.photo_url} alt={detailItem.name} className="w-full h-full object-contain" />
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-2xl border border-gray-200">
              <div>
                <dt className="text-[11px] font-bold text-gray-500">Local</dt>
                <dd className="font-bold text-oxford">{detailItem.location_found || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-gray-500">Setor</dt>
                <dd className="font-bold text-oxford">{detailItem.setor || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-gray-500">Encontrado em</dt>
                <dd className="font-bold text-oxford">{detailItem.found_date || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-gray-500">Categoria</dt>
                <dd className="font-bold text-oxford">{detailItem.category || '—'}</dd>
              </div>
            </dl>

            {detailItem.description && <p className="text-sm text-gray-700 bg-white p-3 rounded-xl border border-gray-200 leading-relaxed">{detailItem.description}</p>}

            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
              <button type="button" onClick={() => setDetailItem(null)} className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs">
                Fechar
              </button>
              {(detailItem.status === 'disponivel' || detailItem.status === 'available') && eligibleFor(detailItem).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const it = detailItem;
                    setDetailItem(null);
                    openClaim(it);
                  }}
                  className="px-5 py-2.5 bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-amber-300" /> Reservar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reserva confirmada (só aparece depois de gravada) */}
      {successReservation && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 text-center space-y-4 border border-gray-200 shadow-2xl" role="dialog" aria-modal="true" aria-label="Reserva confirmada">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 border border-emerald-300 mx-auto flex items-center justify-center">
              <CheckCircle className="w-10 h-10 text-emerald-700" />
            </div>
            <div className="space-y-1">
              <h4 className="font-serif text-lg font-bold text-oxford">Reserva feita</h4>
              <p className="text-xs text-gray-500">A secretaria já vê o pedido e vai separar o objeto.</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl text-xs text-left space-y-2 border border-gray-200 text-gray-700">
              <p><strong>Objeto:</strong> {successReservation.itemName}</p>
              <p><strong>Estudante:</strong> {successReservation.studentName}</p>
              <p><strong>Responsável:</strong> {successReservation.guardianName}</p>
              <p className="text-[12px] text-blue-900 font-semibold pt-1 border-t border-gray-200">Retire na secretaria da escola, no horário de atendimento.</p>
            </div>
            <button type="button" onClick={() => setSuccessReservation(null)} className="w-full py-3 bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-md">
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default LostFoundTab;