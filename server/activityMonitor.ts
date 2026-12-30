import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ActivityType, LiveActivityState } from '../shared/types.js';

const execFileAsync = promisify(execFile);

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

const MAX_EMBED_ENTRIES = 5000;
const STALE_OS_HEARTBEAT_MS = 5 * 60_000;
const ENTRY_TTL_MS = 24 * 60 * 60_000;

export function isLocalOsMonitorEnabled(): boolean {
  if (process.env.ENABLE_LOCAL_OS_MONITOR === 'true') return true;
  if (process.env.ENABLE_LOCAL_OS_MONITOR === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

function sanitizeAppName(rawApp: string): { appName: string; masked: 'chat' | 'private' | null } {
  const clean = (rawApp || 'Desktop').trim().slice(0, 40);
  if (SENSITIVE_PRIVATE_APPS.test(clean)) {
    return { appName: 'Workspace', masked: 'private' };
  }
  if (PRIVATE_CHAT_APPS.test(clean)) {
    return { appName: 'Chat', masked: 'chat' };
  }
  return { appName: clean, masked: null };
}

function buildActivityLabel(appName: string, activity: ActivityType, masked: 'chat' | 'private' | null): string {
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

function classifyApp(appName: string, idleSeconds: number, masked: 'chat' | 'private' | null): ActivityType {
  if (idleSeconds >= 180) return 'idle';
  if (masked === 'chat') return 'chat';
  if (masked === 'private') return 'coding';
  const lower = appName.toLowerCase();

  if (
    /code|cursor|xcode|webstorm|intellij|pycharm|goland|terminal|iterm|warp|alacritty|zed|antigravity|windsurf|sublime|vim|neovim|obsidian|notion/.test(
      lower
    )
  ) {
    return 'coding';
  }
  if (/music|spotify|netease|qqmusic|qq 音乐|网易云|kugou|foobar|vlc|itunes/.test(lower)) {
    return 'music';
  }
  if (/zoom|teams|tencent meeting|腾讯会议|meet/.test(lower)) {
    return 'chat';
  }
  if (/bilibili|youtube|netflix|iina|quicktime|tv|douyin|抖音|iqiyi|youku/.test(lower)) {
    return 'video';
  }
  if (/chrome|safari|firefox|arc|edge|brave|dia/.test(lower)) {
    return 'browsing';
  }
  return 'coding';
}

async function readMacFrontmostApp(): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'osascript',
      [
        '-e',
        'tell application "System Events" to get name of first application process whose frontmost is true',
      ],
      { timeout: 1500 }
    );
    return stdout.trim() || 'Desktop';
  } catch {
    return 'Desktop';
  }
}

async function readMacIdleSeconds(): Promise<number> {
  try {
    const { stdout } = await execFileAsync('ioreg', ['-c', 'IOHIDSystem'], { timeout: 1500 });
    const match = stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/);
    if (match) {
      return Math.floor(Number(match[1]) / 1e9);
    }
  } catch {
    // ignore
  }
  return 0;
}

let localOsState: LiveActivityState = {
  activity: 'coding',
  appName: 'Workspace',
  labelZh: ACTIVITY_META.coding.labelZh,
  emoji: ACTIVITY_META.coding.emoji,
  idleSeconds: 0,
  updatedAt: Date.now(),
  source: 'os',
};

let pollingStarted = false;
const localOsListeners = new Set<(state: LiveActivityState) => void>();
const embedActivityMap = new Map<string, LiveActivityState>();
const embedManualUntilMap = new Map<string, number>();
const embedListeners = new Map<string, Set<(state: LiveActivityState) => void>>();

function pruneEmbedMapIfNeeded() {
  if (embedActivityMap.size < MAX_EMBED_ENTRIES) return;
  const cutoff = Date.now() - ENTRY_TTL_MS;
  for (const [k, v] of embedActivityMap.entries()) {
    if (v.updatedAt < cutoff) {
      embedActivityMap.delete(k);
      embedManualUntilMap.delete(k);
    }
  }
  // If still full, evict oldest entries
  while (embedActivityMap.size >= MAX_EMBED_ENTRIES) {
    const firstKey = embedActivityMap.keys().next().value;
    if (!firstKey) break;
    embedActivityMap.delete(firstKey);
    embedManualUntilMap.delete(firstKey);
  }
}

function notifyEmbedListeners(embedId: string, state: LiveActivityState) {
  const subs = embedListeners.get(embedId);
  if (!subs) return;
  for (const fn of subs) {
    try {
      fn(state);
    } catch {
      // ignore closed stream
    }
  }
}

function broadcastLocalOs(next: LiveActivityState) {
  localOsState = next;
  for (const fn of localOsListeners) {
    try {
      fn(next);
    } catch {
      // ignore closed listener
    }
  }
  // In local dev mode, also forward local Mac updates to embed listeners that have no active remote/manual state
  const now = Date.now();
  for (const [embedId] of embedListeners.entries()) {
    const manualUntil = embedManualUntilMap.get(embedId) || 0;
    if (now < manualUntil) continue;
    const remote = embedActivityMap.get(embedId);
    const hasFreshRemote = remote && remote.source === 'os' && now - remote.updatedAt < STALE_OS_HEARTBEAT_MS;
    if (!hasFreshRemote) {
      notifyEmbedListeners(embedId, next);
    }
  }
}

export function reportActivityForEmbed(
  embedId: string,
  payload: {
    activity?: ActivityType;
    appName?: string;
    labelZh?: string;
    emoji?: string;
    idleSeconds?: number;
    source?: 'os' | 'manual';
  }
): LiveActivityState {
  pruneEmbedMapIfNeeded();
  const key = embedId.trim();
  const idleSeconds = Math.max(0, Math.min(86400, Number(payload.idleSeconds) || 0));
  const { appName, masked } = sanitizeAppName(payload.appName || 'Workspace');
  const validActs: ActivityType[] = ['coding', 'music', 'chat', 'video', 'browsing', 'idle'];
  const activity: ActivityType = validActs.includes(payload.activity as ActivityType)
    ? (payload.activity as ActivityType)
    : classifyApp(appName, idleSeconds, masked);
  const meta = ACTIVITY_META[activity];
  const labelZh =
    masked !== null
      ? buildActivityLabel(appName, activity, masked)
      : (payload.labelZh && payload.labelZh.trim().slice(0, 40)) ||
        buildActivityLabel(appName, activity, null);

  const next: LiveActivityState = {
    activity,
    appName,
    labelZh,
    emoji: (payload.emoji && payload.emoji.trim().slice(0, 4)) || meta.emoji,
    idleSeconds,
    updatedAt: Date.now(),
    source: payload.source === 'manual' ? 'manual' : 'os',
  };

  embedActivityMap.set(key, next);
  if (next.source === 'manual') {
    embedManualUntilMap.set(key, Date.now() + 5 * 60_000);
  }
  notifyEmbedListeners(key, next);
  return next;
}

export function setManualActivityForEmbed(
  embedId: string,
  activity: ActivityType,
  durationMs = 60_000
): LiveActivityState {
  const meta = ACTIVITY_META[activity];
  const next: LiveActivityState = {
    activity,
    appName: '手动演示',
    labelZh: meta.labelZh,
    emoji: meta.emoji,
    idleSeconds: activity === 'idle' ? 300 : 0,
    updatedAt: Date.now(),
    source: 'manual',
  };
  pruneEmbedMapIfNeeded();
  embedActivityMap.set(embedId, next);
  embedManualUntilMap.set(embedId, Date.now() + durationMs);
  notifyEmbedListeners(embedId, next);
  return next;
}

export function getActivityForEmbed(embedId?: string): LiveActivityState {
  const now = Date.now();
  if (embedId) {
    const reported = embedActivityMap.get(embedId.trim());
    if (reported) {
      if (reported.source === 'os' && now - reported.updatedAt > STALE_OS_HEARTBEAT_MS) {
        return {
          activity: 'idle',
          appName: 'Offline',
          labelZh: '休息中',
          emoji: '💤',
          idleSeconds: Math.floor((now - reported.updatedAt) / 1000),
          updatedAt: reported.updatedAt,
          source: 'os',
        };
      }
      return reported;
    }
  }

  if (isLocalOsMonitorEnabled()) {
    return localOsState;
  }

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

export function subscribeEmbedActivity(
  embedId: string,
  fn: (state: LiveActivityState) => void
): () => void {
  const key = embedId.trim();
  let set = embedListeners.get(key);
  if (!set) {
    set = new Set();
    embedListeners.set(key, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) embedListeners.delete(key);
  };
}

export function startActivityMonitor() {
  if (pollingStarted || !isLocalOsMonitorEnabled()) return;
  pollingStarted = true;

  const tick = async () => {
    if (process.platform !== 'darwin') return;

    const [rawApp, idleSeconds] = await Promise.all([
      readMacFrontmostApp(),
      readMacIdleSeconds(),
    ]);
    const { appName, masked } = sanitizeAppName(rawApp);
    const activity = classifyApp(appName, idleSeconds, masked);
    const meta = ACTIVITY_META[activity];
    const labelZh = buildActivityLabel(appName, activity, masked);

    const changed =
      activity !== localOsState.activity ||
      appName !== localOsState.appName ||
      labelZh !== localOsState.labelZh ||
      Math.abs(idleSeconds - localOsState.idleSeconds) >= 15;

    if (changed) {
      broadcastLocalOs({
        activity,
        appName,
        labelZh,
        emoji: meta.emoji,
        idleSeconds,
        updatedAt: Date.now(),
        source: 'os',
      });
    }
  };

  void tick();
  setInterval(() => {
    void tick();
  }, 2500);
}
