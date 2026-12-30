import { useEffect, useState } from 'react';
import { Camera, Shirt, PawPrint, Users } from 'lucide-react';
import type { LiveActivityState, PetInstance } from '../shared/types';
import { DEFAULT_AVATAR } from '../shared/types';
import { fetchStudyRoomApi, joinStudyRoomApi } from './api/client';
import { useGameStore } from './store/useGameStore';
import { RoomScene } from './components/scene/RoomScene';
import { TopBar } from './components/ui/TopBar';
import { PhotoUploadModal } from './components/ui/PhotoUploadModal';
import { AvatarModal } from './components/ui/AvatarModal';
import { GenerationProgressModal } from './components/ui/GenerationProgressModal';
import { PetModal } from './components/ui/PetModal';
import { StudyRoomModal } from './components/ui/StudyRoomModal';

export function App() {
  const loading = useGameStore((s) => s.loading);
  const embedError = useGameStore((s) => s.embedError);
  const user = useGameStore((s) => s.user);
  const rooms = useGameStore((s) => s.rooms);
  const activeRoomId = useGameStore((s) => s.activeRoomId);
  const toast = useGameStore((s) => s.toast);
  const viewMode = useGameStore((s) => s.viewMode);
  const studyRoom = useGameStore((s) => s.studyRoom);

  const bootstrap = useGameStore((s) => s.bootstrap);
  const bootstrapEmbed = useGameStore((s) => s.bootstrapEmbed);
  const bootstrapStudyEmbed = useGameStore((s) => s.bootstrapStudyEmbed);
  const setShowUploadModal = useGameStore((s) => s.setShowUploadModal);
  const setShowAvatarModal = useGameStore((s) => s.setShowAvatarModal);
  const setLiveActivity = useGameStore((s) => s.setLiveActivity);
  const setViewMode = useGameStore((s) => s.setViewMode);
  const setStudyRoom = useGameStore((s) => s.setStudyRoom);
  const commandChibiPet = useGameStore((s) => s.commandChibiPet);
  const commandChibiReturnDesk = useGameStore((s) => s.commandChibiReturnDesk);
  const updateAvatar = useGameStore((s) => s.updateAvatar);
  const showToast = useGameStore((s) => s.showToast);

  const [showPetModal, setShowPetModal] = useState(false);
  const [showStudyModal, setShowStudyModal] = useState(false);

  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isEmbed = searchParams?.get('embed') === '1';
  const queryDeskId = searchParams?.get('desk')?.trim() || '';
  const queryStudyCode = searchParams?.get('study')?.trim() || '';

  useEffect(() => {
    if (isEmbed && queryStudyCode) {
      void bootstrapStudyEmbed(queryStudyCode);
    } else if (isEmbed && queryDeskId) {
      void bootstrapEmbed(queryDeskId);
    } else {
      void bootstrap();
    }
  }, [isEmbed, queryDeskId, queryStudyCode, bootstrap, bootstrapEmbed, bootstrapStudyEmbed]);

  // Auto-join shared co-working study room when non-embed ?study=DESK-XXXX is present
  useEffect(() => {
    if (loading || isEmbed || !queryStudyCode) return;
    void (async () => {
      try {
        const { studyRoom: joined } = await joinStudyRoomApi({
          code: queryStudyCode,
          roomId: activeRoomId || undefined,
        });
        setStudyRoom(joined);
        showToast(`🎉 已加入工位自习室「${joined.name}」(${joined.code})`);
      } catch {
        // ignore invalid code
      }
    })();
  }, [loading, isEmbed, queryStudyCode, activeRoomId, setStudyRoom, showToast]);

  // Poll real-time OS / remote-agent activity cleanly (works seamlessly on Cloudflare Workers + D1 and local dev)
  useEffect(() => {
    if (loading || embedError) return;
    if (isEmbed && queryStudyCode) return; // Study room poller already updates all member statuses

    const endpoint =
      isEmbed && queryDeskId
        ? `/api/activity/current?embed=${encodeURIComponent(queryDeskId)}`
        : '/api/activity/current';

    let cancelled = false;
    const poll = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(endpoint, { credentials: 'same-origin' });
        if (!res.ok) return;
        const payload = (await res.json()) as { state?: LiveActivityState };
        if (!cancelled && payload?.state?.activity) {
          setLiveActivity(payload.state);
        }
      } catch {
        // ignore transient network errors
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 12_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loading, embedError, isEmbed, queryDeskId, queryStudyCode, setLiveActivity]);

  // Poll live co-working study room updates cleanly (Cloudflare Workers + D1 compatible)
  useEffect(() => {
    if (!studyRoom?.code) return;
    const code = studyRoom.code;
    let cancelled = false;

    const pollStudy = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const { studyRoom: latest } = await fetchStudyRoomApi(code);
        if (!cancelled && latest?.code) {
          if (!isEmbed && user?.id && !latest.members.some((m) => m.userId === user.id)) {
            setStudyRoom(null);
            showToast('👋 你已被移出自习室，已回到单人工位模式');
            return;
          }
          setStudyRoom(latest);
        }
      } catch {
        // ignore transient errors
      }
    };

    const timer = window.setInterval(() => void pollStudy(), 5_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void pollStudy();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [studyRoom?.code, setStudyRoom]);

  const activeRoom = rooms.find((r) => r.id === activeRoomId);
  const activeArtStyle =
    activeRoom?.artStyle === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood';

  if (loading) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#F6F0FA] text-[#5B407A] gap-3">
        <div className="text-4xl animate-bounce">💻</div>
        <div className="text-sm font-extrabold">正在唤醒专属 3D 工位...</div>
      </div>
    );
  }

  if (embedError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#F6F0FA] text-[#5B407A] gap-2 p-6 text-center">
        <div className="text-3xl">🪟</div>
        <div className="text-sm font-extrabold">{embedError}</div>
        <div className="text-xs opacity-75">
          请确认嵌入链接中的公开展示 ID（<code>?embed=1&amp;desk=desk_...</code>）是否正确。
        </div>
      </div>
    );
  }

  const avatar = user?.avatar || DEFAULT_AVATAR;
  const currentPets: PetInstance[] = Array.isArray(avatar.pets)
    ? avatar.pets
    : avatar.petType === 'none'
      ? []
      : [
          {
            id: 'pet_default',
            type: avatar.petType || 'cat',
            name:
              avatar.petType === 'dog'
                ? '柴柴'
                : avatar.petType === 'turtle'
                  ? '绿豆'
                  : avatar.petType === 'bird'
                    ? '蓝莓'
                    : '橘座',
            color: avatar.petColor || '#F5C487',
          },
        ];

  const handleAddPet = async (pet: PetInstance) => {
    if (currentPets.length >= 6) {
      showToast('工位最多同时陪伴 6 只宠物哦~');
      return;
    }
    const nextPets = [...currentPets, pet];
    await updateAvatar({
      ...avatar,
      petType: nextPets[0]?.type ?? 'none',
      petColor: nextPets[0]?.color,
      pets: nextPets,
    });
    setViewMode('pet');
    showToast(`🐾 「${pet.name}」${pet.breedZh ? `(${pet.breedZh})` : ''} 已加入你的工位！`);
  };

  const handleRemovePet = async (petId: string) => {
    const nextPets = currentPets.filter((p) => p.id !== petId);
    await updateAvatar({
      ...avatar,
      petType: nextPets[0]?.type ?? 'none',
      petColor: nextPets[0]?.color,
      pets: nextPets,
    });
    showToast('已送小宠物去午睡啦~');
  };

  const handleToggleWorkOrPet = () => {
    if (viewMode === 'desk') {
      setViewMode('pet');
      const firstPet = currentPets[0];
      commandChibiPet(firstPet?.id, firstPet?.name);
      showToast(
        firstPet
          ? `🐾 离开工位，走过去撸「${firstPet.name}」啦~`
          : '🐾 离开工位活动一下，也可以拍一张宠物照领养进来！'
      );
    } else {
      setViewMode('desk');
      commandChibiReturnDesk();
      showToast('💻 走回工位，继续专注忙碌！');
    }
  };

  return (
    <div
      data-theme={activeArtStyle}
      className="relative w-full h-full overflow-hidden select-none"
    >
      {/* Main 3D Workstation / Co-Working Studio Scene */}
      <RoomScene />

      {/* Clean Top HUD (hidden automatically in ?embed=1 blog widget mode) */}
      {!isEmbed && <TopBar />}

      {/* Clean Focused Bottom Dock (hidden automatically in ?embed=1 blog widget mode) */}
      {!isEmbed && activeRoom && (
        <div className="pointer-events-none fixed bottom-3 sm:bottom-4 left-0 right-0 z-20 flex flex-col items-center gap-1.5 sm:gap-2 px-2 sm:px-3">
          <div className="max-w-[95vw] truncate rounded-full bg-white/80 backdrop-blur-sm border border-[#E5D5F7] px-3 py-1 text-[10px] sm:text-[11px] font-semibold text-[#6F558E] shadow-sm">
            {studyRoom && studyRoom.members.length > 1
              ? `🏫 ${studyRoom.name} (${studyRoom.code}) · 点击搭子小人可递咖啡 · 🖱️ 拖拽环视`
              : '💻 实时同步电脑状态 · 🐾 点击宠物互动 · 🖱️ 拖拽旋转视角'}
          </div>

          <div className="pointer-events-auto game-panel max-w-full overflow-x-auto rounded-3xl p-1.5 sm:p-2 flex items-center gap-1 sm:gap-2">
            <button
              onClick={() => setShowUploadModal(true)}
              className="game-btn-primary shrink-0 whitespace-nowrap flex items-center gap-1 sm:gap-1.5 rounded-2xl px-2.5 sm:px-4 py-2 sm:py-2.5 text-[11px] sm:text-sm font-extrabold cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>单图复刻</span>
              <span className="hidden sm:inline -ml-1">工位</span>
            </button>

            <button
              onClick={() => setShowPetModal(true)}
              className="game-btn shrink-0 whitespace-nowrap flex items-center gap-1 sm:gap-1.5 rounded-2xl px-2.5 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-sm font-bold cursor-pointer"
            >
              <PawPrint className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#E67E45] shrink-0" />
              <span>宠物 ({currentPets.length})</span>
            </button>

            <button
              onClick={handleToggleWorkOrPet}
              className="game-btn shrink-0 whitespace-nowrap flex items-center gap-1 sm:gap-1.5 rounded-2xl px-2.5 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-sm font-bold cursor-pointer"
            >
              <span>{viewMode === 'desk' ? '🐱 去撸宠' : '💻 回工位'}</span>
            </button>

            <button
              onClick={() => setShowStudyModal(true)}
              className={`shrink-0 whitespace-nowrap flex items-center gap-1 sm:gap-1.5 rounded-2xl px-2.5 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-sm font-bold cursor-pointer ${
                studyRoom ? 'game-btn-active' : 'game-btn'
              }`}
            >
              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#7E52BA] shrink-0" />
              <span>{studyRoom ? `一起学 (${studyRoom.members.length})` : '一起学'}</span>
            </button>

            <button
              onClick={() => setShowAvatarModal(true)}
              aria-label="小人换装与账号通行码"
              title="小人换装与账号通行码"
              className="game-btn shrink-0 whitespace-nowrap flex items-center gap-1 sm:gap-1.5 rounded-2xl px-2.5 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-sm font-bold cursor-pointer"
            >
              <Shirt className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#9A72D6] shrink-0" />
              <span className="hidden sm:inline">换装</span>
            </button>
          </div>
        </div>
      )}

      {/* Modals */}
      {!isEmbed && (
        <>
          <PetModal
            open={showPetModal}
            onClose={() => setShowPetModal(false)}
            pets={currentPets}
            onAddPet={handleAddPet}
            onRemovePet={handleRemovePet}
          />
          <StudyRoomModal
            open={showStudyModal}
            onClose={() => setShowStudyModal(false)}
          />
          <PhotoUploadModal />
          <GenerationProgressModal />
          <AvatarModal />
        </>
      )}

      {/* Floating Toast (positioned above bottom dock so it never overlaps wrapped TopBar) */}
      {!isEmbed && toast && (
        <div className="pointer-events-none fixed bottom-28 left-1/2 -translate-x-1/2 z-50 max-w-md w-[90%] flex justify-center">
          <div className="game-panel rounded-2xl px-4 py-2.5 text-xs font-bold text-center">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
