/**
 * Pix "copia e cola" (BR Code estático) a partir da chave, nome, cidade e valor.
 * O QR Code gerado com este texto é lido pelos aplicativos dos bancos.
 */

const ascii = (s: string, max: number) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .,-]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Normaliza a chave: telefone ganha +55, CPF/CNPJ só números, e-mail e chave aleatória como estão */
export function normalizePixKey(raw: string): string {
  const k = (raw || '').trim();
  if (!k) return '';
  if (k.includes('@')) return k.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
  const digits = k.replace(/\D/g, '');
  if (k.startsWith('+')) return `+${digits}`;
  if (digits.length === 11 && /^\d{2}9/.test(digits) && !/^\d{3}\.\d{3}/.test(k)) {
    // 11 dígitos podem ser CPF ou celular; com máscara de telefone ou "(" tratamos como celular
    if (/[()]/.test(k) || /\d{5}-\d{4}/.test(k)) return `+55${digits}`;
  }
  if (digits.length === 10 || (digits.length === 13 && digits.startsWith('55'))) return `+${digits.length === 10 ? `55${digits}` : digits}`;
  return digits || k;
}

export function buildPixPayload(opts: { key: string; name: string; city?: string; amount?: number; txid?: string; description?: string }): string {
  const key = normalizePixKey(opts.key);
  if (!key) return '';
  const gui = field('00', 'br.gov.bcb.pix') + field('01', key) + (opts.description ? field('02', ascii(opts.description, 40)) : '');
  const amount = opts.amount && opts.amount > 0 ? opts.amount.toFixed(2) : '';
  const txid = ascii(opts.txid || '***', 25).replace(/[^A-Z0-9*]/g, '') || '***';
  const body =
    field('00', '01') +
    field('26', gui) +
    field('52', '0000') +
    field('53', '986') +
    (amount ? field('54', amount) : '') +
    field('58', 'BR') +
    field('59', ascii(opts.name, 25) || 'ESCOLA') +
    field('60', ascii(opts.city || 'BRASIL', 15) || 'BRASIL') +
    field('62', field('05', txid)) +
    '6304';
  return body + crc16(body);
}