import { sql } from 'drizzle-orm';
import { getDb } from '../client.js';

async function main() {
  const db = getDb();
  const tables = [
    'entities',
    'advertisers',
    'raw_ads',
    'creative_classifications',
    'clusters',
    'cluster_members',
    'fx_rates',
    'daily_snapshots',
  ];

  console.log('Conteo actual de tablas en Neon:');
  for (const t of tables) {
    const res = await db.execute(sql.raw(`SELECT count(*)::int AS count FROM ${t}`));
    const rows = Array.isArray(res) ? res : [];
    const count = (rows[0] as { count: number } | undefined)?.count ?? 0;
    console.log(`- ${t}: ${count} filas`);
  }
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Error al contar filas:', err);
  process.exit(1);
});
