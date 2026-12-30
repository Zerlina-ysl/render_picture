import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  FURNITURE_CATALOG,
  type AvatarConfig,
  type FurnitureInstance,
  type LiveActivityState,
} from '../../../shared/types';
import { RoomNavGrid, type WorldPoint } from '../../engine/pathfinding';
import {
  clearPettingSession,
  getLivePet,
  startPettingSession,
} from '../../engine/petRegistry';
import type { ChibiCommand } from '../../store/useGameStore';

interface ChibiCharacterProps {
  avatar: AvatarConfig;
  scope?: string;
  roomWidth: number;
  roomDepth: number;
  furniture: FurnitureInstance[];
  command: ChibiCommand | null;
  liveActivity?: LiveActivityState | null;
  viewMode?: 'desk' | 'pet';
}

type ChibiState = 'idle' | 'walk' | 'interact';

const SKIN = '#FFF1E6';
const EYE = '#2E1E3E';
const BLUSH = '#F9AECB';

/**
 * 3D Voxel / Pixel-Art Q-version Chibi Character
 * Built entirely from crisp miniature voxel blocks with bouncy walk, ear/hat bob,
 * A* pathfinding around furniture, autonomous wandering, and furniture interaction.
 */
export function ChibiCharacter({
  avatar,
  scope = 'solo',
  roomWidth,
  roomDepth,
  furniture,
  command,
  liveActivity,
  viewMode = 'desk',
}: ChibiCharacterProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftEarRef = useRef<THREE.Group>(null);
  const rightEarRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  const navGrid = useMemo(
    () => new RoomNavGrid(roomWidth, roomDepth, furniture, 0.28),
    [roomWidth, roomDepth, furniture]
  );

  const posRef = useRef<WorldPoint>({ x: 0.2, z: 0.4 });
  const posYRef = useRef(0);
  const rotYRef = useRef(0);
  const pathRef = useRef<WorldPoint[]>([]);
  const stateRef = useRef<ChibiState>('idle');
  const timerRef = useRef(1.8);
  const walkPhaseRef = useRef(0);
  const activePoseRef = useRef<'stand' | 'sleep' | 'sit' | 'type' | 'pet'>('stand');
  const poseTargetYRef = useRef(0);
  const poseOriginRef = useRef<WorldPoint | null>(null);
  const lastActivityRef = useRef<string | null>(null);
  const hasMountedSeatRef = useRef(false);
  const pendingPetRef = useRef<{
    petId: string;
    petName: string;
    petX: number;
    petZ: number;
  } | null>(null);
  const pendingInteractRef = useRef<{
    furniture: FurnitureInstance;
    emoji: string;
    label: string;
  } | null>(null);

  const [bubble, setBubble] = useState<{ emoji: string; text: string } | null>({
    emoji: '👾',
    text: '欢迎来我的像素小屋~',
  });

  const getWorkstationSeat = () => {
    const chair = furniture.find((f) => f.catalogKey === 'chair');
    const desk = furniture.find(
      (f) => f.catalogKey === 'computer_desk' || f.catalogKey === 'desk'
    );
    if (chair) {
      return {
        anchorItem: chair,
        x: chair.x,
        z: chair.z,
        rotation: chair.rotation,
      };
    }
    if (desk) {
      const def = FURNITURE_CATALOG[desk.catalogKey];
      const halfD = (def.defaultSize[1] * desk.scale * 0.82) / 2;
      const fx = Math.sin(desk.rotation);
      const fz = Math.cos(desk.rotation);
      return {
        anchorItem: desk,
        x: desk.x + fx * (halfD + 0.36),
        z: desk.z + fz * (halfD + 0.36),
        rotation: desk.rotation + Math.PI,
      };
    }
    return null;
  };

  const isWorkstationTarget = (item: FurnitureInstance): boolean => {
    if (
      item.catalogKey === 'computer_desk' ||
      item.catalogKey === 'desk' ||
      item.catalogKey === 'chair'
    ) {
      return true;
    }
    const desk = furniture.find(
      (f) => f.catalogKey === 'computer_desk' || f.catalogKey === 'desk'
    );
    if (desk && item.onSurfaceId === desk.id) return true;
    if (
      item.catalogKey === 'monitor' ||
      item.catalogKey === 'laptop' ||
      item.catalogKey === 'mug' ||
      item.catalogKey === 'speaker' ||
      item.catalogKey === 'headphones'
    ) {
      return true;
    }
    return false;
  };

  const bubbleRestoreTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (bubbleRestoreTimerRef.current) window.clearTimeout(bubbleRestoreTimerRef.current);
    };
  }, []);

  const seatAtWorkstation = (instant = false) => {
    const seat = getWorkstationSeat();
    if (!seat) return false;
    clearPettingSession();
    const anchor = navGrid.getInteractionAnchor(seat.anchorItem);
    poseOriginRef.current = anchor;
    posRef.current = { x: seat.x, z: seat.z };
    rotYRef.current = seat.rotation;
    activePoseRef.current = 'type';
    poseTargetYRef.current = 0.28;
    stateRef.current = 'interact';
    timerRef.current = 999999;
    pathRef.current = [];
    pendingInteractRef.current = null;
    pendingPetRef.current = null;
    if (instant && rootRef.current) {
      posYRef.current = 0.28;
      rootRef.current.position.set(seat.x, 0.28, seat.z);
      rootRef.current.rotation.y = seat.rotation;
    }
    return true;
  };

  const walkBackToWorkstation = () => {
    const seat = getWorkstationSeat();
    if (!seat) return;
    clearPettingSession();
    pendingPetRef.current = null;
    if (
      activePoseRef.current === 'type' &&
      Math.hypot(posRef.current.x - seat.x, posRef.current.z - seat.z) < 0.2
    ) {
      return;
    }
    const anchor = navGrid.getInteractionAnchor(seat.anchorItem);
    const path = navGrid.findPath(posRef.current, anchor);
    if (
      path.length > 0 &&
      Math.hypot(posRef.current.x - seat.x, posRef.current.z - seat.z) > 0.35
    ) {
      activePoseRef.current = 'stand';
      poseTargetYRef.current = 0;
      pathRef.current = path;
      stateRef.current = 'walk';
      pendingInteractRef.current = {
        furniture: seat.anchorItem,
        emoji: liveActivity?.emoji || '💻',
        label: liveActivity?.labelZh || '回到工位继续专注~',
      };
      setBubble({ emoji: '🐾', text: '走回工位继续干活~' });
    } else {
      seatAtWorkstation(false);
      setBubble(
        liveActivity
          ? { emoji: liveActivity.emoji, text: liveActivity.labelZh }
          : { emoji: '💻', text: '正在工位专注中~' }
      );
    }
  };

  useEffect(() => {
    if (viewMode === 'desk') {
      if (!hasMountedSeatRef.current) {
        hasMountedSeatRef.current = true;
        if (seatAtWorkstation(true)) {
          setBubble(
            liveActivity
              ? { emoji: liveActivity.emoji, text: liveActivity.labelZh }
              : { emoji: '💻', text: '正在工位专注中~' }
          );
          return;
        }
      } else {
        walkBackToWorkstation();
        return;
      }
    }
    if (stateRef.current !== 'walk' && stateRef.current !== 'interact') {
      const safe = navGrid.findNearestWalkable(posRef.current);
      if (safe) {
        const world = navGrid.gridToWorld(safe.gx, safe.gz);
        posRef.current = world;
        if (rootRef.current && !hasMountedSeatRef.current) {
          rootRef.current.position.set(world.x, 0, world.z);
        }
      }
    }
  }, [navGrid, furniture, viewMode]);

  useEffect(() => {
    if (liveActivity && activePoseRef.current !== 'pet' && stateRef.current !== 'walk') {
      setBubble({ emoji: liveActivity.emoji, text: liveActivity.labelZh });
    }
  }, [liveActivity]);

  useEffect(() => {
    if (!liveActivity) return;
    const key = `${liveActivity.activity}:${liveActivity.appName}:${liveActivity.source}`;
    if (lastActivityRef.current === key) return;
    lastActivityRef.current = key;

    if (activePoseRef.current !== 'pet' && stateRef.current !== 'walk') {
      setBubble({ emoji: liveActivity.emoji, text: liveActivity.labelZh });
    }
  }, [liveActivity]);

  useEffect(() => {
    if (!command) return;

    if (command.type === 'return_desk') {
      walkBackToWorkstation();
      return;
    }

    if (command.type === 'pet') {
      const livePet = getLivePet(command.petId, scope);
      if (
        activePoseRef.current !== 'stand' &&
        activePoseRef.current !== 'pet' &&
        poseOriginRef.current
      ) {
        posRef.current = { ...poseOriginRef.current };
        activePoseRef.current = 'stand';
        poseTargetYRef.current = 0;
        poseOriginRef.current = null;
      }

      if (!livePet) {
        const path = navGrid.findPath(posRef.current, { x: 0.45, z: -0.35 });
        if (path.length > 0) {
          pathRef.current = path;
          stateRef.current = 'walk';
          pendingInteractRef.current = null;
          pendingPetRef.current = null;
          setBubble({ emoji: '🐾', text: '起来活动活动~' });
        }
        return;
      }

      const dx = posRef.current.x - livePet.x;
      const dz = posRef.current.z - livePet.z;
      const d = Math.hypot(dx, dz) || 1;
      const desiredSpot = {
        x: livePet.x + (dx / d) * 0.42,
        z: livePet.z + (dz / d) * 0.42,
      };
      const safeTile = navGrid.findNearestWalkable(desiredSpot);
      const standSpot = safeTile ? navGrid.gridToWorld(safeTile.gx, safeTile.gz) : desiredSpot;

      startPettingSession({
        scope,
        petId: livePet.id,
        petName: livePet.name,
        chibiX: standSpot.x,
        chibiZ: standSpot.z,
        until: Date.now() + 9500,
      });

      const path = navGrid.findPath(posRef.current, standSpot);
      pendingInteractRef.current = null;
      if (
        path.length > 0 &&
        Math.hypot(posRef.current.x - standSpot.x, posRef.current.z - standSpot.z) > 0.25
      ) {
        pathRef.current = path;
        stateRef.current = 'walk';
        pendingPetRef.current = {
          petId: livePet.id,
          petName: livePet.name,
          petX: livePet.x,
          petZ: livePet.z,
        };
        setBubble({ emoji: '🐾', text: `过来撸「${livePet.name}」啦~` });
      } else {
        rotYRef.current = Math.atan2(livePet.x - posRef.current.x, livePet.z - posRef.current.z);
        activePoseRef.current = 'pet';
        poseTargetYRef.current = 0;
        stateRef.current = 'interact';
        timerRef.current = 5.5;
        pendingPetRef.current = null;
        startPettingSession({
          scope,
          petId: livePet.id,
          petName: livePet.name,
          chibiX: posRef.current.x,
          chibiZ: posRef.current.z,
          until: Date.now() + 5500,
        });
        setBubble({ emoji: '💕', text: `摸摸「${livePet.name}」的小脑袋~` });
      }
      return;
    }

    if (command.type === 'walk') {
      clearPettingSession();
      pendingPetRef.current = null;
      if (
        activePoseRef.current !== 'stand' &&
        activePoseRef.current !== 'pet' &&
        poseOriginRef.current
      ) {
        posRef.current = { ...poseOriginRef.current };
        activePoseRef.current = 'stand';
        poseOriginRef.current = null;
      }
      activePoseRef.current = 'stand';
      const path = navGrid.findPath(posRef.current, { x: command.x, z: command.z });
      if (path.length > 0) {
        pathRef.current = path;
        stateRef.current = 'walk';
        pendingInteractRef.current = null;
        setBubble({ emoji: '🐾', text: '哒哒哒~' });
      }
    } else if (command.type === 'interact' && command.furnitureId) {
      const targetItem = furniture.find((f) => f.id === command.furnitureId);
      if (!targetItem) return;

      // Clicking the desk, chair, or any item ON the desk: stay/sit cleanly at the workstation seat (NEVER clip into the desk!)
      if (isWorkstationTarget(targetItem)) {
        const seat = getWorkstationSeat();
        const reactEmoji = command.emoji || '💻';
        const reactLabel = command.label || '正在工位忙碌~';

        if (activePoseRef.current === 'type' || activePoseRef.current === 'sit') {
          // Already seated at desk: trigger cute reaction bubble without standing up or clipping!
          setBubble({ emoji: reactEmoji, text: reactLabel });
          if (bubbleRestoreTimerRef.current) window.clearTimeout(bubbleRestoreTimerRef.current);
          bubbleRestoreTimerRef.current = window.setTimeout(() => {
            if (liveActivity) {
              setBubble({ emoji: liveActivity.emoji, text: liveActivity.labelZh });
            }
          }, 2600);
          return;
        }

        if (seat) {
          const anchor = navGrid.getInteractionAnchor(seat.anchorItem);
          const path = navGrid.findPath(posRef.current, anchor);
          pathRef.current = path;
          stateRef.current = path.length > 0 ? 'walk' : 'interact';
          pendingInteractRef.current = {
            furniture: seat.anchorItem,
            emoji: reactEmoji,
            label: reactLabel,
          };
          if (path.length === 0) {
            seatAtWorkstation();
            setBubble({ emoji: reactEmoji, text: reactLabel });
          }
          return;
        }
      }

      if (activePoseRef.current !== 'stand' && poseOriginRef.current) {
        posRef.current = { ...poseOriginRef.current };
        activePoseRef.current = 'stand';
        poseOriginRef.current = null;
      }
      const anchor = navGrid.getInteractionAnchor(targetItem);
      const path = navGrid.findPath(posRef.current, anchor);
      pathRef.current = path;
      stateRef.current = path.length > 0 ? 'walk' : 'interact';
      pendingInteractRef.current = {
        furniture: targetItem,
        emoji: command.emoji || '✨',
        label: command.label || '互动中',
      };
      if (path.length === 0) {
        // Already next to furniture: enter pose immediately!
        const def = FURNITURE_CATALOG[targetItem.catalogKey];
        poseOriginRef.current = { ...posRef.current };
        if (def.interaction.type === 'sleep') {
          activePoseRef.current = 'sleep';
          const sleepOffset = 0.05 * targetItem.scale * 0.82;
          posRef.current = {
            x: targetItem.x + Math.sin(targetItem.rotation) * sleepOffset,
            z: targetItem.z + Math.cos(targetItem.rotation) * sleepOffset,
          };
          poseTargetYRef.current = Math.max(0.32, def.defaultSize[2] * targetItem.scale * 0.82 * 0.72);
          rotYRef.current = targetItem.rotation;
          timerRef.current = 6.5;
          setBubble({ emoji: '💤', text: '呼呼大睡中~' });
        } else if (def.interaction.type === 'sit') {
          activePoseRef.current = 'sit';
          posRef.current = { x: targetItem.x, z: targetItem.z };
          poseTargetYRef.current = Math.max(0.22, def.defaultSize[2] * targetItem.scale * 0.82 * 0.48);
          rotYRef.current = targetItem.rotation;
          timerRef.current = 5.5;
          setBubble({ emoji: pendingInteractRef.current.emoji, text: pendingInteractRef.current.label });
        } else {
          activePoseRef.current = 'stand';
          poseTargetYRef.current = 0;
          timerRef.current = 3.4;
          setBubble({ emoji: pendingInteractRef.current.emoji, text: pendingInteractRef.current.label });
        }
        pendingInteractRef.current = null;
      }
    }
  }, [command, furniture, navGrid]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(0.05, rawDelta);
    const t = state.clock.elapsedTime;
    if (!rootRef.current) return;

    if (stateRef.current === 'walk') {
      const nextWp = pathRef.current[0];
      if (!nextWp) {
        if (pendingPetRef.current) {
          const petInfo = pendingPetRef.current;
          pendingPetRef.current = null;
          rotYRef.current = Math.atan2(
            petInfo.petX - posRef.current.x,
            petInfo.petZ - posRef.current.z
          );
          activePoseRef.current = 'pet';
          poseTargetYRef.current = 0;
          stateRef.current = 'interact';
          timerRef.current = 5.5;
          startPettingSession({
            scope,
            petId: petInfo.petId,
            petName: petInfo.petName,
            chibiX: posRef.current.x,
            chibiZ: posRef.current.z,
            until: Date.now() + 5500,
          });
          setBubble({ emoji: '💕', text: `摸摸「${petInfo.petName}」的小脑袋~` });
        } else if (pendingInteractRef.current) {
          const info = pendingInteractRef.current;
          const item = info.furniture;
          const def = FURNITURE_CATALOG[item.catalogKey];
          poseOriginRef.current = { ...posRef.current };

          if (isWorkstationTarget(item)) {
            seatAtWorkstation(false);
            setBubble({ emoji: info.emoji, text: info.label });
            if (bubbleRestoreTimerRef.current) window.clearTimeout(bubbleRestoreTimerRef.current);
            bubbleRestoreTimerRef.current = window.setTimeout(() => {
              if (liveActivity) {
                setBubble({ emoji: liveActivity.emoji, text: liveActivity.labelZh });
              }
            }, 2600);
          } else if (def.interaction.type === 'sleep') {
            activePoseRef.current = 'sleep';
            const sleepOffset = 0.05 * item.scale * 0.82;
            posRef.current = {
              x: item.x + Math.sin(item.rotation) * sleepOffset,
              z: item.z + Math.cos(item.rotation) * sleepOffset,
            };
            poseTargetYRef.current = Math.max(0.32, def.defaultSize[2] * item.scale * 0.82 * 0.72);
            rotYRef.current = item.rotation;
            timerRef.current = 6.5;
            setBubble({ emoji: '💤', text: '上床呼呼大睡~' });
          } else if (def.interaction.type === 'sit') {
            activePoseRef.current = 'sit';
            posRef.current = { x: item.x, z: item.z };
            poseTargetYRef.current = Math.max(0.22, def.defaultSize[2] * item.scale * 0.82 * 0.48);
            rotYRef.current = item.rotation;
            timerRef.current = 5.5;
            setBubble({ emoji: info.emoji, text: info.label });
          } else {
            activePoseRef.current = 'stand';
            poseTargetYRef.current = 0;
            const dx = item.x - posRef.current.x;
            const dz = item.z - posRef.current.z;
            rotYRef.current = Math.atan2(dx, dz);
            timerRef.current = 3.4;
            setBubble({ emoji: info.emoji, text: info.label });
          }
          stateRef.current = 'interact';
          pendingInteractRef.current = null;
        } else {
          stateRef.current = 'idle';
          activePoseRef.current = 'stand';
          timerRef.current = 2.2 + Math.random() * 2.4;
          setBubble(
            liveActivity
              ? { emoji: liveActivity.emoji, text: liveActivity.labelZh }
              : { emoji: '🐾', text: '正在工位旁活动~' }
          );
        }
      } else {
        const dx = nextWp.x - posRef.current.x;
        const dz = nextWp.z - posRef.current.z;
        const dist = Math.hypot(dx, dz);
        const speed = 1.3;

        if (dist < 0.08) {
          pathRef.current.shift();
        } else {
          posRef.current.x += (dx / dist) * speed * delta;
          posRef.current.z += (dz / dist) * speed * delta;
          const targetRot = Math.atan2(dx, dz);
          let diff = targetRot - rotYRef.current;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          rotYRef.current += diff * Math.min(1, delta * 11);
        }
        walkPhaseRef.current += delta * 12;
      }
    } else if (stateRef.current === 'interact') {
      // Stay seated/working/sleeping until live activity changes or user clicks elsewhere
      if (timerRef.current < 900000) {
        timerRef.current -= delta;
        if (timerRef.current <= 0) {
          if (activePoseRef.current !== 'stand' && poseOriginRef.current) {
            posRef.current = { ...poseOriginRef.current };
            poseOriginRef.current = null;
          }
          activePoseRef.current = 'stand';
          stateRef.current = 'idle';
          setBubble(
            liveActivity ? { emoji: liveActivity.emoji, text: liveActivity.labelZh } : null
          );
        }
      }
    }
    // No random wandering: Chibi stays focused at the workstation or follows live computer activity / user clicks.

    const pose = activePoseRef.current;
    const targetY = pose === 'stand' || pose === 'pet' ? 0 : poseTargetYRef.current;
    posYRef.current = THREE.MathUtils.lerp(posYRef.current, targetY, Math.min(1, delta * 8.5));

    // Gentle parabolic hop arc while boarding/leaving the chair
    const hopBoost =
      Math.abs(posYRef.current - targetY) > 0.02
        ? Math.sin(Math.min(1, Math.abs(posYRef.current - targetY) / 0.28) * Math.PI) * 0.14
        : 0;

    rootRef.current.position.x = THREE.MathUtils.lerp(
      rootRef.current.position.x,
      posRef.current.x,
      Math.min(1, delta * 9)
    );
    rootRef.current.position.y = posYRef.current + hopBoost;
    rootRef.current.position.z = THREE.MathUtils.lerp(
      rootRef.current.position.z,
      posRef.current.z,
      Math.min(1, delta * 9)
    );

    // Smooth shortest-angle yaw rotation (prevents awkward reverse spins)
    let rotDiff = rotYRef.current - rootRef.current.rotation.y;
    while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
    while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
    rootRef.current.rotation.y += rotDiff * Math.min(1, delta * 10);

    const isWalking = stateRef.current === 'walk';
    const isInteracting = stateRef.current === 'interact';

    if (bodyRef.current) {
      const targetPitch = pose === 'sleep' ? -Math.PI / 2 : pose === 'pet' ? 0.28 : 0;
      bodyRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyRef.current.rotation.x,
        targetPitch,
        Math.min(1, delta * 8.5)
      );
      const hopY =
        pose === 'sleep'
          ? Math.sin(t * 2.0) * 0.012
          : pose === 'pet'
            ? -0.04 + Math.sin(t * 5.2) * 0.015
            : pose === 'sit' || pose === 'type'
              ? Math.sin(t * 2.8) * 0.01
              : isWalking
                ? Math.abs(Math.sin(walkPhaseRef.current)) * 0.075
                : isInteracting
                  ? Math.abs(Math.sin(t * 6.5)) * 0.055
                  : Math.sin(t * 2.4) * 0.012;
      bodyRef.current.position.y = hopY;
      bodyRef.current.rotation.z = isWalking
        ? Math.sin(walkPhaseRef.current) * 0.07
        : 0;
    }

    if (headRef.current) {
      headRef.current.rotation.z =
        pose === 'sleep'
          ? 0.08
          : pose === 'pet'
            ? Math.sin(t * 5.5) * 0.14
            : isInteracting
              ? Math.sin(t * 4.5) * 0.1
              : Math.sin(t * 2) * 0.03;
    }

    if (leftEarRef.current && rightEarRef.current) {
      const earBob = isWalking
        ? Math.sin(walkPhaseRef.current) * 0.16
        : pose === 'pet'
          ? Math.sin(t * 8) * 0.12
          : Math.sin(t * 2.5) * 0.05;
      leftEarRef.current.rotation.z = 0.08 + earBob;
      rightEarRef.current.rotation.z = -0.08 - earBob;
    }

    if (leftArmRef.current && rightArmRef.current) {
      if (pose === 'type') {
        leftArmRef.current.rotation.x = -0.95 + Math.sin(t * 20) * 0.22;
        rightArmRef.current.rotation.x = -0.95 - Math.sin(t * 20) * 0.22;
      } else if (pose === 'pet') {
        // Gentle head-patting arm animation!
        leftArmRef.current.rotation.x = -0.95 + Math.sin(t * 9) * 0.28;
        rightArmRef.current.rotation.x = -1.15 - Math.sin(t * 9) * 0.28;
      } else {
        const swing =
          pose === 'sleep'
            ? 0.2
            : pose === 'sit'
              ? -0.35
              : isWalking
                ? Math.sin(walkPhaseRef.current) * 0.65
                : isInteracting
                  ? -0.8 + Math.sin(t * 8) * 0.35
                  : Math.sin(t * 2.2) * 0.06;
        leftArmRef.current.rotation.x = swing;
        rightArmRef.current.rotation.x = pose === 'sit' || pose === 'sleep' ? swing : -swing;
      }
    }

    if (leftLegRef.current && rightLegRef.current) {
      if (pose === 'sit' || pose === 'type') {
        leftLegRef.current.rotation.x = -1.25 + Math.sin(t * 5) * 0.16;
        rightLegRef.current.rotation.x = -1.25 - Math.sin(t * 5) * 0.16;
      } else {
        const legSwing = isWalking ? Math.sin(walkPhaseRef.current) * 0.55 : 0;
        leftLegRef.current.rotation.x = -legSwing;
        rightLegRef.current.rotation.x = legSwing;
      }
    }
  });

  return (
    <group ref={rootRef} position={[0.2, 0, 0.4]}>
      <group ref={bodyRef}>
        {/* === VOXEL LEGS & SHOES === */}
        <group ref={leftLegRef} position={[-0.075, 0.13, 0]}>
          <mesh position={[0, -0.04, 0]} castShadow>
            <boxGeometry args={[0.095, 0.11, 0.1]} />
            <meshStandardMaterial color="#FFF8F4" roughness={0.85} />
          </mesh>
          {/* Pastel Pixel Shoe */}
          <mesh position={[0, -0.1, 0.02]} castShadow>
            <boxGeometry args={[0.105, 0.06, 0.14]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.78} />
          </mesh>
        </group>

        <group ref={rightLegRef} position={[0.075, 0.13, 0]}>
          <mesh position={[0, -0.04, 0]} castShadow>
            <boxGeometry args={[0.095, 0.11, 0.1]} />
            <meshStandardMaterial color="#FFF8F4" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.1, 0.02]} castShadow>
            <boxGeometry args={[0.105, 0.06, 0.14]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.78} />
          </mesh>
        </group>

        {/* === VOXEL TORSO / PASTEL DRESS === */}
        {/* Stepped skirt hem */}
        <mesh position={[0, 0.19, 0]} castShadow>
          <boxGeometry args={[0.31, 0.1, 0.24]} />
          <meshStandardMaterial color="#FFF9FC" roughness={0.86} />
        </mesh>
        {/* Main sweater / dress block */}
        <mesh position={[0, 0.29, 0]} castShadow>
          <boxGeometry args={[0.27, 0.17, 0.2]} />
          <meshStandardMaterial color={avatar.dressColor} roughness={0.84} />
        </mesh>
        {/* Crisp pixel collar */}
        <mesh position={[0, 0.365, 0.02]} castShadow>
          <boxGeometry args={[0.22, 0.045, 0.21]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.85} />
        </mesh>
        {/* Cute pixel emblem on chest */}
        <mesh position={[0, 0.29, 0.106]}>
          <boxGeometry args={[0.065, 0.065, 0.02]} />
          <meshStandardMaterial color={avatar.accentColor} roughness={0.7} />
        </mesh>
        {/* Tiny pixel backpack on back */}
        <mesh position={[0, 0.28, -0.13]} castShadow>
          <boxGeometry args={[0.17, 0.15, 0.08]} />
          <meshStandardMaterial color={avatar.accentColor} roughness={0.82} />
        </mesh>

        {/* === VOXEL ARMS === */}
        <group ref={leftArmRef} position={[-0.185, 0.34, 0]}>
          <mesh position={[0, -0.06, 0]} castShadow>
            <boxGeometry args={[0.085, 0.13, 0.095]} />
            <meshStandardMaterial color={avatar.dressColor} roughness={0.84} />
          </mesh>
          <mesh position={[0, -0.135, 0]} castShadow>
            <boxGeometry args={[0.075, 0.06, 0.08]} />
            <meshStandardMaterial color={SKIN} roughness={0.88} />
          </mesh>
        </group>

        <group ref={rightArmRef} position={[0.185, 0.34, 0]}>
          <mesh position={[0, -0.06, 0]} castShadow>
            <boxGeometry args={[0.085, 0.13, 0.095]} />
            <meshStandardMaterial color={avatar.dressColor} roughness={0.84} />
          </mesh>
          <mesh position={[0, -0.135, 0]} castShadow>
            <boxGeometry args={[0.075, 0.06, 0.08]} />
            <meshStandardMaterial color={SKIN} roughness={0.88} />
          </mesh>
        </group>

        {/* === BIG 3D PIXEL CHIBI HEAD === */}
        <group ref={headRef} position={[0, 0.57, 0]}>
          {/* Face cube */}
          <mesh castShadow>
            <boxGeometry args={[0.38, 0.34, 0.34]} />
            <meshStandardMaterial color={SKIN} roughness={0.88} />
          </mesh>

          {/* Voxel Hair / Hood Shell (top + back + sides + cute pixel bangs) */}
          {/* Top hair cap */}
          <mesh position={[0, 0.175, -0.01]} castShadow>
            <boxGeometry args={[0.42, 0.09, 0.38]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          {/* Back hair block */}
          <mesh position={[0, -0.01, -0.17]} castShadow>
            <boxGeometry args={[0.42, 0.36, 0.08]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          {/* Left & right side hair locks */}
          <mesh position={[-0.205, 0.01, -0.02]} castShadow>
            <boxGeometry args={[0.06, 0.34, 0.32]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          <mesh position={[0.205, 0.01, -0.02]} castShadow>
            <boxGeometry args={[0.06, 0.34, 0.32]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          {/* Pixel Bangs (stepped blocks across forehead) */}
          <mesh position={[-0.11, 0.115, 0.175]} castShadow>
            <boxGeometry args={[0.13, 0.08, 0.04]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          <mesh position={[0.02, 0.13, 0.175]} castShadow>
            <boxGeometry args={[0.11, 0.055, 0.04]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>
          <mesh position={[0.125, 0.115, 0.175]} castShadow>
            <boxGeometry args={[0.11, 0.08, 0.04]} />
            <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
          </mesh>

          {/* Crisp Pixel Eyes (2x2 dark + 1x1 white sparkle) */}
          <mesh position={[-0.095, -0.01, 0.174]}>
            <boxGeometry args={[0.055, 0.075, 0.015]} />
            <meshStandardMaterial color={EYE} roughness={0.25} />
          </mesh>
          <mesh position={[-0.082, 0.01, 0.183]}>
            <boxGeometry args={[0.022, 0.022, 0.01]} />
            <meshBasicMaterial color="#FFFFFF" />
          </mesh>

          <mesh position={[0.095, -0.01, 0.174]}>
            <boxGeometry args={[0.055, 0.075, 0.015]} />
            <meshStandardMaterial color={EYE} roughness={0.25} />
          </mesh>
          <mesh position={[0.108, 0.01, 0.183]}>
            <boxGeometry args={[0.022, 0.022, 0.01]} />
            <meshBasicMaterial color="#FFFFFF" />
          </mesh>

          {/* Pixel Rosy Cheeks */}
          <mesh position={[-0.145, -0.068, 0.173]}>
            <boxGeometry args={[0.065, 0.036, 0.012]} />
            <meshBasicMaterial color={BLUSH} />
          </mesh>
          <mesh position={[0.145, -0.068, 0.173]}>
            <boxGeometry args={[0.065, 0.036, 0.012]} />
            <meshBasicMaterial color={BLUSH} />
          </mesh>

          {/* Cute tiny pixel mouth */}
          <mesh position={[0, -0.085, 0.173]}>
            <boxGeometry args={[0.045, 0.022, 0.012]} />
            <meshBasicMaterial color="#D98BA6" />
          </mesh>

          {/* === SELECTABLE 3D PIXEL HEADWEAR === */}
          {avatar.earStyle === 'bunny' && (
            <>
              <group ref={leftEarRef} position={[-0.11, 0.22, -0.02]}>
                <mesh position={[0, 0.09, 0]} castShadow>
                  <boxGeometry args={[0.095, 0.18, 0.09]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0.21, 0]} castShadow>
                  <boxGeometry args={[0.075, 0.1, 0.08]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0.11, 0.048]}>
                  <boxGeometry args={[0.045, 0.14, 0.015]} />
                  <meshStandardMaterial color="#FBD5E5" roughness={0.88} />
                </mesh>
              </group>
              <group ref={rightEarRef} position={[0.11, 0.22, -0.02]}>
                <mesh position={[0, 0.09, 0]} castShadow>
                  <boxGeometry args={[0.095, 0.18, 0.09]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0.21, 0]} castShadow>
                  <boxGeometry args={[0.075, 0.1, 0.08]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0.11, 0.048]}>
                  <boxGeometry args={[0.045, 0.14, 0.015]} />
                  <meshStandardMaterial color="#FBD5E5" roughness={0.88} />
                </mesh>
                {/* Pixel ear bow */}
                <mesh position={[0.04, 0.03, 0.06]} castShadow>
                  <boxGeometry args={[0.09, 0.055, 0.04]} />
                  <meshStandardMaterial color={avatar.dressColor} roughness={0.78} />
                </mesh>
              </group>
            </>
          )}

          {avatar.earStyle === 'bear' && (
            <>
              <group ref={leftEarRef} position={[-0.16, 0.23, -0.01]}>
                <mesh castShadow>
                  <boxGeometry args={[0.11, 0.11, 0.09]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0, 0.048]}>
                  <boxGeometry args={[0.055, 0.055, 0.015]} />
                  <meshStandardMaterial color="#FFF2E2" roughness={0.88} />
                </mesh>
              </group>
              <group ref={rightEarRef} position={[0.16, 0.23, -0.01]}>
                <mesh castShadow>
                  <boxGeometry args={[0.11, 0.11, 0.09]} />
                  <meshStandardMaterial color={avatar.furColor} roughness={0.85} />
                </mesh>
                <mesh position={[0, 0, 0.048]}>
                  <boxGeometry args={[0.055, 0.055, 0.015]} />
                  <meshStandardMaterial color="#FFF2E2" roughness={0.88} />
                </mesh>
              </group>
            </>
          )}

          {avatar.earStyle === 'ribbon' && (
            <group position={[0, 0.25, 0.03]}>
              <mesh position={[-0.1, 0, 0]} castShadow>
                <boxGeometry args={[0.11, 0.09, 0.06]} />
                <meshStandardMaterial color={avatar.dressColor} roughness={0.78} />
              </mesh>
              <mesh position={[0.1, 0, 0]} castShadow>
                <boxGeometry args={[0.11, 0.09, 0.06]} />
                <meshStandardMaterial color={avatar.dressColor} roughness={0.78} />
              </mesh>
              <mesh castShadow>
                <boxGeometry args={[0.07, 0.07, 0.075]} />
                <meshStandardMaterial color={avatar.accentColor} roughness={0.7} />
              </mesh>
            </group>
          )}

          {avatar.earStyle === 'beret' && (
            <group position={[0.02, 0.25, -0.02]} rotation={[0, 0, -0.1]}>
              <mesh castShadow>
                <boxGeometry args={[0.38, 0.08, 0.36]} />
                <meshStandardMaterial color={avatar.dressColor} roughness={0.84} />
              </mesh>
              <mesh position={[0, 0.06, 0]} castShadow>
                <boxGeometry args={[0.26, 0.05, 0.24]} />
                <meshStandardMaterial color={avatar.dressColor} roughness={0.84} />
              </mesh>
              <mesh position={[0, 0.1, 0]} castShadow>
                <boxGeometry args={[0.055, 0.055, 0.055]} />
                <meshStandardMaterial color={avatar.accentColor} roughness={0.75} />
              </mesh>
            </group>
          )}
        </group>
      </group>

      {/* Crisp Comic Speech Bubble showing Live Process & Status */}
      {bubble && (
        <Html
          position={[0, 1.34, 0]}
          center
          zIndexRange={[15, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div className="relative flex flex-col items-center animate-float-slow">
            <div className="max-w-[195px] sm:max-w-[290px] rounded-2xl bg-[#FFFDFB]/95 backdrop-blur-sm px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-extrabold text-[#4A3266] border-2 border-[#CBB4E8] shadow-[0_3px_0_#CBB4E8] flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="shrink-0">{bubble.emoji}</span>
              <span className="truncate">{bubble.text}</span>
              {liveActivity?.appName &&
                liveActivity.source === 'os' &&
                liveActivity.appName !== 'Desktop' &&
                liveActivity.appName !== 'Workspace' &&
                liveActivity.appName !== 'Chat' &&
                liveActivity.appName !== 'Offline' &&
                !bubble.text.includes(liveActivity.appName) && (
                  <span className="hidden sm:inline shrink-0 rounded-md bg-[#F2E8FC] px-1.5 py-0.5 text-[10px] font-bold text-[#6F4D9A]">
                    {liveActivity.appName}
                  </span>
                )}
            </div>
            <div className="w-2.5 h-2.5 bg-[#FFFDFB] border-r-2 border-b-2 border-[#CBB4E8] rotate-45 -mt-1.5" />
          </div>
        </Html>
      )}
    </group>
  );
}
