import fs from 'node:fs/promises';
import path from 'node:path';
import type { ClustersData, EntityData, OverviewData, TopAdvertiser } from '@gastos/shared';
import type { SearchAccount, SearchEntity } from '../components/SearchModal';
import { loadAccounts } from '../lib/accounts';
import catalog from '../../../../data/entities.json';
import overviewJson from '../../../../data/generated/overview.json';
import clustersJson from '../../../../data/generated/clusters.json';

// Índice del buscador global: se arma en build con los mismos JSON del sitio y se descarga al abrirlo
const TYPE_LABELS: Record<EntityData['type'], string> = {
	party: 'Partido político',
	coalition: 'Coalición electoral',
	person: 'Figura política',
	state_org: 'Organismo estatal',
	government: 'Gobierno / Organismo estatal',
	media: 'Medio de comunicación',
	agency: 'Agencia / Tercero',
	organization: 'Fundación / Organización civil',
};
const SPECIAL_JURISDICTIONS: Record<string, string> = {
	'gobierno-nacional': 'Nacional',
	'gobierno-caba': 'CABA',
	'gobierno-pba': 'PBA',
};
const getJurisdiction = ({ id, name, type }: EntityData): string | null => {
	if (type !== 'state_org' && type !== 'government') return null;
	return SPECIAL_JURISDICTIONS[id] ?? name.replace(/^Gobierno (de la Provincia )?(del? )?/i, '');
};

const catalogEntities = catalog.entities as unknown as EntityData[];
const overview = overviewJson as unknown as OverviewData;
const clusters = clustersJson as unknown as ClustersData & {
	commercial_intermediaries?: Array<{ advertiser_id: string; name: string }>;
};

// Solo se enlazan entidades con ficha generada (mismo origen que /entidad/[slug])
const entityFiles = new Set(
	await fs.readdir(path.resolve(process.cwd(), '../../data/generated/entities'))
);
const searchEntities: SearchEntity[] = catalogEntities
	.filter((entity) => entityFiles.has(`${entity.id}.json`))
	.map((entity) => ({
		id: entity.id,
		name: entity.name,
		typeLabel: TYPE_LABELS[entity.type],
		jurisdiction: getJurisdiction(entity),
		aliases: (entity.aliases ?? []).filter((alias) => alias !== entity.name),
	}));

const officialIds = new Set(
	catalogEntities.flatMap(({ official_accounts: accounts }) =>
		Array.isArray(accounts) ? accounts : [...(accounts?.google ?? []), ...(accounts?.meta ?? [])]
	)
);
const accountsByKey = new Map<string, SearchAccount>();
for (const account of loadAccounts()) {
	if (officialIds.has(account.platform_id)) continue;
	accountsByKey.set(account.id, {
		platform: account.platform,
		platformId: account.platform_id,
		name: account.name,
		entity: account.entity?.name ?? null,
		page: true,
	});
}
// Cuentas que el sitio nombra y no llegan al gasto mínimo de una ficha: se enlazan a la biblioteca oficial
const addAccount = (key: string, name: string) => {
	const [platform, platformId] = key.split(':');
	if ((platform !== 'google' && platform !== 'meta') || !platformId || !name) return;
	if (officialIds.has(platformId) || accountsByKey.has(key)) return;
	accountsByKey.set(key, { platform, platformId, name, entity: null, page: false });
};
const addAdvertisers = (list: TopAdvertiser[] = []) => list.forEach(({ id, name }) => addAccount(id, name));

addAdvertisers(clusters.unverified_top_20);
addAdvertisers(overview.top_advertisers.unverified);
Object.values(clusters.by_window ?? {}).forEach((data) => addAdvertisers(data?.unverified_top_20));
Object.values(overview.by_window ?? {}).forEach((data) => addAdvertisers(data?.top_advertisers.unverified));
clusters.commercial_intermediaries?.forEach(({ advertiser_id, name }) => addAccount(advertiser_id, name));
[...clusters.layer_a, ...clusters.layer_c]
	.flatMap((cluster) => cluster.members)
	.filter((member) => !member.is_official)
	.forEach(({ advertiser_id, name }) => addAccount(advertiser_id, name));

export const GET = () =>
	new Response(JSON.stringify({ entities: searchEntities, accounts: [...accountsByKey.values()] }), {
		headers: { 'Content-Type': 'application/json; charset=utf-8' },
	});
