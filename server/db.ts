import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AVATAR,
  FURNITURE_CATALOG,
  type AvatarConfig,
  type CollectionItem,
  type FurnitureCatalogKey,
  type FurnitureInstance,
  type ProceduralPart,
  type Rarity,
  type RoomData,
  type RoomEvalReport,
  type UserProfile,
} from '../shared/types.js';
import { solveRoomLayout } from './layoutSolver.js';
import {
  generateEmbedId,
  generateHighEntropyPasscode,
  generateReportToken,
} from './security.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const dbPath = path.join(DATA_DIR, 'pixelhome.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    passcode TEXT UNIQUE NOT NULL,
    embed_id TEXT UNIQUE,
    report_token TEXT UNIQUE,
    avatar_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    width REAL NOT NULL,
    depth REAL NOT NULL,
    wall_color TEXT NOT NULL,
    floor_style TEXT NOT NULL,
    lighting_mode TEXT NOT NULL,
    art_style TEXT NOT NULL DEFAULT 'cozy_wood',
    window_wall TEXT NOT NULL,
    source_note TEXT,
    layout_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS furniture_collection (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    catalog_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    color_hex TEXT NOT NULL,
    rarity TEXT NOT NULL,
    cozy_score INTEGER NOT NULL,
    story TEXT NOT NULL,
    source_room_name TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    unlocked_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS generation_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    status TEXT NOT NULL,
    latency_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    model TEXT NOT NULL,
    raw_content TEXT NOT NULL,
    raw_reasoning TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_photos (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    wall TEXT NOT NULL,
    data_url TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS eval_logs (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    model TEXT NOT NULL,
    geometry_score INTEGER NOT NULL,
    item_recall_score INTEGER,
    position_score INTEGER,
    overall_score INTEGER NOT NULL,
    verdict TEXT NOT NULL,
    issues_json TEXT NOT NULL,
    summary TEXT NOT NULL,
    render_snapshots_json TEXT,
    user_rating TEXT,
    user_reason TEXT,
    manual_edits_count INTEGER NOT NULL DEFAULT 0,
    exported_polaroid INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS custom_assets (
    asset_key TEXT PRIMARY KEY,
    name_zh TEXT NOT NULL,
    mount TEXT NOT NULL DEFAULT 'floor',
    parts_json TEXT NOT NULL,
    hit_count INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_rooms (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host_user_id TEXT NOT NULL,
    members_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

// Safe migration for existing databases
for (const sql of [
  `ALTER TABLE rooms ADD COLUMN art_style TEXT NOT NULL DEFAULT 'cozy_wood'`,
  `ALTER TABLE rooms ADD COLUMN openings_json TEXT`,
  `ALTER TABLE rooms ADD COLUMN ai_debug_json TEXT`,
  `ALTER TABLE users ADD COLUMN embed_id TEXT`,
  `ALTER TABLE users ADD COLUMN report_token TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_embed_id ON users(embed_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_report_token ON users(report_token)`,
]) {
  try {
    db.exec(sql);
  } catch {
    // column or index already exists
  }
}

// Backfill embed_id and report_token for existing users created before credential split
{
  const legacyUsers = db
    .prepare('SELECT id, embed_id, report_token FROM users WHERE embed_id IS NULL OR report_token IS NULL')
    .all() as Array<{ id: string; embed_id: string | null; report_token: string | null }>;
  const updateStmt = db.prepare('UPDATE users SET embed_id = ?, report_token = ? WHERE id = ?');
  for (const row of legacyUsers) {
    updateStmt.run(
      row.embed_id || generateEmbedId(),
      row.report_token || generateReportToken(),
      row.id
    );
  }
}

function generatePasscode(): string {
  return generateHighEntropyPasscode();
}

export function createStarterRoom(userId: string): RoomData {
  const now = new Date().toISOString();
  const id = `room_${crypto.randomUUID().slice(0, 8)}`;

  const rawFurniture: FurnitureInstance[] = [
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'rug',
      nameZh: '星愿绒绒地毯',
      x: 0.2,
      z: 0.35,
      rotation: 0,
      scale: 1.05,
      color: '#E7D8F9',
      accentColor: '#FFF7E8',
      rarity: 'rare',
      story: FURNITURE_CATALOG.rug.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'bed',
      nameZh: '熏衣草甜梦大床',
      x: -1.55,
      z: -1.45,
      rotation: 0,
      scale: 1,
      color: '#D8C4F2',
      accentColor: '#FFF5E4',
      rarity: 'dreamy',
      story: FURNITURE_CATALOG.bed.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'nightstand',
      nameZh: '奶油糖豆床头柜',
      x: -0.25,
      z: -2.2,
      rotation: 0,
      scale: 1,
      color: '#F6E7D8',
      accentColor: '#F7C9DC',
      rarity: 'common',
      story: FURNITURE_CATALOG.nightstand.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'desk',
      nameZh: '柔光手账书桌',
      x: 1.35,
      z: -2.15,
      rotation: 0,
      scale: 1,
      color: '#EFE0CF',
      accentColor: '#D6C2F0',
      rarity: 'rare',
      story: FURNITURE_CATALOG.desk.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'chair',
      nameZh: '长耳软垫书桌椅',
      x: 1.35,
      z: -1.32,
      rotation: Math.PI,
      scale: 1,
      color: '#F9D5E5',
      accentColor: '#FFF5E8',
      rarity: 'common',
      story: FURNITURE_CATALOG.chair.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'sofa',
      nameZh: '樱花粉马卡龙沙发',
      x: -2.05,
      z: 1.15,
      rotation: Math.PI / 2,
      scale: 0.95,
      color: '#F7C9DC',
      accentColor: '#E4D3F9',
      rarity: 'dreamy',
      story: FURNITURE_CATALOG.sofa.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'coffee_table',
      nameZh: '云朵下午茶几',
      x: -0.75,
      z: 1.15,
      rotation: 0,
      scale: 0.95,
      color: '#F5DFC6',
      accentColor: '#FFF8F0',
      rarity: 'common',
      story: FURNITURE_CATALOG.coffee_table.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'floor_lamp',
      nameZh: '星月蘑菇落地灯',
      x: 2.15,
      z: -1.95,
      rotation: 0,
      scale: 1,
      color: '#FFF3C4',
      accentColor: '#C9B6E4',
      isLit: true,
      rarity: 'rare',
      story: FURNITURE_CATALOG.floor_lamp.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'plant',
      nameZh: '圆叶薄荷小盆栽',
      x: 2.15,
      z: 1.75,
      rotation: 0,
      scale: 1,
      color: '#B8E3CB',
      accentColor: '#F7C9DC',
      rarity: 'common',
      story: FURNITURE_CATALOG.plant.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'plushie',
      nameZh: '紫云长耳毛绒玩偶',
      x: 0.95,
      z: 1.85,
      rotation: -Math.PI / 4,
      scale: 1,
      color: '#C9B6E4',
      accentColor: '#F9D5E5',
      rarity: 'dreamy',
      story: FURNITURE_CATALOG.plushie.defaultStory,
    },
  ];

  const solved = solveRoomLayout(rawFurniture, 5.6, 5.6);

  return {
    id,
    userId,
    name: '星夜像素小卧室',
    width: 5.6,
    depth: 5.6,
    wallColor: '#675EA6',
    floorStyle: 'honey_wood',
    lightingMode: 'night',
    artStyle: 'cozy_wood',
    windowWall: 'back',
    windows: [{ wall: 'back', pos: -0.06, width: 1.55 }],
    doors: [{ wall: 'left', pos: 0.62, width: 0.9 }],
    sourceNote: '支持「氛围像素 / 柔雾马卡龙 / 暖木森系」多风格一键切换，点下方拍照复刻你家！',
    furniture: solved,
    createdAt: now,
    updatedAt: now,
  };
}

interface UserRow {
  id: string;
  passcode: string;
  embed_id: string;
  report_token: string;
  avatar_json: string;
  created_at: string;
}

function rowToUserProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    passcode: row.passcode,
    embedId: row.embed_id,
    reportToken: row.report_token,
    avatar: JSON.parse(row.avatar_json) as AvatarConfig,
    createdAt: row.created_at,
  };
}

export function getUserById(userId: string): UserProfile | null {
  const row = db
    .prepare('SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE id = ?')
    .get(userId) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function getUserByPasscode(passcode: string): UserProfile | null {
  const row = db
    .prepare(
      'SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE UPPER(passcode) = UPPER(?)'
    )
    .get(passcode.trim()) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function getUserByEmbedId(embedId: string): UserProfile | null {
  const clean = embedId.trim();
  if (!clean) return null;
  const row = db
    .prepare('SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE embed_id = ?')
    .get(clean) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function getUserByReportToken(token: string): UserProfile | null {
  const clean = token.trim();
  if (!clean) return null;
  const row = db
    .prepare(
      'SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE report_token = ?'
    )
    .get(clean) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function rotateUserReportToken(userId: string): UserProfile | null {
  const nextToken = generateReportToken();
  db.prepare('UPDATE users SET report_token = ? WHERE id = ?').run(nextToken, userId);
  return getUserById(userId);
}

export function rotateUserPasscode(userId: string): UserProfile | null {
  let passcode = generatePasscode();
  while (getUserByPasscode(passcode)) {
    passcode = generatePasscode();
  }
  db.prepare('UPDATE users SET passcode = ? WHERE id = ?').run(passcode, userId);
  return getUserById(userId);
}

export function ensureUser(existingUserId?: string): UserProfile {
  if (existingUserId) {
    const found = getUserById(existingUserId);
    if (found) return found;
  }

  const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
  let passcode = generatePasscode();
  while (getUserByPasscode(passcode)) {
    passcode = generatePasscode();
  }
  const embedId = generateEmbedId();
  const reportToken = generateReportToken();
  const now = new Date().toISOString();
  const avatar = { ...DEFAULT_AVATAR };

  db.prepare(
    'INSERT INTO users (id, passcode, embed_id, report_token, avatar_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, passcode, embedId, reportToken, JSON.stringify(avatar), now);

  const starterRoom = createStarterRoom(id);
  saveRoom(starterRoom);
  recordFurnitureToCollection(id, starterRoom.name, starterRoom.furniture);

  return { id, passcode, embedId, reportToken, avatar, createdAt: now };
}

export function updateUserAvatar(userId: string, avatar: AvatarConfig): UserProfile | null {
  db.prepare('UPDATE users SET avatar_json = ? WHERE id = ?').run(
    JSON.stringify(avatar),
    userId
  );
  return getUserById(userId);
}

export function saveRoom(room: RoomData): RoomData {
  const existing = db
    .prepare('SELECT id FROM rooms WHERE id = ? AND user_id = ?')
    .get(room.id, room.userId);

  const openingsJson = JSON.stringify({
    windows: room.windows ?? [],
    doors: room.doors ?? [],
  });
  const aiDebugJson = room.aiDebug ? JSON.stringify(room.aiDebug) : null;

  const now = new Date().toISOString();
  if (existing) {
    db.prepare(
      `UPDATE rooms SET
        name = ?, width = ?, depth = ?, wall_color = ?, floor_style = ?,
        lighting_mode = ?, art_style = ?, window_wall = ?, openings_json = ?, ai_debug_json = ?, source_note = ?, layout_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      room.name,
      room.width,
      room.depth,
      room.wallColor,
      room.floorStyle,
      room.lightingMode,
      room.artStyle || 'cozy_wood',
      room.windowWall,
      openingsJson,
      aiDebugJson,
      room.sourceNote ?? null,
      JSON.stringify(room.furniture),
      now,
      room.id,
      room.userId
    );
  } else {
    db.prepare(
      `INSERT INTO rooms
        (id, user_id, name, width, depth, wall_color, floor_style, lighting_mode, art_style, window_wall, openings_json, ai_debug_json, source_note, layout_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      room.id,
      room.userId,
      room.name,
      room.width,
      room.depth,
      room.wallColor,
      room.floorStyle,
      room.lightingMode,
      room.artStyle || 'cozy_wood',
      room.windowWall,
      openingsJson,
      aiDebugJson,
      room.sourceNote ?? null,
      JSON.stringify(room.furniture),
      room.createdAt || now,
      now
    );
  }

  return { ...room, updatedAt: now };
}

export function listUserRooms(userId: string): RoomData[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, name, width, depth, wall_color, floor_style, lighting_mode, art_style, window_wall, openings_json, ai_debug_json, source_note, layout_json, created_at, updated_at
       FROM rooms WHERE user_id = ? ORDER BY updated_at DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const openings = r.openings_json
      ? (JSON.parse(String(r.openings_json)) as {
          windows?: RoomData['windows'];
          doors?: RoomData['doors'];
        })
      : undefined;
    return {
      id: String(r.id),
      userId: String(r.user_id),
      name: String(r.name),
      width: Number(r.width),
      depth: Number(r.depth),
      wallColor: String(r.wall_color),
      floorStyle: r.floor_style as RoomData['floorStyle'],
      lightingMode: r.lighting_mode as RoomData['lightingMode'],
      artStyle:
        r.art_style === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood',
      windowWall: r.window_wall as RoomData['windowWall'],
      windows: openings?.windows,
      doors: openings?.doors,
      aiDebug: r.ai_debug_json
        ? (JSON.parse(String(r.ai_debug_json)) as RoomData['aiDebug'])
        : undefined,
      sourceNote: r.source_note ? String(r.source_note) : undefined,
      furniture: JSON.parse(String(r.layout_json)) as FurnitureInstance[],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });
}

export function deleteUserRoom(userId: string, roomId: string): boolean {
  const res = db
    .prepare('DELETE FROM rooms WHERE id = ? AND user_id = ?')
    .run(roomId, userId);
  return Number(res.changes) > 0;
}

export function listUserCollection(userId: string): CollectionItem[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, catalog_key, display_name, color_hex, rarity, cozy_score, story, source_room_name, count, unlocked_at
       FROM furniture_collection WHERE user_id = ? ORDER BY unlocked_at DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    catalogKey: r.catalog_key as FurnitureCatalogKey,
    displayName: String(r.display_name),
    colorHex: String(r.color_hex),
    rarity: r.rarity as Rarity,
    cozyScore: Number(r.cozy_score),
    story: String(r.story),
    sourceRoomName: String(r.source_room_name),
    count: Number(r.count),
    unlockedAt: String(r.unlocked_at),
  }));
}

export function recordFurnitureToCollection(
  userId: string,
  roomName: string,
  furniture: FurnitureInstance[]
): CollectionItem[] {
  const newlyUnlocked: CollectionItem[] = [];
  const now = new Date().toISOString();

  for (const item of furniture) {
    const def = FURNITURE_CATALOG[item.catalogKey];
    if (!def) continue;

    const existing = db
      .prepare(
        `SELECT id, count FROM furniture_collection
         WHERE user_id = ? AND catalog_key = ? AND color_hex = ?`
      )
      .get(userId, item.catalogKey, item.color) as
      | { id: string; count: number }
      | undefined;

    if (existing) {
      db.prepare('UPDATE furniture_collection SET count = count + 1 WHERE id = ?').run(
        existing.id
      );
    } else {
      const id = `col_${crypto.randomUUID().slice(0, 8)}`;
      const rarity: Rarity =
        item.rarity ??
        (def.baseCozyScore >= 28 ? 'dreamy' : def.baseCozyScore >= 20 ? 'rare' : 'common');
      const story = item.story || def.defaultStory;

      db.prepare(
        `INSERT INTO furniture_collection
          (id, user_id, catalog_key, display_name, color_hex, rarity, cozy_score, story, source_room_name, count, unlocked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        id,
        userId,
        item.catalogKey,
        item.nameZh || def.nameZh,
        item.color,
        rarity,
        def.baseCozyScore,
        story,
        roomName,
        now
      );

      newlyUnlocked.push({
        id,
        userId,
        catalogKey: item.catalogKey,
        displayName: item.nameZh || def.nameZh,
        colorHex: item.color,
        rarity,
        cozyScore: def.baseCozyScore,
        story,
        sourceRoomName: roomName,
        count: 1,
        unlockedAt: now,
      });
    }
  }

  return newlyUnlocked;
}

export function getAiCache(cacheKey: string): {
  model: string;
  rawContent: string;
  rawReasoning: string;
} | null {
  const row = db
    .prepare('SELECT model, raw_content, raw_reasoning FROM ai_cache WHERE cache_key = ?')
    .get(cacheKey) as
    | { model: string; raw_content: string; raw_reasoning: string }
    | undefined;
  if (!row) return null;
  return {
    model: row.model,
    rawContent: row.raw_content,
    rawReasoning: row.raw_reasoning,
  };
}

export function setAiCache(
  cacheKey: string,
  model: string,
  rawContent: string,
  rawReasoning: string
): void {
  db.prepare(
    `INSERT OR REPLACE INTO ai_cache (cache_key, model, raw_content, raw_reasoning, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(cacheKey, model, rawContent, rawReasoning, new Date().toISOString());
}

export function logGeneration(
  userId: string,
  provider: string,
  model: string,
  status: string,
  latencyMs: number
): void {
  db.prepare(
    `INSERT INTO generation_logs (id, user_id, provider, model, status, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `gen_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    provider,
    model,
    status,
    latencyMs,
    new Date().toISOString()
  );
}

export function saveRoomPhotos(
  roomId: string,
  photos: Array<{ wall: string; dataUrl: string }>
): void {
  db.prepare('DELETE FROM room_photos WHERE room_id = ?').run(roomId);
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO room_photos (id, room_id, wall, data_url, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const p of photos) {
    stmt.run(`ph_${crypto.randomUUID().slice(0, 8)}`, roomId, p.wall, p.dataUrl, now);
  }
}

export function listRoomPhotos(roomId: string): Array<{ wall: string; dataUrl: string }> {
  const rows = db
    .prepare('SELECT wall, data_url FROM room_photos WHERE room_id = ? ORDER BY created_at ASC')
    .all(roomId) as Array<{ wall: string; data_url: string }>;
  return rows.map((r) => ({ wall: r.wall, dataUrl: r.data_url }));
}

interface EvalRow {
  id: string;
  room_id: string;
  user_id: string;
  model: string;
  geometry_score: number;
  item_recall_score: number | null;
  position_score: number | null;
  overall_score: number;
  verdict: 'pass' | 'needs_fix' | 'fail';
  issues_json: string;
  summary: string;
  render_snapshots_json: string | null;
  user_rating: 'great' | 'ok' | 'bad' | null;
  user_reason: 'wrong_item' | 'wrong_pos' | 'missing_item' | null;
  manual_edits_count: number;
  exported_polaroid: number;
  created_at: string;
  updated_at: string;
}

function rowToEvalReport(row: EvalRow): RoomEvalReport {
  return {
    id: row.id,
    roomId: row.room_id,
    model: row.model,
    geometryScore: row.geometry_score,
    itemRecallScore: row.item_recall_score,
    positionScore: row.position_score,
    overallScore: row.overall_score,
    verdict: row.verdict,
    issues: JSON.parse(row.issues_json || '[]') as string[],
    summary: row.summary,
    sourcePhotos: listRoomPhotos(row.room_id),
    renderSnapshots: row.render_snapshots_json
      ? (JSON.parse(row.render_snapshots_json) as Array<{ label: string; dataUrl: string }>)
      : undefined,
    userRating: row.user_rating,
    userReason: row.user_reason,
    manualEditsCount: row.manual_edits_count,
    exportedPolaroid: Boolean(row.exported_polaroid),
    createdAt: row.created_at,
  };
}

export function saveEvalLog(input: {
  roomId: string;
  userId: string;
  model: string;
  geometryScore: number;
  itemRecallScore: number | null;
  positionScore: number | null;
  overallScore: number;
  verdict: 'pass' | 'needs_fix' | 'fail';
  issues: string[];
  summary: string;
  renderSnapshots?: Array<{ label: string; dataUrl: string }>;
}): RoomEvalReport {
  const existing = db
    .prepare(
      'SELECT user_rating, user_reason, manual_edits_count, exported_polaroid FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1'
    )
    .get(input.roomId) as
    | {
        user_rating: 'great' | 'ok' | 'bad' | null;
        user_reason: 'wrong_item' | 'wrong_pos' | 'missing_item' | null;
        manual_edits_count: number;
        exported_polaroid: number;
      }
    | undefined;

  const id = `eval_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO eval_logs (
      id, room_id, user_id, model, geometry_score, item_recall_score, position_score,
      overall_score, verdict, issues_json, summary, render_snapshots_json,
      user_rating, user_reason, manual_edits_count, exported_polaroid, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.roomId,
    input.userId,
    input.model,
    input.geometryScore,
    input.itemRecallScore,
    input.positionScore,
    input.overallScore,
    input.verdict,
    JSON.stringify(input.issues),
    input.summary,
    input.renderSnapshots ? JSON.stringify(input.renderSnapshots) : null,
    existing?.user_rating ?? null,
    existing?.user_reason ?? null,
    existing?.manual_edits_count ?? 0,
    existing?.exported_polaroid ?? 0,
    now,
    now
  );

  return getLatestEvalForRoom(input.roomId)!;
}

export function getLatestEvalForRoom(roomId: string): RoomEvalReport | null {
  const row = db
    .prepare('SELECT * FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(roomId) as EvalRow | undefined;
  return row ? rowToEvalReport(row) : null;
}

export function ensureEvalStub(roomId: string, userId: string): void {
  const existing = db
    .prepare('SELECT id FROM eval_logs WHERE room_id = ? LIMIT 1')
    .get(roomId);
  if (existing) return;
  saveEvalLog({
    roomId,
    userId,
    model: 'pending-eval',
    geometryScore: 100,
    itemRecallScore: null,
    positionScore: null,
    overallScore: 100,
    verdict: 'needs_fix',
    issues: [],
    summary: '尚未运行视觉对比自检',
  });
}

export function updateEvalFeedback(
  roomId: string,
  userId: string,
  patch: {
    userRating?: 'great' | 'ok' | 'bad';
    userReason?: 'wrong_item' | 'wrong_pos' | 'missing_item' | null;
    exportedPolaroid?: boolean;
  }
): RoomEvalReport {
  ensureEvalStub(roomId, userId);
  const latest = db
    .prepare('SELECT id FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(roomId) as { id: string };
  const now = new Date().toISOString();
  if (patch.userRating !== undefined) {
    db.prepare(
      'UPDATE eval_logs SET user_rating = ?, user_reason = ?, updated_at = ? WHERE id = ?'
    ).run(patch.userRating, patch.userReason ?? null, now, latest.id);
  }
  if (patch.exportedPolaroid) {
    db.prepare('UPDATE eval_logs SET exported_polaroid = 1, updated_at = ? WHERE id = ?').run(
      now,
      latest.id
    );
  }
  return getLatestEvalForRoom(roomId)!;
}

export function incrementEvalManualEdit(roomId: string, userId: string): void {
  const latest = db
    .prepare('SELECT id FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(roomId) as { id: string } | undefined;
  if (!latest) {
    ensureEvalStub(roomId, userId);
  }
  const row = db
    .prepare('SELECT id FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(roomId) as { id: string };
  db.prepare(
    'UPDATE eval_logs SET manual_edits_count = manual_edits_count + 1, updated_at = ? WHERE id = ?'
  ).run(new Date().toISOString(), row.id);
}

export function getEvalStatsSummary(userId: string) {
  return db
    .prepare(
      `SELECT
        COUNT(*) as total_evals,
        ROUND(AVG(overall_score), 1) as avg_overall_score,
        ROUND(AVG(geometry_score), 1) as avg_geometry_score,
        ROUND(AVG(item_recall_score), 1) as avg_recall_score,
        ROUND(AVG(position_score), 1) as avg_position_score,
        ROUND(AVG(manual_edits_count), 2) as avg_manual_edits,
        SUM(CASE WHEN user_rating = 'great' THEN 1 ELSE 0 END) as rated_great,
        SUM(CASE WHEN user_rating = 'ok' THEN 1 ELSE 0 END) as rated_ok,
        SUM(CASE WHEN user_rating = 'bad' THEN 1 ELSE 0 END) as rated_bad,
        SUM(exported_polaroid) as total_exports
      FROM eval_logs WHERE user_id = ?`
    )
    .get(userId) as Record<string, number | null>;
}

function normalizeAssetKey(nameZh: string): string {
  return (nameZh || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_，,。·()（）]/g, '')
    .slice(0, 32);
}

export function getCustomAsset(nameZh: string): {
  mount: 'floor' | 'wall';
  parts: ProceduralPart[];
} | null {
  const key = normalizeAssetKey(nameZh);
  if (!key) return null;
  const row = db
    .prepare('SELECT mount, parts_json FROM custom_assets WHERE asset_key = ?')
    .get(key) as { mount: string; parts_json: string } | undefined;
  if (!row) return null;
  try {
    const parts = JSON.parse(row.parts_json) as ProceduralPart[];
    if (!Array.isArray(parts) || parts.length === 0) return null;
    db.prepare(
      'UPDATE custom_assets SET hit_count = hit_count + 1, updated_at = ? WHERE asset_key = ?'
    ).run(new Date().toISOString(), key);
    return {
      mount: row.mount === 'wall' ? 'wall' : 'floor',
      parts,
    };
  } catch {
    return null;
  }
}

export function saveCustomAsset(
  nameZh: string,
  mount: 'floor' | 'wall',
  parts: ProceduralPart[]
): void {
  const key = normalizeAssetKey(nameZh);
  if (!key || !Array.isArray(parts) || parts.length === 0) return;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO custom_assets (asset_key, name_zh, mount, parts_json, hit_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(asset_key) DO UPDATE SET
       mount = excluded.mount,
       parts_json = excluded.parts_json,
       hit_count = custom_assets.hit_count + 1,
       updated_at = excluded.updated_at`
  ).run(key, nameZh.trim().slice(0, 24), mount, JSON.stringify(parts), now, now);
}
