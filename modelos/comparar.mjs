// Compara cada carpeta de resultados/ con referencia.json. Uso: node modelos/comparar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ref = JSON.parse(fs.readFileSync(path.join(DIR, 'referencia.json'), 'utf8')).decisiones;
const base = path.join(DIR, 'resultados');
const rows = fs.readdirSync(base).filter((d) => fs.statSync(path.join(base, d)).isDirectory()).map((d) => {
  const got = {};
  let bad = 0;
  for (const f of fs.readdirSync(path.join(base, d)).filter((x) => x.endsWith('.jsonl')))
    for (const l of fs.readFileSync(path.join(base, d, f), 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(l);
      for (const a of r.actores ?? []) {
        got[`${r.id}|${a.entity_id}`] = a.enfoque;
        if (a.cita_invalida && `${r.id}|${a.entity_id}` in ref) bad++;
      }
    }
  const keys = Object.keys(ref);
  const answered = keys.filter((k) => got[k]);
  const right = answered.filter((k) => got[k] === ref[k]).length;
  const flipped = answered.filter((k) => got[k] !== ref[k] && got[k] !== 'otro' && ref[k] !== 'otro').length;
  const file = path.join(base, d, 'resumen.json');
  const s = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return { prueba: d, 'acierto %': answered.length ? Math.round((1000 * right) / answered.length) / 10 : 0, 'al revés': flipped, 'sin respuesta': keys.length - answered.length, 'citas malas': bad, usd: s.usd, segundos: s.segundos };
});
console.table(rows.sort((a, b) => b['acierto %'] - a['acierto %']));
