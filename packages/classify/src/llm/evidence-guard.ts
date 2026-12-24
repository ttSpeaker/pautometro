import type { AdClassification, TargetItem } from '../types.js';

/** Compara textos ignorando mayúsculas, signos, emojis y tipografías decorativas. */
function toWords(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function isLiteralQuote(quote: string, adText: string): boolean {
  const words = toWords(quote);
  return words.length > 0 && toWords(adText).includes(words);
}

/**
 * Una postura solo se conserva si la expresa el anunciante y su cita está en el aviso.
 * En cualquier otro caso queda neutral, para que todo dato publicado sea verificable.
 */
export function enforceStanceEvidence(classification: AdClassification, adText: string): AdClassification {
  const check = (target: TargetItem): TargetItem => {
    if (target.stance === 'neutral') return target;
    const wrongVoice = target.voice !== undefined && target.voice !== 'advertiser';
    const wrongQuote = target.evidence !== undefined && !isLiteralQuote(target.evidence, adText);
    return wrongVoice || wrongQuote ? { ...target, stance: 'neutral' } : target;
  };
  return { ...classification, targets: classification.targets.map(check) };
}

/** Actor principal del aviso: el de postura más segura; si no hay postura, el primero. */
export function pickPrimaryTarget(targets: TargetItem[]): TargetItem | undefined {
  const withStance = targets.filter((t) => t.stance !== 'neutral');
  return withStance.sort((a, b) => b.confidence - a.confidence)[0] ?? targets[0];
}
