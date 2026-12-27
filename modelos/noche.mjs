// Procesa en la Mac los lotes que faltan y sube los resultados solo. Uso: node modelos/noche.mjs
// Primero la 26B lee todo; después la 31B relee únicamente las dudas. Si se corta, el mismo comando sigue donde quedó.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..');
const { values: opt } = parseArgs({
  options: {
    lotes: { type: 'string', default: '51-117' },
    url: { type: 'string', default: 'http://localhost:1234/v1' },
    rapido: { type: 'string', default: 'google/gemma-4-26b-a4b-qat' },
    preciso: { type: 'string', default: 'google/gemma-4-31b-qat' },
    'sin-subir': { type: 'boolean', default: false },
  },
});
const CONTROL = 'tarea5-deepseek';
const PUSH_EVERY = 10;

const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
const lmsPath = path.join(os.homedir(), '.lmstudio/bin/lms');
const lms = (...args) => spawnSync(fs.existsSync(lmsPath) ? lmsPath : 'lms', args, { stdio: 'inherit' }).status === 0;

/** Sube solo la carpeta de resultados indicada; cualquier otro cambio de la compu queda como estaba. */
function upload(name) {
  if (opt['sin-subir']) return;
  const dir = `modelos/resultados/${name}`;
  git('add', '--', dir);
  if (git('diff', '--cached', '--quiet', '--', dir).status !== 0) {
    // [skip ci]: estos avances no necesitan volver a publicar la web
    const commit = git('commit', '-m', `[skip ci] resultados ${name}`, '--', dir);
    if (commit.status !== 0) return console.log(`No se pudo guardar en git: ${commit.stderr.trim()}`);
  }
  const pull = git('pull', '--rebase', '--autostash', 'origin', 'main');
  if (pull.status !== 0) {
    git('rebase', '--abort');
    return console.log(`No se pudo actualizar; se reintenta después: ${pull.stderr.trim()}`);
  }
  const push = git('push', 'origin', 'HEAD:main');
  console.log(push.status === 0 ? `Subido: ${name}` : `No se pudo subir; se reintenta después: ${push.stderr.trim()}`);
}

/** Un modelo que ya está cargado no se toca: así vale la configuración elegida a mano en LM Studio. */
async function isLoaded(model) {
  try {
    const { models } = await (await fetch(new URL('/api/v1/models', opt.url))).json();
    return models.some((m) => m.key === model && m.loaded_instances.length > 0);
  } catch {
    return false;
  }
}

async function pass(name, model, extra = []) {
  const [from, to = from] = opt.lotes.split('-').map(Number);
  const files = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const isDone = (n) => fs.existsSync(path.join(DIR, 'resultados', name, `enfoque-${String(n).padStart(2, '0')}.jsonl`));
  const missing = files.filter((n) => !isDone(n));
  console.log(`\n${name}: faltan ${missing.length} lotes de ${files.length}`);
  const loaded = await isLoaded(model);
  if (loaded) console.log(`${model} ya estaba cargado: se usa como está`);
  if (missing.length > 0 && !loaded) {
    lms('unload', '--all');
    if (!lms('load', model, '--context-length', '16000', '-y')) console.log('No se pudo cargar con lms; se usa lo que tenga abierto LM Studio');
  }
  let failed = 0;
  let looping = 0;
  for (const [i, n] of missing.entries()) {
    spawnSync(process.execPath, [path.join(DIR, 'clasificar.mjs'), '--url', opt.url, '--modelo', model, '--nombre', name, '--lotes', String(n), ...(loaded ? [] : ['--sin-pensar']), ...extra], { stdio: 'inherit' });
    failed = isDone(n) ? 0 : failed + 1;
    if (failed === 3) throw new Error('Tres lotes seguidos con error. Revisar que el servidor de LM Studio esté prendido.');
    const summary = JSON.parse(fs.readFileSync(path.join(DIR, 'resultados', name, 'resumen.json'), 'utf8'));
    looping = isDone(n) && (summary.bucles > 5 || summary.sin_respuesta > 5) ? looping + 1 : 0;
    if (looping === 3) {
      upload(name);
      throw new Error('Tres lotes seguidos con bucles o avisos sin responder. Cargar el modelo a mano, con el "thinking" apagado, y repetir.');
    }
    if ((i + 1) % PUSH_EVERY === 0) upload(name);
  }
  upload(name);
}

if (git('branch', '--show-current').stdout.trim() !== 'main' && !opt['sin-subir']) throw new Error('Hay que estar en la rama main');
// Evita que la Mac entre en reposo mientras dura este proceso
if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });

await pass('tarea5-local-26b', opt.rapido);
await pass('tarea5-local-31b', opt.preciso, ['--dudas', `tarea5-local-26b,${CONTROL}`]);
console.log('\nTerminado');
