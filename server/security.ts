import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv.length >= 32) return fromEnv;

  const secretFile = path.join(DATA_DIR, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // regenerate if unreadable
  }

  const created = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretFile, created, { mode: 0o600 });
  } catch {
    // fallback to in-memory secret
  }
  return created;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

export function signSessionToken(userId: string): string {
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(userId)
    .digest('base64url');
  return `${userId}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^usr_[a-zA-Z0-9_-]{8,36}$/.test(userId)) return null;

  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(userId)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? userId : null;
}

/**
 * Generates high-entropy human-readable strings using unambiguous Crockford-like alphabet (32 chars = 5 bits/char).
 */
const SAFE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SAFE_ALPHABET[bytes[i] % SAFE_ALPHABET.length];
  }
  return out;
}

export function generateHighEntropyPasscode(): string {
  // 20 chars * 5 bits = 100 bits of cryptographic entropy
  const raw = randomCode(20);
  return `HOME-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

export function generateEmbedId(): string {
  return `desk_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateReportToken(): string {
  return `rpt_${crypto.randomBytes(16).toString('hex')}`;
}

export function generateStudyRoomCode(): string {
  // 8 chars * 5 bits = 40 bits (~1.1 trillion combinations)
  return `DESK-${randomCode(8)}`;
}

// === Sliding-window In-Memory Rate Limiter (with bounded size) ===
interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();
const MAX_RATE_BUCKETS = 10_000;

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
    if (rateBuckets.size > MAX_RATE_BUCKETS) {
      rateBuckets.clear();
    }
  }

  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

// === SSRF Guard for user-supplied AI API Base URLs ===
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  // Block 198.18.0.0/15 only in production (local macOS proxies like Clash/Surge use 198.18.x.x Fake-IP)
  if (process.env.NODE_ENV === 'production' && a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateIPv4(mapped);
    }
    // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
    if (/^(fc|fd|fe[89ab]|ff)/i.test(lower)) return true;
    return false;
  }
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

// Official built-in vision provider origins (skip local DNS lookup so Clash/Surge Fake-IP or proxy DNS never breaks them)
const TRUSTED_AI_ORIGINS = new Set([
  'https://opencode.ai',
  'https://api.openai.com',
  'https://dashscope.aliyuncs.com',
  'https://generativelanguage.googleapis.com',
  'https://api.siliconflow.cn',
  'https://openrouter.ai',
  'https://open.bigmodel.cn',
]);

/**
 * Validates that a user-provided AI base URL is strictly HTTPS, public-routable,
 * and not pointing to loopback, private networks, or cloud metadata endpoints.
 */
export async function assertSafeExternalBaseUrl(rawUrl: string): Promise<string> {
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

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('不允许将自定义 API 指向私有或回环 IP 地址');
    }
  } else {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new Error('无法解析自定义 API 域名，请检查 URL 是否正确');
    }
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
      throw new Error('自定义 API 域名解析到受限内网地址，已拒绝访问');
    }
  }

  return normalized;
}

export function getAllowedOrigins(): string[] {
  const fromEnv = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromEnv.length > 0) return fromEnv;
  return [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ];
}

/**
 * Controls whether requests without a user-supplied API key may fall back to process.env.AI_API_KEY.
 * - Defaults to FALSE in production (pure BYOK mode so public visitors cannot burn server quota)
 *   unless ALLOW_SERVER_AI_FALLBACK=true is explicitly set.
 * - Defaults to TRUE in local development when AI_API_KEY is configured (unless ALLOW_SERVER_AI_FALLBACK=false).
 */
export function isServerAiFallbackAllowed(): boolean {
  const serverKey = (process.env.AI_API_KEY || '').trim();
  if (!serverKey) return false;
  const flag = (process.env.ALLOW_SERVER_AI_FALLBACK || '').trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return process.env.NODE_ENV !== 'production';
}

/**
 * Safely resolves AI endpoint, API key, and model for any vision request.
 * SECURITY INVARIANT: Never attaches process.env.AI_API_KEY to a caller-supplied baseUrl!
 */
export async function resolveAiRequestConfig(customApi?: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): Promise<{ baseUrl: string; apiKey: string; model: string }> {
  const rawCustomBase = (customApi?.baseUrl || '').trim();
  const rawCustomKey = (customApi?.apiKey || '').trim();
  const rawCustomModel = (customApi?.model || '').trim();

  // Critical guard: NEVER forward server AI_API_KEY to a custom baseUrl
  if (rawCustomBase && !rawCustomKey) {
    throw new Error('使用自定义 API Base URL 时必须同时提供你自己的 API Key');
  }

  const defaultBase = (
    process.env.AI_BASE_URL || 'https://opencode.ai/zen/go/v1'
  ).replace(/\/$/, '');
  const defaultModel = (process.env.AI_MODEL || 'deepseek-v4.1-flash').trim();

  if (rawCustomKey) {
    const baseUrl = rawCustomBase
      ? await assertSafeExternalBaseUrl(rawCustomBase)
      : defaultBase;
    return {
      baseUrl,
      apiKey: rawCustomKey,
      model: rawCustomModel || defaultModel,
    };
  }

  // No caller API key -> only fall back to server AI_API_KEY if explicitly permitted
  if (!isServerAiFallbackAllowed()) {
    return {
      baseUrl: defaultBase,
      apiKey: '',
      model: defaultModel,
    };
  }

  return {
    baseUrl: defaultBase,
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model: defaultModel,
  };
}
