import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import type { ArtStyle, FloorStyle, LightingMode, WallOpening, WallSide } from '../../../shared/types';

interface DioramaShellProps {
  width: number;
  depth: number;
  wallColor: string;
  floorStyle: FloorStyle;
  lightingMode: LightingMode;
  artStyle: ArtStyle;
  windowWall: 'back' | 'left' | 'both';
  windows?: WallOpening[];
  doors?: WallOpening[];
  walkMarker: { x: number; z: number; id: number } | null;
  onFloorClick: (x: number, z: number) => void;
}

function usePixelWallpaperTexture(artStyle: ArtStyle, wallColor: string, isNight: boolean) {
  return useMemo(() => {
    void artStyle;
    void wallColor;
    void isNight;
    return null;
  }, [artStyle, wallColor, isNight]);
}

function usePixelSkylineTexture(isNight: boolean) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (isNight) {
      // Deep pixel night sky with dithering band
      ctx.fillStyle = '#181430';
      ctx.fillRect(0, 0, 48, 48);
      ctx.fillStyle = '#251F49';
      for (let y = 0; y < 26; y += 2) {
        for (let x = (y % 4 === 0 ? 0 : 1); x < 48; x += 2) {
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Twinkling pixel stars
      ctx.fillStyle = '#FFF7D6';
      [
        [6, 5], [14, 9], [28, 4], [38, 7], [42, 13], [19, 14], [33, 12],
      ].forEach(([sx, sy]) => ctx.fillRect(sx, sy, 2, 2));

      // Dark pixel skyscrapers
      const buildings = [
        [2, 22, 10, 26, '#231D42'],
        [14, 16, 12, 32, '#1D1838'],
        [27, 20, 11, 28, '#28214D'],
        [39, 14, 9, 34, '#1B1633'],
      ] as const;
      for (const [bx, by, bw, bh, col] of buildings) {
        ctx.fillStyle = col;
        ctx.fillRect(bx, by, bw, bh);
      }

      // Glowing warm amber / coral / gold city windows (iconic reference mood!)
      const glowWindows: Array<[number, number, number, number, string]> = [
        [5, 27, 4, 5, '#FFB84D'],
        [17, 21, 5, 10, '#FF8C42'],
        [17, 35, 6, 4, '#FFE66D'],
        [30, 25, 5, 11, '#FF5C6C'],
        [31, 39, 4, 3, '#FFF099'],
        [41, 20, 4, 6, '#FFC857'],
        [42, 31, 3, 5, '#FF7B54'],
      ];
      for (const [wx, wy, ww, wh, col] of glowWindows) {
        ctx.fillStyle = col;
        ctx.fillRect(wx, wy, ww, wh);
      }
    } else {
      // Crisp pixel pastel daytime sky with blocky clouds
      ctx.fillStyle = '#A9DAFF';
      ctx.fillRect(0, 0, 48, 48);
      ctx.fillStyle = '#CDEAFF';
      ctx.fillRect(0, 28, 48, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(6, 10, 14, 6);
      ctx.fillRect(9, 7, 8, 3);
      ctx.fillRect(28, 16, 14, 5);
      ctx.fillRect(31, 13, 8, 3);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [isNight]);
}

function useFloorTexture(floorStyle: FloorStyle, artStyle: ArtStyle, isNight: boolean) {
  return useMemo(() => {
    const isPixel = false;
    const size = isPixel ? 64 : 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (isPixel) {
      // Crisp 64x64 pixel-art wood/tile floor (warm wood by day, cozy violet at night)
      const base = isNight
        ? floorStyle === 'lavender_tile'
          ? '#4D4787'
          : floorStyle === 'blush_carpet'
            ? '#6D548A'
            : '#5D528C'
        : floorStyle === 'lavender_tile'
          ? '#ECE4F7'
          : floorStyle === 'blush_carpet'
            ? '#F6DFEA'
            : floorStyle === 'cream_wood'
              ? '#F3E7D8'
              : '#E7CFAF';
      const alt = isNight
        ? floorStyle === 'lavender_tile'
          ? '#433D78'
          : floorStyle === 'blush_carpet'
            ? '#60497C'
            : '#51477D'
        : floorStyle === 'lavender_tile'
          ? '#E2D8F2'
          : floorStyle === 'blush_carpet'
            ? '#EED3E1'
            : floorStyle === 'cream_wood'
              ? '#EBDCCB'
              : '#DEC29E';
      const seam = isNight ? '#332C59' : '#C9AE8B';

      const plankH = 8;
      for (let row = 0; row < 8; row++) {
        ctx.fillStyle = row % 2 === 0 ? base : alt;
        ctx.fillRect(0, row * plankH, 64, plankH);
        ctx.fillStyle = seam;
        ctx.fillRect(0, row * plankH, 64, 1);
        const offset = (row % 2) * 16 + 16;
        ctx.fillRect(offset, row * plankH, 1, plankH);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    if (floorStyle === 'cream_wood' || floorStyle === 'honey_wood' || artStyle === 'cozy_wood') {
      const warm = floorStyle === 'honey_wood' || artStyle === 'cozy_wood';
      const base = warm ? '#EED6BA' : '#F7EDE2';
      const alt = warm ? '#E6CAAB' : '#F2E4D5';
      const seam = warm ? '#D4B494' : '#E4D3C2';

      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);

      const plankH = 64;
      for (let row = 0; row < 8; row++) {
        ctx.fillStyle = row % 2 === 0 ? base : alt;
        ctx.fillRect(0, row * plankH, size, plankH);
        ctx.strokeStyle = seam;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, row * plankH);
        ctx.lineTo(size, row * plankH);
        ctx.stroke();

        const offset = (row % 2) * 128 + 128;
        ctx.beginPath();
        ctx.moveTo(offset, row * plankH);
        ctx.lineTo(offset, (row + 1) * plankH);
        ctx.stroke();
      }
    } else if (floorStyle === 'lavender_tile') {
      const a = '#F3EAFB';
      const b = '#EAE0F7';
      const tile = 64;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? a : b;
          ctx.fillRect(x * tile, y * tile, tile, tile);
        }
      }
    } else {
      ctx.fillStyle = '#FAE7F0';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      for (let y = 16; y < size; y += 32) {
        for (let x = 16; x < size; x += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [floorStyle, artStyle, isNight]);
}

function CuteWindow({
  position,
  rotation,
  windowWidth = 1.55,
  isNight,
  artStyle,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  windowWidth?: number;
  isNight: boolean;
  artStyle: ArtStyle;
}) {
  const pixelSky = usePixelSkylineTexture(isNight);
  const isPixel = false;
  const w = Math.max(0.95, Math.min(2.6, windowWidth));

  return (
    <group position={position} rotation={rotation || [0, 0, 0]}>
      {/* Outer Frame */}
      {isPixel ? (
        <mesh castShadow>
          <boxGeometry args={[w + 0.14, 1.38, 0.14]} />
          <meshStandardMaterial color="#271E45" roughness={0.85} />
        </mesh>
      ) : (
        <RoundedBox args={[w + 0.08, 1.25, 0.12]} radius={0.08} smoothness={4} castShadow>
          <meshStandardMaterial color="#FFFDF9" roughness={0.6} />
        </RoundedBox>
      )}

      {/* Glass / Pixel City Night Skyline */}
      <mesh position={[0, 0, 0.075]}>
        <planeGeometry args={[w - 0.12, 1.14]} />
        {isPixel && pixelSky ? (
          <meshBasicMaterial map={pixelSky} />
        ) : (
          <meshStandardMaterial
            color={isNight ? '#352A5E' : '#BFE4FF'}
            emissive={isNight ? '#4A3C84' : '#DCEFFF'}
            emissiveIntensity={isNight ? 0.8 : 0.55}
            roughness={0.2}
          />
        )}
      </mesh>

      {/* Window Crossbars */}
      <mesh position={[0, 0, 0.085]}>
        <boxGeometry args={[0.06, 1.16, 0.04]} />
        <meshStandardMaterial color={isPixel ? '#2C234F' : '#FFFDF9'} roughness={0.7} />
      </mesh>
      <mesh position={[0, -0.02, 0.085]}>
        <boxGeometry args={[w - 0.08, 0.06, 0.04]} />
        <meshStandardMaterial color={isPixel ? '#2C234F' : '#FFFDF9'} roughness={0.7} />
      </mesh>

      {/* Curtains */}
      <mesh position={[-(w / 2 + 0.04), 0, 0.09]} castShadow>
        <boxGeometry args={[0.26, 1.44, 0.1]} />
        <meshStandardMaterial
          color={isPixel ? '#4B63C2' : artStyle === 'cozy_wood' ? '#E5D3B3' : '#F7CFE0'}
          roughness={0.88}
        />
      </mesh>
      <mesh position={[w / 2 + 0.04, 0, 0.09]} castShadow>
        <boxGeometry args={[0.26, 1.44, 0.1]} />
        <meshStandardMaterial
          color={isPixel ? '#4B63C2' : artStyle === 'cozy_wood' ? '#E5D3B3' : '#F7CFE0'}
          roughness={0.88}
        />
      </mesh>

      {/* Curtain Rod */}
      <mesh position={[0, 0.74, 0.11]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.028, 0.028, w + 0.42, 10]} />
        <meshStandardMaterial color={isPixel ? '#2E224A' : '#E6C9A8'} roughness={0.6} />
      </mesh>
    </group>
  );
}

function CuteDoor({
  position,
  rotation,
  doorWidth = 0.92,
  doorStyle = 'wood',
  isNight,
  artStyle,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  doorWidth?: number;
  doorStyle?: 'wood' | 'sliding_glass' | 'fu_door';
  isNight: boolean;
  artStyle: ArtStyle;
}) {
  const isPixel = false;
  const h = 2.04;

  if (doorStyle === 'sliding_glass') {
    const w = Math.max(1.25, Math.min(2.3, doorWidth));
    const frameCol = isPixel && isNight ? '#2B224B' : '#E9E6E0';
    return (
      <group position={position} rotation={rotation || [0, 0, 0]}>
        {/* Outer sliding door frame */}
        <mesh position={[0, h / 2, 0]} castShadow>
          <boxGeometry args={[w + 0.14, h + 0.08, 0.1]} />
          <meshStandardMaterial color={frameCol} roughness={0.75} />
        </mesh>
        {/* Translucent glass sliding panels */}
        <mesh position={[0, h / 2, 0.055]}>
          <planeGeometry args={[w - 0.08, h - 0.12]} />
          <meshStandardMaterial
            color={isNight ? '#3B3266' : '#CFE9FF'}
            emissive={isNight ? '#463C7A' : '#E8F6FF'}
            emissiveIntensity={isNight ? 0.55 : 0.65}
            roughness={0.18}
          />
        </mesh>
        {/* Center sliding divider & handle */}
        <mesh position={[0, h / 2, 0.07]}>
          <boxGeometry args={[0.06, h - 0.06, 0.04]} />
          <meshStandardMaterial color={frameCol} roughness={0.7} />
        </mesh>
        {/* Flanking curtains */}
        <mesh position={[-(w / 2 + 0.06), h / 2, 0.09]} castShadow>
          <boxGeometry args={[0.24, h + 0.12, 0.1]} />
          <meshStandardMaterial color={isNight ? '#4B63C2' : '#E8DFD1'} roughness={0.9} />
        </mesh>
        <mesh position={[w / 2 + 0.06, h / 2, 0.09]} castShadow>
          <boxGeometry args={[0.24, h + 0.12, 0.1]} />
          <meshStandardMaterial color={isNight ? '#4B63C2' : '#E8DFD1'} roughness={0.9} />
        </mesh>
      </group>
    );
  }

  const w = Math.max(0.8, Math.min(1.15, doorWidth));
  const frameCol = isPixel && isNight ? '#2A2049' : artStyle === 'cozy_wood' ? '#C9A882' : '#E8E2D8';
  const leafCol = isPixel && isNight ? '#5A4D8A' : artStyle === 'cozy_wood' ? '#E6CAA6' : '#F4F1EC';
  const panelCol = isPixel && isNight ? '#4B3F78' : artStyle === 'cozy_wood' ? '#D9BA93' : '#E8E3DB';

  return (
    <group position={position} rotation={rotation || [0, 0, 0]}>
      {/* Door Frame */}
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[w + 0.14, h + 0.08, 0.1]} />
        <meshStandardMaterial color={frameCol} roughness={0.8} />
      </mesh>
      {/* Door Leaf */}
      <mesh position={[0, h / 2 - 0.02, 0.04]} castShadow>
        <boxGeometry args={[w, h - 0.04, 0.06]} />
        <meshStandardMaterial color={leafCol} roughness={0.82} />
      </mesh>
      {/* Upper & Lower Recessed Panels */}
      <mesh position={[0, h * 0.7, 0.075]}>
        <boxGeometry args={[w * 0.68, h * 0.32, 0.02]} />
        <meshStandardMaterial color={panelCol} roughness={0.85} />
      </mesh>
      <mesh position={[0, h * 0.28, 0.075]}>
        <boxGeometry args={[w * 0.68, h * 0.34, 0.02]} />
        <meshStandardMaterial color={panelCol} roughness={0.85} />
      </mesh>
      {/* Red diamond Fu / Xi sticker on entry door */}
      {doorStyle === 'fu_door' && (
        <group position={[0, h * 0.68, 0.095]} rotation={[0, 0, Math.PI / 4]}>
          <mesh>
            <boxGeometry args={[0.26, 0.26, 0.012]} />
            <meshStandardMaterial color="#D9363E" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0, 0.008]}>
            <boxGeometry args={[0.14, 0.14, 0.008]} />
            <meshStandardMaterial color="#FFD666" roughness={0.5} />
          </mesh>
        </group>
      )}
      {/* Doorknob */}
      <mesh position={[w * 0.34, h * 0.48, 0.1]} castShadow>
        <sphereGeometry args={[0.045, 10, 10]} />
        <meshStandardMaterial color="#FFE399" roughness={0.4} metalness={0.25} />
      </mesh>
    </group>
  );
}

function normalizeOpeningWall(wall: WallSide): 'north' | 'south' | 'east' | 'west' {
  if (wall === 'back' || wall === 'north') return 'north';
  if (wall === 'south') return 'south';
  if (wall === 'east') return 'east';
  return 'west';
}

export function DioramaShell({
  width,
  depth,
  wallColor,
  floorStyle,
  lightingMode,
  artStyle,
  windowWall,
  windows,
  doors,
  walkMarker,
  onFloorClick,
}: DioramaShellProps) {
  const northRef = useRef<THREE.Group>(null);
  const southRef = useRef<THREE.Group>(null);
  const westRef = useRef<THREE.Group>(null);
  const eastRef = useRef<THREE.Group>(null);

  const isNight = lightingMode === 'night';
  const isPixel = false;
  const floorTex = useFloorTexture(floorStyle, artStyle, isNight);
  const wallpaperTex = usePixelWallpaperTexture(artStyle, wallColor, isNight);

  const wallHeight = 2.55;
  const wallThickness = 0.2;
  const baseThickness = 0.34;

  // Sims-style 4-wall auto-cutaway: hide whichever walls are in front of the camera
  useFrame(({ camera }) => {
    const cx = camera.position.x;
    const cz = camera.position.z;
    if (northRef.current) northRef.current.visible = cz >= 0;
    if (southRef.current) southRef.current.visible = cz < 0;
    if (westRef.current) westRef.current.visible = cx >= 0;
    if (eastRef.current) eastRef.current.visible = cx < 0;
  });

  const resolvedWallColor =
    artStyle === 'cozy_wood'
      ? '#F6EFE2'
      : isPixel
        ? '#FFFFFF'
        : wallColor;

  const plinthColor = isPixel
    ? '#261E42'
    : artStyle === 'cozy_wood'
      ? '#D9BFA0'
      : '#E6D7F5';

  const resolvedDoors: WallOpening[] = doors ?? [];

  const resolvedWindows: WallOpening[] =
    windows && windows.length > 0
      ? windows
      : resolvedDoors.length > 0
        ? []
        : windowWall === 'both'
          ? [
              { wall: 'north', pos: 0, width: 1.55 },
              { wall: 'west', pos: 0, width: 1.55 },
            ]
          : windowWall === 'left'
            ? [{ wall: 'west', pos: 0, width: 1.55 }]
            : [{ wall: 'north', pos: 0, width: 1.55 }];

  const renderWallOpenings = (side: 'north' | 'south' | 'east' | 'west') => {
    const len = side === 'north' || side === 'south' ? width : depth;
    const halfSpan = len / 2 - 0.5;
    const wallWins = resolvedWindows.filter((w) => normalizeOpeningWall(w.wall) === side);
    const wallDoors = resolvedDoors.filter((d) => normalizeOpeningWall(d.wall) === side);

    return (
      <>
        {wallWins.map((win, idx) => (
          <CuteWindow
            key={`win-${side}-${idx}`}
            position={[win.pos * halfSpan, 1.56, wallThickness / 2 + 0.01]}
            windowWidth={win.width}
            isNight={isNight}
            artStyle={artStyle}
          />
        ))}
        {wallDoors.map((door, idx) => (
          <CuteDoor
            key={`door-${side}-${idx}`}
            position={[door.pos * halfSpan, 0, wallThickness / 2 + 0.015]}
            doorWidth={door.width}
            doorStyle={door.style}
            isNight={isNight}
            artStyle={artStyle}
          />
        ))}
      </>
    );
  };

  const handleFloorPointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const { x, z } = e.point;
    onFloorClick(x, z);
  };

  const baseboardColor = isPixel ? '#352B5C' : '#FFFDF9';

  return (
    <group>
      {/* Outer Diorama Base Plinth */}
      {isPixel ? (
        <mesh position={[0, -baseThickness / 2 - 0.01, 0]} receiveShadow castShadow>
          <boxGeometry
            args={[width + wallThickness * 2, baseThickness, depth + wallThickness * 2]}
          />
          <meshStandardMaterial color={plinthColor} roughness={0.85} />
        </mesh>
      ) : (
        <RoundedBox
          args={[width + wallThickness * 2, baseThickness, depth + wallThickness * 2]}
          radius={0.12}
          smoothness={4}
          position={[0, -baseThickness / 2 - 0.01, 0]}
          receiveShadow
          castShadow
        >
          <meshStandardMaterial color={plinthColor} roughness={0.78} />
        </RoundedBox>
      )}

      {/* Walkable Interior Floor Surface */}
      <mesh
        position={[0, 0, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onPointerDown={handleFloorPointerDown}
      >
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial
          map={floorTex || undefined}
          color={floorTex ? '#FFFFFF' : '#F6ECE2'}
          roughness={0.85}
          metalness={0.02}
        />
      </mesh>

      {/* Low 4-Side Cutaway Perimeter Lip (always visible so 4-wall room footprint stays crisp) */}
      <mesh position={[0, 0.07, -depth / 2 - wallThickness / 2]}>
        <boxGeometry args={[width + wallThickness * 2, 0.14, wallThickness]} />
        <meshStandardMaterial color={baseboardColor} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.07, depth / 2 + wallThickness / 2]}>
        <boxGeometry args={[width + wallThickness * 2, 0.14, wallThickness]} />
        <meshStandardMaterial color={baseboardColor} roughness={0.8} />
      </mesh>
      <mesh position={[-width / 2 - wallThickness / 2, 0.07, 0]}>
        <boxGeometry args={[wallThickness, 0.14, depth]} />
        <meshStandardMaterial color={baseboardColor} roughness={0.8} />
      </mesh>
      <mesh position={[width / 2 + wallThickness / 2, 0.07, 0]}>
        <boxGeometry args={[wallThickness, 0.14, depth]} />
        <meshStandardMaterial color={baseboardColor} roughness={0.8} />
      </mesh>

      {/* === NORTH WALL (z = -depth/2, facing +Z) === */}
      <group name="wall_north" ref={northRef} position={[0, 0, -depth / 2 - wallThickness / 2]} rotation={[0, 0, 0]}>
        <mesh position={[0, wallHeight / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[width + wallThickness * 2, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallpaperTex || undefined}
            color={resolvedWallColor}
            roughness={0.88}
          />
        </mesh>
        <mesh position={[0, 0.11, wallThickness / 2 + 0.015]} receiveShadow>
          <boxGeometry args={[width, 0.22, 0.03]} />
          <meshStandardMaterial color={baseboardColor} roughness={0.7} />
        </mesh>
        {renderWallOpenings('north')}
      </group>

      {/* === SOUTH WALL (z = +depth/2, facing -Z) === */}
      <group name="wall_south" ref={southRef} position={[0, 0, depth / 2 + wallThickness / 2]} rotation={[0, Math.PI, 0]}>
        <mesh position={[0, wallHeight / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[width + wallThickness * 2, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallpaperTex || undefined}
            color={resolvedWallColor}
            roughness={0.88}
          />
        </mesh>
        <mesh position={[0, 0.11, wallThickness / 2 + 0.015]} receiveShadow>
          <boxGeometry args={[width, 0.22, 0.03]} />
          <meshStandardMaterial color={baseboardColor} roughness={0.7} />
        </mesh>
        {renderWallOpenings('south')}
      </group>

      {/* === WEST WALL (x = -width/2, facing +X) === */}
      <group name="wall_west" ref={westRef} position={[-width / 2 - wallThickness / 2, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <mesh position={[0, wallHeight / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[depth + wallThickness * 2, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallpaperTex || undefined}
            color={resolvedWallColor}
            roughness={0.88}
          />
        </mesh>
        <mesh position={[0, 0.11, wallThickness / 2 + 0.015]} receiveShadow>
          <boxGeometry args={[depth, 0.22, 0.03]} />
          <meshStandardMaterial color={baseboardColor} roughness={0.7} />
        </mesh>
        {renderWallOpenings('west')}
      </group>

      {/* === EAST WALL (x = +width/2, facing -X) === */}
      <group name="wall_east" ref={eastRef} position={[width / 2 + wallThickness / 2, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh position={[0, wallHeight / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[depth + wallThickness * 2, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallpaperTex || undefined}
            color={resolvedWallColor}
            roughness={0.88}
          />
        </mesh>
        <mesh position={[0, 0.11, wallThickness / 2 + 0.015]} receiveShadow>
          <boxGeometry args={[depth, 0.22, 0.03]} />
          <meshStandardMaterial color={baseboardColor} roughness={0.7} />
        </mesh>
        {renderWallOpenings('east')}
      </group>

      {/* Tap-to-walk target marker */}
      {walkMarker && (
        <group position={[walkMarker.x, 0.025, walkMarker.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.14, 0.21, isPixel ? 4 : 24]} />
            <meshBasicMaterial color={isPixel ? '#FFE680' : '#C5A3EE'} transparent opacity={0.9} />
          </mesh>
        </group>
      )}
    </group>
  );
}
