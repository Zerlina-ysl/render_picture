import { useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls, Sparkles } from '@react-three/drei';
import * as THREE from 'three';
import { useGameStore } from '../../store/useGameStore';
import {
  DEFAULT_AVATAR,
  FURNITURE_CATALOG,
  type FurnitureInstance,
  type PetInstance,
  type StudyRoomData,
} from '../../../shared/types';
import { pokeStudyMemberApi } from '../../api/client';
import { getLivePet } from '../../engine/petRegistry';
import { DioramaShell } from './DioramaShell';
import { FurnitureItem } from './FurnitureItem';
import { ChibiCharacter } from './ChibiCharacter';
import { PetCompanion } from './PetCompanion';

declare global {
  interface Window {
    __captureRoomViews?: () => Array<{ label: string; dataUrl: string }>;
  }
}

/**
 * Registers a zero-flicker 3D snapshotter so Render-and-Compare evaluation
 * can capture consistent 3D angles (overview + entrance view) directly from WebGL.
 */
function SceneSnapshotBridge({ furniture }: { furniture: FurnitureInstance[] }) {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    window.__captureRoomViews = () => {
      const savedPos = camera.position.clone();
      const savedQuat = camera.quaternion.clone();
      const persp = camera as THREE.PerspectiveCamera;
      const savedFov = typeof persp.fov === 'number' ? persp.fov : null;

      const wNorth = scene.getObjectByName('wall_north');
      const wSouth = scene.getObjectByName('wall_south');
      const wWest = scene.getObjectByName('wall_west');
      const wEast = scene.getObjectByName('wall_east');
      const chibiObj = scene.getObjectByName('chibi_character');
      const savedVis = {
        n: wNorth?.visible,
        s: wSouth?.visible,
        w: wWest?.visible,
        e: wEast?.visible,
        chibi: chibiObj?.visible,
      };

      const capture = (
        label: string,
        pos: [number, number, number],
        lookAt: [number, number, number],
        vis: { n: boolean; s: boolean; w: boolean; e: boolean; hideChibi?: boolean },
        fov = 46
      ) => {
        if (wNorth) wNorth.visible = vis.n;
        if (wSouth) wSouth.visible = vis.s;
        if (wWest) wWest.visible = vis.w;
        if (wEast) wEast.visible = vis.e;
        if (chibiObj) chibiObj.visible = vis.hideChibi ? false : (savedVis.chibi ?? true);

        if (savedFov !== null) {
          persp.fov = fov;
          persp.updateProjectionMatrix();
        }
        camera.position.set(pos[0], pos[1], pos[2]);
        camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
        camera.updateMatrixWorld();
        gl.render(scene, camera);

        // Downscale to crisp 720px JPEG so VLM can clearly inspect every desktop item
        const src = gl.domElement;
        const maxW = 720;
        const scale = Math.min(1, maxW / Math.max(1, src.width));
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(src.width * scale));
        out.height = Math.max(1, Math.round(src.height * scale));
        const ctx = out.getContext('2d');
        if (ctx) {
          ctx.drawImage(src, 0, 0, out.width, out.height);
          return { label, dataUrl: out.toDataURL('image/jpeg', 0.85) };
        }
        return { label, dataUrl: src.toDataURL('image/jpeg', 0.82) };
      };

      const desk =
        furniture.find((f) => f.catalogKey === 'computer_desk') ||
        furniture.find((f) => f.catalogKey === 'desk');

      let shots: Array<{ label: string; dataUrl: string }>;
      if (desk) {
        // Dedicated close-up workstation shots (Chibi hidden so desktop items are 100% unobstructed!)
        const fx = Math.sin(desk.rotation);
        const fz = Math.cos(desk.rotation);
        const rx = Math.cos(desk.rotation);
        const rz = -Math.sin(desk.rotation);
        // Room group is offset by y = -0.8; tabletop is at local y ~ 0.68 => world y ~ -0.12
        const deskCenterY = -0.02;
        shots = [
          capture(
            '工位桌面正面特写（已隐藏小人）',
            [desk.x + fx * 1.88, 0.88, desk.z + fz * 1.88],
            [desk.x, deskCenterY, desk.z - fz * 0.05],
            { n: true, s: false, w: true, e: true, hideChibi: true },
            44
          ),
          capture(
            '工位及周边环境斜视（含床/桌下检查）',
            [desk.x + fx * 2.75 - rx * 0.65, 1.48, desk.z + fz * 2.75 - rz * 0.65],
            [desk.x + rx * 0.35, -0.18, desk.z],
            { n: true, s: false, w: true, e: true, hideChibi: true },
            48
          ),
        ];
      } else {
        shots = [
          capture('北墙 · 门对面视角', [0, 4.4, 6.4], [0, 0.75, -0.8], {
            n: true,
            s: false,
            w: true,
            e: true,
          }),
          capture('南墙 · 房门墙视角', [0, 4.4, -6.4], [0, 0.75, 0.8], {
            n: false,
            s: true,
            w: true,
            e: true,
          }),
        ];
      }

      if (wNorth && savedVis.n !== undefined) wNorth.visible = savedVis.n;
      if (wSouth && savedVis.s !== undefined) wSouth.visible = savedVis.s;
      if (wWest && savedVis.w !== undefined) wWest.visible = savedVis.w;
      if (wEast && savedVis.e !== undefined) wEast.visible = savedVis.e;
      if (chibiObj && savedVis.chibi !== undefined) chibiObj.visible = savedVis.chibi;
      if (savedFov !== null) {
        persp.fov = savedFov;
        persp.updateProjectionMatrix();
      }
      camera.position.copy(savedPos);
      camera.quaternion.copy(savedQuat);
      camera.updateMatrixWorld();
      gl.render(scene, camera);
      return shots;
    };
    return () => {
      delete window.__captureRoomViews;
    };
  }, [gl, scene, camera, furniture]);

  return null;
}

/**
 * Cute 3D flying & steaming latte mug animation when someone delivers coffee in a study room.
 */
function CoffeeDeliveryEffect({ pokeAt }: { pokeAt: number }) {
  const groupRef = useRef<THREE.Group>(null);
  const steam1Ref = useRef<THREE.Mesh>(null);
  const steam2Ref = useRef<THREE.Mesh>(null);
  const steam3Ref = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const g = groupRef.current;
    if (!g) return;
    const elapsed = (Date.now() - pokeAt) / 1000;
    if (elapsed < 0 || elapsed > 7.5) {
      g.visible = false;
      return;
    }
    g.visible = true;

    // Fly-in arc during first 0.75s, then gentle float & spin, then shrink out after 6.5s
    const flyT = Math.min(1, elapsed / 0.75);
    const easeOut = 1 - Math.pow(1 - flyT, 3);
    const arcY = Math.sin(flyT * Math.PI) * 0.65;
    const fadeOut = elapsed > 6.5 ? Math.max(0, 1 - (elapsed - 6.5)) : 1;
    const scale = (0.35 + 0.65 * easeOut) * fadeOut;

    g.position.set(
      (1 - easeOut) * -1.1,
      1.28 + arcY + Math.sin(clock.elapsedTime * 3.4) * 0.06,
      -1.78 + (1 - easeOut) * 0.5
    );
    g.rotation.y = clock.elapsedTime * 1.6;
    g.rotation.z = Math.sin(clock.elapsedTime * 2.8) * 0.1;
    g.scale.setScalar(Math.max(0.001, scale));

    const steams = [steam1Ref.current, steam2Ref.current, steam3Ref.current];
    steams.forEach((m, i) => {
      if (!m) return;
      const phase = (clock.elapsedTime * 1.3 + i * 0.33) % 1;
      m.position.y = 0.18 + phase * 0.34;
      m.position.x = Math.sin(clock.elapsedTime * 3 + i * 2) * 0.035;
      const s = 0.6 + phase * 0.9;
      m.scale.setScalar(s * (1 - phase * 0.65));
    });

    if (ringRef.current) {
      const pulse = 1 + Math.sin(clock.elapsedTime * 5) * 0.12;
      ringRef.current.scale.set(pulse, pulse, 1);
    }
  });

  return (
    <group ref={groupRef} position={[0, 1.3, -1.78]}>
      {/* Warm glowing halo ring */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.1, 0]}>
        <ringGeometry args={[0.16, 0.22, 24]} />
        <meshBasicMaterial color="#FFD57E" transparent opacity={0.65} side={THREE.DoubleSide} />
      </mesh>
      {/* Ceramic latte mug body */}
      <mesh castShadow>
        <cylinderGeometry args={[0.11, 0.095, 0.19, 20]} />
        <meshStandardMaterial color="#FFF7EC" roughness={0.35} />
      </mesh>
      {/* Mug handle */}
      <mesh position={[0.11, 0.01, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <torusGeometry args={[0.055, 0.018, 10, 18, Math.PI]} />
        <meshStandardMaterial color="#F2C89B" roughness={0.35} />
      </mesh>
      {/* Latte coffee surface */}
      <mesh position={[0, 0.088, 0]}>
        <cylinderGeometry args={[0.096, 0.096, 0.02, 20]} />
        <meshStandardMaterial color="#9C6B43" roughness={0.4} />
      </mesh>
      {/* Latte art heart/foam dot */}
      <mesh position={[0, 0.1, 0]}>
        <cylinderGeometry args={[0.042, 0.042, 0.008, 14]} />
        <meshStandardMaterial color="#FFF3E0" roughness={0.5} />
      </mesh>
      {/* Rising steam puffs */}
      <mesh ref={steam1Ref} position={[-0.02, 0.2, 0]}>
        <sphereGeometry args={[0.032, 10, 10]} />
        <meshStandardMaterial color="#FFFFFF" transparent opacity={0.75} roughness={1} />
      </mesh>
      <mesh ref={steam2Ref} position={[0.025, 0.28, 0.01]}>
        <sphereGeometry args={[0.028, 10, 10]} />
        <meshStandardMaterial color="#FFFFFF" transparent opacity={0.65} roughness={1} />
      </mesh>
      <mesh ref={steam3Ref} position={[0, 0.36, -0.01]}>
        <sphereGeometry args={[0.024, 10, 10]} />
        <meshStandardMaterial color="#FFFFFF" transparent opacity={0.55} roughness={1} />
      </mesh>
    </group>
  );
}

/**
 * Smoothly focuses the camera tightly on the workstation desk in 'desk' mode (default),
 * or pulls back to room/pet view when the user chooses to leave the desk and pet their companion.
 */
function CameraRig({
  furniture,
  viewMode,
  studyRoom,
  focusedMemberIdx,
}: {
  furniture: FurnitureInstance[];
  viewMode: 'desk' | 'pet';
  studyRoom: StudyRoomData | null;
  focusedMemberIdx: number | null;
}) {
  const { camera, controls, size } = useThree();
  const transitioningRef = useRef(true);
  const lastModeRef = useRef<string>('');
  const desiredPos = useRef(new THREE.Vector3(3.4, 2.9, 3.4));
  const desiredTarget = useRef(new THREE.Vector3(0, 0.1, 0));

  const aspect = size.width / Math.max(1, size.height);
  const portraitPullback = aspect < 0.9 ? Math.min(1.75, 0.98 / Math.max(0.42, aspect)) : 1;

  useEffect(() => {
    const memberCount = studyRoom?.members.length || 0;
    if (studyRoom && memberCount > 1) {
      const spacing = 2.75;
      if (focusedMemberIdx !== null && focusedMemberIdx >= 0 && focusedMemberIdx < memberCount) {
        const offsetX = (focusedMemberIdx - (memberCount - 1) / 2) * spacing;
        desiredTarget.current.set(offsetX, 0.05, -2.25);
        desiredPos.current.set(
          offsetX - 0.85 * portraitPullback,
          1.6 * portraitPullback,
          -2.25 + 2.55 * portraitPullback
        );
      } else {
        const distZ = (2.3 + memberCount * 1.15) * portraitPullback;
        desiredTarget.current.set(0, -0.05, -1.85);
        desiredPos.current.set(0, (2.45 + memberCount * 0.2) * portraitPullback, distZ);
      }
      const modeKey = `study:${studyRoom.code}:${memberCount}:${focusedMemberIdx ?? 'all'}:${portraitPullback.toFixed(1)}`;
      if (lastModeRef.current !== modeKey) {
        lastModeRef.current = modeKey;
        transitioningRef.current = true;
      }
      return;
    }

    const desk =
      furniture.find((f) => f.catalogKey === 'computer_desk') ||
      furniture.find((f) => f.catalogKey === 'desk') ||
      furniture.find((f) => f.catalogKey === 'chair');

    if (viewMode === 'desk' && desk) {
      // Elevated angled workstation POV: frames desk + Chibi + speech bubble cleanly across desktop & mobile
      const fx = Math.sin(desk.rotation);
      const fz = Math.cos(desk.rotation);
      const rx = Math.cos(desk.rotation);
      const rz = -Math.sin(desk.rotation);
      const sideOffset = aspect < 1 ? 0.28 : aspect < 1.3 ? 0.65 : 1.02;
      const targetX = desk.x;
      const targetY = 0.16;
      const targetZ = desk.z + fz * 0.22;
      desiredTarget.current.set(targetX, targetY, targetZ);
      desiredPos.current.set(
        targetX + (fx * 2.7 - rx * sideOffset) * portraitPullback,
        targetY + 1.62 * portraitPullback,
        targetZ + (fz * 2.7 - rz * sideOffset) * portraitPullback
      );
    } else {
      // Focus warmly on the live pet area so "去撸宠" puts Chibi + Pet right in view
      const livePet = getLivePet(undefined, 'solo');
      const px = livePet ? Math.max(-1.6, Math.min(1.6, livePet.x)) : 0.2;
      const pz = livePet ? Math.max(-1.4, Math.min(1.4, livePet.z)) : -0.35;
      desiredTarget.current.set(px, -0.45, pz);
      desiredPos.current.set(
        px + 2.35 * portraitPullback,
        1.85 * portraitPullback,
        pz + 2.55 * portraitPullback
      );
    }

    const modeKey = `${viewMode}:${desk?.id ?? 'none'}:${portraitPullback.toFixed(1)}`;
    if (lastModeRef.current !== modeKey) {
      lastModeRef.current = modeKey;
      transitioningRef.current = true;
    }
  }, [furniture, viewMode, studyRoom, focusedMemberIdx, portraitPullback]);

  useFrame((_, rawDelta) => {
    if (!transitioningRef.current) return;
    const delta = Math.min(0.05, rawDelta);
    const alpha = 1 - Math.exp(-6 * delta);
    camera.position.lerp(desiredPos.current, alpha);
    const orbit = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    if (orbit?.target) {
      orbit.target.lerp(desiredTarget.current, alpha);
      orbit.update?.();
    } else {
      camera.lookAt(desiredTarget.current);
    }
    if (camera.position.distanceTo(desiredPos.current) < 0.04) {
      transitioningRef.current = false;
    }
  });

  return null;
}

export function RoomScene() {
  const rooms = useGameStore((s) => s.rooms);
  const activeRoomId = useGameStore((s) => s.activeRoomId);
  const user = useGameStore((s) => s.user);
  const readOnlyEmbed = useGameStore((s) => s.readOnlyEmbed);
  const chibiCommand = useGameStore((s) => s.chibiCommand);
  const liveActivity = useGameStore((s) => s.liveActivity);
  const viewMode = useGameStore((s) => s.viewMode);
  const studyRoom = useGameStore((s) => s.studyRoom);
  const setStudyRoom = useGameStore((s) => s.setStudyRoom);
  const focusedMemberIdx = useGameStore((s) => s.focusedMemberIdx);

  const toggleLamp = useGameStore((s) => s.toggleLamp);
  const commandChibiWalk = useGameStore((s) => s.commandChibiWalk);
  const commandChibiInteract = useGameStore((s) => s.commandChibiInteract);
  const commandChibiPet = useGameStore((s) => s.commandChibiPet);
  const setViewMode = useGameStore((s) => s.setViewMode);
  const showToast = useGameStore((s) => s.showToast);

  const [walkMarker, setWalkMarker] = useState<{ x: number; z: number; id: number } | null>(null);

  const activeRoom = rooms.find((r) => r.id === activeRoomId);
  if (!activeRoom) return null;

  const artStyle = activeRoom.artStyle === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood';
  const isPixel = false;
  const isCozyWood = artStyle === 'cozy_wood';
  const isNight = activeRoom.lightingMode === 'night';
  const avatar = user?.avatar || DEFAULT_AVATAR;

  const handleFloorClick = (x: number, z: number) => {
    const markerId = Date.now();
    setWalkMarker({ x, z, id: markerId });
    commandChibiWalk(x, z);
    setTimeout(() => {
      setWalkMarker((cur) => (cur?.id === markerId ? null : cur));
    }, 1400);
  };

  const handleFurnitureClick = (item: FurnitureInstance) => {
    if (item.catalogKey === 'floor_lamp' || item.catalogKey === 'table_lamp') {
      toggleLamp(item.id);
    }
    commandChibiInteract(item);
  };

  const backdrop = isPixel
    ? isNight
      ? 'radial-gradient(circle at 50% 35%, #2D2659 0%, #1C173B 60%, #110E26 100%)'
      : 'radial-gradient(circle at 50% 30%, #D9D3F8 0%, #B7B0E8 60%, #9890D4 100%)'
    : isCozyWood
      ? isNight
        ? 'radial-gradient(circle at 50% 35%, #3B302C 0%, #241D1B 65%, #171211 100%)'
        : 'radial-gradient(circle at 50% 30%, #FFFBF2 0%, #F4E9D6 58%, #E6D4BC 100%)'
      : isNight
        ? 'radial-gradient(circle at 50% 35%, #372B59 0%, #241B40 60%, #19132E 100%)'
        : 'radial-gradient(circle at 50% 30%, #FFF7FC 0%, #F2E8FA 55%, #E4D6F4 100%)';

  return (
    <div
      className={`w-full h-full transition-colors duration-700 ${isPixel ? 'pixel-canvas-wrap' : ''}`}
      style={{ background: backdrop }}
    >
      <Canvas
        key={isPixel ? 'pixel-renderer' : 'smooth-renderer'}
        shadows
        dpr={isPixel ? 0.36 : [1, 2]}
        gl={{ antialias: !isPixel, preserveDrawingBuffer: true }}
        camera={{ position: [4.8, 4.3, 4.8], fov: 30, near: 0.1, far: 60 }}
      >
        <ambientLight
          intensity={isPixel ? (isNight ? 0.55 : 0.82) : isNight ? 0.42 : 0.78}
          color={isPixel && isNight ? '#7E76C9' : isNight ? '#BBA8E8' : '#FFF6FA'}
        />
        <hemisphereLight
          intensity={isNight ? 0.38 : 0.65}
          color={isPixel && isNight ? '#6E68BA' : isNight ? '#8B74C4' : '#FFFDF9'}
          groundColor={isNight ? '#22193D' : '#E9D6F5'}
        />

        {/* Key Sun / Moon Light */}
        <directionalLight
          position={isNight ? [5, 8, 4] : [6, 10, 6]}
          intensity={isPixel && isNight ? 0.52 : isNight ? 0.45 : 1.15}
          color={isNight ? '#A9B2FF' : isCozyWood ? '#FFE9C7' : '#FFF2DE'}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-near={1}
          shadow-camera-far={24}
          shadow-camera-left={-5.5}
          shadow-camera-right={5.5}
          shadow-camera-top={5.5}
          shadow-camera-bottom={-5.5}
          shadow-bias={-0.0005}
        />

        {/* Warm Peach / Lavender Accent Rim */}
        <directionalLight
          position={[-6, 5, -4]}
          intensity={isPixel && isNight ? 0.45 : 0.38}
          color={isPixel && isNight ? '#FFB699' : '#DCC7F7'}
        />

        {/* Floating Pixel Fireflies / Starlight Motes */}
        <Sparkles
          count={isNight ? 38 : 20}
          scale={[activeRoom.width + 1.4, 3.2, activeRoom.depth + 1.4]}
          position={[0, 1.5, 0]}
          size={isPixel ? 4.2 : isNight ? 3.0 : 2.2}
          speed={0.35}
          opacity={isNight ? 0.85 : 0.55}
          color={isNight ? '#FFE699' : '#FFFFFF'}
        />

        <group position={[0, -0.8, 0]}>
          {(() => {
            const isCoWorking = Boolean(studyRoom && studyRoom.members.length > 1);
            const spacing = 2.75;
            const shellWidth = isCoWorking
              ? Math.max(activeRoom.width, studyRoom!.members.length * spacing + 1.6)
              : activeRoom.width;

            const renderFurnitureList = (
              list: FurnitureInstance[],
              clickable: boolean,
              roomKeyPrefix: string
            ) =>
              list.map((item, idx) => {
                const resolveSupport = (child: FurnitureInstance): FurnitureInstance | undefined => {
                  if (child.onSurfaceId) {
                    const direct = list.find((other) => other.id === child.onSurfaceId);
                    if (direct) return direct;
                  }
                  return list.find((other) => {
                    if (other.id === child.id) return false;
                    if (
                      other.catalogKey !== 'desk' &&
                      other.catalogKey !== 'computer_desk' &&
                      other.catalogKey !== 'nightstand' &&
                      other.catalogKey !== 'coffee_table' &&
                      other.catalogKey !== 'bed' &&
                      other.catalogKey !== 'vanity'
                    ) {
                      return false;
                    }
                    const def = FURNITURE_CATALOG[other.catalogKey];
                    if (!def) return false;
                    const w = def.defaultSize[0] * other.scale * 0.82;
                    const d = def.defaultSize[1] * other.scale * 0.82;
                    const rotNorm = Math.abs(Math.sin(other.rotation));
                    const halfW = (rotNorm > 0.7 ? d : w) / 2;
                    const halfD = (rotNorm > 0.7 ? w : d) / 2;
                    return (
                      Math.abs(child.x - other.x) <= halfW + 0.14 &&
                      Math.abs(child.z - other.z) <= halfD + 0.14
                    );
                  });
                };

                const isTabletopCandidate =
                  Boolean(item.onSurfaceId) ||
                  item.catalogKey === 'table_lamp' ||
                  item.catalogKey === 'plushie' ||
                  item.catalogKey === 'cat' ||
                  item.catalogKey === 'plant' ||
                  item.catalogKey === 'monitor' ||
                  item.catalogKey === 'laptop' ||
                  item.catalogKey === 'mug' ||
                  item.catalogKey === 'speaker' ||
                  item.catalogKey === 'headphones' ||
                  item.catalogKey === 'custom_prop';

                let baseY = 0;
                if (item.catalogKey === 'ac_unit') {
                  baseY = 2.02;
                } else if (isTabletopCandidate) {
                  const support = resolveSupport(item);
                  if (support) {
                    if (support.catalogKey === 'desk' || support.catalogKey === 'computer_desk')
                      baseY = 0.78 * support.scale * 0.82;
                    else if (support.catalogKey === 'vanity') baseY = 0.74 * support.scale * 0.82;
                    else if (support.catalogKey === 'nightstand')
                      baseY = 0.54 * support.scale * 0.82;
                    else if (support.catalogKey === 'coffee_table')
                      baseY = 0.4 * support.scale * 0.82;
                    else if (support.catalogKey === 'bed') baseY = 0.52 * support.scale * 0.82;
                  }
                }

                const hasDesktopItems =
                  (item.catalogKey === 'desk' || item.catalogKey === 'computer_desk') &&
                  list.some((other) => {
                    if (other.id === item.id) return false;
                    if (other.onSurfaceId === item.id) return true;
                    if (
                      other.catalogKey !== 'monitor' &&
                      other.catalogKey !== 'laptop' &&
                      other.catalogKey !== 'mug' &&
                      other.catalogKey !== 'speaker' &&
                      other.catalogKey !== 'headphones' &&
                      other.catalogKey !== 'custom_prop' &&
                      other.catalogKey !== 'table_lamp'
                    ) {
                      return false;
                    }
                    return resolveSupport(other)?.id === item.id;
                  });

                return (
                  <FurnitureItem
                    key={`${roomKeyPrefix}_${item.id}`}
                    item={item}
                    index={idx}
                    baseY={baseY}
                    hasDesktopItems={hasDesktopItems}
                    isNight={isNight}
                    artStyle={artStyle}
                    onSelectOrInteract={clickable ? handleFurnitureClick : () => {}}
                  />
                );
              });

            const resolvePets = (av: typeof avatar): PetInstance[] =>
              Array.isArray(av.pets)
                ? av.pets
                : av.petType === 'none'
                  ? []
                  : [
                      {
                        id: 'pet_default',
                        type: av.petType || 'cat',
                        name:
                          av.petType === 'dog'
                            ? '柴柴'
                            : av.petType === 'turtle'
                              ? '绿豆'
                              : av.petType === 'bird'
                                ? '蓝莓'
                                : '橘座',
                        color: av.petColor || '#F5C487',
                      },
                    ];

            const spawnOffsets: Array<[number, number]> = [
              [0.85, -0.55],
              [-0.75, -0.35],
              [0.35, 0.45],
              [-0.45, 0.75],
              [1.25, 0.25],
              [-1.15, -0.95],
            ];

            return (
              <>
                <DioramaShell
                  width={shellWidth}
                  depth={activeRoom.depth}
                  wallColor={activeRoom.wallColor}
                  floorStyle={activeRoom.floorStyle}
                  lightingMode={activeRoom.lightingMode}
                  artStyle={artStyle}
                  windowWall={activeRoom.windowWall}
                  windows={isCoWorking ? [] : activeRoom.windows}
                  doors={isCoWorking ? [] : activeRoom.doors}
                  walkMarker={isCoWorking ? null : walkMarker}
                  onFloorClick={isCoWorking ? () => {} : handleFloorClick}
                />

                {isCoWorking && studyRoom ? (
                  studyRoom.members.map((member, mIdx) => {
                    const isMe = member.userId === user?.id;
                    const offsetX = (mIdx - (studyRoom.members.length - 1) / 2) * spacing;
                    const memberRoom = isMe ? activeRoom : member.room;
                    const memberAvatar = isMe ? avatar : member.avatar;
                    const recentPoke =
                      member.lastPoke && Date.now() - member.lastPoke.at < 8000
                        ? member.lastPoke
                        : null;
                    const memberActivity = recentPoke
                      ? {
                          activity: 'chat' as const,
                          appName: '',
                          emoji: recentPoke.emoji,
                          labelZh: `${recentPoke.fromName} ${recentPoke.message}`,
                          idleSeconds: 0,
                          updatedAt: recentPoke.at,
                          source: 'manual' as const,
                        }
                      : isMe && liveActivity
                        ? {
                            ...liveActivity,
                            labelZh: `${memberAvatar.name} · ${liveActivity.labelZh}`,
                          }
                        : member.liveActivity
                          ? {
                              ...member.liveActivity,
                              labelZh: `${memberAvatar.name} · ${member.liveActivity.labelZh}`,
                            }
                          : null;

                    return (
                      <group key={member.userId} position={[offsetX, 0, 0]}>
                        {renderFurnitureList(memberRoom.furniture, isMe, member.userId)}
                        {recentPoke && <CoffeeDeliveryEffect key={recentPoke.at} pokeAt={recentPoke.at} />}
                        <group
                          name={isMe ? 'chibi_character' : `partner_${member.userId}`}
                          onClick={(e) => {
                            if (isMe || readOnlyEmbed) return;
                            e.stopPropagation();
                            void pokeStudyMemberApi(studyRoom.code, {
                              targetUserId: member.userId,
                              emoji: '☕',
                              message: '递来一杯热拿铁',
                            })
                              .then(({ studyRoom: next }) => {
                                setStudyRoom(next);
                                showToast(`☕ 已给「${memberAvatar.name}」递了一杯热拿铁！`);
                              })
                              .catch(() => {});
                          }}
                        >
                          <ChibiCharacter
                            avatar={memberAvatar}
                            scope={member.userId}
                            roomWidth={2.5}
                            roomDepth={activeRoom.depth}
                            furniture={memberRoom.furniture}
                            command={isMe ? chibiCommand : null}
                            liveActivity={memberActivity}
                            viewMode="desk"
                          />
                        </group>
                        {resolvePets(memberAvatar).map((pet, pIdx) => (
                          <PetCompanion
                            key={`${member.userId}_${pet.id}`}
                            petId={pet.id}
                            scope={member.userId}
                            petType={pet.type}
                            petColor={pet.color}
                            petName={pet.name}
                            pet={pet}
                            initialPos={[
                              (pIdx % 2 === 0 ? 0.55 : -0.55),
                              -0.65 + pIdx * 0.35,
                            ]}
                            roomWidth={2.4}
                            roomDepth={activeRoom.depth}
                            furniture={memberRoom.furniture}
                            onPetClick={({ name }) => {
                              showToast(`💕 云撸了${isMe ? '' : `「${memberAvatar.name}」家的`}「${name}」~`);
                            }}
                          />
                        ))}
                      </group>
                    );
                  })
                ) : (
                  <>
                    {renderFurnitureList(activeRoom.furniture, true, 'solo')}

                    <group name="chibi_character">
                      <ChibiCharacter
                        avatar={avatar}
                        scope="solo"
                        roomWidth={activeRoom.width}
                        roomDepth={activeRoom.depth}
                        furniture={activeRoom.furniture}
                        command={chibiCommand}
                        liveActivity={liveActivity}
                        viewMode={viewMode}
                      />
                    </group>

                    {resolvePets(avatar).map((pet, pIdx) => (
                      <PetCompanion
                        key={pet.id}
                        petId={pet.id}
                        scope="solo"
                        showNameTag={viewMode === 'pet'}
                        petType={pet.type}
                        petColor={pet.color}
                        petName={pet.name}
                        pet={pet}
                        initialPos={spawnOffsets[pIdx % spawnOffsets.length]}
                        roomWidth={activeRoom.width}
                        roomDepth={activeRoom.depth}
                        furniture={activeRoom.furniture}
                        onPetClick={({ id, name }) => {
                          setViewMode('pet');
                          commandChibiPet(id, name);
                          showToast(`💕 走过去摸摸「${name}」~`);
                        }}
                      />
                    ))}
                  </>
                )}

                <ContactShadows
                  position={[0, 0.004, 0]}
                  opacity={isNight ? 0.48 : 0.32}
                  scale={shellWidth + 2.5}
                  blur={isPixel ? 1.2 : 2.1}
                  far={3.5}
                  color="#261B44"
                />
              </>
            );
          })()}
        </group>

        <SceneSnapshotBridge furniture={activeRoom.furniture} />
        <CameraRig
          furniture={activeRoom.furniture}
          viewMode={viewMode}
          studyRoom={studyRoom}
          focusedMemberIdx={focusedMemberIdx}
        />

        <OrbitControls
          makeDefault
          enablePan={false}
          minDistance={0.9}
          maxDistance={12}
          minPolarAngle={Math.PI / 6}
          maxPolarAngle={Math.PI / 2.25}
          enableDamping
          dampingFactor={0.07}
        />
      </Canvas>
    </div>
  );
}
