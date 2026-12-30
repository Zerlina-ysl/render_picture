import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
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
} from '../shared/types';
import { solveRoomLayout } from '../server/layoutSolver';
import {
  addDemoPartnerToStudyRoomD1,
  createStudyRoomD1,
  deleteUserRoom,
  ensureUser,
  getActivityForEmbedD1,
  getEvalStatsSummary,
  getLatestEvalForRoom,
  getStudyRoomD1,
  getUserByEmbedId,
  getUserByPasscode,
  getUserByReportToken,
  joinStudyRoomD1,
  kickStudyMemberD1,
  leaveStudyRoomD1,
  listUserCollection,
  listUserRooms,
  logGeneration,
  pokeStudyMemberD1,
  recordFurnitureToCollection,
  reportActivityForEmbedD1,
  rotateUserPasscode,
  rotateUserReportToken,
  saveEvalLog,
  saveRoom,
  saveRoomPhotos,
  updateStudyMemberStatusD1,
  updateUserAvatar,
} from './d1';
import {
  checkRateLimitD1,
  isServerAiFallbackAllowed,
  signSessionToken,
  verifySessionToken,
} from './security';
import {
  analyzePetPhotoD1,
  analyzeRoomPhotosD1,
  evaluateRoomRenderAndCompareD1,
  recompileRoomFromRawJsonD1,
  refineRoomFromEvaluationD1,
  runGeometryAudit,
} from './vision';

type WorkerBindings = Env & {
  SESSION_SECRET?: string;
  AI_API_KEY?: string;
  ALLOWED_ORIGINS?: string;
};

type AppContext = Context<{ Bindings: WorkerBindings }>;

const SESSION_COOKIE = 'pixelhome_sid';
const LEGACY_UID_COOKIE = 'pixelhome_uid';

const app = new Hono<{ Bindings: WorkerBindings }>();

function getClientIp(c: AppContext): string {
  return c.req.header('cf-connecting-ip') || c.req.header('x-real-ip') || 'local';
}

function isHttpsRequest(c: AppContext): boolean {
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function getSessionSecret(c: AppContext): string {
  const s = (c.env.SESSION_SECRET || '').trim();
  if (s.length >= 16) return s;
  // Local dev fallback only; production MUST configure `wrangler secret put SESSION_SECRET`
  return 'local-dev-only-change-me-with-wrangler-secret-put-SESSION_SECRET';
}

async function setSignedSessionCookie(c: AppContext, userId: string) {
  const token = await signSessionToken(userId, getSessionSecret(c));
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttpsRequest(c),
    maxAge: 60 * 60 * 24 * 365,
  });
  if (getCookie(c, LEGACY_UID_COOKIE)) {
    deleteCookie(c, LEGACY_UID_COOKIE, { path: '/' });
  }
}

async function resolveUser(c: AppContext) {
  const signedToken = getCookie(c, SESSION_COOKIE);
  const verifiedUid = await verifySessionToken(signedToken, getSessionSecret(c));
  const user = await ensureUser(c.env.DB, verifiedUid || undefined);
  if (verifiedUid !== user.id) {
    await setSignedSessionCookie(c, user.id);
  }
  return user;
}

function buildSecurityHeaders(c: AppContext): Record<string, string> {
  const isEmbedReq = c.req.query('embed') === '1';
  const frameAncestors = isEmbedReq
    ? (c.env.EMBED_FRAME_ANCESTORS || '*').trim() || '*'
    : "'self'";
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors ${frameAncestors}`,
  };
}

// === Global Security Headers ===
app.use('*', async (c, next) => {
  await next();
  const headers = buildSecurityHeaders(c);
  for (const [k, v] of Object.entries(headers)) {
    c.header(k, v);
  }
});

// === Origin-Allowlisted CORS ===
app.use('/api/*', async (c, next) => {
  const configured = (c.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const reqOrigin = new URL(c.req.url).origin;
  const allowSet = new Set([
    reqOrigin,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8787',
    'http://127.0.0.1:8787',
    ...configured,
  ]);
  return cors({
    origin: (origin) => (origin && allowSet.has(origin) ? origin : ''),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  })(c, next);
});

// === Request Body Size Limits ===
const IMAGE_UPLOAD_PATHS = new Set(['/api/rooms/analyze', '/api/pets/analyze']);
app.use('/api/*', async (c, next) => {
  const p = c.req.path;
  const isImagePayload =
    IMAGE_UPLOAD_PATHS.has(p) || /^\/api\/rooms\/[^/]+\/evaluate$/.test(p);
  return bodyLimit({
    maxSize: isImagePayload ? 6 * 1024 * 1024 : 256 * 1024,
    onError: (ctx) => ctx.json({ error: '请求体过大，请压缩图片后重试' }, 413),
  })(c, next);
});

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: 'unhandled_api_error',
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return c.json({ error: '服务器处理请求时出错，请稍后重试' }, 500);
});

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
            ...(/^#[0-9a-fA-F]{6}$/.test(collarRaw) ? { collarColor: collarRaw.toUpperCase() } : {}),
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

// === Public Read-Only Blog Embed Endpoint (Zero DB writes, safe for public blog visitors!) ===
app.get('/api/public/embed/:embedId', async (c) => {
  const embedId = c.req.param('embedId').trim();
  const owner = await getUserByEmbedId(c.env.DB, embedId);
  if (!owner) return c.json({ error: '未找到该公开展示 ID 对应的 3D 工位' }, 404);
  const rooms = await listUserRooms(c.env.DB, owner.id);
  const active = rooms[0];
  if (!active) return c.json({ error: '该用户尚未生成工位' }, 404);

  const { aiDebug: _omitDebug, ...publicRoom } = active;
  const liveActivity = await getActivityForEmbedD1(c.env.DB, owner.embedId);
  const payload: PublicEmbedResponse = {
    embedId: owner.embedId,
    avatar: owner.avatar,
    room: { ...publicRoom, userId: owner.embedId },
    liveActivity,
  };
  return c.json(payload);
});

app.get('/api/bootstrap', async (c) => {
  const user = await resolveUser(c);
  const [rooms, collection] = await Promise.all([
    listUserRooms(c.env.DB, user.id),
    listUserCollection(c.env.DB, user.id),
  ]);
  const payload: BootstrapResponse = {
    user,
    rooms,
    collection,
    aiConfigured: isServerAiFallbackAllowed(c.env),
    aiModel: c.env.AI_MODEL || 'deepseek-v4.1-flash',
  };
  return c.json(payload);
});

app.post('/api/passcode/recover', async (c) => {
  const rl = await checkRateLimitD1(c.env.DB, `recover:${getClientIp(c)}`, 5, 15 * 60_000);
  if (!rl.allowed) return c.json({ error: `尝试过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

  const body = (await c.req.json().catch(() => ({}))) as { passcode?: string };
  const passcode = (body.passcode || '').trim();
  if (!passcode || passcode.length > 64) {
    return c.json({ error: '请输入有效的恢复通行码' }, 400);
  }
  const found = await getUserByPasscode(c.env.DB, passcode);
  if (!found) return c.json({ error: '未找到该通行码对应的小屋档案' }, 404);

  await setSignedSessionCookie(c, found.id);
  const [rooms, collection] = await Promise.all([
    listUserRooms(c.env.DB, found.id),
    listUserCollection(c.env.DB, found.id),
  ]);
  const payload: BootstrapResponse = {
    user: found,
    rooms,
    collection,
    aiConfigured: isServerAiFallbackAllowed(c.env),
    aiModel: c.env.AI_MODEL || 'deepseek-v4.1-flash',
  };
  return c.json(payload);
});

app.post('/api/user/rotate-report-token', async (c) => {
  const user = await resolveUser(c);
  const updated = await rotateUserReportToken(c.env.DB, user.id);
  return c.json({ user: updated });
});

app.post('/api/user/rotate-passcode', async (c) => {
  const user = await resolveUser(c);
  const updated = await rotateUserPasscode(c.env.DB, user.id);
  return c.json({ user: updated });
});

app.put('/api/user/avatar', async (c) => {
  const user = await resolveUser(c);
  const raw = await c.req.json().catch(() => null);
  if (!raw || typeof raw !== 'object') return c.json({ error: '无效的外观参数' }, 400);
  const updated = await updateUserAvatar(c.env.DB, user.id, sanitizeAvatarInput(raw));
  return c.json({ user: updated });
});

app.post('/api/rooms/analyze', async (c) => {
  const user = await resolveUser(c);
  const rl = await checkRateLimitD1(
    c.env.DB,
    `ai:${user.id}:${getClientIp(c)}`,
    20,
    60 * 60_000
  );
  if (!rl.allowed) return c.json({ error: `识图请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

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
    const result = await analyzeRoomPhotosD1(c.env.DB, c.env, {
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

    const savedRoom = await saveRoom(c.env.DB, result.room);
    if (Array.isArray(body.images) && body.images.length > 0) {
      await saveRoomPhotos(
        c.env.DB,
        savedRoom.id,
        body.images
          .filter((img): img is string => typeof img === 'string' && img.length > 0)
          .slice(0, 1)
          .map((dataUrl) => ({ wall: 'photo_1', dataUrl }))
      );
    }

    const geo = runGeometryAudit(savedRoom);
    await saveEvalLog(c.env.DB, {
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

    const newlyUnlocked = await recordFurnitureToCollection(
      c.env.DB,
      user.id,
      savedRoom.name,
      savedRoom.furniture
    );
    const allCollection = await listUserCollection(c.env.DB, user.id);

    await logGeneration(
      c.env.DB,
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
    await logGeneration(
      c.env.DB,
      user.id,
      'vision-api',
      body.customApi?.model || c.env.AI_MODEL || 'deepseek-v4.1-flash',
      `error: ${message.slice(0, 120)}`,
      Date.now() - start
    );
    return c.json({ error: message }, 422);
  }
});

app.put('/api/rooms/:id', async (c) => {
  const user = await resolveUser(c);
  const roomId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as Partial<RoomData> | null;
  if (!body || typeof body !== 'object') return c.json({ error: '无效的房间更新参数' }, 400);

  const rooms = await listUserRooms(c.env.DB, user.id);
  const existing = rooms.find((r) => r.id === roomId);
  if (!existing) return c.json({ error: '房间不存在' }, 404);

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

  const updated = await saveRoom(c.env.DB, {
    ...existing,
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 24)
        : existing.name,
    width: nextWidth,
    depth: nextDepth,
    wallColor: sanitizeHexColor(body.wallColor, existing.wallColor),
    floorStyle:
      body.floorStyle && validFloors.has(body.floorStyle) ? body.floorStyle : existing.floorStyle,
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

  await recordFurnitureToCollection(c.env.DB, user.id, updated.name, updated.furniture);
  return c.json({ room: updated, collection: await listUserCollection(c.env.DB, user.id) });
});

app.post('/api/rooms/:id/recompile', async (c) => {
  const user = await resolveUser(c);
  const roomId = c.req.param('id');
  const rooms = await listUserRooms(c.env.DB, user.id);
  const existing = rooms.find((r) => r.id === roomId);
  if (!existing) return c.json({ error: '房间不存在' }, 404);
  if (!existing.aiDebug?.rawJson) {
    return c.json({ error: '该房间没有缓存的 AI 原始识图数据，请重新拍照生成一次' }, 400);
  }
  try {
    const recompiled = await recompileRoomFromRawJsonD1(c.env.DB, existing, existing.aiDebug.rawJson);
    const saved = await saveRoom(c.env.DB, recompiled);
    return c.json({ room: saved });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '重新编译渲染失败' }, 422);
  }
});

app.delete('/api/rooms/:id', async (c) => {
  const user = await resolveUser(c);
  const deleted = await deleteUserRoom(c.env.DB, user.id, c.req.param('id'));
  return c.json({ deleted, rooms: await listUserRooms(c.env.DB, user.id) });
});

app.get('/api/rooms/:id/evaluation', async (c) => {
  const user = await resolveUser(c);
  const roomId = c.req.param('id');
  const rooms = await listUserRooms(c.env.DB, user.id);
  if (!rooms.some((r) => r.id === roomId)) {
    return c.json({ error: '房间不存在或无权访问' }, 404);
  }
  return c.json({ report: await getLatestEvalForRoom(c.env.DB, roomId) });
});

app.post('/api/rooms/:id/evaluate', async (c) => {
  const user = await resolveUser(c);
  const rl = await checkRateLimitD1(c.env.DB, `ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

  const rooms = await listUserRooms(c.env.DB, user.id);
  const room = rooms.find((r) => r.id === c.req.param('id'));
  if (!room) return c.json({ error: '房间不存在' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as {
    renderSnapshots?: Array<{ label: string; dataUrl: string }>;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };
  try {
    const report = await evaluateRoomRenderAndCompareD1(c.env.DB, c.env, {
      room,
      userId: user.id,
      renderSnapshots: Array.isArray(body.renderSnapshots) ? body.renderSnapshots.slice(0, 3) : [],
      customApi: body.customApi,
    });
    return c.json({ report });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '视觉自检对比失败' }, 422);
  }
});

app.post('/api/rooms/:id/refine', async (c) => {
  const user = await resolveUser(c);
  const rl = await checkRateLimitD1(c.env.DB, `ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

  const rooms = await listUserRooms(c.env.DB, user.id);
  const room = rooms.find((r) => r.id === c.req.param('id'));
  if (!room) return c.json({ error: '房间不存在' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as {
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };
  try {
    const result = await refineRoomFromEvaluationD1(c.env.DB, c.env, {
      room,
      userId: user.id,
      customApi: body.customApi,
    });
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '按自检报告自动修复失败' }, 422);
  }
});

app.get('/api/eval/summary', async (c) => {
  const user = await resolveUser(c);
  return c.json({ summary: await getEvalStatsSummary(c.env.DB, user.id) });
});

// === Live Activity Endpoints (D1-backed, works cleanly with 10-15s polling on Cloudflare Workers!) ===
app.get('/api/activity/current', async (c) => {
  const embedParam = c.req.query('embed')?.trim();
  if (embedParam) {
    const owner = await getUserByEmbedId(c.env.DB, embedParam);
    if (!owner) return c.json({ error: '未找到该公开展示 ID' }, 404);
    return c.json({ state: await getActivityForEmbedD1(c.env.DB, owner.embedId) });
  }
  const user = await resolveUser(c);
  return c.json({ state: await getActivityForEmbedD1(c.env.DB, user.embedId) });
});

app.post('/api/activity/report', async (c) => {
  const rl = await checkRateLimitD1(c.env.DB, `report:${getClientIp(c)}`, 60, 60_000);
  if (!rl.allowed) return c.json({ error: '上报频率过高，请稍后重试' }, 429);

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

  const owner = await getUserByReportToken(c.env.DB, token);
  if (!owner) return c.json({ error: '上报 Token 无效或已重置' }, 401);

  const state = await reportActivityForEmbedD1(c.env.DB, owner.embedId, body);
  return c.json({ ok: true, state });
});

app.post('/api/activity/override', async (c) => {
  const user = await resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as { activity?: ActivityType };
  const valid: ActivityType[] = ['coding', 'music', 'chat', 'video', 'browsing', 'idle'];
  const act = valid.includes(body.activity as ActivityType)
    ? (body.activity as ActivityType)
    : 'coding';
  const state = await reportActivityForEmbedD1(c.env.DB, user.embedId, {
    activity: act,
    appName: '手动演示',
    source: 'manual',
  });
  return c.json({ state });
});

app.post('/api/pets/analyze', async (c) => {
  const user = await resolveUser(c);
  const rl = await checkRateLimitD1(c.env.DB, `ai:${user.id}:${getClientIp(c)}`, 20, 60 * 60_000);
  if (!rl.allowed) return c.json({ error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

  const body = (await c.req.json().catch(() => ({}))) as {
    image?: string;
    nameHint?: string;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  };
  if (!body.image || typeof body.image !== 'string') {
    return c.json({ error: '请先上传一张宠物照片' }, 400);
  }
  try {
    const pet = await analyzePetPhotoD1(c.env, {
      userId: user.id,
      image: body.image,
      nameHint: typeof body.nameHint === 'string' ? body.nameHint.slice(0, 12) : undefined,
      customApi: body.customApi,
    });
    return c.json({ pet });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '宠物照片识别失败' }, 422);
  }
});

// === Co-Working Study Room APIs (D1-backed) ===
app.post('/api/study-rooms/create', async (c) => {
  const user = await resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as { name?: string; roomId?: string };
  const rooms = await listUserRooms(c.env.DB, user.id);
  const activeRoom = (body.roomId ? rooms.find((r) => r.id === body.roomId) : rooms[0]) || rooms[0];
  if (!activeRoom) return c.json({ error: '请先生成一个工位再创建自习室' }, 400);

  const studyRoom = await createStudyRoomD1(c.env.DB, {
    name: typeof body.name === 'string' ? body.name : undefined,
    member: { userId: user.id, embedId: user.embedId, avatar: user.avatar, room: activeRoom },
  });
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/join', async (c) => {
  const rl = await checkRateLimitD1(c.env.DB, `study-join:${getClientIp(c)}`, 15, 10 * 60_000);
  if (!rl.allowed) return c.json({ error: `尝试过于频繁，请 ${rl.retryAfterSec} 秒后再试` }, 429);

  const user = await resolveUser(c);
  const body = (await c.req.json().catch(() => ({}))) as { code?: string; roomId?: string };
  if (!body.code?.trim()) return c.json({ error: '请输入邀请码' }, 400);

  const rooms = await listUserRooms(c.env.DB, user.id);
  const activeRoom = (body.roomId ? rooms.find((r) => r.id === body.roomId) : rooms[0]) || rooms[0];
  if (!activeRoom) return c.json({ error: '请先生成一个工位再加入自习室' }, 400);

  try {
    const studyRoom = await joinStudyRoomD1(c.env.DB, {
      code: body.code,
      member: { userId: user.id, embedId: user.embedId, avatar: user.avatar, room: activeRoom },
    });
    return c.json({ studyRoom });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '加入自习室失败' }, 400);
  }
});

app.post('/api/study-rooms/:code/leave', async (c) => {
  const user = await resolveUser(c);
  const updated = await leaveStudyRoomD1(c.env.DB, c.req.param('code'), user.id);
  return c.json({ ok: true, studyRoom: updated });
});

app.post('/api/study-rooms/:code/demo-partner', async (c) => {
  const user = await resolveUser(c);
  const code = c.req.param('code');
  const existing = await getStudyRoomD1(c.env.DB, code);
  if (!existing || !existing.members.some((m) => m.userId === user.id)) {
    return c.json({ error: '仅自习室成员可邀请演示搭子' }, 403);
  }
  try {
    return c.json({ studyRoom: await addDemoPartnerToStudyRoomD1(c.env.DB, code) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '添加演示搭子失败' }, 400);
  }
});

app.get('/api/study-rooms/:code', async (c) => {
  const studyRoom = await getStudyRoomD1(c.env.DB, c.req.param('code'));
  if (!studyRoom) return c.json({ error: '自习室不存在' }, 404);
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/:code/status', async (c) => {
  const user = await resolveUser(c);
  const code = c.req.param('code');
  const existing = await getStudyRoomD1(c.env.DB, code);
  if (!existing || !existing.members.some((m) => m.userId === user.id)) {
    return c.json({ error: '你尚未加入该自习室' }, 403);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    activity?: ActivityType;
    labelZh?: string;
    emoji?: string;
  };
  const liveActivity = await reportActivityForEmbedD1(c.env.DB, user.embedId, {
    activity: body.activity || 'coding',
    appName: 'Focus',
    labelZh: body.labelZh,
    emoji: body.emoji,
    source: 'manual',
  });
  const studyRoom = await updateStudyMemberStatusD1(c.env.DB, {
    code,
    userId: user.id,
    liveActivity,
  });
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/:code/poke', async (c) => {
  const user = await resolveUser(c);
  const code = c.req.param('code');
  const existing = await getStudyRoomD1(c.env.DB, code);
  if (!existing || !existing.members.some((m) => m.userId === user.id)) {
    return c.json({ error: '仅自习室成员可以互动递咖啡' }, 403);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    targetUserId?: string;
    emoji?: string;
    message?: string;
  };
  if (!body.targetUserId) return c.json({ error: '缺少目标成员' }, 400);
  const studyRoom = await pokeStudyMemberD1(c.env.DB, {
    code,
    fromName: user.avatar.name || '工位搭子',
    targetUserId: body.targetUserId,
    emoji: body.emoji || '☕',
    message: body.message || '递来一杯热拿铁',
  });
  return c.json({ studyRoom });
});

app.post('/api/study-rooms/:code/kick', async (c) => {
  const user = await resolveUser(c);
  const code = c.req.param('code');
  const body = (await c.req.json().catch(() => ({}))) as { targetUserId?: string };
  if (!body.targetUserId) return c.json({ error: '缺少要移出的成员 ID' }, 400);
  try {
    const studyRoom = await kickStudyMemberD1(c.env.DB, code, user.id, body.targetUserId);
    return c.json({ studyRoom });
  } catch (err) {
    const message = err instanceof Error ? err.message : '移出成员失败';
    const status = message.includes('仅房主') || message.includes('尚未加入') ? 403 : 400;
    return c.json({ error: message }, status);
  }
});

// Fallback for all non-API routes: delegate to Workers Static Assets while keeping dynamic CSP headers
app.all('*', async (c) => {
  const assetRes = await c.env.ASSETS.fetch(c.req.raw);
  const res = new Response(assetRes.body, assetRes);
  const headers = buildSecurityHeaders(c);
  for (const [k, v] of Object.entries(headers)) {
    res.headers.set(k, v);
  }
  return res;
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    return app.fetch(request, env as WorkerBindings, ctx);
  },
} satisfies ExportedHandler<Env>;
