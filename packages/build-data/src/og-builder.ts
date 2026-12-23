import fs from 'node:fs/promises';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import type { OverviewData, EntityDetailData } from '@gastos/shared';

const OG_DIR = path.resolve(process.cwd(), '../../apps/web/public/og');
const GENERATED_DIR = path.resolve(process.cwd(), '../../data/generated');
const FONT_PATH = path.resolve(process.cwd(), 'src/fonts/Inter-Regular.ttf');

async function ensureDir(dir: string) {
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch {
    // ignore
  }
}

const TYPE_TRANSLATIONS: Record<string, string> = {
  party: 'Partido político',
  coalition: 'Coalición electoral',
  person: 'Figura política',
  state_org: 'Organismo estatal',
  government: 'Gobierno / Organismo estatal',
  media: 'Medio de comunicación',
  agency: 'Agencia / Tercero',
};

function formatMoney(val: number): string {
  return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
}

function formatShortNumber(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(0)}k`;
  return `${Math.round(val)}`;
}

export async function buildOgImages() {
  await ensureDir(OG_DIR);

  const fontData = await fs.readFile(FONT_PATH);

  async function renderToPng(element: any, filename: string) {
    const svg = await satori(element, {
      width: 1200,
      height: 630,
      fonts: [
        {
          name: 'Inter',
          data: fontData,
          weight: 400,
          style: 'normal',
        },
      ],
    });

    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 1200 },
    });
    const pngData = resvg.render().asPng();
    await fs.writeFile(path.join(OG_DIR, filename), pngData);
  }

  // 1. Home OG
  let overview: OverviewData | null = null;
  try {
    const overviewContent = await fs.readFile(path.join(GENERATED_DIR, 'overview.json'), 'utf-8');
    overview = JSON.parse(overviewContent) as OverviewData;
  } catch {
    // fallback
  }

  const allStats = overview?.windows.all ?? {
    spend_usd_min: 10163019,
    spend_usd_max: 12421467,
    spend_usd_midpoint: 11292243,
    unverified_spend_usd_midpoint: 7151760,
    total_ads: 64603,
  };

  const unverifiedPct =
    allStats.spend_usd_midpoint > 0
      ? Math.round((allStats.unverified_spend_usd_midpoint / allStats.spend_usd_midpoint) * 100)
      : 0;

  const homeElement = {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        backgroundColor: '#FAFAFA',
        borderTop: '16px solid #111827',
        padding: '44px 56px',
        justifyContent: 'space-between',
        fontFamily: 'Inter',
      },
      children: [
        // Top Header
        {
          type: 'div',
          props: {
            style: { display: 'flex', flexDirection: 'column' },
            children: [
              {
                type: 'div',
                props: {
                  style: { display: 'flex', alignItems: 'center', marginBottom: '8px' },
                  children: [
                    {
                      type: 'span',
                      props: {
                        style: {
                          fontSize: '13px',
                          letterSpacing: '1px',
                          fontWeight: 'bold',
                          color: '#4B5563',
                          backgroundColor: '#E5E7EB',
                          padding: '4px 10px',
                          borderRadius: '4px',
                        },
                        children: 'PAUTÓMETRO ARGENTINA · AUDITORÍA CÍVICA ABIERTA',
                      },
                    },
                  ],
                },
              },
              {
                type: 'h1',
                props: {
                  style: { fontSize: '46px', fontWeight: 'bold', color: '#111827', margin: 0, marginTop: '6px' },
                  children: 'Termómetro de la Pauta Política',
                },
              },
              {
                type: 'p',
                props: {
                  style: { fontSize: '19px', color: '#4B5563', margin: 0, marginTop: '6px' },
                  children: 'Inversión publicitaria en Meta y Google Ads deflactada a USD MEP histórico',
                },
              },
            ],
          },
        },
        // Center 3 KPI boxes
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              flexDirection: 'row',
              gap: '20px',
              width: '100%',
              marginTop: '16px',
              marginBottom: '16px',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    flex: 1,
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E5E7EB',
                    borderRadius: '10px',
                    padding: '22px',
                  },
                  children: [
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '12px', fontWeight: 'bold', color: '#6B7280', textTransform: 'uppercase', marginBottom: '6px' },
                        children: 'Gasto Total Estimado USD MEP',
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '36px', fontWeight: 'bold', color: '#111827', margin: 0 },
                        children: formatMoney(allStats.spend_usd_midpoint),
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '13px', color: '#9CA3AF', marginTop: '6px' },
                        children: `Rango: ${formatMoney(allStats.spend_usd_min)} – ${formatMoney(allStats.spend_usd_max)}`,
                      },
                    },
                  ],
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    flex: 1,
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E5E7EB',
                    borderRadius: '10px',
                    padding: '22px',
                  },
                  children: [
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '12px', fontWeight: 'bold', color: '#6B7280', textTransform: 'uppercase', marginBottom: '6px' },
                        children: 'Creatividades Auditadas',
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '36px', fontWeight: 'bold', color: '#111827', margin: 0 },
                        children: new Intl.NumberFormat('es-AR').format(allStats.total_ads),
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '13px', color: '#9CA3AF', marginTop: '6px' },
                        children: 'Registradas en Google & Meta',
                      },
                    },
                  ],
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    flex: 1,
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E5E7EB',
                    borderRadius: '10px',
                    padding: '22px',
                  },
                  children: [
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '12px', fontWeight: 'bold', color: '#D97706', textTransform: 'uppercase', marginBottom: '6px' },
                        children: '% Pauta sin Verificar',
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '36px', fontWeight: 'bold', color: '#D97706', margin: 0 },
                        children: `${unverifiedPct}%`,
                      },
                    },
                    {
                      type: 'span',
                      props: {
                        style: { fontSize: '13px', color: '#9CA3AF', marginTop: '6px' },
                        children: `USD ${formatShortNumber(allStats.unverified_spend_usd_midpoint)} en cuentas no oficiales`,
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
        // Footer
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '16px',
              borderTop: '1px solid #E5E7EB',
            },
            children: [
              {
                type: 'span',
                props: { style: { fontSize: '17px', fontWeight: 'bold', color: '#111827' }, children: 'pautometro.pages.dev' },
              },
              {
                type: 'span',
                props: { style: { fontSize: '15px', color: '#6B7280' }, children: 'Datos oficiales verificables · Código abierto' },
              },
            ],
          },
        },
      ],
    },
  };

  await renderToPng(homeElement, 'home.png');

  // 2. Entity Detail OGs
  const entityFiles = await fs.readdir(path.join(GENERATED_DIR, 'entities'));

  for (const file of entityFiles) {
    if (!file.endsWith('.json')) continue;
    const slug = file.replace('.json', '');
    const content = await fs.readFile(path.join(GENERATED_DIR, 'entities', file), 'utf-8');
    const entity = JSON.parse(content) as EntityDetailData;

    const typeLabel = TYPE_TRANSLATIONS[entity.type] ?? entity.type;
    const kpis = entity.kpis ?? {
      own_official_spend: { usd_midpoint: 0, usd_min: 0, usd_max: 0 },
      third_party_for: { usd_midpoint: 0, usd_min: 0, usd_max: 0 },
      third_party_against: { usd_midpoint: 0, usd_min: 0, usd_max: 0 },
    };

    const own = kpis.own_official_spend.usd_midpoint;
    const tFor = kpis.third_party_for.usd_midpoint;
    const tAgainst = kpis.third_party_against.usd_midpoint;
    const totalActivity = own + tFor + tAgainst;

    // Proportions for horizontal bar
    const ownPct = totalActivity > 0 ? Math.round((own / totalActivity) * 100) : 0;
    const forPct = totalActivity > 0 ? Math.round((tFor / totalActivity) * 100) : 0;
    const againstPct = totalActivity > 0 ? Math.max(0, 100 - ownPct - forPct) : 0;

    const entityElement = {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          backgroundColor: '#FAFAFA',
          borderTop: '16px solid #059669',
          padding: '44px 56px',
          justifyContent: 'space-between',
          fontFamily: 'Inter',
        },
        children: [
          // Header
          {
            type: 'div',
            props: {
              style: { display: 'flex', flexDirection: 'column' },
              children: [
                {
                  type: 'div',
                  props: {
                    style: { display: 'flex', alignItems: 'center', marginBottom: '8px' },
                    children: [
                      {
                        type: 'span',
                        props: {
                          style: {
                            fontSize: '13px',
                            fontWeight: 'bold',
                            color: '#059669',
                            backgroundColor: '#D1FAE5',
                            padding: '4px 10px',
                            borderRadius: '4px',
                            textTransform: 'uppercase',
                          },
                          children: typeLabel,
                        },
                      },
                    ],
                  },
                },
                {
                  type: 'h1',
                  props: {
                    style: {
                      fontSize: entity.name.length > 25 ? '44px' : '52px',
                      fontWeight: 'bold',
                      color: '#111827',
                      margin: 0,
                      marginTop: '6px',
                    },
                    children: entity.name,
                  },
                },
                {
                  type: 'p',
                  props: {
                    style: { fontSize: '18px', color: '#4B5563', margin: 0, marginTop: '6px' },
                    children: 'Reporte oficial de inversión publicitaria y pauta de terceros',
                  },
                },
              ],
            },
          },
          // 3 Metric Boxes
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                flexDirection: 'row',
                gap: '20px',
                width: '100%',
                marginTop: '12px',
                marginBottom: '10px',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      flex: 1,
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E7EB',
                      borderRadius: '10px',
                      padding: '20px',
                    },
                    children: [
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', fontWeight: 'bold', color: '#6B7280', textTransform: 'uppercase', marginBottom: '6px' },
                          children: 'Gasto propio',
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '32px', fontWeight: 'bold', color: '#111827', margin: 0 },
                          children: formatMoney(own),
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', color: '#9CA3AF', marginTop: '6px' },
                          children: `Rango: ${formatMoney(kpis.own_official_spend.usd_min)} – ${formatMoney(kpis.own_official_spend.usd_max)}`,
                        },
                      },
                    ],
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      flex: 1,
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E7EB',
                      borderRadius: '10px',
                      padding: '20px',
                    },
                    children: [
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', fontWeight: 'bold', color: '#059669', textTransform: 'uppercase', marginBottom: '6px' },
                          children: 'Terceros a favor',
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '32px', fontWeight: 'bold', color: '#059669', margin: 0 },
                          children: formatMoney(tFor),
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', color: '#9CA3AF', marginTop: '6px' },
                          children: `Rango: ${formatMoney(kpis.third_party_for.usd_min)} – ${formatMoney(kpis.third_party_for.usd_max)}`,
                        },
                      },
                    ],
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      flex: 1,
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E7EB',
                      borderRadius: '10px',
                      padding: '20px',
                    },
                    children: [
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', fontWeight: 'bold', color: '#DC2626', textTransform: 'uppercase', marginBottom: '6px' },
                          children: 'Terceros en contra',
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '32px', fontWeight: 'bold', color: '#DC2626', margin: 0 },
                          children: formatMoney(tAgainst),
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { fontSize: '12px', color: '#9CA3AF', marginTop: '6px' },
                          children: `Rango: ${formatMoney(kpis.third_party_against.usd_min)} – ${formatMoney(kpis.third_party_against.usd_max)}`,
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          // Proportional Bar
          {
            type: 'div',
            props: {
              style: { display: 'flex', flexDirection: 'column', width: '100%', marginBottom: '12px' },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'row',
                      width: '100%',
                      height: '14px',
                      borderRadius: '7px',
                      backgroundColor: '#E5E7EB',
                      overflow: 'hidden',
                    },
                    children:
                      totalActivity > 0
                        ? [
                            ...(ownPct > 0
                              ? [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { display: 'flex', width: `${ownPct}%`, height: '100%', backgroundColor: '#111827' },
                                    },
                                  },
                                ]
                              : []),
                            ...(forPct > 0
                              ? [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { display: 'flex', width: `${forPct}%`, height: '100%', backgroundColor: '#059669' },
                                    },
                                  },
                                ]
                              : []),
                            ...(againstPct > 0
                              ? [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { display: 'flex', width: `${againstPct}%`, height: '100%', backgroundColor: '#DC2626' },
                                    },
                                  },
                                ]
                              : []),
                          ]
                        : [
                            {
                              type: 'div',
                              props: {
                                style: { display: 'flex', width: '100%', height: '100%', backgroundColor: '#E5E7EB' },
                              },
                            },
                          ],
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      color: '#6B7280',
                      marginTop: '6px',
                    },
                    children: [
                      { type: 'span', props: { children: `Gasto propio: ${ownPct}%` } },
                      { type: 'span', props: { children: `Terceros a favor: ${forPct}%` } },
                      { type: 'span', props: { children: `Terceros en contra: ${againstPct}%` } },
                    ],
                  },
                },
              ],
            },
          },
          // Footer
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '16px',
                borderTop: '1px solid #E5E7EB',
              },
              children: [
                {
                  type: 'span',
                  props: { style: { fontSize: '17px', fontWeight: 'bold', color: '#111827' }, children: 'pautometro.pages.dev' },
                },
                {
                  type: 'span',
                  props: { style: { fontSize: '15px', color: '#6B7280' }, children: 'Auditoría abierta con Inteligencia Artificial' },
                },
              ],
            },
          },
        ],
      },
    };

    await renderToPng(entityElement, `entidad-${slug}.png`);
  }

  console.log(`Generated OG images: home.png and ${entityFiles.length} entities.`);
}
