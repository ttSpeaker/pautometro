import fs from 'node:fs';
import path from 'node:path';
import type { AccountDetail } from '@gastos/shared';

let cache: AccountDetail[] | null = null;

/** Lee un JSON de data/generated. Por archivo y no con import: el chequeo de tipos corre sin esos datos. */
export function readGenerated(name: string): unknown {
	return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../../data/generated', name), 'utf-8'));
}

/** Fichas de cuentas generadas por build-data. Solo se usa en build. */
export function loadAccounts(): AccountDetail[] {
	cache ??= readGenerated('accounts.json') as AccountDetail[];
	return cache;
}

/** Ids de las cuentas mencionadas en `data` que tienen ficha: evita enlaces a páginas inexistentes. */
export function accountPagesIn(data: unknown): string[] {
	const mentioned = new Set(JSON.stringify(data).match(/(?:meta|google):[A-Za-z0-9]+/g) ?? []);
	return loadAccounts().flatMap(({ id }) => (mentioned.has(id) ? [id] : []));
}
