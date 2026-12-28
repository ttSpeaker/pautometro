import type { APIRoute } from 'astro';
import { loadPeriods } from '../../lib/periods';

/** Un archivo por período: la página lo pide solo si alguien lo elige. */
export const getStaticPaths = () => loadPeriods().map(({ id, data }) => ({ params: { periodo: id }, props: { data } }));

export const GET: APIRoute = ({ props }) =>
	new Response(JSON.stringify(props.data), { headers: { 'Content-Type': 'application/json' } });
