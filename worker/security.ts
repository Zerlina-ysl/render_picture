const SAFE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SAFE_ALPHABET[bytes[i] % SAFE_ALPHABET.length];
  }
  return out;
}

export function generateHighEntropyPasscode(): string {
  const raw = randomCode(20);
  return `HOME-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

export function generateEmbedId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `desk_${bytesToHex(bytes)}`;
}

export function generateReportToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `rpt_${bytesToHex(bytes)}`;
}

export function generateStudyRoomCode(): string {
  return `DESK-${randomCode(8)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

async function hmacBase64Url(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return bytesToBase64Url(new Uint8Array(sig));
}

async function constantTimeEqualStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

export async function signSessionToken(userId: string, secret: string): Promise<string> {
  const sig = await hmacBase64Url(userId, secret);
  return `${userId}.${sig}`;
}

export async function verifySessionToken(
  token: string | undefined,
  secret: string
): Promise<string | null> {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^usr_[a-zA-Z0-9_-]{8,36}$/.test(userId)) return null;

  const expected = await hmacBase64Url(userId, secret);
  const ok = await constantTimeEqualStrings(sig, expected);
  return ok ? userId : null;
}

// === D1-Backed Stateless Rate Limiter (safe across distributed Workers isolates) ===
export async function checkRateLimitD1(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const existing = await db
    .prepare('SELECT count, reset_at FROM rate_limits WHERE bucket_key = ?')
    .bind(key)
    .first<{ count: number; reset_at: number }>();

  if (!existing || existing.reset_at <= now) {
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
      )
      .bind(key, now + windowMs)
      .run();
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.reset_at - now) / 1000)),
    };
  }

  await db
    .prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?')
    .bind(key)
    .run();
  return { allowed: true, retryAfterSec: 0 };
}

// === SSRF Guard for user-supplied AI API Base URLs ===
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const TRUSTED_AI_ORIGINS = new Set([
  'https://opencode.ai',
  'https://api.openai.com',
  'https://dashscope.aliyuncs.com',
  'https://generativelanguage.googleapis.com',
  'https://api.siliconflow.cn',
  'https://openrouter.ai',
  'https://open.bigmodel.cn',
]);

function isPrivateIPv4Literal(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function isPrivateIPv6Literal(host: string): boolean {
  if (!host.includes(':')) return false;
  const lower = host.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    return isPrivateIPv4Literal(lower.slice(7));
  }
  return /^(fc|fd|fe[89ab]|ff)/i.test(lower);
}

export function assertSafeExternalBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('自定义 API Base URL 格式无效');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('出于安全限制，自定义 API Base URL 必须使用 https:// 协议');
  }
  if (parsed.username || parsed.password) {
    throw new Error('自定义 API Base URL 不允许包含内嵌账号密码');
  }

  const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  if (TRUSTED_AI_ORIGINS.has(parsed.origin.toLowerCase())) {
    return normalized;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('不允许将自定义 API 指向本机或内网域名');
  }

  if (isPrivateIPv4Literal(host) || isPrivateIPv6Literal(host)) {
    throw new Error('不允许将自定义 API 指向私有或回环 IP 地址');
  }

  return normalized;
}

export interface AiEnvConfig {
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
  ALLOW_SERVER_AI_FALLBACK?: string;
}

export function isServerAiFallbackAllowed(env: AiEnvConfig): boolean {
  const serverKey = (env.AI_API_KEY || '').trim();
  if (!serverKey) return false;
  const flag = (env.ALLOW_SERVER_AI_FALLBACK || '').trim().toLowerCase();
  return flag === 'true' || flag === '1';
}

/**
 * SECURITY INVARIANT: Never attaches server env.AI_API_KEY to a caller-supplied baseUrl!
 */
export function resolveAiRequestConfig(
  customApi: { baseUrl?: string; apiKey?: string; model?: string } | undefined,
  env: AiEnvConfig
): { baseUrl: string; apiKey: string; model: string } {
  const rawCustomBase = (customApi?.baseUrl || '').trim();
  const rawCustomKey = (customApi?.apiKey || '').trim();
  const rawCustomModel = (customApi?.model || '').trim();

  if (rawCustomBase && !rawCustomKey) {
    throw new Error('使用自定义 API Base URL 时必须同时提供你自己的 API Key');
  }

  const defaultBase = (env.AI_BASE_URL || 'https://opencode.ai/zen/go/v1').replace(/\/$/, '');
  const defaultModel = (env.AI_MODEL || 'deepseek-v4.1-flash').trim();

  if (rawCustomKey) {
    const baseUrl = rawCustomBase ? assertSafeExternalBaseUrl(rawCustomBase) : defaultBase;
    return {
      baseUrl,
      apiKey: rawCustomKey,
      model: rawCustomModel || defaultModel,
    };
  }

  if (!isServerAiFallbackAllowed(env)) {
    return {
      baseUrl: defaultBase,
      apiKey: '',
      model: defaultModel,
    };
  }

  return {
    baseUrl: defaultBase,
    apiKey: (env.AI_API_KEY || '').trim(),
    model: defaultModel,
  };
}
