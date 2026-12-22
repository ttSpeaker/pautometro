import { createHash } from 'node:crypto';
import { isPlatformBoilerplateText } from './boilerplate.js';

export function normalizeText(text?: string | null): string {
  if (!text) return '';
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeCreativeHash(
  body?: string | null,
  title?: string | null,
  options?: { skipBoilerplate?: boolean }
): string | null {
  const normBody = normalizeText(body);
  const normTitle = normalizeText(title);

  if (!normBody && !normTitle) {
    return null;
  }

  const shouldSkipBoilerplate = options?.skipBoilerplate ?? true;
  if (shouldSkipBoilerplate) {
    const rawCombined = `${title ?? ''} ${body ?? ''}`.trim();
    if (
      isPlatformBoilerplateText(body) ||
      isPlatformBoilerplateText(title) ||
      isPlatformBoilerplateText(rawCombined)
    ) {
      return null;
    }
  }

  const combined = `${normTitle}:::${normBody}`;
  return createHash('sha256').update(combined, 'utf8').digest('hex');
}
