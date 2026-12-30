import { useState } from 'react';
import {
  Coffee,
  Copy,
  Eye,
  EyeOff,
  Globe,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { ActivityType, StudyRoomData } from '../../../shared/types';
import {
  addDemoPartnerApi,
  createStudyRoomApi,
  joinStudyRoomApi,
  kickStudyMemberApi,
  leaveStudyRoomApi,
  pokeStudyMemberApi,
  updateStudyStatusApi,
} from '../../api/client';
import { useGameStore } from '../../store/useGameStore';

interface StudyRoomModalProps {
  open: boolean;
  onClose: () => void;
}

const FOCUS_PRESETS: Array<{ activity: ActivityType; emoji: string; label: string }> = [
  { activity: 'coding', emoji: '🍅', label: '番茄钟专注中 (25m)' },
  { activity: 'coding', emoji: '💻', label: '沉浸写代码中' },
  { activity: 'browsing', emoji: '📖', label: '刷题看论文中' },
  { activity: 'music', emoji: '🎵', label: '戴耳机听歌赶稿' },
  { activity: 'idle', emoji: '☕', label: '起身喝口水休息' },
];

export function StudyRoomModal({ open, onClose }: StudyRoomModalProps) {
  const user = useGameStore((s) => s.user);
  const activeRoomId = useGameStore((s) => s.activeRoomId);
  const studyRoom = useGameStore((s) => s.studyRoom);
  const setStudyRoom = useGameStore((s) => s.setStudyRoom);
  const focusedMemberIdx = useGameStore((s) => s.focusedMemberIdx);
  const setFocusedMemberIdx = useGameStore((s) => s.setFocusedMemberIdx);
  const rotateReportToken = useGameStore((s) => s.rotateReportToken);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<'cowork' | 'embed'>('cowork');
  const [joinCode, setJoinCode] = useState('');
  const [customStatus, setCustomStatus] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5173';
  const basePath =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/desk') ? '/desk' : '';
  const embedId = user?.embedId || '';
  const reportToken = user?.reportToken || '';

  // Public read-only showcase URL (NEVER includes recovery passcode or write token!)
  const embedUrl = studyRoom
    ? `${origin}${basePath}/?embed=1&study=${encodeURIComponent(studyRoom.code)}`
    : `${origin}${basePath}/?embed=1&desk=${encodeURIComponent(embedId)}`;
  const iframeSnippet = `<iframe src="${embedUrl}" width="460" height="340" style="border:0;border-radius:16px;overflow:hidden;" loading="lazy"></iframe>`;
  const serverOrigin = origin.replace(':5173', ':3001');
  const macAgentCmd = `node scripts/desk-agent.mjs --server ${serverOrigin} --token ${reportToken}`;
  const maskedAgentCmd = `node scripts/desk-agent.mjs --server ${serverOrigin} --token rpt_••••••••••••••••••••••••`;

  const copyText = (txt: string, msg: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    showToast(msg);
  };

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      const { studyRoom: created } = await createStudyRoomApi({
        roomId: activeRoomId || undefined,
      });
      setStudyRoom(created);
      setFocusedMemberIdx(null);
      showToast(`✨ 自习室已创建（邀请码 ${created.code}），快发给搭子一起学习！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建自习室失败');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (!joinCode.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { studyRoom: joined } = await joinStudyRoomApi({
        code: joinCode.trim(),
        roomId: activeRoomId || undefined,
      });
      setStudyRoom(joined);
      setFocusedMemberIdx(null);
      setJoinCode('');
      showToast(`🎉 已带着你的专属工位加入「${joined.name}」！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入自习室失败');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!studyRoom) return;
    const code = studyRoom.code;
    setStudyRoom(null);
    setFocusedMemberIdx(null);
    try {
      await leaveStudyRoomApi(code);
    } catch {
      // ignore network error on leave
    }
    showToast('已退出自习室，回到单人工位模式');
  };

  const handleAddDemoPartner = async () => {
    if (!studyRoom) return;
    setBusy(true);
    setError(null);
    try {
      const { studyRoom: updated } = await addDemoPartnerApi(studyRoom.code);
      setStudyRoom(updated);
      setFocusedMemberIdx(null);
      showToast('👯 已邀请一位演示搭子坐到隔壁工位，快看看双人同屏效果！');
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加搭子失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSetStatus = async (activity: ActivityType, emoji: string, labelZh: string) => {
    if (!studyRoom) return;
    try {
      const { studyRoom: updated } = await updateStudyStatusApi(studyRoom.code, {
        activity,
        emoji,
        labelZh,
      });
      setStudyRoom(updated);
      showToast(`${emoji} 状态已同步给自习室搭子：${labelZh}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '状态同步失败');
    }
  };

  const handlePoke = async (member: StudyRoomData['members'][number]) => {
    if (!studyRoom) return;
    try {
      const { studyRoom: updated } = await pokeStudyMemberApi(studyRoom.code, {
        targetUserId: member.userId,
        emoji: '☕',
        message: '递来一杯热拿铁',
      });
      setStudyRoom(updated);
      setFocusedMemberIdx(null);
      onClose();
      showToast(`☕ 已给「${member.avatar.name}」递去一杯热拿铁！`);
    } catch {
      // ignore
    }
  };

  const handleKick = async (member: StudyRoomData['members'][number]) => {
    if (!studyRoom) return;
    setBusy(true);
    setError(null);
    try {
      const { studyRoom: updated } = await kickStudyMemberApi(studyRoom.code, member.userId);
      setStudyRoom(updated);
      setFocusedMemberIdx(null);
      showToast(`👋 已将「${member.avatar.name}」移出自习室`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '移出成员失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#24193D]/45 backdrop-blur-sm p-4">
      <div className="game-panel relative w-full max-w-lg rounded-3xl p-5 max-h-[90vh] flex flex-col gap-3.5 overflow-hidden">
        <button
          onClick={onClose}
          aria-label="关闭弹窗"
          className="absolute right-4 top-4 rounded-xl p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="pr-8">
          <h3 className="text-base font-extrabold flex items-center gap-1.5">
            <Users className="w-4 h-4 text-[#7E52BA]" />
            <span>一起学 · 博客嵌入 & 好友同屏工位</span>
          </h3>
          <p className="text-[11px] opacity-75 mt-0.5">
            邀请好友带着各自拍的 3D 工位并排学习，或用安全的只读链接嵌入你的个人博客！
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white/60 p-1 border border-purple-100">
          <button
            onClick={() => setTab('cowork')}
            className={`rounded-xl py-1.5 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'cowork' ? 'game-btn-active' : 'opacity-75 hover:opacity-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>👥 好友同屏自习室</span>
          </button>
          <button
            onClick={() => setTab('embed')}
            className={`rounded-xl py-1.5 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'embed' ? 'game-btn-active' : 'opacity-75 hover:opacity-100'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>🌐 博客嵌入 & 本机上报</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <div className="overflow-y-auto pr-1 space-y-3 text-xs">
          {tab === 'cowork' ? (
            !studyRoom ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-white/80 border border-purple-200/80 p-4 space-y-2.5">
                  <div className="font-extrabold text-[#4A3266]">
                    ✨ 发起一间 3D 工位自习室（最多 4 人并排同屏）
                  </div>
                  <p className="text-[11px] opacity-75 leading-relaxed">
                    每个人都可以拍一张自己的真实工位照片加入房间，系统会把大家的 3D 工位并排拼在一起，实时在头顶气泡看到彼此在干嘛！
                  </p>
                  <button
                    onClick={handleCreate}
                    disabled={busy}
                    className="w-full game-btn-primary rounded-xl py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>创建工位自习室并生成邀请码</span>
                  </button>
                </div>

                <div className="rounded-2xl bg-white/80 border border-purple-200/80 p-4 space-y-2">
                  <div className="font-extrabold text-[#4A3266]">🔗 输入邀请码加入好友自习室</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="例如：DESK-8K3P2M9Q"
                      className="flex-1 rounded-xl bg-white border border-purple-200 px-3 py-2 text-xs font-extrabold uppercase focus:outline-none focus:border-[#9A72D6]"
                    />
                    <button
                      onClick={handleJoin}
                      disabled={busy || !joinCode.trim()}
                      className="game-btn-primary rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      带工位加入
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-2xl bg-purple-50/80 border border-purple-200 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-[#4A3266]">
                      🏫 {studyRoom.name} · 邀请码 <span className="text-[#7E52BA]">{studyRoom.code}</span>
                    </div>
                    <div className="text-[10px] opacity-70">
                      当前 {studyRoom.members.length}/4 位搭子同屏在线
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        copyText(
                          `${origin}${basePath}/?study=${encodeURIComponent(studyRoom.code)}`,
                          `📋 已复制自习室邀请链接（邀请码 ${studyRoom.code}）！`
                        )
                      }
                      className="game-btn rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>复制邀请链接</span>
                    </button>
                    {studyRoom.members.length < 4 && (
                      <button
                        onClick={handleAddDemoPartner}
                        disabled={busy}
                        className="game-btn-primary rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        + 加个演示搭子
                      </button>
                    )}
                    <button
                      onClick={() => void handleLeave()}
                      title="退出自习室"
                      aria-label="退出自习室"
                      className="rounded-xl p-1.5 bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Members list + camera focus + poke */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[#4A3266]">同屏工位成员</span>
                    <button
                      onClick={() => {
                        setFocusedMemberIdx(null);
                        onClose();
                      }}
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                        focusedMemberIdx === null ? 'bg-purple-200 text-[#422766]' : 'bg-white border border-purple-100'
                      }`}
                    >
                      👀 查看同屏全景
                    </button>
                  </div>
                  {studyRoom.members.map((m, idx) => {
                    const isMe = m.userId === user?.id;
                    const isHost = studyRoom.hostUserId === user?.id;
                    const canKick = !isMe && (isHost || m.userId.startsWith('demo_'));
                    return (
                      <div
                        key={m.userId}
                        className="flex items-center justify-between gap-2 rounded-2xl bg-white/85 border border-purple-100 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-extrabold flex items-center gap-1.5">
                            <span>{m.avatar.name}</span>
                            {isMe && (
                              <span className="rounded-md bg-purple-100 px-1.5 py-0.5 text-[9px] text-purple-800">
                                我
                              </span>
                            )}
                            {studyRoom.hostUserId === m.userId && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">
                                房主
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] opacity-75 truncate">
                            {m.liveActivity?.emoji} {m.liveActivity?.labelZh || '正在工位专注中'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => {
                              setFocusedMemberIdx(idx);
                              onClose();
                            }}
                            className="game-btn rounded-xl px-2 py-1 text-[10px] font-bold cursor-pointer"
                          >
                            看工位
                          </button>
                          {!isMe && (
                            <button
                              onClick={() => handlePoke(m)}
                              className="rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 px-2 py-1 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer"
                            >
                              <Coffee className="w-3 h-3" />
                              <span>递咖啡</span>
                            </button>
                          )}
                          {canKick && (
                            <button
                              onClick={() => void handleKick(m)}
                              disabled={busy}
                              title={`将 ${m.avatar.name} 移出自习室`}
                              aria-label={`将 ${m.avatar.name} 移出自习室`}
                              className="rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 px-2 py-1 text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                            >
                              <UserMinus className="w-3 h-3" />
                              <span>移出</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Zero-install web focus status updater */}
                <div className="rounded-2xl bg-white/80 border border-purple-200/80 p-3 space-y-2">
                  <div className="font-extrabold text-[#4A3266]">
                    🍅 网页一键同步专注状态（好友免安装也能用）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FOCUS_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        onClick={() => handleSetStatus(p.activity, p.emoji, p.label)}
                        className="rounded-xl bg-white hover:bg-purple-50 border border-purple-100 px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                      >
                        {p.emoji} {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={customStatus}
                      onChange={(e) => setCustomStatus(e.target.value)}
                      placeholder="自定义当前状态，如：正在肝毕业论文..."
                      className="flex-1 rounded-xl bg-white border border-purple-200 px-2.5 py-1.5 text-xs font-bold focus:outline-none"
                    />
                    <button
                      onClick={() => {
                        if (!customStatus.trim()) return;
                        void handleSetStatus('coding', '✨', customStatus.trim());
                        setCustomStatus('');
                      }}
                      className="game-btn-primary rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer"
                    >
                      发送气泡
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-2.5 flex items-start gap-2 text-[11px] text-emerald-900">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  安全隔离已开启：博客嵌入链接仅使用<strong>公开只读 ID（{embedId || 'desk_...'}）</strong>，绝不包含你的账号恢复码或写入 Token，访客只能观看你的 3D 工位与实时状态，无法修改任何数据。
                </span>
              </div>

              <div className="rounded-2xl bg-white/85 border border-purple-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-[#4A3266]">
                    1️⃣ 纯净博客嵌入代码（访客只读可见）
                  </span>
                  <button
                    onClick={() =>
                      copyText(iframeSnippet, '📋 已复制博客 iframe 代码，直接贴进 Markdown/HTML 即可！')
                    }
                    className="game-btn-primary shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>复制 iframe</span>
                  </button>
                </div>
                <pre className="rounded-xl bg-[#272235] text-[#EDE7FA] p-2.5 text-[10px] overflow-x-auto whitespace-pre">
                  {iframeSnippet}
                </pre>
                <div className="text-[10px] opacity-75">
                  支持 Hexo / Hugo / Astro / Notion / 个人主页；可先在新标签打开{' '}
                  <code className="bg-purple-100/70 px-1 rounded">/?embed=1&amp;desk={embedId}</code>{' '}
                  预览访客视角效果。
                </div>
              </div>

              <div className="rounded-2xl bg-white/85 border border-purple-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-extrabold text-[#4A3266] flex items-center gap-1">
                    <Terminal className="w-3.5 h-3.5 text-[#7E52BA]" />
                    <span>2️⃣ Mac 本机心跳上报命令（专用只写 Token）</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? '隐藏上报 Token' : '显示上报 Token'}
                      className="game-btn rounded-xl p-1 cursor-pointer"
                    >
                      {showToken ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => void rotateReportToken()}
                      title="重置上报 Token（旧 Token 立即失效）"
                      className="game-btn rounded-xl px-2 py-1 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>重置</span>
                    </button>
                    <button
                      onClick={() => copyText(macAgentCmd, '📋 已复制 Mac 心跳上报启动命令（请勿公开该 Token）！')}
                      className="game-btn rounded-xl px-2.5 py-1 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>复制命令</span>
                    </button>
                  </div>
                </div>
                <pre className="rounded-xl bg-[#272235] text-[#B7F2D0] p-2.5 text-[10px] overflow-x-auto whitespace-pre">
                  {showToken ? macAgentCmd : maskedAgentCmd}
                </pre>
                <p className="text-[10px] opacity-75 leading-relaxed">
                  零依赖单文件脚本（<code>scripts/desk-agent.mjs</code>）：通过 <code>Authorization: Bearer &lt;token&gt;</code> 仅在应用切换时推送状态，微信/飞书/1Password 等私密应用自动脱敏，绝不上报窗口标题或屏幕内容。
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
