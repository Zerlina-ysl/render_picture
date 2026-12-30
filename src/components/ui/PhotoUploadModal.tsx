import { useRef, useState } from 'react';
import {
  X,
  Upload,
  Sparkles,
  Loader2,
  Settings2,
  Trash2,
  AlertCircle,
  Camera,
  ShieldCheck,
} from 'lucide-react';
import { annotatePhotoWithRuler, processUploadedPhoto } from '../../api/client';
import {
  AI_PROVIDER_PRESETS,
  clearSavedApiKey,
  detectInitialProviderId,
  isApiKeyPersistedInLocal,
  readStoredApiKey,
  resolveProviderById,
  saveCustomApiConfig,
  STORAGE_KEYS,
} from '../../config/aiProviders';
import { harmonizeToPastelColor } from '../../../shared/types';
import { useGameStore } from '../../store/useGameStore';

interface DeskPhoto {
  dataUrl: string;
  dominantColors: string[];
  warnings?: string[];
}

export function PhotoUploadModal() {
  const show = useGameStore((s) => s.showUploadModal);
  const analyzing = useGameStore((s) => s.analyzing);
  const aiConfigured = useGameStore((s) => s.aiConfigured);
  const aiModel = useGameStore((s) => s.aiModel);
  const setShow = useGameStore((s) => s.setShowUploadModal);
  const generateRoomFromPhotos = useGameStore((s) => s.generateRoomFromPhotos);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photo, setPhoto] = useState<DeskPhoto | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [roomName, setRoomName] = useState('');
  const [forceRefresh, setForceRefresh] = useState(false);
  const [showApiConfig, setShowApiConfig] = useState(!aiConfigured);

  const [providerId, setProviderId] = useState<string>(() => detectInitialProviderId());
  const activePreset = resolveProviderById(providerId);

  const [customBaseUrl, setCustomBaseUrl] = useState(
    () => localStorage.getItem(STORAGE_KEYS.baseUrl) || activePreset.baseUrl
  );
  const [customApiKey, setCustomApiKey] = useState(() => readStoredApiKey());
  const [persistApiKey, setPersistApiKey] = useState(() => isApiKeyPersistedInLocal());
  const [customModel, setCustomModel] = useState(
    () => localStorage.getItem(STORAGE_KEYS.model) || activePreset.defaultModel
  );

  const resolvedBaseUrl = providerId === 'custom' ? customBaseUrl.trim() : activePreset.baseUrl;

  const handleProviderChange = (nextId: string) => {
    setProviderId(nextId);
    const nextPreset = resolveProviderById(nextId);
    if (nextId !== 'custom') {
      setCustomBaseUrl(nextPreset.baseUrl);
      setCustomModel(nextPreset.defaultModel);
    }
  };

  if (!show) return null;

  const handleFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploadError(null);
    setDecoding(true);
    try {
      const processed = await processUploadedPhoto(file);
      setPhoto(processed);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : '读取图片失败，请换一张照片试试'
      );
    } finally {
      setDecoding(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    if (!photo) {
      setUploadError('请先上传 1 张你的工位/书桌照片再开始复刻！');
      return;
    }
    const trimmedRoomName = roomName.trim();
    if (!trimmedRoomName) {
      setUploadError('请先填写工位名称再开始复刻！');
      return;
    }
    setUploadError(null);
    saveCustomApiConfig({
      providerId,
      baseUrl: resolvedBaseUrl,
      model: customModel.trim() || activePreset.defaultModel,
      apiKey: customApiKey.trim(),
      persistKey: persistApiKey,
    });

    try {
      const annotated = await annotatePhotoWithRuler(photo.dataUrl, 'north');
      await generateRoomFromPhotos({
        images: [annotated],
        roomNameHint: trimmedRoomName,
        dominantColors: photo.dominantColors,
        forceRefresh,
        customApi: customApiKey.trim()
          ? {
              baseUrl: resolvedBaseUrl,
              apiKey: customApiKey.trim(),
              model: customModel.trim() || activePreset.defaultModel,
            }
          : undefined,
      });
      setRoomName('');
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : '工位识图失败，请检查模型配置或重试'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#32214A]/40 backdrop-blur-sm p-4">
      <div className="game-panel relative w-full max-w-lg rounded-3xl p-5 sm:p-6 text-[#4A3560] max-h-[92vh] overflow-y-auto">
        <button
          onClick={() => setShow(false)}
          aria-label="关闭弹窗"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-[#8A71A8] hover:bg-[#F3E8FC] transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 mb-3 pr-8">
          <span className="text-2xl">📸</span>
          <div>
            <h2 className="text-lg font-extrabold text-[#4A3266]">
              1 张工位照 · 复刻专属 3D 工位
            </h2>
            <p className="text-[11px] text-[#7D6599]">
              只聚焦还原你的桌面与细节摆件，小人入座同步电脑状态，宠物与好友在旁陪伴
            </p>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif,image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files)}
        />

        {/* Workstation Shooting Guide */}
        <div className="rounded-2xl bg-white/85 border-2 border-[#E6D5F8] px-3 py-2.5 text-[11px] text-[#5F477A] leading-relaxed mb-3 space-y-2">
          <div>
            <strong className="text-[#4A3266]">💻 拍摄建议：</strong>
            稍微退后一步<strong>正对书桌横屏平拍</strong>，尽量拍全桌面上的电脑、水杯、书本、台灯与桌面小物，还原度最高。
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 p-2 flex items-center gap-2">
              <svg viewBox="0 0 80 50" className="w-14 h-9 shrink-0 rounded-md bg-white border border-emerald-200">
                <rect x="0" y="0" width="80" height="38" fill="#F8F5EE" />
                <rect x="0" y="38" width="80" height="12" fill="#E8D3B9" />
                <rect x="12" y="28" width="56" height="4" rx="1" fill="#C9A27E" />
                <rect x="15" y="32" width="3" height="10" fill="#B58E6A" />
                <rect x="62" y="32" width="3" height="10" fill="#B58E6A" />
                <rect x="28" y="13" width="24" height="13" rx="1.5" fill="#4A3B5C" />
                <rect x="30" y="15" width="20" height="9" fill="#A5D8FF" />
                <rect x="38" y="26" width="4" height="2" fill="#4A3B5C" />
                <circle cx="19" cy="22" r="3" fill="#FFD666" />
                <rect x="18.5" y="25" width="1.2" height="3" fill="#8C6D46" />
                <circle cx="60" cy="23" r="3.5" fill="#6FAF7A" />
                <rect x="58" y="25.5" width="4" height="2.5" fill="#D98B6A" />
              </svg>
              <div className="leading-tight">
                <div className="font-extrabold text-emerald-700 text-[10px]">✅ 推荐拍法</div>
                <div className="text-[10px] text-emerald-900/80">正对工位横屏，拍全桌面物品</div>
              </div>
            </div>
            <div className="rounded-xl bg-rose-50/80 border border-rose-200 p-2 flex items-center gap-2">
              <svg viewBox="0 0 80 50" className="w-14 h-9 shrink-0 rounded-md bg-white border border-rose-200">
                <rect x="0" y="0" width="80" height="50" fill="#F6EEF2" />
                <rect x="6" y="4" width="68" height="42" rx="3" fill="#4A3B5C" opacity="0.25" />
                <line x1="12" y1="12" x2="68" y2="38" stroke="#E11D48" strokeWidth="2" />
                <line x1="68" y1="12" x2="12" y2="38" stroke="#E11D48" strokeWidth="2" />
              </svg>
              <div className="leading-tight">
                <div className="font-extrabold text-rose-700 text-[10px]">❌ 尽量避免</div>
                <div className="text-[10px] text-rose-900/80">贴太近只拍屏幕、过暗或严重俯拍</div>
              </div>
            </div>
          </div>
        </div>

        {/* Single Photo Upload Card */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-[#6E45B8]">
            <span className="flex items-center gap-1">
              <Camera className="w-3 h-3" />
              我的工位 / 书桌照片
            </span>
          </div>
          <div
            onClick={() => !photo && fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFile(e.dataTransfer.files);
            }}
            className={`relative rounded-2xl border-2 border-dashed ${
              photo ? 'border-[#A78BFA]' : 'border-[#D7C0F2]'
            } bg-white/80 aspect-[16/10] overflow-hidden flex items-center justify-center transition ${
              !photo ? 'cursor-pointer hover:bg-white' : ''
            }`}
          >
            {decoding ? (
              <div className="flex flex-col items-center gap-1 text-[11px] font-bold text-[#7D5AA6]">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>图片转码中...</span>
              </div>
            ) : photo ? (
              <>
                <img
                  src={photo.dataUrl}
                  alt="工位照片"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  className="absolute top-1.5 right-1.5 rounded-lg bg-black/55 p-1 text-white hover:bg-black/80 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <div className="flex flex-col items-center gap-0.5 text-center px-2 text-[#8C70AE]">
                <Upload className="w-4 h-4" />
                <span className="text-[11px] font-bold">点击或拖拽上传 1 张工位照</span>
                <span className="text-[10px] opacity-75">支持 JPG / PNG / WebP / HEIC</span>
              </div>
            )}
          </div>
          {photo?.warnings && photo.warnings.length > 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] font-semibold text-amber-800 leading-snug">
              ⚠️ {photo.warnings[0]}
            </div>
          )}
        </div>

        {photo && photo.dominantColors.length > 0 && (
          <div className="mt-2 flex items-center justify-center gap-2 text-[11px] text-[#7D6599]">
            <span>已提取主色：</span>
            <div className="flex items-center gap-1">
              {photo.dominantColors.slice(0, 5).map((hex) => (
                <span
                  key={hex}
                  className="w-4 h-4 rounded-md border border-white shadow-sm"
                  style={{ backgroundColor: harmonizeToPastelColor(hex) }}
                />
              ))}
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-[#FFF0F4] border border-[#F5BBD0] px-3 py-2 text-xs font-semibold text-[#B63D6B]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Workstation Name */}
        <div className="mt-3">
          <label className="block text-[11px] font-bold text-[#6E548C] mb-1">
            工位名称 <span className="text-[#D95C87]">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={24}
            value={roomName}
            onChange={(e) => {
              setRoomName(e.target.value);
              if (uploadError && e.target.value.trim()) setUploadError(null);
            }}
            placeholder="必填，例如：我的极简白桌工位"
            className="w-full rounded-xl border-2 border-[#DFCCF5] bg-white px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#A87CE3]"
          />
        </div>

        {/* OpenAI-Compatible Vision Model Config */}
        <div className="mt-3 rounded-2xl bg-[#F6EEFC] px-3.5 py-2.5 border-2 border-[#E5D5F7]">
          <button
            type="button"
            onClick={() => setShowApiConfig(!showApiConfig)}
            className="w-full flex items-center justify-between text-xs font-bold text-[#644886] cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5" />
              视觉模型配置（
              {customApiKey.trim()
                ? `使用自带 Key · ${customModel}`
                : aiConfigured
                  ? `服务端默认 ${aiModel}`
                  : '自带 Key 模式 · 请填写你的视觉模型 API Key'}）
            </span>
            <span className="text-[11px] text-[#9A7AC0]">
              {showApiConfig ? '收起' : '切换/自定义'}
            </span>
          </button>

          {showApiConfig && (
            <div className="mt-2.5 space-y-2.5 text-xs border-t border-[#E6D5F8] pt-2.5">
              {/* Provider Dropdown */}
              <div>
                <label className="block text-[11px] font-bold text-[#6E548C] mb-1">
                  模型服务商（选择后自动匹配接口地址）
                </label>
                <select
                  value={providerId}
                  onChange={(e) => handleProviderChange(e.target.value)}
                  className="w-full rounded-xl border border-[#DFCCF5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#4A3266] focus:outline-none focus:border-[#9A72D6]"
                >
                  {AI_PROVIDER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                {providerId !== 'custom' && (
                  <div className="mt-1 text-[10px] text-[#8B73A8] truncate">
                    已自动匹配端点：<code>{activePreset.baseUrl}</code>
                  </div>
                )}
              </div>

              {/* Custom Base URL ONLY when user picks 'custom' */}
              {providerId === 'custom' && (
                <div>
                  <label className="block text-[11px] font-bold text-[#6E548C] mb-1">
                    自定义 Base URL（OpenAI 兼容接口）
                  </label>
                  <input
                    type="text"
                    value={customBaseUrl}
                    onChange={(e) => setCustomBaseUrl(e.target.value)}
                    placeholder="https://your-proxy.example.com/v1"
                    className="w-full rounded-xl border border-[#DFCCF5] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              )}

              {/* Model ID + API Key */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-[#6E548C] mb-1">
                    Model ID
                  </label>
                  <input
                    type="text"
                    value={customModel}
                    onChange={(e) => setCustomModel(e.target.value)}
                    placeholder={activePreset.defaultModel || '如 gpt-4o-mini'}
                    className="w-full rounded-xl border border-[#DFCCF5] bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#6E548C] mb-1">
                    API Key
                  </label>
                  <input
                    type="password"
                    value={customApiKey}
                    onChange={(e) => setCustomApiKey(e.target.value)}
                    placeholder={activePreset.keyPlaceholder}
                    className="w-full rounded-xl border border-[#DFCCF5] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              {/* Quick Model Chips for the Selected Provider */}
              {activePreset.models.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold text-[#8A71A8]">常用视觉模型：</span>
                  {activePreset.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCustomModel(m)}
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border cursor-pointer transition ${
                        customModel === m
                          ? 'bg-[#E9D7FB] border-[#9A72D6] text-[#45246E]'
                          : 'bg-white border-[#DFCCF5] text-[#6E548C] hover:bg-[#F5ECFD]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label className="flex items-center gap-1.5 text-[10px] font-semibold text-[#6E548C] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={persistApiKey}
                    onChange={(e) => setPersistApiKey(e.target.checked)}
                    className="rounded border-[#C8B2E6] accent-[#7E52BA]"
                  />
                  <span>在本机长期记住 Key（默认仅当前标签页有效，关闭即清除）</span>
                </label>
                {customApiKey.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      clearSavedApiKey();
                      setCustomApiKey('');
                      setPersistApiKey(false);
                    }}
                    className="shrink-0 text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    清除 Key
                  </button>
                )}
              </div>

              <div className="flex items-start gap-1 text-[10px] text-[#6E548C]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600 mt-0.5" />
                <span>
                  {aiConfigured
                    ? '自带 Key 仅存在你的浏览器（默认 sessionStorage，服务端不落库）；自定义 Base URL 必须配自己的 Key 且仅允许公网 HTTPS。'
                    : '当前为纯自带 Key（BYOK）模式：不会消耗站长额度，你的 Key 仅存在当前浏览器（默认关闭标签即清除），服务端仅单次转发且不落库。'}
                </span>
              </div>
            </div>
          )}
        </div>

        <label className="mt-2.5 flex items-center gap-2 text-[11px] font-semibold text-[#6E548C] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={forceRefresh}
            onChange={(e) => setForceRefresh(e.target.checked)}
            className="rounded border-[#C8B2E6] accent-[#7E52BA]"
          />
          <span>跳过本地缓存、强制重新调用 AI（同图默认 0 Token 复用）</span>
        </label>

        {/* Submit CTA */}
        <button
          disabled={analyzing || !photo || !roomName.trim() || decoding}
          onClick={handleGenerate}
          className="mt-3 w-full game-btn-primary rounded-2xl py-3 text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {analyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>AI 正在精细复刻你的工位...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>
                {!photo
                  ? '请先上传 1 张工位照片'
                  : !roomName.trim()
                    ? '请先填写工位名称'
                    : '开始 1:1 复刻我的 3D 工位'}
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
