import fs from 'node:fs/promises';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { getDb, schema } from '@gastos/db';

const OG_DIR = path.resolve(process.cwd(), '../../apps/web/public/og');
const FONT_PATH = path.resolve(process.cwd(), 'src/fonts/Inter-Regular.ttf');

async function ensureDir(dir: string) {
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch (e) {
    // ignore
  }
}

export async function buildOgImages() {
  await ensureDir(OG_DIR);
  
  const fontData = await fs.readFile(FONT_PATH);

  // Helper to render to png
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
  const homeElement = {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        backgroundColor: '#FAFAFA',
        borderTop: '20px solid #111827',
        padding: '60px',
        justifyContent: 'space-between',
        fontFamily: 'Inter',
      },
      children: [
        {
          type: 'h1',
          props: {
            style: { fontSize: '72px', fontWeight: 'bold', color: '#111827', margin: 0 },
            children: 'Termómetro Electoral',
          },
        },
        {
          type: 'p',
          props: {
            style: { fontSize: '42px', color: '#6B7280', margin: 0, marginTop: '20px' },
            children: 'Monitoreo cívico de pauta política digital en Argentina',
          },
        },
        {
          type: 'div',
          props: {
            style: { display: 'flex', marginTop: 'auto', gap: '40px' },
            children: [
              {
                type: 'div',
                props: {
                  style: { display: 'flex', flexDirection: 'column' },
                  children: [
                    { type: 'span', props: { style: { fontSize: '24px', color: '#6B7280' }, children: 'Fuente' } },
                    { type: 'span', props: { style: { fontSize: '36px', color: '#111827', fontWeight: 'bold' }, children: 'Google & Meta' } },
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  };

  await renderToPng(homeElement, 'home.png');
  
  // Render entity OGs
  const db = getDb();
  const entities = await db.select().from(schema.entities);
  
  for (const entity of entities) {
    const entityElement = {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          backgroundColor: '#FAFAFA',
          borderTop: '20px solid #059669',
          padding: '60px',
          justifyContent: 'space-between',
          fontFamily: 'Inter',
        },
        children: [
          {
            type: 'h1',
            props: {
              style: { fontSize: '80px', fontWeight: 'bold', color: '#111827', margin: 0 },
              children: entity.name,
            },
          },
          {
            type: 'p',
            props: {
              style: { fontSize: '40px', color: '#6B7280', margin: 0, marginTop: '20px' },
              children: 'Reporte de pauta digital',
            },
          },
        ]
      }
    };
    await renderToPng(entityElement, `entidad-${entity.id}.png`);
  }

  console.log(`Generated OG images: home.png and ${entities.length} entities.`);
}
