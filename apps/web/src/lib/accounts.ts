import fs from 'node:fs';
import path from 'node:path';
import type { AccountDetail } from '@gastos/shared';

let cache: AccountDetail[] | null = null;

/** Fichas de cuentas generadas por build-data. Solo se usa en build. */
export function loadAccounts(): AccountDetail[] {
	cache ??= JSON.parse(
		fs.readFileSync(path.resolve(process.cwd(), '../../data/generated/accounts.json'), 'utf-8')
	) as AccountDetail[];
	return cache;
}

/** Ids de las cuentas mencionadas en `data` que tienen ficha: evita enlaces a páginas inexistentes. */
export function accountPagesIn(data: unknown): string[] {
	const mentioned = new Set(JSON.stringify(data).match(/(?:meta|google):[A-Za-z0-9]+/g) ?? []);
	return loadAccounts().flatMap(({ id }) => (mentioned.has(id) ? [id] : []));
}
