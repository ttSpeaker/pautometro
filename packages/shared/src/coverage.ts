/**
 * Primer día de Meta que se publica. Los avisos anteriores se van cargando por partes en la base:
 * hasta tener una campaña completa no entran en totales, series ni grupos, porque mostrarían meses a medias.
 */
export const META_PUBLISHED_FROM = '2026-01-01';

/** Condición SQL para quedarse con los avisos publicables. `alias` es el nombre de raw_ads en la consulta. */
export function publishedAdsSql(alias: string): string {
  return `(${alias}.platform <> 'meta' OR ${alias}.first_served IS NULL OR ${alias}.first_served >= '${META_PUBLISHED_FROM}')`;
}
