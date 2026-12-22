import { normalizeText } from './hash.js';

export function normalizeByline(byline?: string | null): string {
  if (!byline) return '';
  return normalizeText(byline)
    .replace(/^(pagado por|pago por|financiado por|paid for by|sponsored by)\s+/i, '')
    .trim();
}
