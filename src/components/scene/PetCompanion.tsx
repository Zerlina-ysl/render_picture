import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { FurnitureInstance, PetInstance, PetType } from '../../../shared/types';
import { RoomNavGrid, type WorldPoint } from '../../engine/pathfinding';
import {
  getActivePettingForPet,
  reportPetPosition,
  unregisterPetPosition,
} from '../../engine/petRegistry';

interface PetCompanionProps {
  petId?: string;
  scope?: string;
  showNameTag?: boolean;
  petType: PetType;
  petColor?: string;
  petName?: string;
  pet?: PetInstance;
  initialPos?: [number, number];
  roomWidth: number;
  roomDepth: number;
  furniture: FurnitureInstance[];
  onPetClick?: (info: { id: string; name: string; x: number; z: number }) => void;
}

const DEFAULT_PET_COLORS: Record<Exclude<PetType, 'none'>, string> = {
  cat: '#F5C487',
  dog: '#E7B98A',
  turtle: '#6FAF7A',
  bird: '#8FD3F4',
};

const PET_REACTIONS: Record<Exclude<PetType, 'none'>, string> = {
  cat: '💕 呼噜呼噜~',
  dog: '🐾 汪汪摇尾巴！',
  turtle: '🐢 探头看看你~',
  bird: '🎵 啾啾啾~',
};

/**
 * Autonomous animated 3D companion pet supporting 1:1 photo-replicated traits:
 * coat patterns (solid/bicolor/tuxedo/tabby/calico/spotted/pointed), ear shapes,
 * tail styles, body builds, eye colors, collars, and custom markings.
 */
export function PetCompanion({
  petId,
  scope = 'solo',
  showNameTag = false,
  petType,
  petColor,
  petName,
  pet,
  initialPos = [0.65, -0.45],
  roomWidth,
  roomDepth,
  furniture,
  onPetClick,
}: PetCompanionProps) {
  const resolvedId = petId || pet?.id || `pet_${petType}`;
  const resolvedName = petName || pet?.name || '小宠物';
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const tailRef = useRef<THREE.Group>(null);
  const heartsRef = useRef<THREE.Group>(null);
  const leftWingRef = useRef<THREE.Mesh>(null);
  const rightWingRef = useRef<THREE.Mesh>(null);
  const [reaction, setReaction] = useState<string | null>(null);
  const [beingPetted, setBeingPetted] = useState(false);
  const beingPettedRef = useRef(false);
  const reactionTimerRef = useRef<number | null>(null);

  const navGrid = useMemo(
    () => new RoomNavGrid(roomWidth, roomDepth, furniture, 0.28),
    [roomWidth, roomDepth, furniture]
  );

  const posRef = useRef<WorldPoint>({ x: initialPos[0], z: initialPos[1] });
  const rotYRef = useRef(0);
  const pathRef = useRef<WorldPoint[]>([]);
  const timerRef = useRef(1.2 + Math.random() * 1.5);
  const phaseRef = useRef(Math.random() * Math.PI * 2);

  useEffect(() => {
    reportPetPosition(
      { id: resolvedId, name: resolvedName, x: posRef.current.x, z: posRef.current.z },
      scope
    );
    return () => {
      unregisterPetPosition(resolvedId, scope);
      if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
      document.body.style.cursor = 'auto';
    };
  }, [resolvedId, resolvedName, scope]);

  useEffect(() => {
    const safe = navGrid.findNearestWalkable(posRef.current);
    if (safe) {
      const world = navGrid.gridToWorld(safe.gx, safe.gz);
      posRef.current = world;
      if (rootRef.current) {
        rootRef.current.position.set(world.x, 0, world.z);
      }
    }
    pathRef.current = [];
    timerRef.current = 1.6;
  }, [navGrid]);

  useFrame((state, rawDelta) => {
    if (petType === 'none' || !rootRef.current) return;
    const delta = Math.min(0.05, rawDelta);
    const t = state.clock.elapsedTime;

    const isBird = petType === 'bird';
    const isTurtle = petType === 'turtle';
    const speed = isTurtle ? 0.35 : isBird ? 1.15 : petType === 'dog' ? 1.05 : 0.8;

    const pettingSession = getActivePettingForPet(resolvedId, scope);
    const isPettedNow = Boolean(pettingSession);
    if (isPettedNow !== beingPettedRef.current) {
      beingPettedRef.current = isPettedNow;
      setBeingPetted(isPettedNow);
    }

    if (pettingSession) {
      // Stop strolling, turn affectionately toward Chibi, and enjoy head pats!
      pathRef.current = [];
      const dx = pettingSession.chibiX - posRef.current.x;
      const dz = pettingSession.chibiZ - posRef.current.z;
      if (Math.hypot(dx, dz) > 0.05) {
        const targetRot = Math.atan2(dx, dz);
        let diff = targetRot - rotYRef.current;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rotYRef.current += diff * Math.min(1, delta * 10);
      }
    } else {
      const nextWp = pathRef.current[0];
      if (nextWp) {
        const dx = nextWp.x - posRef.current.x;
        const dz = nextWp.z - posRef.current.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.08) {
          pathRef.current.shift();
        } else {
          posRef.current.x += (dx / dist) * speed * delta;
          posRef.current.z += (dz / dist) * speed * delta;
          const targetRot = Math.atan2(dx, dz);
          let diff = targetRot - rotYRef.current;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          rotYRef.current += diff * Math.min(1, delta * 9);
        }
        phaseRef.current += delta * (isTurtle ? 4.5 : 11);
      } else {
        timerRef.current -= delta;
        if (timerRef.current <= 0) {
          // Prefer foreground/center spots so pets stay visible instead of hiding behind tall north-wall furniture
          let dest = navGrid.pickRandomWalkable();
          for (let tries = 0; tries < 5 && dest.z < -1.25; tries++) {
            dest = navGrid.pickRandomWalkable();
          }
          const path = navGrid.findPath(posRef.current, dest);
          if (path.length > 0) {
            pathRef.current = path;
          }
          timerRef.current = isTurtle ? 4.5 + Math.random() * 4 : 2.5 + Math.random() * 3.5;
        }
      }
    }

    reportPetPosition(
      { id: resolvedId, name: resolvedName, x: posRef.current.x, z: posRef.current.z },
      scope
    );

    const smooth = 1 - Math.exp(-10 * delta);
    rootRef.current.position.x = THREE.MathUtils.lerp(
      rootRef.current.position.x,
      posRef.current.x,
      smooth
    );
    rootRef.current.position.z = THREE.MathUtils.lerp(
      rootRef.current.position.z,
      posRef.current.z,
      smooth
    );
    rootRef.current.rotation.y = rotYRef.current;

    const moving = pathRef.current.length > 0;
    if (bodyRef.current) {
      if (isPettedNow) {
        // Excited happy bounce + gentle side wiggle while being petted
        bodyRef.current.position.y = Math.abs(Math.sin(t * 7.5)) * 0.05;
        bodyRef.current.rotation.z = Math.sin(t * 9) * 0.09;
      } else if (isBird) {
        const hoverY = moving
          ? 0.36 + Math.sin(t * 9) * 0.05
          : 0.02 + Math.abs(Math.sin(t * 4.5)) * 0.04;
        bodyRef.current.position.y = THREE.MathUtils.lerp(
          bodyRef.current.position.y,
          hoverY,
          smooth
        );
        bodyRef.current.rotation.z = 0;
      } else if (isTurtle) {
        bodyRef.current.position.y = moving ? Math.abs(Math.sin(phaseRef.current)) * 0.01 : 0;
        bodyRef.current.rotation.z = moving ? Math.sin(phaseRef.current) * 0.06 : 0;
      } else {
        bodyRef.current.position.y = moving
          ? Math.abs(Math.sin(phaseRef.current)) * (petType === 'dog' ? 0.055 : 0.035)
          : Math.sin(t * 2.6) * 0.006;
        bodyRef.current.rotation.z = 0;
      }
    }

    if (tailRef.current) {
      const wagSpeed = isPettedNow ? 18 : petType === 'dog' ? 12 : 4.5;
      tailRef.current.rotation.z =
        Math.sin(t * wagSpeed) * (isPettedNow ? 0.58 : petType === 'dog' ? 0.45 : 0.25);
    }

    if (heartsRef.current) {
      heartsRef.current.position.y = 0.36 + ((t * 0.45) % 0.28);
      heartsRef.current.rotation.y = t * 2.2;
    }

    if (leftWingRef.current && rightWingRef.current) {
      const flap = moving ? Math.sin(t * 24) * 0.75 : Math.sin(t * 3) * 0.08;
      leftWingRef.current.rotation.z = 0.2 + flap;
      rightWingRef.current.rotation.z = -0.2 - flap;
    }
  });

  if (petType === 'none') return null;

  const col = pet?.color || petColor || DEFAULT_PET_COLORS[petType];
  const secCol = pet?.secondaryColor || '#FFF8F0';
  const accCol = pet?.accentColor || '#5A4638';
  const eyeCol = pet?.eyeColor || '#2A1E36';
  const pattern = pet?.pattern || 'bicolor';
  const earShape = pet?.earShape || (petType === 'dog' ? 'floppy' : 'pointy');
  const tailStyle = pet?.tailStyle || 'long';
  const build = pet?.bodyBuild || 'normal';
  const collarColor = pet?.collarColor;

  // Anatomical build scaling
  const bodyScaleX = build === 'chubby' ? 1.24 : build === 'slim' ? 0.88 : 1.0;
  const bodyScaleY = build === 'chubby' ? 1.12 : build === 'long_corgi' ? 0.9 : 1.0;
  const bodyScaleZ = build === 'long_corgi' ? 1.32 : build === 'chubby' ? 1.08 : 1.0;
  const legScaleY = build === 'long_corgi' ? 0.68 : 1.0;

  const pawColor =
    pattern === 'pointed'
      ? accCol
      : pattern === 'bicolor' || pattern === 'tuxedo' || pattern === 'calico'
        ? secCol
        : col;
  const earColor = pattern === 'pointed' ? accCol : pattern === 'calico' ? accCol : col;
  const tailColor = pattern === 'pointed' ? accCol : col;

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    setReaction(PET_REACTIONS[petType]);
    if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = window.setTimeout(() => setReaction(null), 3200);
    onPetClick?.({
      id: resolvedId,
      name: resolvedName,
      x: posRef.current.x,
      z: posRef.current.z,
    });
  };

  const renderTail = (baseY: number, baseZ: number) => {
    if (tailStyle === 'short_bob') {
      return (
        <group ref={tailRef} position={[0, baseY, baseZ]}>
          <mesh castShadow>
            <sphereGeometry args={[0.045, 10, 8]} />
            <meshStandardMaterial color={tailColor} roughness={0.85} />
          </mesh>
        </group>
      );
    }
    if (tailStyle === 'curled') {
      return (
        <group ref={tailRef} position={[0, baseY + 0.02, baseZ + 0.01]}>
          <mesh position={[0, 0.05, -0.02]} rotation={[-0.4, 0, 0]} castShadow>
            <boxGeometry args={[0.05, 0.1, 0.05]} />
            <meshStandardMaterial color={tailColor} roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.1, 0.03]} castShadow>
            <boxGeometry args={[0.052, 0.05, 0.06]} />
            <meshStandardMaterial color={secCol} roughness={0.85} />
          </mesh>
        </group>
      );
    }
    if (tailStyle === 'fluffy') {
      return (
        <group ref={tailRef} position={[0, baseY, baseZ]} rotation={[0.5, 0, 0]}>
          <mesh position={[0, 0.08, 0]} castShadow>
            <boxGeometry args={[0.07, 0.18, 0.07]} />
            <meshStandardMaterial color={tailColor} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.16, 0]} castShadow>
            <boxGeometry args={[0.055, 0.06, 0.055]} />
            <meshStandardMaterial color={pattern === 'pointed' ? accCol : secCol} roughness={0.9} />
          </mesh>
        </group>
      );
    }
    return (
      <group ref={tailRef} position={[0, baseY, baseZ]} rotation={[0.45, 0, 0]}>
        <mesh position={[0, 0.07, 0]} castShadow>
          <boxGeometry args={[0.036, 0.15, 0.036]} />
          <meshStandardMaterial color={tailColor} roughness={0.85} />
        </mesh>
      </group>
    );
  };

  const renderCoatMarkings = (isDog: boolean) => {
    const yTop = isDog ? 0.205 : 0.175;
    const yMid = isDog ? 0.135 : 0.115;
    const halfX = isDog ? 0.098 : 0.084;
    if (pattern === 'tabby') {
      return (
        <>
          {[-0.07, 0, 0.07].map((sz) => (
            <mesh key={sz} position={[0, yTop, sz]}>
              <boxGeometry args={[halfX * 1.9, 0.012, 0.026]} />
              <meshStandardMaterial color={accCol} roughness={0.88} />
            </mesh>
          ))}
        </>
      );
    }
    if (pattern === 'calico') {
      return (
        <>
          <mesh position={[-halfX * 0.55, yTop, 0.03]}>
            <boxGeometry args={[0.075, 0.016, 0.09]} />
            <meshStandardMaterial color="#E69244" roughness={0.88} />
          </mesh>
          <mesh position={[halfX * 0.55, yTop, -0.05]}>
            <boxGeometry args={[0.07, 0.016, 0.08]} />
            <meshStandardMaterial color={accCol} roughness={0.88} />
          </mesh>
          <mesh position={[-halfX, yMid, -0.03]}>
            <boxGeometry args={[0.014, 0.065, 0.075]} />
            <meshStandardMaterial color={accCol} roughness={0.88} />
          </mesh>
        </>
      );
    }
    if (pattern === 'spotted') {
      return (
        <>
          <mesh position={[-0.04, yTop, 0.04]}>
            <boxGeometry args={[0.06, 0.014, 0.065]} />
            <meshStandardMaterial color={accCol} roughness={0.88} />
          </mesh>
          <mesh position={[0.045, yTop, -0.055]}>
            <boxGeometry args={[0.055, 0.014, 0.06]} />
            <meshStandardMaterial color={accCol} roughness={0.88} />
          </mesh>
          <mesh position={[halfX, yMid, 0.02]}>
            <boxGeometry args={[0.014, 0.055, 0.06]} />
            <meshStandardMaterial color={accCol} roughness={0.88} />
          </mesh>
        </>
      );
    }
    return null;
  };

  const renderEars = (headY: number, headZ: number, headW: number) => {
    const ex = headW * 0.34;
    if (earShape === 'folded') {
      return (
        <>
          <mesh position={[-ex, headY + 0.072, headZ + 0.02]} rotation={[0.45, 0, 0.35]} castShadow>
            <boxGeometry args={[0.045, 0.03, 0.04]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
          <mesh position={[ex, headY + 0.072, headZ + 0.02]} rotation={[0.45, 0, -0.35]} castShadow>
            <boxGeometry args={[0.045, 0.03, 0.04]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
        </>
      );
    }
    if (earShape === 'floppy' || earShape === 'long_floppy') {
      const earH = earShape === 'long_floppy' ? 0.14 : 0.095;
      const earY = earShape === 'long_floppy' ? headY - 0.02 : headY;
      return (
        <>
          <mesh position={[-headW * 0.56, earY, headZ - 0.01]} castShadow>
            <boxGeometry args={[0.04, earH, 0.065]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
          <mesh position={[headW * 0.56, earY, headZ - 0.01]} castShadow>
            <boxGeometry args={[0.04, earH, 0.065]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
        </>
      );
    }
    if (earShape === 'round') {
      return (
        <>
          <mesh position={[-ex, headY + 0.075, headZ]} castShadow>
            <boxGeometry args={[0.048, 0.042, 0.032]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
          <mesh position={[ex, headY + 0.075, headZ]} castShadow>
            <boxGeometry args={[0.048, 0.042, 0.032]} />
            <meshStandardMaterial color={earColor} roughness={0.85} />
          </mesh>
        </>
      );
    }
    // pointy (default for cats, corgis, shibas)
    return (
      <>
        <mesh position={[-ex, headY + 0.088, headZ]} castShadow>
          <boxGeometry args={[0.044, 0.062, 0.036]} />
          <meshStandardMaterial color={earColor} roughness={0.85} />
        </mesh>
        <mesh position={[ex, headY + 0.088, headZ]} castShadow>
          <boxGeometry args={[0.044, 0.062, 0.036]} />
          <meshStandardMaterial color={earColor} roughness={0.85} />
        </mesh>
        {/* Pink inner ear */}
        <mesh position={[-ex, headY + 0.084, headZ + 0.019]}>
          <boxGeometry args={[0.022, 0.036, 0.006]} />
          <meshStandardMaterial color="#F8C8D8" roughness={0.9} />
        </mesh>
        <mesh position={[ex, headY + 0.084, headZ + 0.019]}>
          <boxGeometry args={[0.022, 0.036, 0.006]} />
          <meshStandardMaterial color="#F8C8D8" roughness={0.9} />
        </mesh>
      </>
    );
  };

  return (
    <group
      ref={rootRef}
      position={[initialPos[0], 0, initialPos[1]]}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'auto';
      }}
    >
      {(reaction || beingPetted || showNameTag) && (
        <Html position={[0, 0.66, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-full bg-white/95 border border-[#F4C2D7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#5A3256] shadow-md">
            {reaction || beingPetted
              ? `${resolvedName}：${reaction || PET_REACTIONS[petType]}`
              : `🐾 ${resolvedName}`}
          </div>
        </Html>
      )}

      {/* Floating 3D Pink Hearts while being petted */}
      {beingPetted && (
        <group ref={heartsRef} position={[0, 0.52, 0]}>
          <mesh position={[-0.06, 0, 0]}>
            <boxGeometry args={[0.045, 0.045, 0.02]} />
            <meshBasicMaterial color="#FF75A0" />
          </mesh>
          <mesh position={[0.07, 0.08, 0.02]}>
            <boxGeometry args={[0.036, 0.036, 0.02]} />
            <meshBasicMaterial color="#FFA3C2" />
          </mesh>
        </group>
      )}

      <group ref={bodyRef} scale={1.42}>
        {petType === 'cat' && (
          <>
            {/* Cat body (scaled by build) */}
            <group scale={[bodyScaleX, bodyScaleY, bodyScaleZ]}>
              <mesh position={[0, 0.11, 0]} castShadow>
                <boxGeometry args={[0.16, 0.12, 0.24]} />
                <meshStandardMaterial color={col} roughness={0.85} />
              </mesh>
              {(pattern === 'bicolor' || pattern === 'tuxedo' || pattern === 'calico') && (
                <mesh position={[0, 0.08, 0.03]}>
                  <boxGeometry args={[0.12, 0.07, 0.2]} />
                  <meshStandardMaterial color={secCol} roughness={0.88} />
                </mesh>
              )}
              {renderCoatMarkings(false)}
            </group>

            {/* Optional collar & golden bell */}
            {collarColor && (
              <group position={[0, 0.145, 0.1]}>
                <mesh castShadow>
                  <boxGeometry args={[0.135, 0.024, 0.04]} />
                  <meshStandardMaterial color={collarColor} roughness={0.6} />
                </mesh>
                <mesh position={[0, -0.018, 0.024]}>
                  <sphereGeometry args={[0.016, 10, 8]} />
                  <meshStandardMaterial color="#F7C948" metalness={0.5} roughness={0.3} />
                </mesh>
              </group>
            )}

            {/* Cat head */}
            <mesh position={[0, 0.19, 0.11]} castShadow>
              <boxGeometry args={[0.155, 0.135, 0.145]} />
              <meshStandardMaterial color={col} roughness={0.85} />
            </mesh>
            {/* Pointed Siamese/Ragdoll face mask or Tuxedo/Bicolor white muzzle */}
            {pattern === 'pointed' && (
              <mesh position={[0, 0.18, 0.182]}>
                <boxGeometry args={[0.105, 0.085, 0.014]} />
                <meshStandardMaterial color={accCol} roughness={0.86} />
              </mesh>
            )}
            {(pattern === 'tuxedo' || pattern === 'bicolor') && (
              <mesh position={[0, 0.165, 0.182]}>
                <boxGeometry args={[0.082, 0.048, 0.014]} />
                <meshStandardMaterial color={secCol} roughness={0.88} />
              </mesh>
            )}
            {/* Forehead tabby M stripes */}
            {pattern === 'tabby' && (
              <mesh position={[0, 0.232, 0.182]}>
                <boxGeometry args={[0.075, 0.02, 0.01]} />
                <meshStandardMaterial color={accCol} roughness={0.88} />
              </mesh>
            )}
            {/* Ears */}
            {renderEars(0.19, 0.11, 0.155)}
            {/* Eyes & cute pink nose */}
            <mesh position={[-0.038, 0.2, 0.188]}>
              <boxGeometry args={[0.022, 0.024, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh position={[0.038, 0.2, 0.188]}>
              <boxGeometry args={[0.022, 0.024, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh position={[0, 0.175, 0.19]}>
              <boxGeometry args={[0.02, 0.014, 0.01]} />
              <meshStandardMaterial color="#F29CB0" roughness={0.7} />
            </mesh>
            {/* Tail */}
            {renderTail(0.14, -0.13 * bodyScaleZ)}
            {/* Paws */}
            {[[-0.05, 0.07], [0.05, 0.07], [-0.05, -0.07], [0.05, -0.07]].map(([px, pz], i) => (
              <mesh key={i} position={[px * bodyScaleX, 0.03 * legScaleY, pz * bodyScaleZ]} castShadow>
                <boxGeometry args={[0.042, 0.06 * legScaleY, 0.042]} />
                <meshStandardMaterial color={pawColor} roughness={0.85} />
              </mesh>
            ))}
          </>
        )}

        {petType === 'dog' && (
          <>
            {/* Dog body */}
            <group scale={[bodyScaleX, bodyScaleY, bodyScaleZ]}>
              <mesh position={[0, 0.13, 0]} castShadow>
                <boxGeometry args={[0.19, 0.14, 0.28]} />
                <meshStandardMaterial color={col} roughness={0.85} />
              </mesh>
              {(pattern === 'bicolor' || pattern === 'tuxedo' || pattern === 'calico') && (
                <mesh position={[0, 0.095, 0.03]}>
                  <boxGeometry args={[0.15, 0.065, 0.23]} />
                  <meshStandardMaterial color={secCol} roughness={0.88} />
                </mesh>
              )}
              {renderCoatMarkings(true)}
            </group>

            {/* Optional collar */}
            {collarColor && (
              <group position={[0, 0.175, 0.12]}>
                <mesh castShadow>
                  <boxGeometry args={[0.16, 0.028, 0.045]} />
                  <meshStandardMaterial color={collarColor} roughness={0.6} />
                </mesh>
                <mesh position={[0, -0.02, 0.026]}>
                  <sphereGeometry args={[0.018, 10, 8]} />
                  <meshStandardMaterial color="#F7C948" metalness={0.5} roughness={0.3} />
                </mesh>
              </group>
            )}

            {/* Dog head + snout */}
            <mesh position={[0, 0.23, 0.13]} castShadow>
              <boxGeometry args={[0.185, 0.155, 0.165]} />
              <meshStandardMaterial color={col} roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.2, 0.225]} castShadow>
              <boxGeometry args={[0.095, 0.072, 0.065]} />
              <meshStandardMaterial color={pattern === 'solid' ? col : secCol} roughness={0.88} />
            </mesh>
            <mesh position={[0, 0.222, 0.26]}>
              <boxGeometry args={[0.034, 0.024, 0.016]} />
              <meshBasicMaterial color="#2A1E36" />
            </mesh>
            {/* Ears */}
            {renderEars(0.23, 0.13, 0.185)}
            {/* Eyes */}
            <mesh position={[-0.046, 0.252, 0.215]}>
              <boxGeometry args={[0.024, 0.026, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh position={[0.046, 0.252, 0.215]}>
              <boxGeometry args={[0.024, 0.026, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            {/* Tail */}
            {renderTail(0.17, -0.15 * bodyScaleZ)}
            {/* Legs */}
            {[[-0.06, 0.09], [0.06, 0.09], [-0.06, -0.09], [0.06, -0.09]].map(([px, pz], i) => (
              <mesh key={i} position={[px * bodyScaleX, 0.04 * legScaleY, pz * bodyScaleZ]} castShadow>
                <boxGeometry args={[0.052, 0.08 * legScaleY, 0.052]} />
                <meshStandardMaterial color={pawColor} roughness={0.85} />
              </mesh>
            ))}
          </>
        )}

        {petType === 'turtle' && (
          <>
            <mesh position={[0, 0.085, 0]} castShadow>
              <boxGeometry args={[0.2, 0.1, 0.23]} />
              <meshStandardMaterial color={col} roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.145, 0]} castShadow>
              <boxGeometry args={[0.14, 0.04, 0.16]} />
              <meshStandardMaterial color={accCol || '#4D8A5A'} roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.08, 0.15]} castShadow>
              <boxGeometry args={[0.085, 0.075, 0.09]} />
              <meshStandardMaterial color={secCol || '#9CD49E'} roughness={0.85} />
            </mesh>
            <mesh position={[-0.025, 0.095, 0.198]}>
              <boxGeometry args={[0.016, 0.016, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh position={[0.025, 0.095, 0.198]}>
              <boxGeometry args={[0.016, 0.016, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            {[[-0.09, 0.07], [0.09, 0.07], [-0.09, -0.07], [0.09, -0.07]].map(([px, pz], i) => (
              <mesh key={i} position={[px, 0.025, pz]} castShadow>
                <boxGeometry args={[0.05, 0.04, 0.05]} />
                <meshStandardMaterial color={secCol || '#9CD49E'} roughness={0.85} />
              </mesh>
            ))}
          </>
        )}

        {petType === 'bird' && (
          <>
            <mesh position={[0, 0.1, 0]} castShadow>
              <boxGeometry args={[0.13, 0.13, 0.16]} />
              <meshStandardMaterial color={col} roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.08, 0.05]}>
              <boxGeometry args={[0.1, 0.08, 0.08]} />
              <meshStandardMaterial color={secCol} roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.11, 0.095]} castShadow>
              <boxGeometry args={[0.036, 0.026, 0.04]} />
              <meshStandardMaterial color="#FFB84D" roughness={0.6} />
            </mesh>
            <mesh position={[-0.035, 0.13, 0.082]}>
              <boxGeometry args={[0.018, 0.018, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh position={[0.035, 0.13, 0.082]}>
              <boxGeometry args={[0.018, 0.018, 0.01]} />
              <meshBasicMaterial color={eyeCol} />
            </mesh>
            <mesh ref={leftWingRef} position={[-0.08, 0.11, 0]} castShadow>
              <boxGeometry args={[0.035, 0.08, 0.11]} />
              <meshStandardMaterial color={pattern === 'solid' ? col : accCol} roughness={0.8} />
            </mesh>
            <mesh ref={rightWingRef} position={[0.08, 0.11, 0]} castShadow>
              <boxGeometry args={[0.035, 0.08, 0.11]} />
              <meshStandardMaterial color={pattern === 'solid' ? col : accCol} roughness={0.8} />
            </mesh>
            <group ref={tailRef} position={[0, 0.09, -0.1]} rotation={[-0.3, 0, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.06, 0.025, 0.08]} />
                <meshStandardMaterial color={col} roughness={0.8} />
              </mesh>
            </group>
          </>
        )}

        {/* Optional 1:1 photo-extracted custom accessory / distinctive spot parts */}
        {pet?.customParts &&
          pet.customParts.map((part, idx) => (
            <mesh
              key={idx}
              position={part.pos}
              rotation={part.rot || [0, 0, 0]}
              castShadow
            >
              {part.shape === 'sphere' ? (
                <sphereGeometry args={[Math.max(0.012, part.size[0] / 2), 10, 8]} />
              ) : part.shape === 'cylinder' ? (
                <cylinderGeometry
                  args={[
                    Math.max(0.01, part.size[0] / 2),
                    Math.max(0.01, (part.size[2] || part.size[0]) / 2),
                    part.size[1],
                    10,
                  ]}
                />
              ) : (
                <boxGeometry args={part.size} />
              )}
              <meshStandardMaterial color={part.color || accCol} roughness={0.82} />
            </mesh>
          ))}
      </group>
    </group>
  );
}
