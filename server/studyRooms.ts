import crypto from 'node:crypto';
import type {
  AvatarConfig,
  LiveActivityState,
  RoomData,
  StudyRoomData,
  StudyRoomMember,
} from '../shared/types.js';
import { db } from './db.js';
import { getActivityForEmbed } from './activityMonitor.js';
import { generateStudyRoomCode } from './security.js';

const roomSubscribers = new Map<string, Set<(room: StudyRoomData) => void>>();

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

/**
 * Strips private/debug fields before persisting or returning a study room to clients.
 */
function sanitizeRoomForStudy(room: RoomData): RoomData {
  const { aiDebug: _omitDebug, ...rest } = room;
  return rest;
}

function sanitizeMemberForClient(raw: StudyRoomMember & { passcode?: string }): StudyRoomMember {
  const { passcode: _omitPasscode, ...rest } = raw;
  const embedId = rest.embedId || `desk_${rest.userId.slice(-8)}`;
  return {
    ...rest,
    embedId,
    room: sanitizeRoomForStudy(rest.room),
  };
}

function broadcastStudyRoom(room: StudyRoomData) {
  const subs = roomSubscribers.get(room.code);
  if (!subs) return;
  for (const fn of subs) {
    try {
      fn(room);
    } catch {
      // ignore closed stream
    }
  }
}

export function getStudyRoom(rawCode: string): StudyRoomData | null {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const row = db
    .prepare('SELECT code, name, host_user_id, members_json, updated_at FROM study_rooms WHERE code = ?')
    .get(code) as
    | {
        code: string;
        name: string;
        host_user_id: string;
        members_json: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  try {
    const rawMembers = JSON.parse(row.members_json) as Array<
      StudyRoomMember & { passcode?: string }
    >;
    const hydrated = rawMembers.map((raw) => {
      const clean = sanitizeMemberForClient(raw);
      const live = getActivityForEmbed(clean.embedId);
      if (live && live.updatedAt > (clean.liveActivity?.updatedAt || 0)) {
        return { ...clean, liveActivity: live };
      }
      return clean;
    });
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

export function isStudyRoomMember(rawCode: string, userId: string): boolean {
  const room = getStudyRoom(rawCode);
  if (!room) return false;
  return room.members.some((m) => m.userId === userId);
}

function saveStudyRoom(room: StudyRoomData): StudyRoomData {
  const now = new Date().toISOString();
  const cleanMembers = room.members.map((m) => sanitizeMemberForClient(m));
  const next: StudyRoomData = { ...room, members: cleanMembers, updatedAt: now };
  db.prepare(
    `INSERT INTO study_rooms (code, name, host_user_id, members_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       name = excluded.name,
       members_json = excluded.members_json,
       updated_at = excluded.updated_at`
  ).run(next.code, next.name, next.hostUserId, JSON.stringify(next.members), now);
  broadcastStudyRoom(next);
  return next;
}

export function createStudyRoom(input: {
  name?: string;
  member: {
    userId: string;
    embedId: string;
    avatar: AvatarConfig;
    room: RoomData;
  };
}): StudyRoomData {
  let code = generateStudyRoomCode();
  for (let i = 0; i < 6; i++) {
    if (!getStudyRoom(code)) break;
    code = generateStudyRoomCode();
  }
  const now = new Date().toISOString();
  const studyRoom: StudyRoomData = {
    code,
    name: (input.name?.trim() || `${input.member.avatar.name} 的工位自习室`).slice(0, 20),
    hostUserId: input.member.userId,
    members: [
      {
        userId: input.member.userId,
        embedId: input.member.embedId,
        avatar: input.member.avatar,
        room: sanitizeRoomForStudy(input.member.room),
        liveActivity: getActivityForEmbed(input.member.embedId),
        joinedAt: now,
      },
    ],
    updatedAt: now,
  };
  return saveStudyRoom(studyRoom);
}

export function joinStudyRoom(input: {
  code: string;
  member: {
    userId: string;
    embedId: string;
    avatar: AvatarConfig;
    room: RoomData;
  };
}): StudyRoomData {
  const existing = getStudyRoom(input.code);
  if (!existing) {
    throw new Error('找不到该邀请码对应的自习室，请核对后再加入。');
  }
  const now = new Date().toISOString();
  const idx = existing.members.findIndex((m) => m.userId === input.member.userId);
  const nextMember: StudyRoomMember = {
    userId: input.member.userId,
    embedId: input.member.embedId,
    avatar: input.member.avatar,
    room: sanitizeRoomForStudy(input.member.room),
    liveActivity: getActivityForEmbed(input.member.embedId),
    joinedAt: idx >= 0 ? existing.members[idx].joinedAt : now,
  };

  const members = [...existing.members];
  if (idx >= 0) {
    members[idx] = nextMember;
  } else {
    if (members.length >= 4) {
      throw new Error('该自习室已满（最多 4 位工位搭子同屏学习）');
    }
    members.push(nextMember);
  }
  return saveStudyRoom({ ...existing, members });
}

export function leaveStudyRoom(code: string, userId: string): StudyRoomData | null {
  const existing = getStudyRoom(code);
  if (!existing) return null;
  const remaining = existing.members.filter((m) => m.userId !== userId);
  const hasRealMember = remaining.some((m) => !m.userId.startsWith('demo_'));
  if (remaining.length === 0 || !hasRealMember) {
    db.prepare('DELETE FROM study_rooms WHERE code = ?').run(existing.code);
    return null;
  }
  const nextHost =
    existing.hostUserId === userId
      ? remaining.find((m) => !m.userId.startsWith('demo_'))?.userId || remaining[0].userId
      : existing.hostUserId;
  return saveStudyRoom({ ...existing, hostUserId: nextHost, members: remaining });
}

export function kickStudyMember(
  code: string,
  actorUserId: string,
  targetUserId: string
): StudyRoomData {
  const existing = getStudyRoom(code);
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
  return saveStudyRoom({ ...existing, members: remaining });
}

export function addDemoPartnerToStudyRoom(code: string): StudyRoomData {
  const existing = getStudyRoom(code);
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

  return saveStudyRoom({
    ...existing,
    members: [...existing.members, demoMember],
  });
}

export function updateStudyMemberStatus(input: {
  code: string;
  userId: string;
  liveActivity: LiveActivityState;
}): StudyRoomData {
  const existing = getStudyRoom(input.code);
  if (!existing) throw new Error('自习室不存在');
  const members = existing.members.map((m) =>
    m.userId === input.userId ? { ...m, liveActivity: input.liveActivity } : m
  );
  return saveStudyRoom({ ...existing, members });
}

export function updateStudyRoomsForEmbedId(embedId: string, liveActivity: LiveActivityState) {
  const key = embedId.trim();
  const rows = db
    .prepare('SELECT code, name, host_user_id, members_json, updated_at FROM study_rooms')
    .all() as Array<{
    code: string;
    name: string;
    host_user_id: string;
    members_json: string;
    updated_at: string;
  }>;
  for (const row of rows) {
    try {
      const members = JSON.parse(row.members_json) as Array<
        StudyRoomMember & { passcode?: string }
      >;
      let changed = false;
      const nextMembers = members.map((raw) => {
        const clean = sanitizeMemberForClient(raw);
        if (clean.embedId === key) {
          changed = true;
          return { ...clean, liveActivity };
        }
        return clean;
      });
      if (changed) {
        saveStudyRoom({
          code: row.code,
          name: row.name,
          hostUserId: row.host_user_id,
          members: nextMembers,
          updatedAt: row.updated_at,
        });
      }
    } catch {
      // ignore malformed row
    }
  }
}

export function pokeStudyMember(input: {
  code: string;
  fromName: string;
  targetUserId: string;
  emoji: string;
  message: string;
}): StudyRoomData {
  const existing = getStudyRoom(input.code);
  if (!existing) throw new Error('自习室不存在');
  const now = Date.now();
  const safeEmoji = (input.emoji || '☕').trim().slice(0, 4);
  const safeMessage = (input.message || '递来一杯热拿铁').trim().slice(0, 32);
  const members = existing.members.map((m) =>
    m.userId === input.targetUserId
      ? {
          ...m,
          lastPoke: {
            fromName: input.fromName.slice(0, 16),
            emoji: safeEmoji,
            message: safeMessage,
            at: now,
          },
        }
      : m
  );
  return saveStudyRoom({ ...existing, members });
}

export function subscribeStudyRoom(
  rawCode: string,
  fn: (room: StudyRoomData) => void
): () => void {
  const code = normalizeCode(rawCode);
  let set = roomSubscribers.get(code);
  if (!set) {
    set = new Set();
    roomSubscribers.set(code, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) roomSubscribers.delete(code);
  };
}
