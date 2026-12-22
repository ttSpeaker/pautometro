import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of envCandidates) {
  if (fs.existsSync(cand)) {
    dotenv.config({ path: cand, override: true });
    break;
  }
}

import { AdClassifier } from '../llm/client.js';
import type { AdToClassify, ClassifiedAdResult } from '../types.js';

function formatCsvCell(val: unknown): string {
  const str = String(val ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

export async function runPilotClassification(): Promise<{
  results: ClassifiedAdResult[];
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalLatencyMs: number;
  csvPath: string;
}> {
  const batchLimit = parseInt(process.env['CLASSIFY_BATCH_LIMIT'] || '25', 10);

  const fixtureCandidates = [
    path.resolve(process.cwd(), 'fixtures/pilot-ads-ar.json'),
    path.resolve(process.cwd(), 'packages/classify/fixtures/pilot-ads-ar.json'),
    path.resolve(process.cwd(), '../classify/fixtures/pilot-ads-ar.json'),
  ];
  const fixturePath = fixtureCandidates.find((p) => fs.existsSync(p));
  if (!fixturePath) {
    throw new Error('No se encontró el archivo fixture pilot-ads-ar.json');
  }

  const raw = fs.readFileSync(fixturePath, 'utf-8');
  const allAds = JSON.parse(raw) as AdToClassify[];
  const adsToProcess = allAds.slice(0, batchLimit);

  console.log(`Iniciando piloto de clasificación IA con OpenRouter sobre ${adsToProcess.length} anuncios...`);
  console.log(`Modelo Rápido (L1): ${process.env['LLM_MODEL_FAST'] || 'google/gemini-2.5-flash'}`);
  console.log(`Modelo Fuerte (L2): ${process.env['LLM_MODEL_STRONG'] || 'anthropic/claude-3.5-sonnet'}`);
  console.log(`Freno de seguridad: CLASSIFY_BATCH_LIMIT=${batchLimit}\n`);

  const classifier = new AdClassifier();
  const results: ClassifiedAdResult[] = [];

  let totalInTokens = 0;
  let totalOutTokens = 0;
  let totalCost = 0;
  let totalLatency = 0;

  for (let i = 0; i < adsToProcess.length; i++) {
    const ad = adsToProcess[i]!;
    process.stdout.write(`[${i + 1}/${adsToProcess.length}] Clasificando "${ad.id}" (${ad.advertiserName})... `);
    const res = await classifier.classifySingle(ad);
    results.push(res);

    totalInTokens += res.inputTokens;
    totalOutTokens += res.outputTokens;
    totalCost += res.costUsd;
    totalLatency += res.latencyMs;

    console.log(`OK -> ${res.classification.category} (${res.executionTier}, ${res.latencyMs}ms)`);
  }

  // Generate /tmp/calibration-sample.csv
  const csvHeaders = [
    'ad_id',
    'advertiser_name',
    'category',
    'targets',
    'unlisted_targets',
    'predominant_stance',
    'overall_confidence',
    'model_used',
    'execution_tier',
    'evidence_quote',
    'topics',
    'tokens_in',
    'tokens_out',
    'cost_usd',
    'full_text',
  ];

  const csvRows = [csvHeaders.join(',')];

  for (const r of results) {
    const targetStr = r.classification.targets
      .map((t) => `${t.entity_id}:${t.stance}(${t.confidence})`)
      .join('; ');

    const unlistedStr = r.classification.unlisted_targets
      .map((u) => `${u.name}:${u.stance}(${u.confidence})`)
      .join('; ');

    const stance =
      r.classification.targets[0]?.stance ??
      r.classification.unlisted_targets[0]?.stance ??
      'neutral';

    const fullText = `${r.ad.title ?? ''} - ${r.ad.body ?? ''}`.trim();

    csvRows.push(
      [
        formatCsvCell(r.ad.id),
        formatCsvCell(r.ad.advertiserName),
        formatCsvCell(r.classification.category),
        formatCsvCell(targetStr),
        formatCsvCell(unlistedStr),
        formatCsvCell(stance),
        formatCsvCell(r.classification.overall_confidence.toFixed(2)),
        formatCsvCell(r.modelUsed),
        formatCsvCell(r.executionTier),
        formatCsvCell(r.classification.evidence_quote),
        formatCsvCell(r.classification.topics.join(', ')),
        formatCsvCell(r.inputTokens),
        formatCsvCell(r.outputTokens),
        formatCsvCell(r.costUsd.toFixed(6)),
        formatCsvCell(fullText),
      ].join(',')
    );
  }

  const csvPath = '/tmp/calibration-sample.csv';
  fs.writeFileSync(csvPath, csvRows.join('\n'), 'utf-8');

  return {
    results,
    totalInputTokens: totalInTokens,
    totalOutputTokens: totalOutTokens,
    totalCostUsd: totalCost,
    totalLatencyMs: totalLatency,
    csvPath,
  };
}

async function main() {
  const start = Date.now();
  const pilot = await runPilotClassification();
  const elapsed = Date.now() - start;

  console.log('\n' + '='.repeat(120));
  console.log('📋 TABLA DE CALIBRACIÓN - PILOTO CLASIFICACIÓN IA (25 CASOS REALES DE ARGENTINA)');
  console.log('='.repeat(120));

  const table = pilot.results.map((r) => {
    const textSnippet = `${r.ad.title ?? ''} ${r.ad.body ?? ''}`.trim();
    const shortText = textSnippet.length > 36 ? `${textSnippet.slice(0, 33)}...` : textSnippet;

    const targetStr = r.classification.targets
      .map((t) => `${t.entity_id} (${t.stance})`)
      .join(', ');

    const unlistedStr = r.classification.unlisted_targets
      .map((u) => `${u.name} (${u.stance})`)
      .join(', ');

    const stance =
      r.classification.targets[0]?.stance ??
      r.classification.unlisted_targets[0]?.stance ??
      'neutral';

    const shortEvidence =
      r.classification.evidence_quote.length > 40
        ? `${r.classification.evidence_quote.slice(0, 37)}...`
        : r.classification.evidence_quote;

    const shortModel = r.modelUsed.includes('/') ? r.modelUsed.split('/')[1] : r.modelUsed;

    return {
      ID: r.ad.id,
      Texto: shortText,
      Categoría: r.classification.category,
      Targets: targetStr || '-',
      Unlisted: unlistedStr || '-',
      Postura: stance,
      Conf: r.classification.overall_confidence.toFixed(2),
      Modelo: shortModel ?? r.modelUsed,
      Cita: shortEvidence,
    };
  });

  console.table(table);

  console.log('='.repeat(120));
  console.log(`📊 RESUMEN DE CONSUMO OPENROUTER:`);
  console.log(`- Anuncios analizados: ${pilot.results.length}`);
  console.log(`- Tokens de Entrada (Prompt): ${pilot.totalInputTokens.toLocaleString()}`);
  console.log(`- Tokens de Salida (Completion): ${pilot.totalOutputTokens.toLocaleString()}`);
  console.log(`- Total Tokens: ${(pilot.totalInputTokens + pilot.totalOutputTokens).toLocaleString()}`);
  console.log(`- Costo Estimado: $${pilot.totalCostUsd.toFixed(5)} USD`);
  console.log(`- Latencia Total Acumulada: ${pilot.totalLatencyMs} ms (Tiempo transcurrido: ${elapsed} ms)`);
  console.log(`- Archivo de calibración generado en: ${pilot.csvPath}`);
  console.log('='.repeat(120));

  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en ejecución de piloto:', err);
    process.exit(1);
  });
}
