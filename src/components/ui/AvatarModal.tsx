import { useEffect, useState } from 'react';
import { X, Copy, Check, KeyRound, Eye, EyeOff, RefreshCw } from 'lucide-react';
import {
  DEFAULT_AVATAR,
  PASTEL_PALETTE,
  type AvatarConfig,
  type AvatarEarStyle,
} from '../../../shared/types';
import { useGameStore } from '../../store/useGameStore';

export function AvatarModal() {
  const show = useGameStore((s) => s.showAvatarModal);
  const user = useGameStore((s) => s.user);
  const setShow = useGameStore((s) => s.setShowAvatarModal);
  const updateAvatar = useGameStore((s) => s.updateAvatar);
  const recoverPasscode = useGameStore((s) => s.recoverPasscode);
  const rotatePasscode = useGameStore((s) => s.rotatePasscode);

  const [draft, setDraft] = useState<AvatarConfig>(user?.avatar || DEFAULT_AVATAR);
  const [recoverInput, setRecoverInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);

  useEffect(() => {
    if (user?.avatar) setDraft(user.avatar);
  }, [user]);

  if (!show || !user) return null;

  const isLegacyWeakPasscode = user.passcode.length < 16;

  const handleCopy = () => {
    navigator.clipboard?.writeText(user.passcode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSave = async () => {
    await updateAvatar(draft);
    setShow(false);
  };

  const handleRecover = async () => {
    if (!recoverInput.trim()) return;
    await recoverPasscode(recoverInput.trim());
    setRecoverInput('');
    setShow(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#32214A]/35 backdrop-blur-sm p-4">
      <div className="game-panel relative w-full max-w-md rounded-3xl p-5 text-[#4A3560] max-h-[90vh] overflow-y-auto">
        <button
          onClick={() => setShow(false)}
          aria-label="关闭弹窗"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-[#8A71A8] hover:bg-[#F3E8FC] transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 mb-4 pr-8">
          <span className="text-2xl">👾</span>
          <h2 className="text-base font-extrabold text-[#4A3266]">
            3D 小人换装 & 账号恢复凭证
          </h2>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="block text-[11px] font-bold text-[#6E548C] mb-1">
              小人昵称
            </label>
            <input
              type="text"
              maxLength={16}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="w-full rounded-xl border-2 border-[#DFCCF5] bg-white px-3 py-2 text-xs font-bold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#6E548C] mb-1.5">
              像素头饰 / 发帽
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['bunny', '🐰 像素长兔耳'],
                  ['bear', '🐻 像素小熊耳'],
                  ['ribbon', '🎀 像素蝴蝶结'],
                  ['beret', '🎨 像素画家帽'],
                ] as Array<[AvatarEarStyle, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setDraft({ ...draft, earStyle: key })}
                  className={`rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                    draft.earStyle === key ? 'game-btn-active' : 'game-btn'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#6E548C] mb-1.5">
              头发 / 帽兜配色
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {['#CBB7E6', '#F8C8DC', '#FFF0C4', '#D7B89C', '#B8E3CB', '#7B658E'].map(
                (hex) => (
                  <button
                    key={hex}
                    aria-label={`选择头发颜色 ${hex}`}
                    onClick={() => setDraft({ ...draft, furColor: hex })}
                    className={`w-7 h-7 rounded-lg border-2 cursor-pointer ${
                      draft.furColor === hex
                        ? 'border-[#7E52BA] scale-110'
                        : 'border-white shadow-sm'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                )
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#6E548C] mb-1.5">
              小衣服配色
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {PASTEL_PALETTE.slice(0, 7).map((hex) => (
                <button
                  key={hex}
                  aria-label={`选择衣服颜色 ${hex}`}
                  onClick={() => setDraft({ ...draft, dressColor: hex })}
                  className={`w-7 h-7 rounded-lg border-2 cursor-pointer ${
                    draft.dressColor === hex
                      ? 'border-[#7E52BA] scale-110'
                      : 'border-white shadow-sm'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <button
            onClick={handleSave}
            className="w-full game-btn-primary rounded-2xl py-2.5 text-xs font-extrabold cursor-pointer"
          >
            保存像素小人穿搭 ✨
          </button>

          {/* Private Account Recovery Key section (never reused for public embeds!) */}
          <div className="pt-3 border-t border-[#E6D6F8] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#6E548C] flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-[#9B70D6] shrink-0" />
                私密恢复通行码（切勿公开分享）
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? '隐藏恢复通行码' : '显示恢复通行码'}
                  className="game-btn rounded-xl p-1.5 cursor-pointer"
                >
                  {showPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={handleCopy}
                  className="game-btn flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-bold cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? '已复制' : '复制'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[#F6EEFC] border border-[#E3D1F7] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono font-bold">
              <span className="truncate">
                {showPasscode ? user.passcode : 'HOME-•••••-•••••-•••••-•••••'}
              </span>
              <button
                onClick={() => void rotatePasscode()}
                title="生成新的高熵恢复码（旧恢复码将立即失效）"
                className="shrink-0 flex items-center gap-1 text-[10px] font-sans font-extrabold text-[#7E52BA] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{isLegacyWeakPasscode ? '升级高熵密钥' : '重置'}</span>
              </button>
            </div>

            {isLegacyWeakPasscode && (
              <p className="text-[10px] text-amber-700 font-semibold">
                ⚠️ 当前为旧版短通行码，建议点击右侧「升级高熵密钥」以防被暴力猜解。
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <input
                type="password"
                value={recoverInput}
                onChange={(e) => setRecoverInput(e.target.value)}
                placeholder="输入旧恢复通行码找回工位与宠物..."
                className="flex-1 rounded-xl border-2 border-[#DFCCF5] bg-white px-3 py-1.5 text-xs"
              />
              <button
                onClick={handleRecover}
                className="game-btn rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                找回
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
