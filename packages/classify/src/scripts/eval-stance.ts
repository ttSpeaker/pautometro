import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.resolve(PACKAGE_DIR, '../../.env') });

import { AdClassifier, loadCatalogEntities } from '../llm/index.js';
import { scoreStances, type GoldAd, type StancePrediction } from '../llm/stance-score.js';

const CONCURRENCY = 8;

/** Uso: pnpm classify:eval [--gold archivo.json] modelo [modelo...] */
async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const goldFlag = args.indexOf('--gold');
  const goldFile = goldFlag >= 0 ? args.splice(goldFlag, 2)[1]! : path.join(PACKAGE_DIR, 'eval/stance-gold.json');
  const gold = JSON.parse(fs.readFileSync(goldFile, 'utf-8')) as GoldAd[];
  const entitiesCatalog = loadCatalogEntities(path.resolve(PACKAGE_DIR, '../../data/entities.json'));
  const models = args.length > 0 ? args : [process.env['LLM_MODEL_FAST'] || 'google/gemini-2.5-flash-lite'];

  for (const model of models) {
    const classifier = new AdClassifier({ fastModel: model, strongModel: model, entitiesCatalog });
    const predictions = new Map<string, StancePrediction[]>();
    let cost = 0;
    let failures = 0;
    const queue = [...gold];
    const worker = async (): Promise<void> => {
      for (let ad = queue.shift(); ad; ad = queue.shift()) {
        try {
          const res = await classifier.classifySingle({
            id: ad.ad_id,
            advertiserName: ad.advertiser,
            title: ad.title,
            body: ad.body,
          });
          predictions.set(ad.ad_id, res.classification.targets);
          cost += res.costUsd;
        } catch (err: unknown) {
          failures += 1;
          if (failures <= 2) console.warn(`[${model}] ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    // Los avisos que fallaron no se puntúan: contarlos como neutrales mejoraría la precisión
    const scored = gold.filter((g) => predictions.has(g.ad_id));
    const score = scoreStances(scored, predictions);
    console.log(
      `\n${model}: precisión ${(score.precision * 100).toFixed(0)}% · detección ${(score.recall * 100).toFixed(0)}% · ` +
        `${score.correct} correctas, ${score.wrong.length} de más, ${score.missed.length} omitidas · ` +
        `${failures} fallos · USD ${cost.toFixed(4)}`
    );
    const nameOf = new Map(gold.map((g) => [g.ad_id, g.advertiser]));
    for (const w of score.wrong) console.log(`  de más: ${nameOf.get(w.ad_id)} -> ${w.stance} ${w.entity_id}`);
    for (const m of score.missed) console.log(`  omitida: ${nameOf.get(m.ad_id)} -> ${m.stance} ${m.entities[0]}`);
  }
}

main().catch((err: unknown) => {
  console.error('Error en la evaluación:', err);
  process.exit(1);
});
