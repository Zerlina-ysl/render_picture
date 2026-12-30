import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  PawPrint,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  PetBodyBuild,
  PetCoatPattern,
  PetEarShape,
  PetInstance,
  PetTailStyle,
} from '../../../shared/types';
import { analyzePetPhotoApi, processUploadedPhoto } from '../../api/client';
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
import { useGameStore } from '../../store/useGameStore';

const PET_SPECIES: Array<{
  type: PetInstance['type'];
  emoji: string;
  label: string;
  defaultName: string;
  colors: string[];
}> = [
  {
    type: 'cat',
    emoji: '🐱',
    label: '小猫',
    defaultName: '橘座',
    colors: ['#F5C487', '#F7F5F2', '#2B2B30', '#C9C6C2', '#D6B08C'],
  },
  {
    type: 'dog',
    emoji: '🐶',
    label: '小狗',
    defaultName: '柴柴',
    colors: ['#E7B98A', '#F6F0E6', '#8C6239', '#DE9B58', '#3B3634'],
  },
  {
    type: 'turtle',
    emoji: '🐢',
    label: '小乌龟',
    defaultName: '绿豆',
    colors: ['#6FAF7A', '#568B66', '#8BB86E', '#7AA69A', '#A59E6E'],
  },
  {
    type: 'bird',
    emoji: '🐦',
    label: '小鸟',
    defaultName: '蓝莓',
    colors: ['#8FD3F4', '#FFE07D', '#A7E3B5', '#F7B7C8', '#FFFFFF'],
  },
];

const PATTERN_OPTIONS: Array<{ key: PetCoatPattern; label: string }> = [
  { key: 'bicolor', label: '双色白肚' },
  { key: 'solid', label: '纯色' },
  { key: 'tuxedo', label: '奶牛/燕尾服' },
  { key: 'tabby', label: '虎斑/狸花' },
  { key: 'calico', label: '三花' },
  { key: 'pointed', label: '布偶/重点色' },
  { key: 'spotted', label: '斑点' },
];

const EAR_OPTIONS: Array<{ key: PetEarShape; label: string }> = [
  { key: 'pointy', label: '立尖耳' },
  { key: 'folded', label: '折耳' },
  { key: 'floppy', label: '垂耳' },
  { key: 'long_floppy', label: '长垂耳' },
  { key: 'round', label: '小圆耳' },
];

const TAIL_OPTIONS: Array<{ key: PetTailStyle; label: string }> = [
  { key: 'long', label: '长尾' },
  { key: 'fluffy', label: '蓬松大尾' },
  { key: 'short_bob', label: '短球尾' },
  { key: 'curled', label: '卷尾' },
];

const BUILD_OPTIONS: Array<{ key: PetBodyBuild; label: string }> = [
  { key: 'normal', label: '标准' },
  { key: 'chubby', label: '圆润胖胖' },
  { key: 'long_corgi', label: '长身短腿' },
  { key: 'slim', label: '苗条' },
];

interface PetModalProps {
  open: boolean;
  onClose: () => void;
  pets: PetInstance[];
  onAddPet: (pet: PetInstance) => Promise<void>;
  onRemovePet: (petId: string) => Promise<void>;
}

export function PetModal({ open, onClose, pets, onAddPet, onRemovePet }: PetModalProps) {
  const aiConfigured = useGameStore((s) => s.aiConfigured);
  const [tab, setTab] = useState<'photo' | 'manual'>('photo');

  // BYOK AI API config state (shared with PhotoUploadModal via aiProviders)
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
  const [showApiConfig, setShowApiConfig] = useState(() => !aiConfigured && !readStoredApiKey());

  const resolvedBaseUrl = providerId === 'custom' ? customBaseUrl.trim() : activePreset.baseUrl;

  const handleProviderChange = (nextId: string) => {
    setProviderId(nextId);
    const nextPreset = resolveProviderById(nextId);
    if (nextId !== 'custom') {
      setCustomBaseUrl(nextPreset.baseUrl);
      setCustomModel(nextPreset.defaultModel);
    }
  };

  // Sync latest stored key when modal opens
  useEffect(() => {
    if (!open) return;
    const latestKey = readStoredApiKey();
    setCustomApiKey(latestKey);
    setPersistApiKey(isApiKeyPersistedInLocal());
    if (!aiConfigured && !latestKey) {
      setShowApiConfig(true);
    }
  }, [open, aiConfigured]);

  // Photo 1:1 state
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoNameHint, setPhotoNameHint] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStage, setAnalyzeStage] = useState<0 | 1 | 2 | 3>(0);
  const [analyzeElapsed, setAnalyzeElapsed] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [recognizedPet, setRecognizedPet] = useState<PetInstance | null>(null);

  useEffect(() => {
    if (!analyzing) return;
    const startedAt = Date.now();
    setAnalyzeElapsed(0);
    const timer = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setAnalyzeElapsed(sec);
      setAnalyzeStage((prev) => {
        if (prev < 2 && sec >= 1) return 2;
        if (prev < 3 && sec >= 6) return 3;
        return prev;
      });
    }, 300);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  // Manual customizer state
  const [newPetType, setNewPetType] = useState<PetInstance['type']>('cat');
  const [newPetColor, setNewPetColor] = useState('#F5C487');
  const [newSecColor, setNewSecColor] = useState('#FFF8F0');
  const [newAccColor, setNewAccColor] = useState('#5A4638');
  const [newPattern, setNewPattern] = useState<PetCoatPattern>('bicolor');
  const [newEarShape, setNewEarShape] = useState<PetEarShape>('pointy');
  const [newTailStyle, setNewTailStyle] = useState<PetTailStyle>('long');
  const [newBodyBuild, setNewBodyBuild] = useState<PetBodyBuild>('normal');
  const [newCollar, setNewCollar] = useState('');
  const [newPetName, setNewPetName] = useState('橘座');

  if (!open) return null;

  const selectedSpec = PET_SPECIES.find((s) => s.type === newPetType) || PET_SPECIES[0];

  const handlePhotoSelect = async (file: File) => {
    setPhotoError(null);
    setRecognizedPet(null);
    try {
      const { dataUrl } = await processUploadedPhoto(file);
      setPhotoPreview(dataUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : '读取宠物照片失败');
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!photoPreview) return;
    const trimmedKey = customApiKey.trim();
    if (!aiConfigured && !trimmedKey) {
      setShowApiConfig(true);
      setPhotoError('请先填写你的视觉模型 API Key（纯自带 Key 模式，不会消耗站长额度）');
      return;
    }
    saveCustomApiConfig({
      providerId,
      baseUrl: resolvedBaseUrl,
      model: customModel.trim() || activePreset.defaultModel,
      apiKey: trimmedKey,
      persistKey: persistApiKey,
    });

    setAnalyzing(true);
    setAnalyzeStage(1);
    setAnalyzeElapsed(0);
    setRecognizedPet(null);
    setPhotoError(null);
    try {
      const { pet } = await analyzePetPhotoApi({
        image: photoPreview,
        nameHint: photoNameHint.trim() || undefined,
        customApi: trimmedKey
          ? {
              baseUrl: resolvedBaseUrl,
              apiKey: trimmedKey,
              model: customModel.trim() || activePreset.defaultModel,
            }
          : undefined,
      });
      setAnalyzeStage(3);
      setRecognizedPet(pet);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : '宠物照片识别失败');
      setAnalyzeStage(0);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmPhotoPet = async () => {
    if (!recognizedPet) return;
    await onAddPet({
      ...recognizedPet,
      name: photoNameHint.trim() || recognizedPet.name,
    });
    setPhotoPreview(null);
    setRecognizedPet(null);
    setPhotoNameHint('');
  };

  const handleManualAdd = async () => {
    const pet: PetInstance = {
      id: `pet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type: newPetType,
      name: newPetName.trim() || selectedSpec.defaultName,
      color: newPetColor,
      secondaryColor: newSecColor,
      accentColor: newAccColor,
      pattern: newPattern,
      earShape: newEarShape,
      tailStyle: newTailStyle,
      bodyBuild: newBodyBuild,
      ...(newCollar ? { collarColor: newCollar } : {}),
    };
    await onAddPet(pet);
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

        <div>
          <h3 className="text-base font-extrabold flex items-center gap-1.5">
            <PawPrint className="w-4 h-4 text-[#E67E45]" />
            <span>工位宠物陪伴（{pets.length}/6）</span>
          </h3>
          <p className="text-[11px] opacity-75 mt-0.5">
            上传你家小猫/小狗的真实照片 1:1 复刻花色、耳型、体型和项圈，或手动细调领养！
          </p>
        </div>

        {/* Active Pets List */}
        <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
          {pets.length === 0 ? (
            <div className="rounded-2xl bg-white/70 border border-dashed border-purple-200 py-3 text-center text-xs opacity-70">
              还没有宠物，上传照片 1:1 复刻你家毛孩子吧~
            </div>
          ) : (
            pets.map((pet) => {
              const spec = PET_SPECIES.find((s) => s.type === pet.type) || PET_SPECIES[0];
              return (
                <div
                  key={pet.id}
                  className="flex items-center justify-between rounded-2xl bg-white/85 border border-purple-100 px-3 py-1.5 text-xs font-bold"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">{spec.emoji}</span>
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                      style={{ backgroundColor: pet.color }}
                    />
                    <span className="truncate">{pet.name}</span>
                    <span className="text-[10px] opacity-65 truncate">
                      {pet.breedZh || spec.label}
                    </span>
                  </div>
                  <button
                    onClick={() => onRemovePet(pet.id)}
                    title="移除宠物"
                    className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 transition cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white/60 p-1 border border-purple-100">
          <button
            onClick={() => setTab('photo')}
            className={`rounded-xl py-1.5 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              tab === 'photo' ? 'game-btn-active' : 'opacity-75 hover:opacity-100'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>📸 拍照 1:1 复刻宠物</span>
          </button>
          <button
            onClick={() => setTab('manual')}
            className={`rounded-xl py-1.5 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              tab === 'manual' ? 'game-btn-active' : 'opacity-75 hover:opacity-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>🎨 手动细调花色耳型</span>
          </button>
        </div>

        <div className="overflow-y-auto pr-1 space-y-3">
          {tab === 'photo' ? (
            <div className="rounded-2xl bg-white/80 border border-purple-200/80 p-3.5 space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/*,.heic,.heif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePhotoSelect(f);
                  e.target.value = '';
                }}
              />

              {photoPreview ? (
                <div className="flex items-start gap-3">
                  <img
                    src={photoPreview}
                    alt="pet"
                    className="w-24 h-24 rounded-2xl object-cover border-2 border-white shadow-sm shrink-0"
                  />
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      maxLength={10}
                      value={photoNameHint}
                      onChange={(e) => setPhotoNameHint(e.target.value)}
                      placeholder="宠物名字（可选，留空自动起名）"
                      className="w-full rounded-xl bg-white border border-purple-200 px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-[#9A72D6]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleAnalyzePhoto}
                        disabled={analyzing || pets.length >= 6}
                        className="game-btn-primary rounded-xl px-3 py-1.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {analyzing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>AI 提取花色体态中...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>开始 1:1 识别</span>
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => fileRef.current?.click()}
                        className="game-btn rounded-xl px-2.5 py-1.5 text-xs font-bold cursor-pointer"
                      >
                        换一张
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => fileRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-[#CBB4E8] hover:border-[#9A72D6] bg-purple-50/40 py-6 flex flex-col items-center gap-1.5 text-xs font-bold text-[#5A3E7A] cursor-pointer transition"
                >
                  <Upload className="w-5 h-5 text-[#9A72D6]" />
                  <span>点击上传你家小猫/小狗/小宠的清晰正面或侧面照</span>
                  <span className="text-[10px] opacity-65">
                    自动还原品种、三花/虎斑/奶牛/布偶重点色、折耳/垂耳、卷尾/柯基短尾、项圈
                  </span>
                </button>
              )}

              {analyzing && (
                <div className="rounded-2xl bg-purple-50/90 border border-purple-200 p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[#4A3266] flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7E52BA]" />
                      <span>正在 1:1 复刻你的毛孩子...</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#7E52BA]">
                      已用 {analyzeElapsed}s · 预计 ~12s
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-purple-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#A982E8] to-[#F28BB2] transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          94,
                          analyzeStage === 1
                            ? 24
                            : analyzeStage === 2
                              ? 45 + Math.min(35, analyzeElapsed * 4)
                              : 84 + Math.min(10, analyzeElapsed)
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="space-y-1 text-[11px]">
                    {[
                      { id: 1, label: '预处理照片与毛色主色调采样' },
                      { id: 2, label: 'AI 视觉识别品种、花纹、耳型、尾型与项圈' },
                      { id: 3, label: '组装 1:1 专属 3D 萌宠模型参数' },
                    ].map((st) => {
                      const done = analyzeStage > st.id;
                      const active = analyzeStage === st.id;
                      return (
                        <div
                          key={st.id}
                          className={`flex items-center gap-1.5 font-bold ${
                            done
                              ? 'text-emerald-700'
                              : active
                                ? 'text-[#5A348A]'
                                : 'opacity-45'
                          }`}
                        >
                          {done ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : active ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7E52BA] shrink-0" />
                          ) : (
                            <span className="w-3.5 h-3.5 rounded-full border border-purple-300 inline-block shrink-0" />
                          )}
                          <span>{st.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {photoError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  {photoError}
                </div>
              )}

              {/* BYOK API Key Config */}
              <div className="rounded-2xl bg-purple-50/55 border border-purple-200/80 p-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowApiConfig((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] font-extrabold text-[#4A3266] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Settings2 className="w-3.5 h-3.5 text-[#7E52BA]" />
                    <span>
                      视觉模型 API Key 配置
                      {customApiKey.trim()
                        ? '（已填自带 Key）'
                        : aiConfigured
                          ? '（可选）'
                          : '（需填写）'}
                    </span>
                  </span>
                  <span className="text-[10px] text-[#7E52BA]">
                    {showApiConfig ? '收起 ▲' : '展开 ▼'}
                  </span>
                </button>

                {showApiConfig && (
                  <div className="space-y-2 pt-1 border-t border-purple-200/60">
                    <div>
                      <label className="block text-[10px] font-bold text-[#6E548C] mb-1">
                        模型服务商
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
                    </div>

                    {providerId === 'custom' && (
                      <div>
                        <label className="block text-[10px] font-bold text-[#6E548C] mb-1">
                          自定义 Base URL（仅公网 HTTPS）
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

                    {activePreset.models.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] font-bold text-[#8A71A8]">常用：</span>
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

                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-[10px] font-semibold text-[#6E548C] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={persistApiKey}
                          onChange={(e) => setPersistApiKey(e.target.checked)}
                          className="rounded border-[#C8B2E6] accent-[#7E52BA]"
                        />
                        <span>在本机长期记住 Key（默认关闭标签页清除）</span>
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
                        与工位识图共用同一套自带 Key 配置；Key 仅存浏览器，服务端单次转发不落库。
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {recognizedPet && (
                <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-emerald-900">
                      ✨ 1:1 识别完成：{recognizedPet.breedZh}「{photoNameHint.trim() || recognizedPet.name}」
                    </span>
                    <div className="flex items-center gap-1">
                      {[recognizedPet.color, recognizedPet.secondaryColor, recognizedPet.accentColor]
                        .filter(Boolean)
                        .map((c, idx) => (
                          <span
                            key={idx}
                            className="w-4 h-4 rounded-full border border-black/15"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-800">{recognizedPet.descriptionZh}</p>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold text-emerald-900/80">
                    <span className="rounded-lg bg-white px-2 py-0.5">
                      花纹：{PATTERN_OPTIONS.find((p) => p.key === recognizedPet.pattern)?.label || recognizedPet.pattern}
                    </span>
                    <span className="rounded-lg bg-white px-2 py-0.5">
                      耳型：{EAR_OPTIONS.find((e) => e.key === recognizedPet.earShape)?.label || recognizedPet.earShape}
                    </span>
                    <span className="rounded-lg bg-white px-2 py-0.5">
                      尾巴：{TAIL_OPTIONS.find((t) => t.key === recognizedPet.tailStyle)?.label || recognizedPet.tailStyle}
                    </span>
                    <span className="rounded-lg bg-white px-2 py-0.5">
                      体型：{BUILD_OPTIONS.find((b) => b.key === recognizedPet.bodyBuild)?.label || recognizedPet.bodyBuild}
                    </span>
                  </div>
                  <button
                    onClick={handleConfirmPhotoPet}
                    disabled={pets.length >= 6}
                    className="w-full game-btn-primary rounded-xl py-2 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    <span>放入工位陪伴我</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-white/80 border border-purple-200/80 p-3.5 space-y-2.5 text-xs">
              <div className="grid grid-cols-4 gap-1.5">
                {PET_SPECIES.map((spec) => (
                  <button
                    key={spec.type}
                    onClick={() => {
                      setNewPetType(spec.type);
                      setNewPetColor(spec.colors[0]);
                      setNewPetName(spec.defaultName);
                      setNewEarShape(spec.type === 'dog' ? 'floppy' : 'pointy');
                    }}
                    className={`rounded-xl py-1.5 font-bold flex flex-col items-center gap-0.5 cursor-pointer border ${
                      newPetType === spec.type
                        ? 'bg-[#EFE3FC] border-[#B48CE6] text-[#422766]'
                        : 'bg-white border-transparent hover:bg-purple-50'
                    }`}
                  >
                    <span className="text-base">{spec.emoji}</span>
                    <span>{spec.label}</span>
                  </button>
                ))}
              </div>

              {(newPetType === 'cat' || newPetType === 'dog') && (
                <>
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold opacity-75">花色图案</div>
                    <div className="flex flex-wrap gap-1">
                      {PATTERN_OPTIONS.map((p) => (
                        <button
                          key={p.key}
                          onClick={() => setNewPattern(p.key)}
                          className={`rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer border ${
                            newPattern === p.key
                              ? 'bg-[#EFE3FC] border-[#B48CE6] text-[#422766]'
                              : 'bg-white border-purple-100'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-[10px] font-bold opacity-75 mb-1">耳型</div>
                      <select
                        value={newEarShape}
                        onChange={(e) => setNewEarShape(e.target.value as PetEarShape)}
                        className="w-full rounded-xl bg-white border border-purple-200 px-2 py-1 text-[11px] font-bold"
                      >
                        {EAR_OPTIONS.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold opacity-75 mb-1">尾巴</div>
                      <select
                        value={newTailStyle}
                        onChange={(e) => setNewTailStyle(e.target.value as PetTailStyle)}
                        className="w-full rounded-xl bg-white border border-purple-200 px-2 py-1 text-[11px] font-bold"
                      >
                        {TAIL_OPTIONS.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold opacity-75 mb-1">体型</div>
                      <select
                        value={newBodyBuild}
                        onChange={(e) => setNewBodyBuild(e.target.value as PetBodyBuild)}
                        className="w-full rounded-xl bg-white border border-purple-200 px-2 py-1 text-[11px] font-bold"
                      >
                        {BUILD_OPTIONS.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold opacity-75">主毛色</span>
                <div className="flex items-center gap-1.5">
                  {selectedSpec.colors.map((c) => (
                    <button
                      key={c}
                      aria-label={`选择宠物毛色 ${c}`}
                      onClick={() => setNewPetColor(c)}
                      className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                        newPetColor === c ? 'border-[#7E52BA] scale-110' : 'border-white shadow-sm'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={newPetColor}
                    onChange={(e) => setNewPetColor(e.target.value)}
                    title="自定义主色"
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold opacity-75">副色 / 斑纹色 / 项圈</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newSecColor}
                    onChange={(e) => setNewSecColor(e.target.value)}
                    title="腹部/爪子副色"
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <input
                    type="color"
                    value={newAccColor}
                    onChange={(e) => setNewAccColor(e.target.value)}
                    title="斑纹/重点色"
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <button
                    onClick={() => setNewCollar(newCollar ? '' : '#E55B6E')}
                    className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border cursor-pointer ${
                      newCollar ? 'bg-rose-100 border-rose-300 text-rose-800' : 'bg-white border-purple-100'
                    }`}
                  >
                    {newCollar ? '🔔 铃铛项圈开' : '无项圈'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  maxLength={10}
                  value={newPetName}
                  onChange={(e) => setNewPetName(e.target.value)}
                  placeholder="给它起个名字..."
                  className="flex-1 rounded-xl bg-white border border-purple-200 px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-[#9A72D6]"
                />
                <button
                  onClick={handleManualAdd}
                  disabled={pets.length >= 6}
                  className="game-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新增宠物</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
