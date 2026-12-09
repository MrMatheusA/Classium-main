import { useState } from 'react';
import { Briefcase, HardHat, UserRound } from 'lucide-react';
import { PartnerSignupModal } from './PartnerSignupForm';

/**
 * Bloco para a página inicial do Classium: empresas, instituições, apoio/infraestrutura
 * e profissionais autônomos fazem o cadastro aqui. A aprovação é feita no Painel Administrativo.
 */
export function PartnerSignupCta() {
  const [open, setOpen] = useState(false);
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
      <div className="rounded-[28px] border border-[var(--border)] bg-[var(--bg-card)] p-6 sm:p-10">
        <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <h2 className="font-serif text-[30px] font-semibold leading-tight text-[var(--text-heading)]">Seja parceiro do Classium</h2>
            <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-[var(--text-body)]">
              Sua empresa ou seu trabalho visto por escolas, professores e famílias. Cadastre-se, passe pela análise da nossa equipe e escolha um plano.
            </p>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-6 inline-flex h-12 items-center rounded-full bg-[var(--accent)] px-6 text-[15px] font-semibold text-[var(--accent-fg)] transition-[filter] hover:brightness-105"
            >
              Cadastrar minha empresa ou serviço
            </button>
          </div>
          <ul className="space-y-3">
            {[
              { icon: Briefcase, t: 'Empresas e instituições', d: 'Editoras, cursos, tecnologia educacional, saúde e fornecedores.' },
              { icon: HardHat, t: 'Apoio e infraestrutura', d: 'Reformas, manutenção, transporte, limpeza, mobiliário e materiais.' },
              { icon: UserRound, t: 'Profissionais autônomos', d: 'Psicologia, psicopedagogia, fonoaudiologia, reforço escolar e mais.' },
            ].map((x) => (
              <li key={x.t} className="flex items-start gap-3 rounded-2xl bg-[var(--bg-card-alt)] p-4">
                <x.icon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <span>
                  <span className="block text-[15px] font-semibold text-[var(--text-heading)]">{x.t}</span>
                  <span className="block text-[13px] text-[var(--text-muted)]">{x.d}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <PartnerSignupModal open={open} onClose={() => setOpen(false)} kinds={['empresa', 'apoio', 'autonomo']} />
    </section>
  );
}

export default PartnerSignupCta;