import { HardHat } from 'lucide-react';
import { Card } from '../ui/kit';
import { PartnerShowcase } from '../partners/PartnerShowcase';

const CATEGORY_INFO: Record<string, string> = {
  'Reformas e Manutenção': 'Pintura, telhados, elétrica, hidráulica e pequenos reparos.',
  'Tecnologia e Conectividade': 'Computadores, redes, internet, suporte técnico e sistemas.',
  'Logística e Transporte': 'Transporte escolar, entregas e movimentação de materiais.',
  'Materiais Pedagógicos': 'Livros, jogos, kits didáticos e materiais de apoio.',
  'Mobiliário e Equipamentos': 'Carteiras, armários, equipamentos e estrutura de salas.',
  'Limpeza e Conservação': 'Serviços de limpeza, produtos e manutenção de ambientes.',
  'Segurança e Acessibilidade': 'Controle de acesso, sinalização e adequações de acessibilidade.',
  'Alimentação e Cozinha Escolar': 'Equipamentos, utensílios e fornecedores de insumos.',
  'Eventos e Projetos Educacionais': 'Oficinas, apresentações, locação de estrutura e atividades escolares.',
  'Outras Soluções para Escolas': 'Serviços que não se enquadram nas categorias anteriores.',
};

/**
 * Portal Gestor · Apoio e Infraestrutura (antigo "Carreira e Benefícios")
 * Vitrine de empresas, fornecedores e prestadores de serviço para a estrutura da escola.
 */
export function ApoioInfraestrutura() {
  return (
    <div className="space-y-6 text-left">
      <Card>
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <HardHat className="h-6 w-6" />
          </span>
          <div>
            <h2 className="font-serif text-[22px] font-semibold text-[var(--text-heading)]">Apoio e Infraestrutura</h2>
            <p className="text-[14px] text-[var(--text-muted)]">Empresas, soluções e serviços para apoiar a estrutura e o funcionamento da sua escola.</p>
            <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-[var(--text-body)]">
              Encontre fornecedores e parceiros para manutenção, tecnologia, logística, materiais pedagógicos, papelaria, material de limpeza, aluguel de
              impressoras e copiadoras, pequenas e grandes reformas e outras necessidades da sua escola.
            </p>
          </div>
        </div>
      </Card>
      <PartnerShowcase
        kind="apoio"
        portal="gestor"
        icon={HardHat}
        categoryInfo={CATEGORY_INFO}
        requestLabel="Pedir orçamento"
        requestPlaceholder="Descreva o serviço, o prazo e o endereço da escola."
        emptyText="As empresas aprovadas pelo Classium aparecem aqui. Fornecedores se cadastram pela página inicial do Classium."
      />
    </div>
  );
}

export default ApoioInfraestrutura;