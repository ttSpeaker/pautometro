import type { WeeklyData } from '@gastos/shared';
import { readGenerated } from './accounts';

/** Períodos con fechas fijas que generó build-data. Solo se usa en build. */
export function loadPeriods(): Array<{ id: string; name: string; data: WeeklyData }> {
	const periods = readGenerated('weekly-periods.json') as Record<string, { name: string; data: WeeklyData }>;
	return Object.entries(periods).map(([id, period]) => ({ id, ...period }));
}
