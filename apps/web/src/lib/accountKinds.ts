import type { OutsideKind } from '@gastos/shared';

/** Para un grupo de cuentas. */
export const OUTSIDE_KIND_LABELS: Record<OutsideKind, string> = {
  media: 'Se presentan como medios',
  person: 'Personas con nombre propio',
  survey: 'Encuestas',
  public_body: 'Municipios y organismos',
  support_page: 'Apoyan a un dirigente o espacio',
  party: 'Partidos y agrupaciones',
  organization: 'Organizaciones',
  unidentified: 'Sin identificar',
  unreviewed: 'Sin revisar',
};

/** Para una sola cuenta. */
export const ACCOUNT_KIND_LABELS: Record<OutsideKind, string> = {
  media: 'Se presenta como medio',
  person: 'Persona con nombre propio',
  survey: 'Encuesta',
  public_body: 'Municipio u organismo',
  support_page: 'Apoya a un dirigente o espacio',
  party: 'Partido o agrupación',
  organization: 'Organización',
  unidentified: 'Sin identificar',
  unreviewed: 'Sin revisar',
};
