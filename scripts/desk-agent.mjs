#!/usr/bin/env node
/**
 * Dreamy Workstation — Lightweight Local Mac Activity Reporter (Zero Dependencies)
 *
 * Keeps your cloud-hosted blog iframe & co-working study room synced with what you're
 * doing on your Mac in real time, using a dedicated write-only Report Token (NEVER your account passcode).
 *
 * Usage:
 *   node scripts/desk-agent.mjs --server https://your-domain.com --token rpt_xxxxxxxx
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function parseArgs(argv) {
  const out = {
    server: process.env.DESK_SERVER || 'http://127.0.0.1:3001',
    token: process.env.DESK_TOKEN || '',
    intervalMs: 3000,
    privacy: true,
  };
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--server' || arg === '-s') && argv[i + 1]) out.server = argv[++i];
    else if ((arg === '--token' || arg === '-t') && argv[i + 1]) out.token = argv[++i];
    else if (arg === '--interval' && argv[i + 1]) out.intervalMs = Math.max(1500, Number(argv[++i]) || 3000);
    else if (arg === '--no-privacy') out.privacy = false;
  }
  return out;
}

const PRIVATE_CHAT_APPS =
  /wechat|微信|feishu|lark|飞书|dingtalk|钉钉|slack|discord|telegram|qq|messages|信息|signal|whatsapp/i;
const SENSITIVE_PRIVATE_APPS =
  /1password|keychain|钥匙串|bitwarden|keepass|mail|邮件|system settings|系统设置|wallet|banking/i;

function classifyApp(rawApp, idleSeconds, privacy) {
  if (idleSeconds >= 180) {
    return { activity: 'idle', appName: 'Idle', emoji: '💤', labelZh: '离开工位休息中' };
  }
  if (privacy && SENSITIVE_PRIVATE_APPS.test(rawApp)) {
    return { activity: 'coding', appName: 'Workspace', emoji: '💻', labelZh: '正在专注处理事务' };
  }
  if (privacy && PRIVATE_CHAT_APPS.test(rawApp)) {
    return { activity: 'chat', appName: 'Chat', emoji: '💬', labelZh: '正在沟通回复消息' };
  }

  const lower = rawApp.toLowerCase();
  if (/code|cursor|xcode|webstorm|intellij|pycharm|goland|terminal|iterm|warp|alacritty|zed|antigravity|windsurf|sublime|vim|neovim|obsidian|notion/.test(lower)) {
    return { activity: 'coding', appName: rawApp, emoji: '💻', labelZh: `正在 ${rawApp} 写代码` };
  }
  if (/music|spotify|netease|qqmusic|qq 音乐|网易云|kugou|foobar|vlc|itunes/.test(lower)) {
    return { activity: 'music', appName: rawApp, emoji: '🎵', labelZh: `正在 ${rawApp} 听歌` };
  }
  if (PRIVATE_CHAT_APPS.test(lower) || /zoom|teams|tencent meeting|腾讯会议|meet/.test(lower)) {
    return { activity: 'chat', appName: rawApp, emoji: '💬', labelZh: `正在 ${rawApp} 沟通中` };
  }
  if (/bilibili|youtube|netflix|iina|quicktime|tv|douyin|抖音|iqiyi|youku/.test(lower)) {
    return { activity: 'video', appName: rawApp, emoji: '🍿', labelZh: `正在 ${rawApp} 摸鱼看视频` };
  }
  if (/chrome|safari|firefox|arc|edge|brave|dia/.test(lower)) {
    return { activity: 'browsing', appName: rawApp, emoji: '🌐', labelZh: `正在 ${rawApp} 查资料` };
  }
  return { activity: 'coding', appName: rawApp, emoji: '💻', labelZh: `正在 ${rawApp} 忙碌中` };
}

async function readMacFrontmostApp() {
  try {
    const { stdout } = await execFileAsync(
      'osascript',
      ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
      { timeout: 1500 }
    );
    return stdout.trim() || 'Desktop';
  } catch {
    return 'Desktop';
  }
}

async function readMacIdleSeconds() {
  try {
    const { stdout } = await execFileAsync('ioreg', ['-c', 'IOHIDSystem'], { timeout: 1500 });
    const match = stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/);
    if (match) return Math.floor(Number(match[1]) / 1e9);
  } catch {
    // ignore
  }
  return 0;
}

const cfg = parseArgs(process.argv);
if (!cfg.token) {
  console.error('❌ 请传入本机上报 Token（从页面「一起学 -> 博客嵌入 & 本机上报」中复制）：');
  console.error('   node scripts/desk-agent.mjs --server https://your-domain.com --token rpt_xxxxxxxx');
  process.exit(1);
}

const reportUrl = `${cfg.server.replace(/\/$/, '')}/api/activity/report`;
console.log(`🚀 工位心跳上报已启动 -> ${reportUrl} (隐私脱敏=${cfg.privacy ? '开启' : '关闭'})`);

let lastSig = '';
let lastPushAt = 0;

async function tick() {
  if (process.platform !== 'darwin') {
    console.warn('当前脚本仅支持 macOS 自动读取前台进程。');
    return;
  }
  const [rawApp, idleSeconds] = await Promise.all([readMacFrontmostApp(), readMacIdleSeconds()]);
  const info = classifyApp(rawApp, idleSeconds, cfg.privacy);
  const sig = `${info.activity}|${info.appName}|${info.labelZh}`;
  const now = Date.now();

  if (sig === lastSig && now - lastPushAt < 60_000) return;

  try {
    const res = await fetch(reportUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.token}`,
      },
      body: JSON.stringify({
        activity: info.activity,
        appName: info.appName,
        labelZh: info.labelZh,
        emoji: info.emoji,
        idleSeconds,
        source: 'os',
      }),
    });
    if (res.ok) {
      lastSig = sig;
      lastPushAt = now;
      console.log(`[${new Date().toLocaleTimeString()}] ${info.emoji} ${info.labelZh}`);
    } else if (res.status === 401) {
      console.error('❌ 上报 Token 无效或已被重置，请在网页端重新复制最新 Token。');
    } else {
      console.warn(`上报失败 HTTP ${res.status}`);
    }
  } catch (err) {
    console.warn(`网络错误：${err instanceof Error ? err.message : String(err)}`);
  }
}

void tick();
setInterval(() => void tick(), cfg.intervalMs);
