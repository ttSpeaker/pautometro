/**
 * Detecta si un texto publicitario corresponde a mensajes administrativos/institucionales
 * de la plataforma (ej. avisos de baja de Meta por falta de descargo de responsabilidad)
 * o títulos genéricos autogenerados de perfiles de redes sociales que no constituyen
 * contenido creativo de campaña política.
 */
export function isPlatformBoilerplateText(text?: string | null): boolean {
  if (!text) return false;
  const clean = text.trim();
  if (clean.length === 0) return false;

  // 1. Mensajes institucionales de descargo de responsabilidad en Meta / Google
  const disclaimerPatterns = [
    /this ad ran without a required disclaimer/i,
    /this ad was published without a disclaimer/i,
    /este anuncio se public[oó] sin (un |el )?descargo/i,
    /este anuncio se difundi[oó] sin (un |el )?descargo/i,
    /anuncio sin descargo/i,
    /sin descargo de responsabilidad/i,
    // Avisos retirados por Meta: el texto original fue reemplazado por el mensaje de la plataforma
    /this ad was run by an account or page we later disabled/i,
    /this content was removed because it didn.t follow our advertising standards/i,
  ];

  for (const pattern of disclaimerPatterns) {
    if (pattern.test(clean)) {
      return true;
    }
  }

  // 2. Títulos autogenerados de perfiles de Instagram o Facebook sin copy publicitario
  // Ejemplos reales observados en Meta Ad Library:
  // - "Eric German (@german_eric13) • Instagram photos and videos"
  // - "Juanes Osaba (@juanesosaba) • Instagram photos and videos"
  // - "Nombre (@cuenta) • Fotos y videos de Instagram"
  const profileLinkPatterns = [
    /•\s*instagram photos and videos/i,
    /•\s*fotos y videos de instagram/i,
    /•\s*instagram/i,
    /see photos and videos from/i,
  ];

  for (const pattern of profileLinkPatterns) {
    if (pattern.test(clean)) {
      const stripped = clean
        .replace(/•\s*(instagram photos and videos|fotos y videos de instagram|instagram)/gi, '')
        .replace(/\(@[a-zA-Z0-9_.]+\)/gi, '')
        .replace(/see photos and videos from/gi, '')
        .trim();
      // Si el texto restante tiene menos de 20 caracteres sustantivos (ej. solo el nombre del usuario),
      // es un título autogenerado de perfil, no un anuncio con texto político.
      if (stripped.length < 20) {
        return true;
      }
    }
  }

  return false;
}
