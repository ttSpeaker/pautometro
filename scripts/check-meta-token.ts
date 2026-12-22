import fs from 'node:fs';
import path from 'node:path';
// Load .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of envCandidates) {
  if (fs.existsSync(cand)) {
    try {
      if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile(cand);
      }
    } catch {
      // ignore
    }
    break;
  }
}

export interface MetaTokenDebugResponse {
  data?: {
    app_id?: string;
    type?: string;
    application?: string;
    data_access_expires_at?: number;
    expires_at?: number; // Unix timestamp en segundos (0 significa que no expira)
    is_valid?: boolean;
    issued_at?: number;
    scopes?: string[];
    user_id?: string;
    error?: {
      code?: number;
      message?: string;
      subcode?: number;
    };
  };
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
  };
}

export interface TokenHealthResult {
  isValid: boolean;
  daysRemaining: number;
  needsRenewal: boolean;
  expiresAtIso: string | null;
  applicationName: string | null;
  scopes: string[];
  errorMessage?: string;
}

/**
 * Evalúa los datos recibidos de /debug_token contra el timestamp actual.
 * Función pura testeable sin dependencias de red.
 */
export function evaluateTokenData(
  debugResponse: MetaTokenDebugResponse,
  nowMs: number = Date.now()
): TokenHealthResult {
  const data = debugResponse.data;

  if (debugResponse.error || !data || data.is_valid !== true) {
    const errorMsg =
      debugResponse.error?.message ||
      data?.error?.message ||
      'Token inválido o expirado';
    return {
      isValid: false,
      daysRemaining: 0,
      needsRenewal: true,
      expiresAtIso: null,
      applicationName: data?.application ?? null,
      scopes: data?.scopes ?? [],
      errorMessage: errorMsg,
    };
  }

  const expiresAtSec = data.expires_at ?? 0;

  // expires_at = 0 indica token que no expira
  if (expiresAtSec === 0) {
    return {
      isValid: true,
      daysRemaining: 9999,
      needsRenewal: false,
      expiresAtIso: 'Sin vencimiento (Permanente)',
      applicationName: data.application ?? null,
      scopes: data.scopes ?? [],
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const diffSec = expiresAtSec - nowSec;
  const daysRemaining = Math.max(0, Math.floor(diffSec / (24 * 3600)));
  const isValid = diffSec > 0;
  const needsRenewal = !isValid || daysRemaining <= 10;
  const expiresAtIso = new Date(expiresAtSec * 1000).toISOString();

  return {
    isValid,
    daysRemaining,
    needsRenewal,
    expiresAtIso,
    applicationName: data.application ?? null,
    scopes: data.scopes ?? [],
  };
}

export async function fetchMetaTokenDebugInfo(
  accessToken: string,
  appId: string,
  appSecret: string,
  fetchFn: typeof fetch = fetch
): Promise<MetaTokenDebugResponse> {
  const url = `https://graph.facebook.com/v23.0/debug_token?input_token=${encodeURIComponent(
    accessToken
  )}&access_token=${encodeURIComponent(appId)}|${encodeURIComponent(appSecret)}`;

  const res = await fetchFn(url, {
    headers: { Accept: 'application/json' },
  });

  return (await res.json()) as MetaTokenDebugResponse;
}

export function writeGithubOutput(
  result: TokenHealthResult,
  outputFile?: string
): void {
  const targetFile = outputFile ?? process.env['GITHUB_OUTPUT'];
  if (!targetFile) return;

  const lines = [
    `is_valid=${result.isValid}`,
    `days_remaining=${result.daysRemaining}`,
    `needs_renewal=${result.needsRenewal}`,
  ];
  fs.appendFileSync(targetFile, lines.join('\n') + '\n', 'utf8');
}

export async function runCheckMetaToken(): Promise<TokenHealthResult> {
  const accessToken = process.env['META_ACCESS_TOKEN'];
  const appId = process.env['META_APP_ID'];
  const appSecret = process.env['META_APP_SECRET'];

  if (!accessToken || !appId || !appSecret) {
    const missing: string[] = [];
    if (!accessToken) missing.push('META_ACCESS_TOKEN');
    if (!appId) missing.push('META_APP_ID');
    if (!appSecret) missing.push('META_APP_SECRET');

    console.warn(`⚠️ Faltan variables de entorno para validar el token de Meta: ${missing.join(', ')}`);
    const fallbackResult: TokenHealthResult = {
      isValid: false,
      daysRemaining: 0,
      needsRenewal: true,
      expiresAtIso: null,
      applicationName: null,
      scopes: [],
      errorMessage: `Variables no configuradas: ${missing.join(', ')}`,
    };

    writeGithubOutput(fallbackResult);
    return fallbackResult;
  }

  try {
    const debugResponse = await fetchMetaTokenDebugInfo(accessToken, appId, appSecret);
    const result = evaluateTokenData(debugResponse);

    console.log('================================================================');
    console.log('🔍 ESTADO DE SALUD DEL TOKEN DE META GRAPH API');
    console.log('================================================================');
    console.log(`- Estado: ${result.isValid ? '✅ VÁLIDO' : '❌ INVÁLIDO O EXPIRADO'}`);
    console.log(`- Días restantes: ${result.daysRemaining} días`);
    console.log(`- Fecha de expiración: ${result.expiresAtIso ?? 'N/A'}`);
    console.log(`- Requiere renovación: ${result.needsRenewal ? '⚠️ SÍ (umbral: <= 10 días)' : '✅ NO'}`);
    if (result.applicationName) {
      console.log(`- Aplicación: ${result.applicationName}`);
    }
    if (result.scopes.length > 0) {
      console.log(`- Permisos: ${result.scopes.join(', ')}`);
    }
    if (result.errorMessage) {
      console.log(`- Detalle del error: ${result.errorMessage}`);
    }
    console.log('================================================================\n');

    writeGithubOutput(result);
    return result;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error('❌ Error al consultar https://graph.facebook.com/v23.0/debug_token:', errorMsg);
    const errorResult: TokenHealthResult = {
      isValid: false,
      daysRemaining: 0,
      needsRenewal: true,
      expiresAtIso: null,
      applicationName: null,
      scopes: [],
      errorMessage: errorMsg,
    };
    writeGithubOutput(errorResult);
    return errorResult;
  }
}

// Ejecución directa si se invoca como script principal
if (process.argv[1] && import.meta.url.endsWith(process.argv[1])) {
  runCheckMetaToken().then((res) => {
    // Si el token no es válido salimos con código 1 si se requiere en modo estricto, o 0 para permitir que el step exporte GITHUB_OUTPUT
    process.exit(0);
  });
}
