import { sql } from 'drizzle-orm';
import { getDb } from '../client.js';

async function main() {
  console.log('Verificando conexión con Neon PostgreSQL...');
  try {
    const db = getDb();
    const result = await db.execute(
      sql`SELECT NOW() AS server_time, current_database() AS db_name, version() AS version;`
    );

    const rows = result.rows ?? result;
    const first = Array.isArray(rows) ? (rows[0] as Record<string, unknown>) : null;

    console.log('✅ Conexión establecida exitosamente con Neon.');
    if (first) {
      console.log(`- Base de datos: ${first['db_name']}`);
      console.log(`- Servidor PostgreSQL: ${first['server_time']}`);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('❌ Error al conectar con Neon:', message);
    process.exit(1);
  }
}

main();
