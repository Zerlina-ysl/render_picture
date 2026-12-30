import { create } from 'zustand';
import {
  FURNITURE_CATALOG,
  type ActivityType,
  type ArtStyle,
  type AvatarConfig,
  type FurnitureInstance,
  type LiveActivityState,
  type RoomData,
  type StudyRoomData,
  type UserProfile,
} from '../../shared/types';
import {
  analyzePhotosApi,
  deleteRoomApi,
  evaluateRoomApi,
  fetchBootstrap,
  fetchPublicEmbed,
  fetchStudyRoomApi,
  recompileRoomApi,
  recoverByPasscode,
  refineRoomApi,
  rotatePasscodeApi,
  rotateReportTokenApi,
  saveUserAvatar,
  updateRoomApi,
} from '../api/client';

export interface ChibiCommand {
  id: number;
  type: 'walk' | 'interact' | 'pet' | 'return_desk';
  x: number;
  z: number;
  furnitureId?: string;
  petId?: string;
  petName?: string;
  emoji?: string;
  label?: string;
}

export type GenerationStage =
  | 'analyzing'
  | 'evaluating'
  | 'refining'
  | 're_evaluating'
  | 'done'
  | 'error';

export interface GenerationProgressState {
  active: boolean;
  stage: GenerationStage;
  stageIndex: number;
  totalStages: number;
  title: string;
  detail: string;
  startedAt: number;
  stageStartedAt: number;
  etaSeconds: number;
  beforeScore?: number;
  afterScore?: number;
  errorMessage?: string;
}

interface GameState {
  loading: boolean;
  saving: boolean;
  analyzing: boolean;
  readOnlyEmbed: boolean;
  embedError: string | null;
  generationProgress: GenerationProgressState | null;
  user: UserProfile | null;
  rooms: RoomData[];
  activeRoomId: string | null;
  aiConfigured: boolean;
  aiModel: string;

  showUploadModal: boolean;
  showAvatarModal: boolean;
  toast: string | null;
  chibiCommand: ChibiCommand | null;
  liveActivity: LiveActivityState | null;
  viewMode: 'desk' | 'pet';
  studyRoom: StudyRoomData | null;
  focusedMemberIdx: number | null;

  setLiveActivity: (state: LiveActivityState | null) => void;
  setViewMode: (mode: 'desk' | 'pet') => void;
  setStudyRoom: (room: StudyRoomData | null) => void;
  setFocusedMemberIdx: (idx: number | null) => void;
  triggerDemoActivity: (activity: ActivityType) => Promise<void>;

  bootstrap: () => Promise<void>;
  bootstrapEmbed: (embedId: string) => Promise<void>;
  bootstrapStudyEmbed: (studyCode: string) => Promise<void>;
  recoverPasscode: (passcode: string) => Promise<void>;
  rotateReportToken: () => Promise<void>;
  rotatePasscode: () => Promise<void>;
  selectRoom: (roomId: string) => void;
  setShowUploadModal: (val: boolean) => void;
  setShowAvatarModal: (val: boolean) => void;
  clearGenerationProgress: () => void;
  showToast: (msg: string) => void;

  commandChibiWalk: (x: number, z: number) => void;
  commandChibiInteract: (item: FurnitureInstance) => void;
  commandChibiPet: (petId?: string, petName?: string) => void;
  commandChibiReturnDesk: () => void;

  toggleLightingMode: () => Promise<void>;
  setArtStyle: (artStyle: ArtStyle) => Promise<void>;
  toggleLamp: (furnitureId: string) => Promise<void>;

  generateRoomFromPhotos: (payload: {
    images: string[];
    roomNameHint?: string;
    artStyleHint?: ArtStyle;
    dominantColors?: string[];
    forceRefresh?: boolean;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }) => Promise<void>;
  recompileActiveRoom: () => Promise<void>;
  replaceRoom: (room: RoomData) => void;
  deleteRoom: (roomId: string) => Promise<void>;
  updateAvatar: (avatar: AvatarConfig) => Promise<void>;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let bootstrapInFlight: Promise<void> | null = null;

export const useGameStore = create<GameState>((set, get) => ({
  loading: true,
  saving: false,
  analyzing: false,
  readOnlyEmbed: false,
  embedError: null,
  generationProgress: null,
  user: null,
  rooms: [],
  activeRoomId: null,
  aiConfigured: false,
  aiModel: 'deepseek-v4.1-flash',

  showUploadModal: false,
  showAvatarModal: false,
  toast: null,
  chibiCommand: null,
  liveActivity: null,
  viewMode: 'desk',
  studyRoom: null,
  focusedMemberIdx: null,

  setLiveActivity: (state) => set({ liveActivity: state }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setStudyRoom: (room) => set({ studyRoom: room }),
  setFocusedMemberIdx: (idx) => set({ focusedMemberIdx: idx }),

  triggerDemoActivity: async (activity) => {
    try {
      const res = await fetch('/api/activity/override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activity }),
      });
      if (res.ok) {
        const data = (await res.json()) as { state: LiveActivityState };
        set({ liveActivity: data.state });
      }
    } catch {
      // ignore
    }
  },

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = setTimeout(() => set({ toast: null }), 3200);
  },

  bootstrap: async () => {
    if (bootstrapInFlight) return bootstrapInFlight;
    bootstrapInFlight = (async () => {
      set({ loading: true, readOnlyEmbed: false, embedError: null });
      try {
        const data = await fetchBootstrap();
        set({
          user: data.user,
          rooms: data.rooms,
          activeRoomId: data.rooms[0]?.id ?? null,
          aiConfigured: data.aiConfigured,
          aiModel: data.aiModel,
          loading: false,
        });
      } catch (err) {
        set({ loading: false });
        get().showToast(err instanceof Error ? err.message : '加载工位失败');
      } finally {
        bootstrapInFlight = null;
      }
    })();
    return bootstrapInFlight;
  },

  bootstrapEmbed: async (embedId) => {
    set({ loading: true, readOnlyEmbed: true, embedError: null });
    try {
      const data = await fetchPublicEmbed(embedId);
      set({
        user: {
          id: data.embedId,
          passcode: '',
          embedId: data.embedId,
          reportToken: '',
          avatar: data.avatar,
          createdAt: '',
        },
        rooms: [data.room],
        activeRoomId: data.room.id,
        liveActivity: data.liveActivity,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        embedError: err instanceof Error ? err.message : '无法加载该公开工位',
      });
    }
  },

  bootstrapStudyEmbed: async (studyCode) => {
    set({ loading: true, readOnlyEmbed: true, embedError: null });
    try {
      const { studyRoom } = await fetchStudyRoomApi(studyCode);
      const firstMember = studyRoom.members[0];
      if (!firstMember) {
        throw new Error('该自习室暂无在线成员');
      }
      set({
        user: {
          id: 'embed_viewer',
          passcode: '',
          embedId: firstMember.embedId,
          reportToken: '',
          avatar: firstMember.avatar,
          createdAt: '',
        },
        rooms: [firstMember.room],
        activeRoomId: firstMember.room.id,
        studyRoom,
        liveActivity: firstMember.liveActivity,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        embedError: err instanceof Error ? err.message : '无法加载该自习室',
      });
    }
  },

  recoverPasscode: async (passcode) => {
    set({ loading: true });
    try {
      const data = await recoverByPasscode(passcode);
      set({
        user: data.user,
        rooms: data.rooms,
        activeRoomId: data.rooms[0]?.id ?? null,
        aiConfigured: data.aiConfigured,
        aiModel: data.aiModel,
        loading: false,
      });
      get().showToast('✨ 欢迎回来，已安全恢复你的工位与宠物！');
    } catch (err) {
      set({ loading: false });
      get().showToast(err instanceof Error ? err.message : '通行码无效');
    }
  },

  rotateReportToken: async () => {
    try {
      const updated = await rotateReportTokenApi();
      set({ user: updated });
      get().showToast('🔐 已重置本机上报 Token，请同步更新本机脚本命令');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : '重置 Token 失败');
    }
  },

  rotatePasscode: async () => {
    try {
      const updated = await rotatePasscodeApi();
      set({ user: updated });
      get().showToast('🔐 已生成全新高熵恢复通行码，请妥善保存');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : '刷新恢复码失败');
    }
  },

  selectRoom: (roomId) => set({ activeRoomId: roomId }),
  setShowUploadModal: (val) => set({ showUploadModal: val }),
  setShowAvatarModal: (val) => set({ showAvatarModal: val }),
  clearGenerationProgress: () => set({ generationProgress: null }),

  commandChibiWalk: (x, z) =>
    set({
      chibiCommand: {
        id: Date.now() + Math.random(),
        type: 'walk',
        x,
        z,
      },
    }),

  commandChibiInteract: (item) => {
    const def = FURNITURE_CATALOG[item.catalogKey];
    set({
      chibiCommand: {
        id: Date.now() + Math.random(),
        type: 'interact',
        x: item.x,
        z: item.z,
        furnitureId: item.id,
        emoji: def.interaction.emoji,
        label: def.interaction.labelZh,
      },
    });
  },

  commandChibiPet: (petId, petName) =>
    set({
      chibiCommand: {
        id: Date.now() + Math.random(),
        type: 'pet',
        x: 0,
        z: 0,
        petId,
        petName,
      },
    }),

  commandChibiReturnDesk: () =>
    set({
      chibiCommand: {
        id: Date.now() + Math.random(),
        type: 'return_desk',
        x: 0,
        z: 0,
      },
    }),

  toggleLightingMode: async () => {
    const active = get().rooms.find((r) => r.id === get().activeRoomId);
    if (!active) return;
    const nextMode = active.lightingMode === 'day' ? 'night' : 'day';
    set((s) => ({
      rooms: s.rooms.map((r) => (r.id === active.id ? { ...r, lightingMode: nextMode } : r)),
    }));
    try {
      const { room } = await updateRoomApi(active.id, { lightingMode: nextMode });
      set((s) => ({ rooms: s.rooms.map((r) => (r.id === room.id ? room : r)) }));
      get().showToast(nextMode === 'night' ? '🌙 已切换至柔和夜晚模式' : '☀️ 已切换至晴朗白昼模式');
    } catch {
      // ignore
    }
  },

  setArtStyle: async (artStyle) => {
    const active = get().rooms.find((r) => r.id === get().activeRoomId);
    if (!active || active.artStyle === artStyle) return;
    set((s) => ({
      rooms: s.rooms.map((r) => (r.id === active.id ? { ...r, artStyle } : r)),
    }));
    try {
      const { room } = await updateRoomApi(active.id, { artStyle });
      set((s) => ({ rooms: s.rooms.map((r) => (r.id === room.id ? room : r)) }));
    } catch {
      // ignore
    }
  },

  toggleLamp: async (furnitureId) => {
    const active = get().rooms.find((r) => r.id === get().activeRoomId);
    if (!active) return;
    const nextFurniture = active.furniture.map((f) =>
      f.id === furnitureId ? { ...f, isLit: !(f.isLit ?? true) } : f
    );
    set((s) => ({
      rooms: s.rooms.map((r) =>
        r.id === active.id ? { ...r, furniture: nextFurniture } : r
      ),
    }));
    if (get().readOnlyEmbed) return;
    try {
      await updateRoomApi(active.id, { furniture: nextFurniture });
    } catch {
      // ignore
    }
  },

  generateRoomFromPhotos: async (payload) => {
    const startedAt = Date.now();
    set({
      analyzing: true,
      generationProgress: {
        active: true,
        stage: 'analyzing',
        stageIndex: 1,
        totalStages: 2,
        title: '正在精细识别你的工位与桌面细节',
        detail: 'AI 正在提取桌面摆件、电脑、水杯、书本、真实配色与 3D 积木造型...',
        startedAt,
        stageStartedAt: startedAt,
        etaSeconds: 22,
      },
    });
    try {
      const res = await analyzePhotosApi(payload);
      set((state) => ({
        rooms: [res.room, ...state.rooms],
        activeRoomId: res.room.id,
        analyzing: false,
        showUploadModal: false,
        generationProgress: {
          active: true,
          stage: 'evaluating',
          stageIndex: 2,
          totalStages: 2,
          title: '工位已生成，正在进行原图盲审自检',
          detail: '正在截取无遮挡 3D 工位特写并与你的照片盲审比对...',
          startedAt,
          stageStartedAt: Date.now(),
          etaSeconds: 16,
        },
      }));

      // Strict blind workstation self-eval + 1 auto-refine pass if score < 75
      void (async () => {
        try {
          await new Promise((r) => setTimeout(r, 950));
          const shots = window.__captureRoomViews ? window.__captureRoomViews() : [];
          if (shots.length > 0) {
            const { report: firstReport } = await evaluateRoomApi(res.room.id, {
              renderSnapshots: shots,
              customApi: payload.customApi,
            });

            if (firstReport.overallScore < 75) {
              set({
                generationProgress: {
                  active: true,
                  stage: 'refining',
                  stageIndex: 2,
                  totalStages: 3,
                  title: `盲审 ${firstReport.overallScore} 分，正在按原图自动精修工位`,
                  detail: firstReport.summary,
                  startedAt,
                  stageStartedAt: Date.now(),
                  etaSeconds: 22,
                  beforeScore: firstReport.overallScore,
                },
              });
              try {
                const { room: fixedRoom } = await refineRoomApi(res.room.id, {
                  customApi: payload.customApi,
                });
                get().replaceRoom(fixedRoom);
                await new Promise((r) => setTimeout(r, 950));
                const shotsAfter = window.__captureRoomViews ? window.__captureRoomViews() : [];
                const { report: secondReport } = await evaluateRoomApi(fixedRoom.id, {
                  renderSnapshots: shotsAfter,
                  customApi: payload.customApi,
                });
                set({
                  generationProgress: {
                    active: true,
                    stage: 'done',
                    stageIndex: 3,
                    totalStages: 3,
                    title: '3D 专属工位已精修完成，小人已入座！',
                    detail: secondReport.summary,
                    startedAt,
                    stageStartedAt: Date.now(),
                    etaSeconds: 0,
                    beforeScore: firstReport.overallScore,
                    afterScore: secondReport.overallScore,
                  },
                });
                return;
              } catch {
                // fall through with firstReport if refine fails
              }
            }

            set({
              generationProgress: {
                active: true,
                stage: 'done',
                stageIndex: 2,
                totalStages: 2,
                title: '3D 专属工位已生成，小人已入座！',
                detail: firstReport.summary,
                startedAt,
                stageStartedAt: Date.now(),
                etaSeconds: 0,
                afterScore: firstReport.overallScore,
              },
            });
            return;
          }
        } catch {
          // fallback to done even if eval fails
        }
        set({
          generationProgress: {
            active: true,
            stage: 'done',
            stageIndex: 2,
            totalStages: 2,
            title: '3D 专属工位已生成，小人已入座！',
            detail: res.providerNote,
            startedAt,
            stageStartedAt: Date.now(),
            etaSeconds: 0,
          },
        });
      })();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成工位失败';
      set({
        analyzing: false,
        generationProgress: {
          active: true,
          stage: 'error',
          stageIndex: 1,
          totalStages: 2,
          title: '工位识图生成失败',
          detail: '请检查网络或 API Key 后点击返回重试',
          startedAt,
          stageStartedAt: Date.now(),
          etaSeconds: 0,
          errorMessage: msg,
        },
      });
      throw err;
    }
  },

  recompileActiveRoom: async () => {
    const { activeRoomId } = get();
    if (!activeRoomId) return;
    set({ saving: true });
    try {
      const { room } = await recompileRoomApi(activeRoomId);
      set((state) => ({
        rooms: state.rooms.map((r) => (r.id === room.id ? room : r)),
        saving: false,
      }));
      get().showToast('⚡ 已使用缓存识图 0 Token 重新排布工位！');
    } catch (err) {
      set({ saving: false });
      get().showToast(err instanceof Error ? err.message : '重新排布失败');
    }
  },

  replaceRoom: (updatedRoom) => {
    set((s) => ({
      rooms: s.rooms.map((r) => (r.id === updatedRoom.id ? updatedRoom : r)),
    }));
  },

  deleteRoom: async (roomId) => {
    const { rooms, activeRoomId } = get();
    if (rooms.length <= 1) {
      get().showToast('至少要保留一个工位哦~');
      return;
    }
    try {
      const { rooms: nextRooms } = await deleteRoomApi(roomId);
      set({
        rooms: nextRooms,
        activeRoomId: activeRoomId === roomId ? nextRooms[0]?.id ?? null : activeRoomId,
      });
      get().showToast('已移除当前工位');
    } catch {
      get().showToast('移除工位失败');
    }
  },

  updateAvatar: async (avatar) => {
    try {
      const updated = await saveUserAvatar(avatar);
      set({ user: updated });
      get().showToast('✨ 外观与宠物配置已保存！');
    } catch {
      get().showToast('保存配置失败');
    }
  },
}));
