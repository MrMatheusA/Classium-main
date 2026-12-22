import React, { useCallback, useEffect, useState } from 'react';
import { Clock3, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { BrandShield } from './BrandShield';

/**
 * Libera o painel só quando a escola está ativa na plataforma.
 * Escola nova fica "aguardando" até o administrador do Classium liberar
 * no Painel Administrativo. Escola suspensa ou bloqueada também para aqui.
 * O administrador da plataforma nunca é barrado.
 */

type Situacao = {
  liberada: boolean;
  situacao: string;
  escola?: string | null;
  motivo?: string | null;
};

const TEXTOS: Record<string, { titulo: string; texto: string }> = {
  aguardando: {
    titulo: 'Cadastro recebido. Falta só a liberação.',
    texto:
      'A equipe Classium vai conferir os dados da escola e liberar o acesso. Assim que for liberado, é só entrar de novo para começar a cadastrar turmas, estudantes e equipe.',
  },
  suspensa: {
    titulo: 'O acesso da escola está suspenso',
    texto: 'Fale com a equipe Classium para regularizar e voltar a usar a plataforma.',
  },
  bloqueada: {
    titulo: 'O acesso da escola está bloqueado',
    texto: 'Fale com a equipe Classium para entender o motivo e liberar o acesso.',
  },
  inativa: {
    titulo: 'A escola está inativa na plataforma',
    texto: 'Fale com a equipe Classium para reativar o acesso.',
  },
  arquivada: {
    titulo: 'A escola foi encerrada na plataforma',
    texto: 'Fale com a equipe Classium se precisar de alguma informação.',
  },
};

const CONTATO_WHATSAPP = 'https://wa.me/5531992518769';

export function SchoolAccessGate({ role, children }: { role: string | null | undefined; children: React.ReactNode }) {
  const aplica = role === 'gestor' || role === 'docente' || role === 'familia';
  const [estado, setEstado] = useState<Situacao | null>(null);
  const [carregando, setCarregando] = useState<boolean>(aplica);

  const consultar = useCallback(async () => {
    if (!aplica) return;
    setCarregando(true);
    const { data, error } = await supabase.rpc('classium_my_school_status');
    // Se a consulta falhar (ex.: parte 38 ainda não rodou), não trava o painel.
    if (error || !data) setEstado({ liberada: true, situacao: 'ativa' });
    else setEstado(data as Situacao);
    setCarregando(false);
  }, [aplica]);

  useEffect(() => {
    void consultar();
  }, [consultar]);

  if (!aplica) return <>{children}</>;

  if (carregando && !estado) {
    return (
      <div className="flex h-screen w-full items-center justify-center" style={{ background: 'var(--bg-app)' }}>
        <div className="h-14 w-14 animate-pulse">
          <BrandShield size="100%" />
        </div>
      </div>
    );
  }

  if (!estado || estado.liberada) return <>{children}</>;

  const t = TEXTOS[estado.situacao] || TEXTOS.aguardando;
  const aguardando = estado.situacao === 'aguardando';
  const Icone = aguardando ? Clock3 : ShieldAlert;

  return (
    <div className="flex min-h-screen w-full items-center justify-center p-6" style={{ background: 'var(--bg-app)' }}>
      <div
        className="w-full max-w-lg rounded-3xl border p-8 text-center shadow-sm"
        style={{ background: 'var(--bg-card, #fff)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto mb-5 h-12 w-12">
          <BrandShield size="100%" />
        </div>
        <div
          className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ background: aguardando ? 'rgba(234,179,8,0.12)' : 'rgba(225,29,72,0.10)', color: aguardando ? '#a16207' : '#be123c' }}
        >
          <Icone className="h-6 w-6" aria-hidden />
        </div>
        {estado.escola && (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {estado.escola}
          </p>
        )}
        <h1 className="font-serif text-2xl font-bold" style={{ color: 'var(--text-heading)' }}>
          {t.titulo}
        </h1>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--text-body)' }}>
          {t.texto}
        </p>
        {estado.motivo && !aguardando && (
          <p className="mt-3 rounded-xl px-4 py-3 text-sm" style={{ background: 'var(--bg-app)', color: 'var(--text-body)' }}>
            Motivo informado: {estado.motivo}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <a
            href={CONTATO_WHATSAPP}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
            style={{ background: 'var(--accent)' }}
          >
            Falar com a Classium
          </a>
          <button
            type="button"
            onClick={() => void consultar()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold"
            style={{ borderColor: 'var(--border)', color: 'var(--text-heading)' }}
          >
            <RefreshCw className={carregando ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden />
            Verificar de novo
          </button>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold"
            style={{ borderColor: 'var(--border)', color: 'var(--text-heading)' }}
          >
            <LogOut className="h-4 w-4" aria-hidden />
            Encerrar sessão
          </button>
        </div>
      </div>
    </div>
  );
}