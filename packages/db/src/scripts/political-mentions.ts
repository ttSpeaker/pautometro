/** Minúsculas, sin acentos ni signos, con un espacio en cada borde para poder buscar comienzos de palabra. */
const normalize = (text: string): string =>
  ` ${text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Comienzos de palabra de cargos, instituciones y dirigentes que los avisos nombran solo por el apellido. */
const POLITICAL_TERMS = [
  'milei', 'kicillof', 'pullaro', 'llaryora', 'cristina', 'cfk', 'massa', 'macri', 'bullrich', 'villarruel',
  'adorni', 'caputo', 'grabois', 'bregman', 'del cano', 'cornejo', 'saenz', 'weretilneck', 'torres', 'poggi',
  'unac', 'lousteau', 'de loredo', 'schiaretti', 'larreta', 'peronis', 'kirchner', 'libertari', 'radical',
  'gobierno', 'gobernador', 'intendente', 'presidente', 'ministro', 'ministerio', 'diputad', 'senador',
  'legislador', 'concejal', 'municip', 'candidat', 'nacion', 'provincia', 'oposicion', 'politic', 'casta',
  'izquierda', 'derecha', 'voto', 'vota', 'elecciones', 'lista', 'partido',
];

/**
 * Filtro previo sin IA: indica si un texto nombra a alguna entidad, cargo o institución política.
 * Medido contra lo ya clasificado: descarta el 30% de los textos y el 2% de las posturas hacia el catálogo.
 */
export function buildMentionFilter(names: string[]): (text: string) => boolean {
  const terms = [...new Set([...names, ...POLITICAL_TERMS].map((n) => normalize(n).trimEnd()))].filter((n) => n.length > 3);
  return (text) => {
    const haystack = normalize(text);
    return terms.some((term) => haystack.includes(term));
  };
}
