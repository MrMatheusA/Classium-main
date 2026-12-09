import { useState } from 'react';
import { Briefcase, CheckCircle2, HardHat, Send, UserRound } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PARTNER_CATEGORIES, type PartnerKind } from '../../services/platformAdmin.service';
import { Alert, Button, Field, Modal, cx, inputCls } from '../ui/kit';

const KIND_INFO: Record<PartnerKind, { label: string; text: string; icon: any; doc: string }> = {
  autonomo: { label: 'Profissional autônomo', text: 'Psicólogos, psicopedagogos, fonoaudiólogos, professores particulares e outros especialistas.', icon: UserRound, doc: 'CPF' },
  empresa: { label: 'Empresa ou instituição', text: 'Editoras, cursos, tecnologia educacional, saúde, projetos sociais e fornecedores educacionais.', icon: Briefcase, doc: 'CNPJ' },
  apoio: { label: 'Apoio e infraestrutura', text: 'Reformas, manutenção, tecnologia, transporte, materiais, limpeza, mobiliário e outros serviços para escolas.', icon: HardHat, doc: 'CNPJ' },
};

const maskDoc = (v: string, kind: PartnerKind) => {
  const d = v.replace(/\D/g, '').slice(0, kind === 'autonomo' ? 11 : 14);
  if (kind === 'autonomo') return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};

/**
 * Cadastro de parceiro. Na página inicial do Classium: empresas, instituições e apoio/infraestrutura.
 * No "Encontrar Especialista" (família): só profissional autônomo.
 * O cadastro vai para análise no Painel Administrativo antes de aparecer nos portais.
 */
export function PartnerSignupModal({ open, onClose, kinds }: { open: boolean; onClose: () => void; kinds: PartnerKind[] }) {
  const [kind, setKind] = useState<PartnerKind>(kinds[0]);
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const close = () => {
    if (busy) return;
    onClose();
    window.setTimeout(() => {
      setDone(false);
      setF({});
      setError(null);
      setKind(kinds[0]);
    }, 200);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('classium_partner_signup', {
      p: {
        kind,
        name: f.name,
        legal_name: f.legal_name,
        document: f.document,
        email: f.email,
        phone: f.phone,
        website: f.website,
        category: f.category,
        description: f.description,
        city: f.city,
        state: f.state,
        service_area: f.service_area,
        professional_reg: f.professional_reg,
        responsible: f.responsible,
        services: (f.services || '').split('\n').map((s) => s.trim()).filter(Boolean),
      },
    });
    setBusy(false);
    if (err || !data?.success) return setError(data?.error || 'Não foi possível enviar o cadastro. Tente de novo.');
    setDone(true);
  };

  const info = KIND_INFO[kind];

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={done ? 'Cadastro enviado' : kinds.length === 1 ? `Cadastro · ${info.label}` : 'Cadastre-se como parceiro do Classium'}
      subtitle={done ? undefined : 'O cadastro passa por análise antes de aparecer para as escolas e famílias.'}
      footer={
        done ? (
          <Button onClick={close}>Fechar</Button>
        ) : (
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancelar
            </Button>
            <Button icon={Send} loading={busy} onClick={submit}>
              Enviar cadastro
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="h-12 w-12 text-[#067647]" />
          <p className="max-w-md text-[15px] text-[var(--text-body)]">
            Recebemos seu cadastro. A equipe do Classium vai analisar os dados e avisar pelo e-mail informado. Depois da aprovação, você escolhe um plano e seu perfil aparece nos portais.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {kinds.length > 1 && (
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Tipo de cadastro">
              {kinds.map((k) => {
                const I = KIND_INFO[k].icon;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => {
                      setKind(k);
                      set('category', '');
                      set('document', '');
                    }}
                    className={cx(
                      'rounded-2xl border p-3 text-left transition-colors',
                      kind === k ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] hover:border-[var(--accent)]',
                    )}
                  >
                    <I className="h-5 w-5 text-[var(--accent)]" />
                    <span className="mt-1.5 block text-[14px] font-semibold text-[var(--text-heading)]">{KIND_INFO[k].label}</span>
                    <span className="block text-[12px] text-[var(--text-muted)]">{KIND_INFO[k].text}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={kind === 'autonomo' ? 'Nome completo' : 'Nome fantasia'} required>
              {(id) => <input id={id} value={f.name || ''} onChange={(e) => set('name', e.target.value)} className={inputCls} />}
            </Field>
            {kind !== 'autonomo' ? (
              <Field label="Razão social">
                {(id) => <input id={id} value={f.legal_name || ''} onChange={(e) => set('legal_name', e.target.value)} className={inputCls} />}
              </Field>
            ) : (
              <Field label="Registro profissional" hint="CRP, CRFa, CREFITO... quando a profissão exigir">
                {(id) => <input id={id} value={f.professional_reg || ''} onChange={(e) => set('professional_reg', e.target.value)} className={inputCls} />}
              </Field>
            )}
            <Field label={info.doc} required>
              {(id) => <input id={id} inputMode="numeric" value={f.document || ''} onChange={(e) => set('document', maskDoc(e.target.value, kind))} className={inputCls} />}
            </Field>
            <Field label="Categoria" required>
              {(id) => (
                <select id={id} value={f.category || ''} onChange={(e) => set('category', e.target.value)} className={inputCls}>
                  <option value="">Escolha</option>
                  {PARTNER_CATEGORIES[kind].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="E-mail" required hint="Use o mesmo e-mail para entrar no Classium e contratar o plano">
              {(id) => <input id={id} type="email" value={f.email || ''} onChange={(e) => set('email', e.target.value)} className={inputCls} />}
            </Field>
            <Field label="WhatsApp / telefone" required>
              {(id) => <input id={id} inputMode="tel" value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} className={inputCls} />}
            </Field>
            {kind !== 'autonomo' && (
              <Field label="Responsável">
                {(id) => <input id={id} value={f.responsible || ''} onChange={(e) => set('responsible', e.target.value)} className={inputCls} />}
              </Field>
            )}
            <Field label="Site ou rede social">
              {(id) => <input id={id} value={f.website || ''} onChange={(e) => set('website', e.target.value)} className={inputCls} />}
            </Field>
            <Field label="Cidade">
              {(id) => <input id={id} value={f.city || ''} onChange={(e) => set('city', e.target.value)} className={inputCls} />}
            </Field>
            <Field label="UF">
              {(id) => <input id={id} maxLength={2} value={f.state || ''} onChange={(e) => set('state', e.target.value.toUpperCase())} className={inputCls} />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Área de atendimento" hint="Cidades ou regiões que você atende">
                {(id) => <input id={id} value={f.service_area || ''} onChange={(e) => set('service_area', e.target.value)} className={inputCls} />}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Apresentação">
                {(id) => <textarea id={id} rows={3} value={f.description || ''} onChange={(e) => set('description', e.target.value)} className={cx(inputCls, 'resize-y')} />}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Serviços oferecidos" hint="Um por linha">
                {(id) => <textarea id={id} rows={3} value={f.services || ''} onChange={(e) => set('services', e.target.value)} className={cx(inputCls, 'resize-y')} />}
              </Field>
            </div>
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}

export default PartnerSignupModal;