import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import {
  DEFAULT_AVATAR,
  FURNITURE_CATALOG,
  type ActivityType,
  type AnalyzeRoomResponse,
  type AvatarConfig,
  type BootstrapResponse,
  type FurnitureInstance,
  type PetInstance,
  type PublicEmbedResponse,
  type RoomData,
} from '../shared/types.js';
import {
  getActivityForEmbed,
  reportActivityForEmbed,
  setManualActivityForEmbed,
  startActivityMonitor,
  subscribeEmbedActivity,
} from './activityMonitor.js';
import { analyzePetPhoto } from './petAnalyzer.js';
import {
  addDemoPartnerToStudyRoom,
  createStudyRoom,
  getStudyRoom,
  isStudyRoomMember,
  joinStudyRoom,
  kickStudyMember,
  leaveStudyRoom,
  pokeStudyMember,
  subscribeStudyRoom,
  updateStudyMemberStatus,
  updateStudyRoomsForEmbedId,
} from './studyRooms.js';
import {
  deleteUserRoom,
  ensureUser,
  getEvalStatsSummary,
  getLatestEvalForRoom,
  getUserByEmbedId,
  getUserByPasscode,
  getUserByReportToken,
  listUserCollection,
  listUserRooms,
  logGeneration,
  recordFurnitureToCollection,
  rotateUserPasscode,
  rotateUserReportToken,
  saveEvalLog,
  saveRoom,
  saveRoomPhotos,
  updateUserAvatar,
} from './db.js';
import {
  analyzeRoomPhotos,
  recompileRoomFromRawJson,
} from './ai.js';
import {
  evaluateRoomRenderAndCompare,
  refineRoomFromEvaluation,
  runGeometryAudit,
} from './evaluator.js';
import { solveRoomLayout } from './layoutSolver.js';
import {
  checkRateLimit,
  getAllowedOrigins,
  isServerAiFallbackAllowed,
  signSessionToken,
  verifySessionToken,
} from './security.js';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const app = new Hono();
const SESSION_COOKIE = 'pixelhome_sid';
const LEGACY_UID_COOKIE = 'pixelhome_uid';
const ALLOWED_ORIGINS = new Set(getAllowedOrigins());
const IS_PROD = process.env.NODE_ENV === 'production';

function getClientIp(c: Context): string {
  const fwd = c.req.header('x-forwarded-for');
  if (fwd && process.env.TRUST_PROXY === 'true') {
    return fwd.split(',')[0].trim() || 'unknown';
  }
  return c.req.header('x-real-ip') || 'local';
}

function isHttpsRequest(c: Context): boolean {
  if (c.req.header('x-forwarded-proto') === 'https') return true;
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function setSignedSessionCookie(c: Context, userId: string) {
  setCookie(c, SESSION_COOKIE, signSessionToken(userId), {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttpsRequest(c),
    maxAge: 60 * 60 * 24 * 365,
  });
  // Clean up legacy unsigned cookie if present
  if (getCookie(c, LEGACY_UID_COOKIE)) {
    deleteCookie(c, LEGACY_UID_COOKIE, { path: '/' });
  }
}

// === Global Security Headers ===
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Allow blog iframe embedding ONLY when embed=1 is requested; block clickjacking on main app
  const isEmbedReq = c.req.query('embed') === '1';
  const frameAncestors = isEmbedReq
    ? process.env.EMBED_FRAME_ANCESTORS || '*'
    : "'self'";
  c.header(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors ${frameAncestors}`
  );
});

// === Strict Origin-Allowlisted CORS (no wildcard + credentials conflict) ===
app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '';
      if (ALLOWED_ORIGINS.has(origin)) return origin;
      return '';
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

// === Request Body Size Limits ===
const IMAGE_UPLOAD_PATHS = new Set([
  '/api/rooms/analyze',
  '/api/pets/analyze',
]);

app.use('/api/*', async (c, next) => {
  const p = c.req.path;
  const isImagePayload =
    IMAGE_UPLOAD_PATHS.has(p) || /^\/api\/rooms\/[^/]+\/evaluate$/.test(p);
  const maxSize = isImagePayload ? 6 * 1024 * 1024 : 256 * 1024;
  return bodyLimit({
    maxSize,
    onError: (ctx) => ctx.json({ error: '请求体过大，请压缩图片后重试' }, 413),
  })(c, next);
});

app.onError((err, c) => {
  console.error('[API Error]', err);
  return c.json(
    { error: IS_PROD ? '服务器处理请求时出错，请稍后重试' : err.message || '服务器处理请求时出错' },
    500
  );
});

function resolveUser(c: Context) {
  const signedToken = getCookie(c, SESSION_COOKIE);
  const verifiedUid = verifySessionToken(signedToken);
  const user = ensureUser(verifiedUid || undefined);
  if (verifiedUid !== user.id) {
    setSignedSessionCookie(c, user.id);
  }
  return user;
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return fallback;
}

function sanitizeAvatarInput(raw: unknown): AvatarConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const validEars = new Set(['bunny', 'bear', 'ribbon', 'beret']);
  const validPetTypes = new Set(['cat', 'dog', 'turtle', 'bird']);
  const validPatterns = new Set([
    'solid',
    'bicolor',
    'tuxedo',
    'tabby',
    'calico',
    'spotted',
    'pointed',
  ]);
  const validEarShapes = new Set(['pointy', 'folded', 'floppy', 'long_floppy', 'round']);
  const validTails = new Set(['long', 'fluffy', 'short_bob', 'curled']);
  const validBuilds = new Set(['slim', 'normal', 'chubby', 'long_corgi']);

  const petsRaw = Array.isArray(obj.pets) ? obj.pets.slice(0, 6) : undefined;
  const pets: PetInstance[] | undefined = petsRaw
    ? petsRaw
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p, idx) => {
          const type = validPetTypes.has(String(p.type))
            ? (String(p.type) as PetInstance['type'])
            : 'cat';
          const collarRaw = typeof p.collarColor === 'string' ? p.collarColor.trim() : '';
          return {
            id:
              typeof p.id === 'string' && /^[a-zA-Z0-9_-]{3,40}$/.test(p.id)
                ? p.id
                : `pet_${idx}_${Date.now().toString(36)}`,
            type,
            name: String(p.name || '小宠物').trim().slice(0, 12) || '小宠物',
            color: sanitizeHexColor(p.color, '#F5C487'),
            ...(typeof p.breedZh === 'string' ? { breedZh: p.breedZh.trim().slice(0, 20) } : {}),
            ...(typeof p.secondaryColor === 'string'
              ? { secondaryColor: sanitizeHexColor(p.secondaryColor, '#FFF8F0') }
              : {}),
            ...(typeof p.accentColor === 'string'
              ? { accentColor: sanitizeHexColor(p.accentColor, '#5A4638') }
              : {}),
            ...(typeof p.eyeColor === 'string'
              ? { eyeColor: sanitizeHexColor(p.eyeColor, '#2A1E36') }
              : {}),
            ...(validPatterns.has(String(p.pattern))
              ? { pattern: String(p.pattern) as PetInstance['pattern'] }
              : {}),
            ...(validEarShapes.has(String(p.earShape))
              ? { earShape: String(p.earShape) as PetInstance['earShape'] }
              : {}),
            ...(validTails.has(String(p.tailStyle))
              ? { tailStyle: String(p.tailStyle) as PetInstance['tailStyle'] }
              : {}),
            ...(validBuilds.has(String(p.bodyBuild))
              ? { bodyBuild: String(p.bodyBuild) as PetInstance['bodyBuild'] }
              : {}),
            ...(/^#[0-9a-fA-F]{6}$/.test(collarRaw)
              ? { collarColor: collarRaw.toUpperCase() }
              : {}),
            ...(typeof p.descriptionZh === 'string'
              ? { descriptionZh: p.descriptionZh.trim().slice(0, 48) }
              : {}),
          };
        })
    : undefined;

  const petTypeRaw = String(obj.petType || '');
  return {
    name: String(obj.name || DEFAULT_AVATAR.name).trim().slice(0, 16) || DEFAULT_AVATAR.name,
    earStyle: validEars.has(String(obj.earStyle))
      ? (String(obj.earStyle) as AvatarConfig['earStyle'])
      : DEFAULT_AVATAR.earStyle,
    furColor: sanitizeHexColor(obj.furColor, DEFAULT_AVATAR.furColor),
    dressColor: sanitizeHexColor(obj.dressColor, DEFAULT_AVATAR.dressColor),
    accentColor: sanitizeHexColor(obj.accentColor, DEFAULT_AVATAR.accentColor),
    ...(petTypeRaw === 'none' || validPetTypes.has(petTypeRaw)
      ? { petType: petTypeRaw as AvatarConfig['petType'] }
      : {}),
    ...(typeof obj.petColor === 'string'
      ? { petColor: sanitizeHexColor(obj.petColor, '#F5C487') }
      : {}),
    ...(pets ? { pets } : {}),
  };
}

// === Public Read-Only Blog Embed Endpoint (ZERO DB writes, NEVER exposes secrets/aiDebug) ===
app.get('/api/public/embed/:embedId', (c) => {
  const embedId = c.req.param('embedId').trim();
  const owner = getUserByEmbedId(embedId);
  if (!owner) {
    return c.json({ error: '未找到该公开展示 ID 对应的 3D 工位' }, 404);
  }
  const rooms = listUserRooms(owner.id);
  const active = rooms[0];
  if (!active) {
    return c.json({ error: '该用户尚未生成工位' }, 404);
  }
  const { aiDebug: _omitDebug, ...publicRoom } = active;
  const payload: PublicEmbedResponse = {
    embedId: owner.embedId,
    avatar: owner.avatar,
    room: {
      ...publicRoom,
      userId: owner.embedId, // mask internal userId
    },
    liveActivity: getActivityForEmbed(owner.embedId),
  };
  return c.json(payload);
});

app.get('/api/bootstrap', (c) => {
  const user = resolveUser(c);
  const rooms = listUserRooms(user.id);
  const collection = listUserCollection(user.id);

  const payload: BootstrapResponse = {
    user,
    rooms,
    collection,
    aiConfigured: isServerAiFallbackAllowed(),
    aiModel: process.env.AI_MODEL || 'deepseek-v4.1-flash',
  };
  return c.json(payload);
});

app.post('/api/passcode/recover', async (c) => {
  const ip = getClientIp(c);
  const rl = checkRateLimit(`recover:${ip}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return c.json(
      { error: `尝试过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      429
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as { passcode?: string };
  const passcode = (body.passcode || '').trim();
  if (!passcode || passcode.length > 64) {
    return c.json({ error: '请输入有效的恢复通行码' }, 400);
  }
  const found = getUserByPasscode(passcode);
  if (!found) {
    return c.json({ error: '未找到该通行码对应的小屋档案' }, 404);
  }
  setSignedSessionCookie(c, found.id);

  const payload: BootstrapResponse = {
    user: found,
    rooms: listUserRooms(found.id),
    collection: listUserCollection(found.id),
    aiConfigured: isServerAiFallbackAllowed(),
    aiModel: process.env.AI_MODEL || 'deepseek-v4.1-flash',
  };
  return c.json(payload);
});

app.post('/api/user/rotate-report-token', (c) => {
  const user = resolveUser(c);
  const updated = rotateUserReportToken(user.id);
  return c.json({ user: updated });
});

app.post('/api/user/rotate-passcode', (c) => {
  const user = resolveUser(c);
  const updated = rotateUserPasscode(user.id);
  return c.json({ user: updated });
});

app.put('/api/user/avatar', async (c) => {
  const user = resolveUser(c);
  const raw = await c.req.json().catch(() => null);
  if (!raw || typeof raw !== 'object') {
    return c.json({ error: '无效的外观参数' }, 400);
  }
  const avatar = sanitizeAvatarInput(raw);
  const updated = updateUserAvatar(user.id, avatar);
  return c.json({ user: updated });
});

app.post('/api/rooms/analyze', async (c) => {
  const user = resolveUser(c);
  const rl = checkRateLimit(`ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) {
    return c.json({ error: `识图请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);
  }

  const start = Date.now();
  const body = (await c.req.json().catch(() => ({}))) as {
    images?: string[];
    forceRefresh?: boolean;
    roomNameHint?: string;
    artStyleHint?: 'pastel_clay' | 'cozy_wood';
    dominantColors?: string[];
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };

  const roomNameHint =
    typeof body.roomNameHint === 'string' ? body.roomNameHint.trim().slice(0, 24) : '';
  if (!roomNameHint) {
    return c.json({ error: '请先填写工位名称' }, 400);
  }

  try {
    const result = await analyzeRoomPhotos({
      userId: user.id,
      images: Array.isArray(body.images) ? body.images.slice(0, 1) : [],
      forceRefresh: Boolean(body.forceRefresh),
      roomNameHint,
      artStyleHint: body.artStyleHint === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood',
      dominantColors: Array.isArray(body.dominantColors)
        ? body.dominantColors.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [],
      customApi: body.customApi,
    });

    const savedRoom = saveRoom(result.room);
    if (Array.isArray(body.images) && body.images.length > 0) {
      saveRoomPhotos(
        savedRoom.id,
        body.images
          .filter((img): img is string => typeof img === 'string' && img.length > 0)
          .slice(0, 1)
          .map((dataUrl) => ({ wall: 'photo_1', dataUrl }))
      );
    }
    const geo = runGeometryAudit(savedRoom);
    saveEvalLog({
      roomId: savedRoom.id,
      userId: user.id,
      model: 'geometry-only',
      geometryScore: geo.geometryScore,
      itemRecallScore: null,
      positionScore: null,
      overallScore: 0,
      verdict: 'needs_fix',
      issues: geo.geometryIssues,
      summary: `尚未运行原图视觉对比（仅完成 0 Token 本地几何检查：${geo.geometryScore} 分）`,
    });

    const newlyUnlocked = recordFurnitureToCollection(
      user.id,
      savedRoom.name,
      savedRoom.furniture
    );
    const allCollection = listUserCollection(user.id);

    logGeneration(
      user.id,
      result.usedAi ? 'vision-api' : 'preset',
      result.modelUsed,
      'ok',
      Date.now() - start
    );

    const response: AnalyzeRoomResponse = {
      room: savedRoom,
      newlyUnlocked,
      allCollection,
      usedAi: result.usedAi,
      providerNote: result.providerNote,
    };
    return c.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : '照片解析失败';
    logGeneration(
      user.id,
      'vision-api',
      body.customApi?.model || process.env.AI_MODEL || 'deepseek-v4.1-flash',
      `error: ${message.slice(0, 120)}`,
      Date.now() - start
    );
    return c.json({ error: message }, 422);
  }
});

app.put('/api/rooms/:id', async (c) => {
  const user = resolveUser(c);
  const roomId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as Partial<RoomData> | null;
  if (!body || typeof body !== 'object') {
    return c.json({ error: '无效的房间更新参数' }, 400);
  }

  const rooms = listUserRooms(user.id);
  const existing = rooms.find((r) => r.id === roomId);
  if (!existing) {
    return c.json({ error: '房间不存在' }, 404);
  }

  const nextWidth =
    typeof body.width === 'number' && Number.isFinite(body.width)
      ? Math.max(4.5, Math.min(8.0, body.width))
      : existing.width;
  const nextDepth =
    typeof body.depth === 'number' && Number.isFinite(body.depth)
      ? Math.max(4.5, Math.min(8.0, body.depth))
      : existing.depth;

  let nextFurniture = existing.furniture;
  if (Array.isArray(body.furniture)) {
    const filtered: FurnitureInstance[] = body.furniture
      .filter((f) => f && typeof f === 'object' && Boolean(FURNITURE_CATALOG[f.catalogKey]))
      .slice(0, 24);
    nextFurniture = solveRoomLayout(filtered, nextWidth, nextDepth);
  }

  const validFloors = new Set(['cream_wood', 'honey_wood', 'lavender_tile', 'blush_carpet']);
  const validWinWalls = new Set(['back', 'left', 'both']);

  const updated = saveRoom({
    ...existing,
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 24)
        : existing.name,
    width: nextWidth,
    depth: nextDepth,
    wallColor: sanitizeHexColor(body.wallColor, existing.wallColor),
    floorStyle:
      body.floorStyle && validFloors.has(body.floorStyle)
        ? body.floorStyle
        : existing.floorStyle,
    lightingMode:
      body.lightingMode === 'day' || body.lightingMode === 'night'
        ? body.lightingMode
        : existing.lightingMode,
    artStyle:
      body.artStyle === 'pastel_clay' || body.artStyle === 'cozy_wood'
        ? body.artStyle
        : existing.artStyle,
    windowWall:
      body.windowWall && validWinWalls.has(body.windowWall)
        ? body.windowWall
        : existing.windowWall,
    furniture: nextFurniture,
  });

  recordFurnitureToCollection(user.id, updated.name, updated.furniture);

  return c.json({
    room: updated,
    collection: listUserCollection(user.id),
  });
});

app.post('/api/rooms/:id/recompile', (c) => {
  const user = resolveUser(c);
  const roomId = c.req.param('id');
  const rooms = listUserRooms(user.id);
  const existing = rooms.find((r) => r.id === roomId);
  if (!existing) {
    return c.json({ error: '房间不存在' }, 404);
  }
  if (!existing.aiDebug?.rawJson) {
    return c.json({ error: '该房间没有缓存的 AI 原始识图数据，请重新拍照生成一次' }, 400);
  }
  try {
    const recompiled = recompileRoomFromRawJson(existing, existing.aiDebug.rawJson);
    const saved = saveRoom(recompiled);
    return c.json({ room: saved });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '重新编译渲染失败' },
      422
    );
  }
});

app.delete('/api/rooms/:id', (c) => {
  const user = resolveUser(c);
  const roomId = c.req.param('id');
  const deleted = deleteUserRoom(user.id, roomId);
  return c.json({ deleted, rooms: listUserRooms(user.id) });
});

// Ownership-verified evaluation report endpoint (fixes IDOR leaking sourcePhotos!)
app.get('/api/rooms/:id/evaluation', (c) => {
  const user = resolveUser(c);
  const roomId = c.req.param('id');
  const rooms = listUserRooms(user.id);
  if (!rooms.some((r) => r.id === roomId)) {
    return c.json({ error: '房间不存在或无权访问' }, 404);
  }
  const report = getLatestEvalForRoom(roomId);
  return c.json({ report });
});

app.post('/api/rooms/:id/evaluate', async (c) => {
  const user = resolveUser(c);
  const rl = checkRateLimit(`ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) {
    return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);
  }

  const roomId = c.req.param('id');
  const rooms = listUserRooms(user.id);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) {
    return c.json({ error: '房间不存在' }, 404);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    renderSnapshots?: Array<{ label: string; dataUrl: string }>;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };

  try {
    const report = await evaluateRoomRenderAndCompare({
      room,
      userId: user.id,
      renderSnapshots: Array.isArray(body.renderSnapshots)
        ? body.renderSnapshots.slice(0, 3)
        : [],
      customApi: body.customApi,
    });
    return c.json({ report });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '视觉自检对比失败' },
      422
    );
  }
});

app.post('/api/rooms/:id/refine', async (c) => {
  const user = resolveUser(c);
  const rl = checkRateLimit(`ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) {
    return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);
  }

  const roomId = c.req.param('id');
  const rooms = listUserRooms(user.id);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) {
    return c.json({ error: '房间不存在' }, 404);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };
  try {
    const result = await refineRoomFromEvaluation({
      room,
      userId: user.id,
      customApi: body.customApi,
    });
    return c.json(result);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '按自检报告自动修复失败' },
      422
    );
  }
});

// Scoped to authenticated user's own rooms only
app.get('/api/eval/summary', (c) => {
  const user = resolveUser(c);
  return c.json({ summary: getEvalStatsSummary(user.id) });
});

// Live OS activity monitor (disabled in production unless explicitly opted in)
startActivityMonitor();

app.get('/api/activity/current', (c) => {
  const embedParam = c.req.query('embed')?.trim();
  if (embedParam) {
    const owner = getUserByEmbedId(embedParam);
    if (!owner) return c.json({ error: '未找到该公开展示 ID' }, 404);
    return c.json({ state: getActivityForEmbed(owner.embedId) });
  }
  const user = resolveUser(c);
  return c.json({ state: getActivityForEmbed(user.embedId) });
});

// Authenticated remote local-agent heartbeat reporting endpoint (uses dedicated reportToken!)
app.post('/api/activity/report', async (c) => {
  const ip = getClientIp(c);
  const rl = checkRateLimit(`report:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return c.json({ error: '上报频率过高，请稍后重试' }, 429);
  }

  const authHeader = c.req.header('authorization') || '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const body = (await c.req.json().catch(() => ({}))) as {
    token?: string;
    activity?: ActivityType;
    appName?: string;
    labelZh?: string;
    emoji?: string;
    idleSeconds?: number;
    source?: 'os' | 'manual';
  };
  const token = bearerToken || (body.token || '').trim();
  if (!token) {
    return c.json(
      { error: '缺少本机上报 Token（请使用 Authorization: Bearer <token> 或 --token 参数）' },
      401
    );
  }

  const owner = getUserByReportToken(token);
  if (!owner) {
    return c.json({ error: '上报 Token 无效或已重置' }, 401);
  }

  const state = reportActivityForEmbed(owner.embedId, body);
  updateStudyRoomsForEmbedId(owner.embedId, state);
  return c.json({ ok: true, state });
});

app.post('/api/activity/override', async (c) => {
  const user = resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as { activity?: ActivityType };
  const valid: ActivityType[] = ['coding', 'music', 'chat', 'video', 'browsing', 'idle'];
  const act = valid.includes(body.activity as ActivityType)
    ? (body.activity as ActivityType)
    : 'coding';
  const state = setManualActivityForEmbed(user.embedId, act);
  updateStudyRoomsForEmbedId(user.embedId, state);
  return c.json({ state });
});

app.get('/api/activity/stream', (c) => {
  const embedParam = c.req.query('embed')?.trim();
  let targetEmbedId: string;

  if (embedParam) {
    const owner = getUserByEmbedId(embedParam);
    if (!owner) {
      return c.json({ error: '未找到该公开展示 ID' }, 404);
    }
    targetEmbedId = owner.embedId;
  } else {
    const user = resolveUser(c);
    targetEmbedId = user.embedId;
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream closed
        }
      };
      send(getActivityForEmbed(targetEmbedId));
      unsubscribe = subscribeEmbedActivity(targetEmbedId, send);
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          // ignore
        }
      }, 15000);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (keepAlive) clearInterval(keepAlive);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
});

app.post('/api/pets/analyze', async (c) => {
  const user = resolveUser(c);
  const rl = checkRateLimit(`ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) {
    return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    image?: string;
    nameHint?: string;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };
  if (!body.image || typeof body.image !== 'string') {
    return c.json({ error: '请先上传一张宠物照片' }, 400);
  }
  try {
    const pet = await analyzePetPhoto({
      userId: user.id,
      image: body.image,
      nameHint: typeof body.nameHint === 'string' ? body.nameHint.slice(0, 12) : undefined,
      customApi: body.customApi,
    });
    return c.json({ pet });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '宠物照片识别失败' },
      422
    );
  }
});

// === Co-Working Study Room APIs ===
app.post('/api/study-rooms/create', async (c) => {
  const user = resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    roomId?: string;
  };
  const rooms = listUserRooms(user.id);
  const activeRoom =
    (body.roomId ? rooms.find((r) => r.id === body.roomId) : rooms[0]) || rooms[0];
  if (!activeRoom) {
    return c.json({ error: '请先生成一个工位再创建自习室' }, 400);
  }
  const studyRoom = createStudyRoom({
    name: typeof body.name === 'string' ? body.name : undefined,
    member: {
      userId: user.id,
      embedId: user.embedId,
      avatar: user.avatar,
      room: activeRoom,
    },
  });
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/join', async (c) => {
  const ip = getClientIp(c);
  const rl = checkRateLimit(`study-join:${ip}`, 15, 10 * 60_000);
  if (!rl.allowed) {
    return c.json({ error: `尝试过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);
  }

  const user = resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as {
    code?: string;
    roomId?: string;
  };
  if (!body.code?.trim()) {
    return c.json({ error: '请输入邀请码' }, 400);
  }
  const rooms = listUserRooms(user.id);
  const activeRoom =
    (body.roomId ? rooms.find((r) => r.id === body.roomId) : rooms[0]) || rooms[0];
  if (!activeRoom) {
    return c.json({ error: '请先生成一个工位再加入自习室' }, 400);
  }
  try {
    const studyRoom = joinStudyRoom({
      code: body.code,
      member: {
        userId: user.id,
        embedId: user.embedId,
        avatar: user.avatar,
        room: activeRoom,
      },
    });
    return c.json({ studyRoom });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '加入自习室失败' }, 400);
  }
});

app.post('/api/study-rooms/:code/leave', (c) => {
  const user = resolveUser(c);
  const code = c.req.param('code');
  const updated = leaveStudyRoom(code, user.id);
  return c.json({ ok: true, studyRoom: updated });
});

app.post('/api/study-rooms/:code/demo-partner', (c) => {
  const user = resolveUser(c);
  const code = c.req.param('code');
  if (!isStudyRoomMember(code, user.id)) {
    return c.json({ error: '仅自习室成员可邀请演示搭子' }, 403);
  }
  try {
    const studyRoom = addDemoPartnerToStudyRoom(code);
    return c.json({ studyRoom });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '添加演示搭子失败' }, 400);
  }
});

app.get('/api/study-rooms/:code', (c) => {
  const studyRoom = getStudyRoom(c.req.param('code'));
  if (!studyRoom) return c.json({ error: '自习室不存在' }, 404);
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/:code/status', async (c) => {
  const user = resolveUser(c);
  const code = c.req.param('code');
  if (!isStudyRoomMember(code, user.id)) {
    return c.json({ error: '你尚未加入该自习室' }, 403);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    activity?: ActivityType;
    labelZh?: string;
    emoji?: string;
  };
  try {
    const liveActivity = reportActivityForEmbed(user.embedId, {
      activity: body.activity || 'coding',
      appName: 'Focus',
      labelZh: body.labelZh,
      emoji: body.emoji,
      source: 'manual',
    });
    const studyRoom = updateStudyMemberStatus({
      code,
      userId: user.id,
      liveActivity,
    });
    return c.json({ studyRoom });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '更新状态失败' }, 400);
  }
});

app.post('/api/study-rooms/:code/poke', async (c) => {
  const user = resolveUser(c);
  const code = c.req.param('code');
  if (!isStudyRoomMember(code, user.id)) {
    return c.json({ error: '仅自习室成员可以互动递咖啡' }, 403);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    targetUserId?: string;
    emoji?: string;
    message?: string;
  };
  if (!body.targetUserId) return c.json({ error: '缺少目标成员' }, 400);
  try {
    const studyRoom = pokeStudyMember({
      code,
      fromName: user.avatar.name || '工位搭子',
      targetUserId: body.targetUserId,
      emoji: body.emoji || '☕',
      message: body.message || '递来一杯热拿铁',
    });
    return c.json({ studyRoom });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '互动失败' }, 400);
  }
});

app.post('/api/study-rooms/:code/kick', async (c) => {
  const user = resolveUser(c);
  const code = c.req.param('code');
  const body = (await c.req.json().catch(() => ({}))) as { targetUserId?: string };
  if (!body.targetUserId) return c.json({ error: '缺少要移出的成员 ID' }, 400);
  try {
    const studyRoom = kickStudyMember(code, user.id, body.targetUserId);
    return c.json({ studyRoom });
  } catch (err) {
    const message = err instanceof Error ? err.message : '移出成员失败';
    const status = message.includes('仅房主') || message.includes('尚未加入') ? 403 : 400;
    return c.json({ error: message }, status);
  }
});

app.get('/api/study-rooms/:code/stream', (c) => {
  const code = c.req.param('code');
  if (!getStudyRoom(code)) {
    return c.json({ error: '自习室不存在' }, 404);
  }
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream closed
        }
      };
      const initial = getStudyRoom(code);
      if (initial) send(initial);
      unsubscribe = subscribeStudyRoom(code, send);
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          // ignore
        }
      }, 15000);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (keepAlive) clearInterval(keepAlive);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
});

if (IS_PROD) {
  app.use('/*', serveStatic({ root: './dist' }));
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

const port = Number(process.env.PORT) || 3001;
const hostname = process.env.HOST || '127.0.0.1';
serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`✨ Dreamy Workstation API listening on http://${hostname}:${port}`);
});
