// Controla formato, ids y citas de las respuestas. Uso: node revisar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const IN = path.join(DIR, 'entrada');
const OUT = path.join(DIR, 'respuestas');
const catalog = new Set(JSON.parse(fs.readFileSync(path.join(IN, 'entidades.json'), 'utf8')).map((e) => e.id));
const TIPOS = ['partido', 'dirigente', 'organismo_estatal', 'medio', 'agencia', 'encuestadora', 'ong', 'empresa', 'otro', 'desconocido'];
const POSTURAS = ['a_favor', 'en_contra', 'neutral'];
const CATEGORIAS = ['campaign', 'attack', 'news_coverage', 'institutional', 'other'];
const TEMAS = ['economia', 'trabajo', 'energia', 'ambiente', 'seguridad', 'justicia', 'corrupcion', 'salud', 'educacion', 'obra_publica', 'produccion', 'politica_social', 'derechos_humanos', 'migracion', 'defensa_soberania', 'relaciones_exteriores', 'elecciones', 'gestion', 'encuesta', 'cultura', 'tecnologia', 'otro'];
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const lines = (file) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
const validEntity = (id) => id === null || catalog.has(id);

function checkAnunciante(r) {
  const e = [];
  if (!TIPOS.includes(r.tipo)) e.push(`tipo inválido: ${r.tipo}`);
  if (!validEntity(r.entity_id)) e.push(`entity_id fuera del catálogo: ${r.entity_id}`);
  if (!['alta', 'media', 'baja'].includes(r.confianza)) e.push(`confianza inválida: ${r.confianza}`);
  if (typeof r.descripcion !== 'string' || !r.descripcion.trim()) e.push('falta descripcion');
  if (r.fuente_url !== null && !/^https?:\/\/\S+$/.test(String(r.fuente_url))) e.push('fuente_url debe ser una URL o null');
  if ((r.fuente_url === null) !== (r.cita === null)) e.push('fuente_url y cita van juntas: las dos o ninguna');
  if (r.fuente_url === null && (r.entity_id !== null || r.confianza !== 'baja')) e.push('sin fuente: entity_id null y confianza baja');
  return e;
}

function checkPostura(r, input) {
  if (!Array.isArray(r.actores)) return ['falta la lista actores'];
  const e = typeof r.dudoso === 'boolean' ? [] : ['dudoso debe ser true o false'];
  const fields = [norm(input.titulo), norm(input.texto)];
  for (const a of r.actores) {
    if (!validEntity(a.entity_id)) e.push(`entity_id fuera del catálogo: ${a.entity_id}`);
    if (typeof a.nombre !== 'string' || !a.nombre.trim()) e.push('falta nombre del actor');
    if (!POSTURAS.includes(a.postura)) e.push(`postura inválida: ${a.postura}`);
    const quote = norm(a.cita);
    if (!quote || !fields.some((f) => f.includes(quote))) e.push(`la cita no es textual: "${a.cita}"`);
    else if (a.cita.length > 180) e.push('cita de más de 180 caracteres');
  }
  return e;
}

function checkPendiente(r, input) {
  const e = checkPostura(r, input);
  if (!CATEGORIAS.includes(r.categoria)) e.push(`categoria inválida: ${r.categoria}`);
  if (!Array.isArray(r.temas) || r.temas.length < 1 || r.temas.length > 3) e.push('temas: de uno a tres');
  else for (const t of r.temas) if (!TEMAS.includes(t)) e.push(`tema fuera de la lista: ${t}`);
  return e;
}

const TIPOS_CUENTA = ['dirigente', 'partido', 'gobierno', 'medio', 'medio_sin_titular', 'encuestadora', 'organizacion', 'empresa', 'desconocido'];

function checkCuenta(r) {
  const e = [];
  if (!TIPOS_CUENTA.includes(r.tipo)) e.push(`tipo inválido: ${r.tipo}`);
  if (!['alta', 'media', 'baja'].includes(r.confianza)) e.push(`confianza inválida: ${r.confianza}`);
  if (typeof r.descripcion !== 'string' || !r.descripcion.trim()) e.push('falta descripcion');
  if (r.titular !== null && (typeof r.titular !== 'string' || !r.titular.trim())) e.push('titular debe ser un nombre o null');
  if (r.fuente_url !== null && !/^https?:\/\/\S+$/.test(String(r.fuente_url))) e.push('fuente_url debe ser una URL o null');
  if ((r.fuente_url === null) !== (r.cita === null)) e.push('fuente_url y cita van juntas: las dos o ninguna');
  if (r.fuente_url === null && (r.titular !== null || r.confianza !== 'baja' || !['desconocido', 'medio_sin_titular'].includes(r.tipo)))
    e.push('sin fuente: titular null, confianza baja y tipo desconocido o medio_sin_titular');
  return e;
}

const ENFOQUES = ['favorable', 'desfavorable', 'otro'];

function checkEnfoque(r, input) {
  if (!Array.isArray(r.actores)) return ['falta la lista actores'];
  const e = typeof r.dudoso === 'boolean' ? [] : ['dudoso debe ser true o false'];
  const expected = input.actores.map((a) => a.entity_id).join(', ');
  if (r.actores.map((a) => a.entity_id).join(', ') !== expected) e.push(`actores: se esperaban, en este orden, ${expected}`);
  const fields = [norm(input.titulo), norm(input.texto)];
  for (const a of r.actores) {
    if (!ENFOQUES.includes(a.enfoque)) e.push(`enfoque inválido: ${a.enfoque}`);
    const quote = norm(a.cita);
    if (!quote || !fields.some((f) => f.includes(quote))) e.push(`la cita no es textual: "${a.cita}"`);
    else if (a.cita.length > 180) e.push('cita de más de 180 caracteres');
  }
  return e;
}

let failed = false;
for (const [prefix, check] of [['anunciantes', checkAnunciante], ['posturas', checkPostura], ['pendientes', checkPendiente], ['cuentas', checkCuenta], ['enfoque', checkEnfoque]]) {
  const files = fs.readdirSync(IN).filter((f) => f.startsWith(`${prefix}-`)).sort();
  const pending = [];
  let ok = 0;
  for (const file of files) {
    if (!fs.existsSync(path.join(OUT, file))) {
      pending.push(file);
      continue;
    }
    const input = lines(path.join(IN, file)).map((l) => JSON.parse(l));
    const answers = lines(path.join(OUT, file));
    const errors = answers.length === input.length ? [] : [`${answers.length} líneas; se esperaban ${input.length}`];
    answers.slice(0, input.length).forEach((line, i) => {
      try {
        const r = JSON.parse(line);
        if (r.id !== input[i].id) errors.push(`línea ${i + 1}: id ${r.id}; se esperaba ${input[i].id}`);
        else errors.push(...check(r, input[i]).map((m) => `línea ${i + 1} (${r.id}): ${m}`));
      } catch (err) {
        errors.push(`línea ${i + 1}: ${err.message}`);
      }
    });
    if (errors.length) {
      failed = true;
      console.log(`${file}: ${errors.length} errores\n  ${errors.slice(0, 15).join('\n  ')}`);
    } else ok++;
  }
  console.log(`${prefix}: ${ok} de ${files.length} lotes correctos. Próximo pendiente: ${pending[0] ?? 'ninguno'}`);
}
process.exitCode = failed ? 1 : 0;
