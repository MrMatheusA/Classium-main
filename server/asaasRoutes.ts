import crypto from 'crypto';
import type { Express, Request, Response } from 'express';

/**
 * Cobranças dos parceiros pela conta Asaas do administrador do Classium.
 *
 * Variáveis de ambiente (Coolify):
 *   ASAAS_API_KEY        chave da API da conta Asaas do administrador
 *   ASAAS_ENV            "production" ou "sandbox" (padrão: sandbox)
 *   ASAAS_WEBHOOK_TOKEN  o mesmo token configurado no webhook do Asaas
 *   SUPABASE_SERVICE_ROLE_KEY e SUPABASE_URL (já usados pelo servidor)
 *
 * Rotas:
 *   POST /api/partners/checkout              parceiro logado contrata um plano (PIX ou cartão)
 *   POST /api/admin/partners/:id/charge      administração gera a cobrança para um parceiro
 *   POST /api/asaas/webhook                  confirmação do Asaas (valida o token e consulta a cobrança)
 *
 * O pagamento só é dado como confirmado pelo evento do Asaas validado e conferido
 * na própria API do Asaas. Voltar da tela de pagamento não confirma nada.
 */

type AdminClientFactory = () => any;

const asaasBase = () =>
  (process.env.ASAAS_ENV || '').trim().toLowerCase() === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';

async function asaas(path: string, init: { method?: string; body?: any } = {}) {
  const key = (process.env.ASAAS_API_KEY || '').trim();
  if (!key) throw new Error('A cobrança ainda não foi configurada no servidor (ASAAS_API_KEY).');
  const res = await fetch(`${asaasBase()}${path}`, {
    method: init.method || 'GET',
    headers: { 'Content-Type': 'application/json', access_token: key, 'User-Agent': 'Classium' },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = json?.errors?.[0]?.description || json?.message || `Asaas respondeu ${res.status}`;
    const err: any = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return json;
}

const bearer = (req: Request) => {
  const h = String(req.headers.authorization || '');
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
};

async function userFromRequest(admin: any, req: Request) {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user?.id) return null;
  return data.user as { id: string; email?: string };
}

/** cria (ou reaproveita) o cliente no Asaas e a cobrança; grava tudo no banco */
async function createCharge(admin: any, prep: any, billingType: 'PIX' | 'CREDIT_CARD') {
  const c = prep.customer || {};
  let customerId: string | null = c.asaas_customer_id || null;
  if (!customerId && c.cpfCnpj) {
    const found = await asaas(`/customers?cpfCnpj=${encodeURIComponent(c.cpfCnpj)}`);
    customerId = found?.data?.[0]?.id || null;
  }
  if (!customerId) {
    const created = await asaas('/customers', {
      method: 'POST',
      body: { name: c.name, cpfCnpj: c.cpfCnpj, email: c.email || undefined, mobilePhone: c.phone || undefined, notificationDisabled: false },
    });
    customerId = created.id;
  }

  const payment = await asaas('/payments', {
    method: 'POST',
    body: {
      customer: customerId,
      billingType,
      value: Number(prep.amount),
      dueDate: prep.due_date,
      description: `Classium · Plano ${prep.plan_name} (${prep.cycle === 'anual' ? 'anual' : 'mensal'})`,
      externalReference: prep.invoice_id,
    },
  });

  let pix: { payload?: string; encodedImage?: string } = {};
  if (billingType === 'PIX') {
    try {
      pix = await asaas(`/payments/${payment.id}/pixQrCode`);
    } catch (e) {
      console.warn('[asaas] QR Code PIX indisponível agora:', (e as Error).message);
    }
  }

  await admin.rpc('classium_asaas_register_charge', {
    p_invoice: prep.invoice_id,
    p: {
      payment_id: payment.id,
      customer_id: customerId,
      billing_type: billingType,
      invoice_url: payment.invoiceUrl,
      due_date: payment.dueDate,
      pix_payload: pix.payload || null,
      pix_qr: pix.encodedImage || null,
    },
  });

  return {
    invoice_id: prep.invoice_id,
    amount: prep.amount,
    due_date: payment.dueDate,
    plan_name: prep.plan_name,
    cycle: prep.cycle,
    invoice_url: payment.invoiceUrl,
    pix_payload: pix.payload || null,
    pix_qr: pix.encodedImage || null,
  };
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function registerAsaasRoutes(app: Express, getAdmin: AdminClientFactory) {
  // 1. Parceiro logado contrata um plano
  app.post('/api/partners/checkout', async (req: Request, res: Response) => {
    try {
      const admin = getAdmin();
      if (!admin) return res.status(503).json({ success: false, error: 'Serviço indisponível. Tente de novo em instantes.' });
      const user = await userFromRequest(admin, req);
      if (!user) return res.status(401).json({ success: false, error: 'Entre de novo no sistema.' });

      const { plan_id, cycle, billing_type } = req.body || {};
      const billingType = billing_type === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'PIX';
      const { data: prep, error } = await admin.rpc('classium_asaas_prepare_charge', {
        p_user: user.id,
        p_plan: plan_id,
        p_cycle: cycle === 'anual' ? 'anual' : 'mensal',
        p_partner: null,
      });
      if (error || !prep?.success) return res.status(400).json({ success: false, error: prep?.error || 'Não foi possível preparar a cobrança.' });

      const out = await createCharge(admin, prep, billingType);
      return res.json({ success: true, ...out });
    } catch (e: any) {
      console.error('[asaas checkout]', e?.message);
      return res.status(502).json({ success: false, error: e?.message || 'O Asaas não respondeu. Tente de novo.' });
    }
  });

  // 2. Administração gera a cobrança e manda o link ao parceiro
  app.post('/api/admin/partners/:id/charge', async (req: Request, res: Response) => {
    try {
      const admin = getAdmin();
      if (!admin) return res.status(503).json({ success: false, error: 'Serviço indisponível.' });
      const user = await userFromRequest(admin, req);
      if (!user) return res.status(401).json({ success: false, error: 'Entre de novo no sistema.' });
      const { data: pm } = await admin.from('platform_members').select('user_id, is_active').eq('user_id', user.id).maybeSingle();
      if (!pm || pm.is_active === false) return res.status(403).json({ success: false, error: 'Acesso restrito à administração do Classium.' });

      const { plan_id, cycle, billing_type } = req.body || {};
      const { data: prep, error } = await admin.rpc('classium_asaas_prepare_charge', {
        p_user: user.id,
        p_plan: plan_id,
        p_cycle: cycle === 'anual' ? 'anual' : 'mensal',
        p_partner: req.params.id,
      });
      if (error || !prep?.success) return res.status(400).json({ success: false, error: prep?.error || 'Não foi possível preparar a cobrança.' });
      const out = await createCharge(admin, prep, billing_type === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'PIX');
      return res.json({ success: true, ...out });
    } catch (e: any) {
      console.error('[asaas admin charge]', e?.message);
      return res.status(502).json({ success: false, error: e?.message || 'O Asaas não respondeu. Tente de novo.' });
    }
  });

  // 3. Webhook do Asaas
  app.post('/api/asaas/webhook', async (req: Request, res: Response) => {
    const expected = (process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
    const got = String(req.headers['asaas-access-token'] || '').trim();
    if (!expected || !got || !safeEqual(got, expected)) {
      return res.status(401).json({ error: 'token inválido' });
    }

    const body = req.body || {};
    const event = String(body.event || '');
    const paymentId = body.payment?.id;
    if (!event.startsWith('PAYMENT_') || !paymentId) return res.json({ received: true, ignored: true });

    try {
      const admin = getAdmin();
      if (!admin) return res.status(503).json({ error: 'indisponível' }); // o Asaas tenta de novo

      // confere na API do Asaas (não confia só no corpo do evento)
      const payment = await asaas(`/payments/${encodeURIComponent(paymentId)}`);
      const eventId = String(body.id || `${event}:${paymentId}:${payment.status}`);
      const { data: applied, error } = await admin.rpc('classium_asaas_apply_payment', {
        p_event_id: eventId,
        p_event: event,
        p_payment: payment,
      });
      if (error) throw new Error(error.message);

      if (applied?.success && !applied?.duplicate && applied?.status === 'pago') {
        const text = [
          '💰 *Pagamento confirmado · Classium*',
          `Parceiro: ${applied.partner || '—'}`,
          `Valor: ${brl(payment.value)}${payment.netValue ? ` (líquido ${brl(payment.netValue)})` : ''}`,
          `Forma: ${payment.billingType === 'PIX' ? 'Pix' : payment.billingType === 'CREDIT_CARD' ? 'Cartão de crédito' : payment.billingType}`,
          `Cobrança Asaas: ${payment.id}`,
        ].join('\n');
        admin.rpc('classium_asaas_notify_admin', { p_text: text }).then(() => undefined, () => undefined);
      }
      return res.json({ received: true, status: applied?.status || null });
    } catch (e: any) {
      console.error('[asaas webhook]', e?.message);
      return res.status(500).json({ error: 'falha ao processar' }); // o Asaas reenvia
    }
  });
}