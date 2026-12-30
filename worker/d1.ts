import {
  DEFAULT_AVATAR,
  FURNITURE_CATALOG,
  type ActivityType,
  type AvatarConfig,
  type CollectionItem,
  type FurnitureCatalogKey,
  type FurnitureInstance,
  type LiveActivityState,
  type ProceduralPart,
  type Rarity,
  type RoomData,
  type RoomEvalReport,
  type StudyRoomData,
  type StudyRoomMember,
  type UserProfile,
} from '../shared/types';
import { solveRoomLayout } from '../server/layoutSolver';
import {
  generateEmbedId,
  generateHighEntropyPasscode,
  generateReportToken,
  generateStudyRoomCode,
} from './security';

const STALE_OS_HEARTBEAT_MS = 5 * 60_000;

const ACTIVITY_META: Record<ActivityType, { labelZh: string; emoji: string }> = {
  coding: { labelZh: '专注敲代码中', emoji: '💻' },
  music: { labelZh: '听歌放松中', emoji: '🎵' },
  chat: { labelZh: '聊天开会中', emoji: '💬' },
  video: { labelZh: '看视频摸鱼中', emoji: '🍿' },
  browsing: { labelZh: '冲浪查资料中', emoji: '🌐' },
  idle: { labelZh: '离开电脑打盹中', emoji: '💤' },
};

const PRIVATE_CHAT_APPS =
  /wechat|微信|feishu|lark|飞书|dingtalk|钉钉|slack|discord|telegram|qq|messages|信息|signal|whatsapp/i;
const SENSITIVE_PRIVATE_APPS =
  /1password|keychain|钥匙串|bitwarden|keepass|mail|邮件|system settings|系统设置|wallet|banking/i;

function sanitizeReportedApp(rawApp: string): { appName: string; masked: 'chat' | 'private' | null } {
  const clean = (rawApp || 'Desktop').trim().slice(0, 40);
  if (SENSITIVE_PRIVATE_APPS.test(clean)) return { appName: 'Workspace', masked: 'private' };
  if (PRIVATE_CHAT_APPS.test(clean)) return { appName: 'Chat', masked: 'chat' };
  return { appName: clean, masked: null };
}

function buildLabel(appName: string, activity: ActivityType, masked: 'chat' | 'private' | null): string {
  if (activity === 'idle') return '离开工位打盹中';
  if (masked === 'chat') return '正在沟通回复消息';
  if (masked === 'private') return '正在专注处理事务';
  const cleanApp = appName && appName !== 'Desktop' && appName !== 'Workspace' ? appName : '';
  if (!cleanApp) return ACTIVITY_META[activity].labelZh;
  switch (activity) {
    case 'coding':
      return `正在 ${cleanApp} 写代码`;
    case 'music':
      return `正在 ${cleanApp} 听歌`;
    case 'chat':
      return `正在 ${cleanApp} 沟通中`;
    case 'video':
      return `正在 ${cleanApp} 看视频`;
    case 'browsing':
      return `正在 ${cleanApp} 查资料`;
    default:
      return `正在 ${cleanApp} 忙碌中`;
  }
}

export function createStarterRoom(userId: string): RoomData {
  const now = new Date().toISOString();
  const id = `room_${crypto.randomUUID().slice(0, 8)}`;
  const deskId = `f_${crypto.randomUUID().slice(0, 6)}`;

  const rawFurniture: FurnitureInstance[] = [
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'rug',
      nameZh: '奶油绒绒工位毯',
      x: 0,
      z: -1.45,
      rotation: 0,
      scale: 0.95,
      color: '#E7D8F9',
      accentColor: '#FFF7E8',
      rarity: 'rare',
      story: FURNITURE_CATALOG.rug.defaultStory,
    },
    {
      id: deskId,
      catalogKey: 'computer_desk',
      nameZh: '原木工作书桌',
      x: 0,
      z: -2.34,
      rotation: 0,
      scale: 1.05,
      color: '#EFE4D6',
      accentColor: '#363948',
      rarity: 'rare',
      story: FURNITURE_CATALOG.computer_desk.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'chair',
      nameZh: '长耳软垫书桌椅',
      x: 0,
      z: -1.64,
      rotation: Math.PI,
      scale: 1,
      color: '#F9D5E5',
      accentColor: '#FFF5E8',
      rarity: 'common',
      story: FURNITURE_CATALOG.chair.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'laptop',
      nameZh: '工作笔记本电脑',
      x: 0.14,
      z: -2.36,
      rotation: -0.18,
      scale: 1,
      color: '#2B2D36',
      accentColor: '#A5D8FF',
      onSurfaceId: deskId,
      rarity: 'rare',
      story: FURNITURE_CATALOG.laptop.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'mug',
      nameZh: '续命咖啡杯',
      x: -0.34,
      z: -2.24,
      rotation: 0,
      scale: 1,
      color: '#FFFDF7',
      accentColor: '#A67B5B',
      onSurfaceId: deskId,
      rarity: 'common',
      story: FURNITURE_CATALOG.mug.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'table_lamp',
      nameZh: '暖光护眼台灯',
      x: -0.46,
      z: -2.46,
      rotation: 0,
      scale: 0.9,
      color: '#FCE3EC',
      accentColor: '#FFF3C4',
      isLit: true,
      onSurfaceId: deskId,
      rarity: 'common',
      story: FURNITURE_CATALOG.table_lamp.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'plant',
      nameZh: '桌面小绿植',
      x: 0.46,
      z: -2.42,
      rotation: 0,
      scale: 0.72,
      color: '#9ED6B2',
      accentColor: '#F3D2B3',
      onSurfaceId: deskId,
      rarity: 'common',
      story: FURNITURE_CATALOG.plant.defaultStory,
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'pet_bed',
      nameZh: '甜甜圈宠物窝',
      x: 1.05,
      z: -0.65,
      rotation: 0,
      scale: 1,
      color: '#FFF0CC',
      accentColor: '#F9D5E5',
      rarity: 'common',
      story: FURNITURE_CATALOG.pet_bed.defaultStory,
    },
  ];

  const solved = solveRoomLayout(rawFurniture, 5.6, 5.6);

  return {
    id,
    userId,
    name: '暖木治愈专属工位',
    width: 5.6,
    depth: 5.6,
    wallColor: '#F2EFEA',
    floorStyle: 'cream_wood',
    lightingMode: 'day',
    artStyle: 'cozy_wood',
    windowWall: 'back',
    windows: [{ wall: 'north', pos: 0, width: 1.8 }],
    doors: [],
    sourceNote: '点击下方「单图复刻工位」上传你的真实书桌照片即可 1:1 复刻！',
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

function rowToUser(row: UserRow): UserProfile {
  return {
    id: row.id,
    passcode: row.passcode,
    embedId: row.embed_id,
    reportToken: row.report_token,
    avatar: JSON.parse(row.avatar_json) as AvatarConfig,
    createdAt: row.created_at,
  };
}

export async function getUserById(db: D1Database, userId: string): Promise<UserProfile | null> {
  const row = await db
    .prepare('SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE id = ?')
    .bind(userId)
    .first<UserRow>();
  return row ? rowToUser(row) : null;
}

export async function getUserByPasscode(db: D1Database, passcode: string): Promise<UserProfile | null> {
  const row = await db
    .prepare(
      'SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE UPPER(passcode) = UPPER(?)'
    )
    .bind(passcode.trim())
    .first<UserRow>();
  return row ? rowToUser(row) : null;
}

export async function getUserByEmbedId(db: D1Database, embedId: string): Promise<UserProfile | null> {
  const clean = embedId.trim();
  if (!clean) return null;
  const row = await db
    .prepare('SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE embed_id = ?')
    .bind(clean)
    .first<UserRow>();
  return row ? rowToUser(row) : null;
}

export async function getUserByReportToken(db: D1Database, token: string): Promise<UserProfile | null> {
  const clean = token.trim();
  if (!clean) return null;
  const row = await db
    .prepare(
      'SELECT id, passcode, embed_id, report_token, avatar_json, created_at FROM users WHERE report_token = ?'
    )
    .bind(clean)
    .first<UserRow>();
  return row ? rowToUser(row) : null;
}

export async function ensureUser(db: D1Database, existingUserId?: string): Promise<UserProfile> {
  if (existingUserId) {
    const found = await getUserById(db, existingUserId);
    if (found) return found;
  }

  const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const passcode = generateHighEntropyPasscode();
  const embedId = generateEmbedId();
  const reportToken = generateReportToken();
  const now = new Date().toISOString();
  const avatar: AvatarConfig = { ...DEFAULT_AVATAR };

  await db
    .prepare(
      'INSERT INTO users (id, passcode, embed_id, report_token, avatar_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(id, passcode, embedId, reportToken, JSON.stringify(avatar), now)
    .run();

  const starterRoom = createStarterRoom(id);
  await saveRoom(db, starterRoom);
  await recordFurnitureToCollection(db, id, starterRoom.name, starterRoom.furniture);

  return { id, passcode, embedId, reportToken, avatar, createdAt: now };
}

export async function updateUserAvatar(
  db: D1Database,
  userId: string,
  avatar: AvatarConfig
): Promise<UserProfile | null> {
  await db
    .prepare('UPDATE users SET avatar_json = ? WHERE id = ?')
    .bind(JSON.stringify(avatar), userId)
    .run();
  return getUserById(db, userId);
}

export async function rotateUserReportToken(
  db: D1Database,
  userId: string
): Promise<UserProfile | null> {
  const nextToken = generateReportToken();
  await db
    .prepare('UPDATE users SET report_token = ? WHERE id = ?')
    .bind(nextToken, userId)
    .run();
  return getUserById(db, userId);
}

export async function rotateUserPasscode(
  db: D1Database,
  userId: string
): Promise<UserProfile | null> {
  const nextPasscode = generateHighEntropyPasscode();
  await db
    .prepare('UPDATE users SET passcode = ? WHERE id = ?')
    .bind(nextPasscode, userId)
    .run();
  return getUserById(db, userId);
}

export async function saveRoom(db: D1Database, room: RoomData): Promise<RoomData> {
  const existing = await db
    .prepare('SELECT id FROM rooms WHERE id = ? AND user_id = ?')
    .bind(room.id, room.userId)
    .first<{ id: string }>();

  const openingsJson = JSON.stringify({
    windows: room.windows ?? [],
    doors: room.doors ?? [],
  });
  const aiDebugJson = room.aiDebug ? JSON.stringify(room.aiDebug) : null;
  const now = new Date().toISOString();

  if (existing) {
    await db
      .prepare(
        `UPDATE rooms SET
          name = ?, width = ?, depth = ?, wall_color = ?, floor_style = ?,
          lighting_mode = ?, art_style = ?, window_wall = ?, openings_json = ?, ai_debug_json = ?, source_note = ?, layout_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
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
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO rooms
          (id, user_id, name, width, depth, wall_color, floor_style, lighting_mode, art_style, window_wall, openings_json, ai_debug_json, source_note, layout_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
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
      )
      .run();
  }

  return { ...room, updatedAt: now };
}

export async function listUserRooms(db: D1Database, userId: string): Promise<RoomData[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, name, width, depth, wall_color, floor_style, lighting_mode, art_style, window_wall, openings_json, ai_debug_json, source_note, layout_json, created_at, updated_at
       FROM rooms WHERE user_id = ? ORDER BY updated_at DESC`
    )
    .bind(userId)
    .all<Record<string, unknown>>();

  return (results || []).map((r) => {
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
      artStyle: r.art_style === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood',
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

export async function deleteUserRoom(
  db: D1Database,
  userId: string,
  roomId: string
): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM rooms WHERE id = ? AND user_id = ?')
    .bind(roomId, userId)
    .run();
  return (res.meta?.changes || 0) > 0;
}

export async function listUserCollection(
  db: D1Database,
  userId: string
): Promise<CollectionItem[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, catalog_key, display_name, color_hex, rarity, cozy_score, story, source_room_name, count, unlocked_at
       FROM furniture_collection WHERE user_id = ? ORDER BY unlocked_at DESC`
    )
    .bind(userId)
    .all<Record<string, unknown>>();

  return (results || []).map((r) => ({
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

export async function recordFurnitureToCollection(
  db: D1Database,
  userId: string,
  roomName: string,
  furniture: FurnitureInstance[]
): Promise<CollectionItem[]> {
  const newlyUnlocked: CollectionItem[] = [];
  const now = new Date().toISOString();

  for (const item of furniture) {
    const def = FURNITURE_CATALOG[item.catalogKey];
    if (!def) continue;

    const existing = await db
      .prepare(
        `SELECT id, count FROM furniture_collection
         WHERE user_id = ? AND catalog_key = ? AND color_hex = ?`
      )
      .bind(userId, item.catalogKey, item.color)
      .first<{ id: string; count: number }>();

    if (existing) {
      await db
        .prepare('UPDATE furniture_collection SET count = count + 1 WHERE id = ?')
        .bind(existing.id)
        .run();
    } else {
      const id = `col_${crypto.randomUUID().slice(0, 8)}`;
      const rarity: Rarity =
        item.rarity ??
        (def.baseCozyScore >= 28 ? 'dreamy' : def.baseCozyScore >= 20 ? 'rare' : 'common');
      const story = item.story || def.defaultStory;

      await db
        .prepare(
          `INSERT INTO furniture_collection
            (id, user_id, catalog_key, display_name, color_hex, rarity, cozy_score, story, source_room_name, count, unlocked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(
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
        )
        .run();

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

export async function getAiCache(
  db: D1Database,
  cacheKey: string
): Promise<{ model: string; rawContent: string; rawReasoning: string } | null> {
  const row = await db
    .prepare('SELECT model, raw_content, raw_reasoning FROM ai_cache WHERE cache_key = ?')
    .bind(cacheKey)
    .first<{ model: string; raw_content: string; raw_reasoning: string }>();
  if (!row) return null;
  return {
    model: row.model,
    rawContent: row.raw_content,
    rawReasoning: row.raw_reasoning,
  };
}

export async function setAiCache(
  db: D1Database,
  cacheKey: string,
  model: string,
  rawContent: string,
  rawReasoning: string
): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO ai_cache (cache_key, model, raw_content, raw_reasoning, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(cacheKey, model, rawContent, rawReasoning, new Date().toISOString())
    .run();
}

export async function logGeneration(
  db: D1Database,
  userId: string,
  provider: string,
  model: string,
  status: string,
  latencyMs: number
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO generation_logs (id, user_id, provider, model, status, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `gen_${crypto.randomUUID().slice(0, 8)}`,
      userId,
      provider,
      model,
      status,
      latencyMs,
      new Date().toISOString()
    )
    .run();
}

export async function saveRoomPhotos(
  db: D1Database,
  roomId: string,
  photos: Array<{ wall: string; dataUrl: string }>
): Promise<void> {
  await db.prepare('DELETE FROM room_photos WHERE room_id = ?').bind(roomId).run();
  const now = new Date().toISOString();
  for (const p of photos) {
    await db
      .prepare(
        `INSERT INTO room_photos (id, room_id, wall, data_url, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(`ph_${crypto.randomUUID().slice(0, 8)}`, roomId, p.wall, p.dataUrl, now)
      .run();
  }
}

export async function listRoomPhotos(
  db: D1Database,
  roomId: string
): Promise<Array<{ wall: string; dataUrl: string }>> {
  const { results } = await db
    .prepare('SELECT wall, data_url FROM room_photos WHERE room_id = ? ORDER BY created_at ASC')
    .bind(roomId)
    .all<{ wall: string; data_url: string }>();
  return (results || []).map((r) => ({ wall: r.wall, dataUrl: r.data_url }));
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

export async function getLatestEvalForRoom(
  db: D1Database,
  roomId: string
): Promise<RoomEvalReport | null> {
  const row = await db
    .prepare('SELECT * FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(roomId)
    .first<EvalRow>();
  if (!row) return null;
  const sourcePhotos = await listRoomPhotos(db, row.room_id);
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
    sourcePhotos,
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

export async function saveEvalLog(
  db: D1Database,
  input: {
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
  }
): Promise<RoomEvalReport> {
  const existing = await db
    .prepare(
      'SELECT user_rating, user_reason, manual_edits_count, exported_polaroid FROM eval_logs WHERE room_id = ? ORDER BY created_at DESC LIMIT 1'
    )
    .bind(input.roomId)
    .first<{
      user_rating: 'great' | 'ok' | 'bad' | null;
      user_reason: 'wrong_item' | 'wrong_pos' | 'missing_item' | null;
      manual_edits_count: number;
      exported_polaroid: number;
    }>();

  const id = `eval_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO eval_logs (
        id, room_id, user_id, model, geometry_score, item_recall_score, position_score,
        overall_score, verdict, issues_json, summary, render_snapshots_json,
        user_rating, user_reason, manual_edits_count, exported_polaroid, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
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
    )
    .run();

  return (await getLatestEvalForRoom(db, input.roomId))!;
}

export async function getEvalStatsSummary(
  db: D1Database,
  userId: string
): Promise<Record<string, number | null>> {
  const row = await db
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
    .bind(userId)
    .first<Record<string, number | null>>();
  return row || {};
}

function normalizeAssetKey(nameZh: string): string {
  return (nameZh || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_，,。·()（）]/g, '')
    .slice(0, 32);
}

export async function getCustomAsset(
  db: D1Database,
  nameZh: string
): Promise<{ mount: 'floor' | 'wall'; parts: ProceduralPart[] } | null> {
  const key = normalizeAssetKey(nameZh);
  if (!key) return null;
  const row = await db
    .prepare('SELECT mount, parts_json FROM custom_assets WHERE asset_key = ?')
    .bind(key)
    .first<{ mount: string; parts_json: string }>();
  if (!row) return null;
  try {
    const parts = JSON.parse(row.parts_json) as ProceduralPart[];
    if (!Array.isArray(parts) || parts.length === 0) return null;
    await db
      .prepare('UPDATE custom_assets SET hit_count = hit_count + 1, updated_at = ? WHERE asset_key = ?')
      .bind(new Date().toISOString(), key)
      .run();
    return { mount: row.mount === 'wall' ? 'wall' : 'floor', parts };
  } catch {
    return null;
  }
}

export async function saveCustomAsset(
  db: D1Database,
  nameZh: string,
  mount: 'floor' | 'wall',
  parts: ProceduralPart[]
): Promise<void> {
  const key = normalizeAssetKey(nameZh);
  if (!key || !Array.isArray(parts) || parts.length === 0) return;
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO custom_assets (asset_key, name_zh, mount, parts_json, hit_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(asset_key) DO UPDATE SET
         mount = excluded.mount,
         parts_json = excluded.parts_json,
         hit_count = custom_assets.hit_count + 1,
         updated_at = excluded.updated_at`
    )
    .bind(key, nameZh.trim().slice(0, 24), mount, JSON.stringify(parts), now, now)
    .run();
}

// === D1-Backed Live Activity Status (shared globally across all Workers edge nodes!) ===
export async function reportActivityForEmbedD1(
  db: D1Database,
  embedId: string,
  payload: {
    activity?: ActivityType;
    appName?: string;
    labelZh?: string;
    emoji?: string;
    idleSeconds?: number;
    source?: 'os' | 'manual';
  }
): Promise<LiveActivityState> {
  const key = embedId.trim();
  const idleSeconds = Math.max(0, Math.min(86400, Number(payload.idleSeconds) || 0));
  const { appName, masked } = sanitizeReportedApp(payload.appName || 'Workspace');
  const validActs: ActivityType[] = ['coding', 'music', 'chat', 'video', 'browsing', 'idle'];
  const activity: ActivityType =
    idleSeconds >= 180
      ? 'idle'
      : masked === 'chat'
        ? 'chat'
        : validActs.includes(payload.activity as ActivityType)
          ? (payload.activity as ActivityType)
          : 'coding';
  const meta = ACTIVITY_META[activity];
  const labelZh =
    masked !== null
      ? buildLabel(appName, activity, masked)
      : (payload.labelZh && payload.labelZh.trim().slice(0, 40)) ||
        buildLabel(appName, activity, null);
  const emoji = (payload.emoji && payload.emoji.trim().slice(0, 4)) || meta.emoji;
  const source: 'os' | 'manual' = payload.source === 'manual' ? 'manual' : 'os';
  const updatedAt = Date.now();

  await db
    .prepare(
      `INSERT INTO user_activity (embed_id, activity, app_name, label_zh, emoji, idle_seconds, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(embed_id) DO UPDATE SET
         activity = excluded.activity,
         app_name = excluded.app_name,
         label_zh = excluded.label_zh,
         emoji = excluded.emoji,
         idle_seconds = excluded.idle_seconds,
         source = excluded.source,
         updated_at = excluded.updated_at`
    )
    .bind(key, activity, appName, labelZh, emoji, idleSeconds, source, updatedAt)
    .run();

  return { activity, appName, labelZh, emoji, idleSeconds, source, updatedAt };
}

export async function getActivityForEmbedD1(
  db: D1Database,
  embedId: string
): Promise<LiveActivityState> {
  const now = Date.now();
  const row = await db
    .prepare(
      'SELECT activity, app_name, label_zh, emoji, idle_seconds, source, updated_at FROM user_activity WHERE embed_id = ?'
    )
    .bind(embedId.trim())
    .first<{
      activity: ActivityType;
      app_name: string;
      label_zh: string;
      emoji: string;
      idle_seconds: number;
      source: 'os' | 'manual';
      updated_at: number;
    }>();

  if (!row) {
    return {
      activity: 'idle',
      appName: 'Offline',
      labelZh: '休息中',
      emoji: '💤',
      idleSeconds: 0,
      updatedAt: now,
      source: 'os',
    };
  }

  if (row.source === 'os' && now - row.updated_at > STALE_OS_HEARTBEAT_MS) {
    return {
      activity: 'idle',
      appName: 'Offline',
      labelZh: '休息中',
      emoji: '💤',
      idleSeconds: Math.floor((now - row.updated_at) / 1000),
      updatedAt: row.updated_at,
      source: 'os',
    };
  }

  return {
    activity: row.activity,
    appName: row.app_name,
    labelZh: row.label_zh,
    emoji: row.emoji,
    idleSeconds: row.idle_seconds,
    source: row.source,
    updatedAt: row.updated_at,
  };
}

// === D1-Backed Co-Working Study Rooms ===
function normalizeStudyCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function sanitizeRoomForStudy(room: RoomData): RoomData {
  const { aiDebug: _omitDebug, ...rest } = room;
  return rest;
}

function sanitizeMember(raw: StudyRoomMember & { passcode?: string }): StudyRoomMember {
  const { passcode: _omit, ...rest } = raw;
  return {
    ...rest,
    embedId: rest.embedId || `desk_${rest.userId.slice(-8)}`,
    room: sanitizeRoomForStudy(rest.room),
  };
}

export async function getStudyRoomD1(
  db: D1Database,
  rawCode: string
): Promise<StudyRoomData | null> {
  const code = normalizeStudyCode(rawCode);
  if (!code) return null;
  const row = await db
    .prepare('SELECT code, name, host_user_id, members_json, updated_at FROM study_rooms WHERE code = ?')
    .bind(code)
    .first<{
      code: string;
      name: string;
      host_user_id: string;
      members_json: string;
      updated_at: string;
    }>();
  if (!row) return null;
  try {
    const rawMembers = JSON.parse(row.members_json) as Array<StudyRoomMember & { passcode?: string }>;
    const hydrated = await Promise.all(
      rawMembers.map(async (raw) => {
        const clean = sanitizeMember(raw);
        if (!clean.userId.startsWith('demo_')) {
          const live = await getActivityForEmbedD1(db, clean.embedId);
          if (live.updatedAt > (clean.liveActivity?.updatedAt || 0)) {
            return { ...clean, liveActivity: live };
          }
        }
        return clean;
      })
    );
    return {
      code: row.code,
      name: row.name,
      hostUserId: row.host_user_id,
      members: hydrated,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

async function saveStudyRoomD1(db: D1Database, room: StudyRoomData): Promise<StudyRoomData> {
  const now = new Date().toISOString();
  const cleanMembers = room.members.map((m) => sanitizeMember(m));
  const next: StudyRoomData = { ...room, members: cleanMembers, updatedAt: now };
  await db
    .prepare(
      `INSERT INTO study_rooms (code, name, host_user_id, members_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         name = excluded.name,
         host_user_id = excluded.host_user_id,
         members_json = excluded.members_json,
         updated_at = excluded.updated_at`
    )
    .bind(next.code, next.name, next.hostUserId, JSON.stringify(next.members), now)
    .run();
  return next;
}

export async function createStudyRoomD1(
  db: D1Database,
  input: {
    name?: string;
    member: { userId: string; embedId: string; avatar: AvatarConfig; room: RoomData };
  }
): Promise<StudyRoomData> {
  let code = generateStudyRoomCode();
  for (let i = 0; i < 6; i++) {
    if (!(await getStudyRoomD1(db, code))) break;
    code = generateStudyRoomCode();
  }
  const now = new Date().toISOString();
  const liveActivity = await getActivityForEmbedD1(db, input.member.embedId);
  return saveStudyRoomD1(db, {
    code,
    name: (input.name?.trim() || `${input.member.avatar.name} 的工位自习室`).slice(0, 20),
    hostUserId: input.member.userId,
    members: [
      {
        userId: input.member.userId,
        embedId: input.member.embedId,
        avatar: input.member.avatar,
        room: sanitizeRoomForStudy(input.member.room),
        liveActivity,
        joinedAt: now,
      },
    ],
    updatedAt: now,
  });
}

export async function joinStudyRoomD1(
  db: D1Database,
  input: {
    code: string;
    member: { userId: string; embedId: string; avatar: AvatarConfig; room: RoomData };
  }
): Promise<StudyRoomData> {
  const existing = await getStudyRoomD1(db, input.code);
  if (!existing) throw new Error('找不到该邀请码对应的自习室，请核对后再加入。');

  const now = new Date().toISOString();
  const liveActivity = await getActivityForEmbedD1(db, input.member.embedId);
  const idx = existing.members.findIndex((m) => m.userId === input.member.userId);
  const nextMember: StudyRoomMember = {
    userId: input.member.userId,
    embedId: input.member.embedId,
    avatar: input.member.avatar,
    room: sanitizeRoomForStudy(input.member.room),
    liveActivity,
    joinedAt: idx >= 0 ? existing.members[idx].joinedAt : now,
  };

  const members = [...existing.members];
  if (idx >= 0) {
    members[idx] = nextMember;
  } else {
    if (members.length >= 4) throw new Error('该自习室已满（最多 4 位工位搭子同屏学习）');
    members.push(nextMember);
  }
  return saveStudyRoomD1(db, { ...existing, members });
}

export async function leaveStudyRoomD1(
  db: D1Database,
  code: string,
  userId: string
): Promise<StudyRoomData | null> {
  const existing = await getStudyRoomD1(db, code);
  if (!existing) return null;
  const remaining = existing.members.filter((m) => m.userId !== userId);
  const hasReal = remaining.some((m) => !m.userId.startsWith('demo_'));
  if (remaining.length === 0 || !hasReal) {
    await db.prepare('DELETE FROM study_rooms WHERE code = ?').bind(existing.code).run();
    return null;
  }
  const nextHost =
    existing.hostUserId === userId
      ? remaining.find((m) => !m.userId.startsWith('demo_'))?.userId || remaining[0].userId
      : existing.hostUserId;
  return saveStudyRoomD1(db, { ...existing, hostUserId: nextHost, members: remaining });
}

export async function kickStudyMemberD1(
  db: D1Database,
  code: string,
  actorUserId: string,
  targetUserId: string
): Promise<StudyRoomData> {
  const existing = await getStudyRoomD1(db, code);
  if (!existing) throw new Error('自习室不存在');
  if (!existing.members.some((m) => m.userId === actorUserId)) {
    throw new Error('你尚未加入该自习室');
  }
  if (actorUserId === targetUserId) {
    throw new Error('请使用退出自习室按钮离开');
  }
  const isHost = existing.hostUserId === actorUserId;
  const isDemo = targetUserId.startsWith('demo_');
  if (!isHost && !isDemo) {
    throw new Error('仅房主可将其他好友移出自习室');
  }
  if (!existing.members.some((m) => m.userId === targetUserId)) {
    throw new Error('该成员已不在自习室中');
  }
  const remaining = existing.members.filter((m) => m.userId !== targetUserId);
  return saveStudyRoomD1(db, { ...existing, members: remaining });
}

export async function addDemoPartnerToStudyRoomD1(
  db: D1Database,
  code: string
): Promise<StudyRoomData> {
  const existing = await getStudyRoomD1(db, code);
  if (!existing) throw new Error('自习室不存在');
  if (existing.members.length >= 4) throw new Error('自习室工位已满（最多 4 人）');

  const demoId = `demo_${crypto.randomUUID().slice(0, 6)}`;
  const now = new Date().toISOString();
  const deskId = `f_demo_desk_${demoId}`;
  const demoRoom: RoomData = {
    id: `room_${demoId}`,
    userId: demoId,
    name: '搭子的暖木工位',
    width: 5.6,
    depth: 5.6,
    wallColor: '#EFECE6',
    floorStyle: 'cream_wood',
    lightingMode: 'day',
    artStyle: 'cozy_wood',
    windowWall: 'back',
    furniture: [
      {
        id: deskId,
        catalogKey: 'computer_desk',
        nameZh: '原木工作桌',
        x: 0,
        z: -2.34,
        rotation: 0,
        scale: 1.05,
        color: '#E8D5BE',
        accentColor: '#363948',
      },
      {
        id: `f_demo_chair_${demoId}`,
        catalogKey: 'chair',
        nameZh: '奶油工作椅',
        x: 0,
        z: -1.64,
        rotation: Math.PI,
        scale: 1,
        color: '#F4D4E4',
        accentColor: '#FFF5E8',
      },
      {
        id: `f_demo_mon_${demoId}`,
        catalogKey: 'monitor',
        nameZh: '外接显示器',
        x: 0.05,
        z: -2.48,
        rotation: 0,
        scale: 1,
        color: '#2B2D38',
        accentColor: '#A5D8FF',
        onSurfaceId: deskId,
      },
      {
        id: `f_demo_mug_${demoId}`,
        catalogKey: 'mug',
        nameZh: '拿铁咖啡杯',
        x: -0.42,
        z: -2.22,
        rotation: 0,
        scale: 1,
        color: '#FFF6EA',
        accentColor: '#A67B5B',
        onSurfaceId: deskId,
      },
      {
        id: `f_demo_plant_${demoId}`,
        catalogKey: 'plant',
        nameZh: '桌面小绿植',
        x: 0.5,
        z: -2.4,
        rotation: 0,
        scale: 0.72,
        color: '#9ED6B2',
        accentColor: '#F3D2B3',
        onSurfaceId: deskId,
      },
      {
        id: `f_demo_lamp_${demoId}`,
        catalogKey: 'table_lamp',
        nameZh: '暖光护眼灯',
        x: -0.5,
        z: -2.46,
        rotation: 0,
        scale: 0.9,
        color: '#FCE3EC',
        accentColor: '#FFF3C4',
        isLit: true,
        onSurfaceId: deskId,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const partnerPresets = [
    {
      name: '小满同学',
      earStyle: 'bear' as const,
      furColor: '#F2C6A0',
      dressColor: '#CBEAD9',
      accentColor: '#FFF3C4',
      labelZh: '🍅 正在番茄钟写论文 (22m)',
      emoji: '🍅',
      pet: {
        id: `pet_${demoId}`,
        type: 'cat' as const,
        name: '奶牛',
        color: '#2B2B30',
        secondaryColor: '#FFFFFF',
        accentColor: '#2B2B30',
        pattern: 'tuxedo' as const,
        earShape: 'pointy' as const,
        tailStyle: 'long' as const,
        bodyBuild: 'chubby' as const,
      },
    },
    {
      name: '阿柚',
      earStyle: 'beret' as const,
      furColor: '#B8D8F8',
      dressColor: '#FCE1B6',
      accentColor: '#F9D5E5',
      labelZh: '🎨 正在 Figma 画交互稿',
      emoji: '🎨',
      pet: {
        id: `pet_${demoId}`,
        type: 'dog' as const,
        name: '布丁',
        color: '#DE9B58',
        secondaryColor: '#FFF9F2',
        accentColor: '#8C5E35',
        pattern: 'bicolor' as const,
        earShape: 'pointy' as const,
        tailStyle: 'short_bob' as const,
        bodyBuild: 'long_corgi' as const,
      },
    },
  ];
  const preset = partnerPresets[existing.members.length % partnerPresets.length];

  const demoMember: StudyRoomMember = {
    userId: demoId,
    embedId: `desk_${demoId}`,
    avatar: {
      name: preset.name,
      earStyle: preset.earStyle,
      furColor: preset.furColor,
      dressColor: preset.dressColor,
      accentColor: preset.accentColor,
      petType: preset.pet.type,
      petColor: preset.pet.color,
      pets: [preset.pet],
    },
    room: demoRoom,
    liveActivity: {
      activity: 'coding',
      appName: 'Focus',
      labelZh: preset.labelZh,
      emoji: preset.emoji,
      idleSeconds: 0,
      updatedAt: Date.now(),
      source: 'manual',
    },
    joinedAt: now,
  };

  return saveStudyRoomD1(db, {
    ...existing,
    members: [...existing.members, demoMember],
  });
}

export async function updateStudyMemberStatusD1(
  db: D1Database,
  input: { code: string; userId: string; liveActivity: LiveActivityState }
): Promise<StudyRoomData> {
  const existing = await getStudyRoomD1(db, input.code);
  if (!existing) throw new Error('自习室不存在');
  const members = existing.members.map((m) =>
    m.userId === input.userId ? { ...m, liveActivity: input.liveActivity } : m
  );
  return saveStudyRoomD1(db, { ...existing, members });
}

export async function pokeStudyMemberD1(
  db: D1Database,
  input: { code: string; fromName: string; targetUserId: string; emoji: string; message: string }
): Promise<StudyRoomData> {
  const existing = await getStudyRoomD1(db, input.code);
  if (!existing) throw new Error('自习室不存在');
  const now = Date.now();
  const members = existing.members.map((m) =>
    m.userId === input.targetUserId
      ? {
          ...m,
          lastPoke: {
            fromName: input.fromName.slice(0, 16),
            emoji: (input.emoji || '☕').trim().slice(0, 4),
            message: (input.message || '递来一杯热拿铁').trim().slice(0, 32),
            at: now,
          },
        }
      : m
  );
  return saveStudyRoomD1(db, { ...existing, members });
}
