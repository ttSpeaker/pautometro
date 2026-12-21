import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema/index.js';

// Cargar .env desde cwd o desde la raíz del monorepo
const candidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of candidates) {
  if (fs.existsSync(cand)) {
    dotenv.config({ path: cand });
    break;
  }
}

export type Database = PostgresJsDatabase<typeof schema>;

export function createDbClient(databaseUrl?: string | undefined): Database {
  const url = databaseUrl ?? process.env['DATABASE_URL'];
  if (!url) {
    throw new Error('DATABASE_URL is not set. Please provide a connection string or configure .env.');
  }
  const client = postgres(url, {
    ssl: 'require',
    max: 10,
  });
  return drizzle(client, { schema });
}

let _db: Database | undefined;

export function getDb(): Database {
  if (!_db) {
    _db = createDbClient();
  }
  return _db;
}

export { schema };
