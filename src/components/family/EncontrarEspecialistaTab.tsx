import { useState } from 'react';
import { Stethoscope, UserPlus } from 'lucide-react';
import { Button, Card } from '../ui/kit';
import { PartnerShowcase } from '../partners/PartnerShowcase';
import { PartnerSignupModal } from '../partners/PartnerSignupForm';
import { PartnerSelfService } from '../partners/PartnerSelfService';

/**
 * Portal da Família · Encontrar Especialista
 * Profissionais autônomos aprovados pelo Classium (psicologia, psicopedagogia, fono, reforço...).
 * "Cadastre-se agora" aqui é só para profissional autônomo; empresas e apoio/infraestrutura
 * se cadastram pela página inicial do Classium.
 */
export function EncontrarEspecialistaTab() {
  const [signup, setSignup] = useState(false);
  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Stethoscope className="h-6 w-6" />
            </span>
            <div>
              <h2 className="font-serif text-[22px] font-semibold text-[var(--text-heading)]">Encontrar Especialista</h2>
              <p className="text-[14px] text-[var(--text-muted)]">Profissionais que apoiam o desenvolvimento do seu filho, analisados pela equipe do Classium.</p>
            </div>
          </div>
          <Button variant="secondary" icon={UserPlus} onClick={() => setSignup(true)}>
            Sou profissional: cadastre-se agora
          </Button>
        </div>
      </Card>

      <PartnerSelfService />

      <PartnerShowcase
        kind="autonomo"
        portal="familia"
        icon={Stethoscope}
        requestLabel="Pedir contato"
        requestPlaceholder="Conte em poucas palavras o que você procura e o melhor horário para conversar."
        emptyText="Quando um profissional for aprovado, ele aparece aqui."
      />

      <PartnerSignupModal open={signup} onClose={() => setSignup(false)} kinds={['autonomo']} />
    </div>
  );
}

export default EncontrarEspecialistaTab;