import { useEffect, useState } from 'react';
import { LogIn, LogOut, UserPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Alert, Button, Field, Modal, cx, inputCls } from '../ui/kit';
import { PartnerSelfService } from './PartnerSelfService';

/**
 * Área do parceiro (página inicial): o parceiro entra com o mesmo e-mail do cadastro,
 * acompanha a análise, vê os pedidos de contato e contrata o plano (Pix ou cartão).
 */
export function PartnerAreaModal({ open, onClose, onSignup }: { open: boolean; onClose: () => void; onSignup: () => void }) {
  const [session, setSession] = useState<any>(null);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<'entrar' | 'criar'>('entrar');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setMsg(null);
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    if (tab === 'entrar') {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setBusy(false);
      if (error) return setMsg({ tone: 'danger', text: 'E-mail ou senha incorretos.' });
      return;
    }
    if (password.length < 8) {
      setBusy(false);
      return setMsg({ tone: 'danger', text: 'A senha precisa ter pelo menos 8 caracteres.' });
    }
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    if (error) return setMsg({ tone: 'danger', text: /registered|already/i.test(error.message) ? 'Este e-mail já tem acesso. Use "Entrar".' : 'Não foi possível criar o acesso. Tente de novo.' });
    if (!data.session) setMsg({ tone: 'success', text: 'Enviamos um link de confirmação para o seu e-mail. Confirme e depois entre aqui.' });
  };

  const sair = async () => {
    await supabase.auth.signOut();
    setSession(null);
  };

  return (
    <Modal open={open} onClose={() => !busy && onClose()} size="lg" title="Área do parceiro" subtitle="Acompanhe seu cadastro, os pedidos de contato e o seu plano">
      {checking ? null : session ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-muted)]">
            <span>Conectado como {session.user?.email}</span>
            <Button size="sm" variant="ghost" icon={LogOut} onClick={sair}>
              Sair
            </Button>
          </div>
          <PartnerSelfService
            emptyState={
              <div className="space-y-3 rounded-2xl border border-dashed border-[var(--border)] p-6 text-center">
                <p className="text-[14px] text-[var(--text-body)]">Não encontramos um cadastro de parceiro com o e-mail {session.user?.email}.</p>
                <Button icon={UserPlus} onClick={onSignup}>
                  Fazer meu cadastro
                </Button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="mx-auto max-w-sm space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-card-alt)] p-1">
            {(['entrar', 'criar'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => { setTab(t); setMsg(null); }}
                className={cx('rounded-xl py-2 text-[13px] font-semibold', tab === t ? 'bg-[var(--bg-card)] text-[var(--text-heading)] shadow-sm' : 'text-[var(--text-muted)]')}
              >
                {t === 'entrar' ? 'Entrar' : 'Criar acesso'}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-[var(--text-muted)]">Use o mesmo e-mail informado no cadastro de parceiro.</p>
          <Field label="E-mail">
            {(id) => <input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />}
          </Field>
          <Field label="Senha">
            {(id) => (
              <input
                id={id}
                type="password"
                autoComplete={tab === 'entrar' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                className={inputCls}
              />
            )}
          </Field>
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <Button className="w-full" icon={tab === 'entrar' ? LogIn : UserPlus} loading={busy} disabled={!email.trim() || !password} onClick={submit}>
            {tab === 'entrar' ? 'Entrar' : 'Criar acesso'}
          </Button>
          <p className="text-center text-[13px] text-[var(--text-muted)]">
            Ainda não é parceiro?{' '}
            <button type="button" onClick={onSignup} className="font-semibold text-[var(--accent)] underline">
              Cadastre-se
            </button>
          </p>
        </div>
      )}
    </Modal>
  );
}

export default PartnerAreaModal;