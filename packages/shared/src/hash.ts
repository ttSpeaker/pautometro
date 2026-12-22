import { createHash } from 'node:crypto';

export function normalizeText(text?: string | null): string {
  if (!text) return '';
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeCreativeHash(body?: string | null, title?: string | null): string {
  const normBody = normalizeText(body);
  const normTitle = normalizeText(title);
  const combined = `${normTitle}:::${normBody}`;
  return createHash('sha256').update(combined, 'utf8').digest('hex');
}
