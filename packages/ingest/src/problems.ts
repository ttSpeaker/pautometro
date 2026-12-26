import fs from 'node:fs';

/**
 * Deja constancia de un hueco posible en los datos. En GitHub Actions se suma al archivo
 * `INGEST_PROBLEMS_FILE`, que el pipeline convierte en un aviso.
 */
export function reportProblem(message: string): void {
  console.warn(`⚠️ ${message}`);
  const file = process.env['INGEST_PROBLEMS_FILE'];
  if (file) fs.appendFileSync(file, `- ${message}\n`);
}
