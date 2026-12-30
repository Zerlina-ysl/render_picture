import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import type { ArtStyle, FurnitureCatalogKey, ProceduralPart } from '../../../shared/types';

interface FurnitureMeshProps {
  catalogKey: FurnitureCatalogKey;
  color: string;
  accentColor: string;
  isLit?: boolean;
  isNight?: boolean;
  artStyle?: ArtStyle;
  customParts?: ProceduralPart[];
  mount?: 'floor' | 'wall';
  /** When true on a desk/computer_desk, render a clean bare tabletop without hardcoded fake monitor/laptop */
  hasDesktopItems?: boolean;
}

const WOOD = '#E8CCB0';
const CREAM = '#FFF9F2';

/**
 * Generates an authentic checkerboard-dithered pixel glow halo texture (like retro pixel RPG lamps).
 */
function useDitherGlowTexture(tint: string) {
  return useMemo(() => {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const cx = size / 2;
    const cy = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - cx + 0.5, y - cy + 0.5) / (size / 2);
        if (d > 1) continue;
        // Ordered 2x2 Bayer checkerboard dither falloff
        const bayer = ((x & 1) * 2 + (y & 1)) / 4;
        const alpha = Math.max(0, 1 - d);
        if (alpha > bayer * 0.85) {
          ctx.fillStyle = tint;
          ctx.globalAlpha = Math.min(0.85, alpha * 0.9);
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [tint]);
}

function PixelDitherGlow({
  position,
  scale = 1.6,
  tint = '#FFCE96',
}: {
  position: [number, number, number];
  scale?: number;
  tint?: string;
}) {
  const tex = useDitherGlowTexture(tint);
  if (!tex) return null;
  return (
    <sprite position={position} scale={[scale, scale, 1]}>
      <spriteMaterial
        map={tex}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </sprite>
  );
}

export function FurnitureModel({
  catalogKey,
  color,
  accentColor,
  isLit = true,
  isNight = false,
  artStyle = 'cozy_wood',
  customParts,
  mount,
  hasDesktopItems = false,
}: FurnitureMeshProps) {
  const isPixel = false;
  void artStyle;
  switch (catalogKey) {
    case 'bed':
      return (
        <group>
          {/* Wooden frame base */}
          <RoundedBox args={[1.7, 0.28, 2.0]} radius={0.07} position={[0, 0.18, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={WOOD} roughness={0.75} />
          </RoundedBox>
          {/* Stubby legs */}
          {[-0.7, 0.7].map((lx) =>
            [-0.85, 0.85].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.06, lz]} castShadow>
                <cylinderGeometry args={[0.06, 0.05, 0.12, 12]} />
                <meshStandardMaterial color="#D8B696" roughness={0.7} />
              </mesh>
            ))
          )}
          {/* Scalloped cute headboard */}
          <RoundedBox args={[1.72, 0.78, 0.14]} radius={0.07} position={[0, 0.56, -0.94]} castShadow>
            <meshStandardMaterial color={color} roughness={0.82} />
          </RoundedBox>
          <mesh position={[0, 0.94, -0.94]} castShadow>
            <sphereGeometry args={[0.24, 18, 14]} />
            <meshStandardMaterial color={color} roughness={0.82} />
          </mesh>
          {/* Soft mattress */}
          <RoundedBox args={[1.58, 0.22, 1.84]} radius={0.08} position={[0, 0.36, 0.03]} castShadow receiveShadow>
            <meshStandardMaterial color={CREAM} roughness={0.88} />
          </RoundedBox>
          {/* Puffy pastel duvet */}
          <RoundedBox args={[1.62, 0.22, 1.32]} radius={0.1} position={[0, 0.42, 0.3]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.88} />
          </RoundedBox>
          {/* Folded duvet top edge */}
          <RoundedBox args={[1.63, 0.14, 0.26]} radius={0.07} position={[0, 0.48, -0.25]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.88} />
          </RoundedBox>
          {/* Two puffy pillows */}
          <RoundedBox args={[0.56, 0.18, 0.34]} radius={0.08} position={[-0.36, 0.54, -0.64]} rotation={[0.14, 0, 0]} castShadow>
            <meshStandardMaterial color="#FFFFFF" roughness={0.9} />
          </RoundedBox>
          <RoundedBox args={[0.56, 0.18, 0.34]} radius={0.08} position={[0.36, 0.54, -0.64]} rotation={[0.14, 0, 0]} castShadow>
            <meshStandardMaterial color="#FDE7F1" roughness={0.9} />
          </RoundedBox>
          {/* Little bunny cushion */}
          <mesh position={[0, 0.56, -0.42]} castShadow>
            <sphereGeometry args={[0.14, 16, 14]} />
            <meshStandardMaterial color="#CBB7E6" roughness={0.88} />
          </mesh>
        </group>
      );

    case 'sofa':
      return (
        <group>
          {/* Legs */}
          {[-0.76, 0.76].map((lx) =>
            [-0.32, 0.32].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.08, lz]} castShadow>
                <cylinderGeometry args={[0.045, 0.035, 0.16, 10]} />
                <meshStandardMaterial color={WOOD} roughness={0.7} />
              </mesh>
            ))
          )}
          {/* Seat base */}
          <RoundedBox args={[1.76, 0.3, 0.84]} radius={0.11} position={[0, 0.28, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          {/* Plump backrest */}
          <RoundedBox args={[1.72, 0.54, 0.26]} radius={0.12} position={[0, 0.58, -0.3]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          {/* Armrests */}
          <RoundedBox args={[0.24, 0.4, 0.8]} radius={0.1} position={[-0.79, 0.44, 0.02]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.24, 0.4, 0.8]} radius={0.1} position={[0.79, 0.44, 0.02]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          {/* Decorative cushions */}
          <RoundedBox args={[0.34, 0.3, 0.14]} radius={0.06} position={[-0.48, 0.54, -0.1]} rotation={[-0.2, 0.25, 0.1]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.9} />
          </RoundedBox>
          <RoundedBox args={[0.34, 0.3, 0.14]} radius={0.06} position={[0.48, 0.54, -0.1]} rotation={[-0.2, -0.25, -0.1]} castShadow>
            <meshStandardMaterial color="#FFF3D6" roughness={0.9} />
          </RoundedBox>
        </group>
      );

    case 'armchair':
      return (
        <group>
          {[-0.3, 0.3].map((lx) =>
            [-0.28, 0.28].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.08, lz]} castShadow>
                <cylinderGeometry args={[0.04, 0.032, 0.16, 10]} />
                <meshStandardMaterial color={WOOD} roughness={0.7} />
              </mesh>
            ))
          )}
          <RoundedBox args={[0.82, 0.32, 0.78]} radius={0.12} position={[0, 0.28, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.78, 0.5, 0.24]} radius={0.11} position={[0, 0.56, -0.28]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.18, 0.34, 0.72]} radius={0.08} position={[-0.35, 0.42, 0.02]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.18, 0.34, 0.72]} radius={0.08} position={[0.35, 0.42, 0.02]} castShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.3, 0.26, 0.12]} radius={0.06} position={[0, 0.52, -0.1]} rotation={[-0.2, 0, 0.08]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.9} />
          </RoundedBox>
        </group>
      );

    case 'coffee_table':
      return (
        <group>
          {[-0.38, 0.38].map((lx) =>
            [-0.2, 0.2].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.16, lz]} castShadow>
                <cylinderGeometry args={[0.04, 0.032, 0.32, 10]} />
                <meshStandardMaterial color={WOOD} roughness={0.7} />
              </mesh>
            ))
          )}
          <RoundedBox args={[1.06, 0.1, 0.62]} radius={0.05} position={[0, 0.35, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.72} />
          </RoundedBox>
          {/* Cute pastel tea plate + cup */}
          <mesh position={[-0.18, 0.415, 0.04]} castShadow>
            <cylinderGeometry args={[0.14, 0.12, 0.025, 18]} />
            <meshStandardMaterial color={CREAM} roughness={0.5} />
          </mesh>
          <mesh position={[-0.18, 0.45, 0.04]} castShadow>
            <cylinderGeometry args={[0.06, 0.05, 0.05, 16]} />
            <meshStandardMaterial color="#F7C9DC" roughness={0.6} />
          </mesh>
          <mesh position={[0.2, 0.44, -0.05]} castShadow>
            <cylinderGeometry args={[0.055, 0.045, 0.08, 14]} />
            <meshStandardMaterial color="#D8C4F2" roughness={0.55} />
          </mesh>
        </group>
      );

    case 'desk':
      return (
        <group>
          {/* Clean wide tabletop (top surface at y = 0.78) */}
          <RoundedBox args={[1.54, 0.08, 0.74]} radius={0.03} position={[0, 0.74, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.72} />
          </RoundedBox>
          {/* Left drawer unit */}
          <RoundedBox args={[0.38, 0.68, 0.62]} radius={0.04} position={[-0.52, 0.35, 0]} castShadow>
            <meshStandardMaterial color={CREAM} roughness={0.78} />
          </RoundedBox>
          {/* Drawer knobs */}
          <mesh position={[-0.52, 0.48, 0.32]}>
            <sphereGeometry args={[0.032, 12, 12]} />
            <meshStandardMaterial color={accentColor} roughness={0.5} />
          </mesh>
          <mesh position={[-0.52, 0.25, 0.32]}>
            <sphereGeometry args={[0.032, 12, 12]} />
            <meshStandardMaterial color={accentColor} roughness={0.5} />
          </mesh>
          {/* Right legs */}
          {[-0.26, 0.26].map((lz) => (
            <mesh key={lz} position={[0.64, 0.35, lz]} castShadow>
              <cylinderGeometry args={[0.036, 0.032, 0.7, 10]} />
              <meshStandardMaterial color={WOOD} roughness={0.72} />
            </mesh>
          ))}
          {/* Default decorative laptop/pen cup ONLY when user has no explicit desktop items */}
          {!hasDesktopItems && (
            <>
              <RoundedBox args={[0.38, 0.03, 0.26]} radius={0.01} position={[0.12, 0.795, 0.02]} castShadow>
                <meshStandardMaterial color={accentColor} roughness={0.6} />
              </RoundedBox>
              <RoundedBox args={[0.36, 0.24, 0.025]} radius={0.01} position={[0.12, 0.91, -0.1]} rotation={[-0.18, 0, 0]} castShadow>
                <meshStandardMaterial color={accentColor} roughness={0.6} />
              </RoundedBox>
              <mesh position={[-0.44, 0.85, -0.14]} castShadow>
                <cylinderGeometry args={[0.055, 0.05, 0.14, 12]} />
                <meshStandardMaterial color="#F9D5E5" roughness={0.65} />
              </mesh>
            </>
          )}
        </group>
      );

    case 'computer_desk':
      return (
        <group>
          {/* Wide clean workstation tabletop (top surface at y = 0.78) */}
          <RoundedBox args={[1.64, 0.08, 0.78]} radius={0.025} position={[0, 0.74, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.68} />
          </RoundedBox>
          {/* 4 slim modern legs */}
          {[-0.72, 0.72].map((lx) =>
            [-0.3, 0.3].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.35, lz]} castShadow>
                <cylinderGeometry args={[0.032, 0.028, 0.7, 10]} />
                <meshStandardMaterial color={color} roughness={0.65} />
              </mesh>
            ))
          )}
          {/* Subtle under-frame crossbar */}
          <mesh position={[0, 0.67, -0.28]} castShadow>
            <boxGeometry args={[1.44, 0.04, 0.04]} />
            <meshStandardMaterial color={color} roughness={0.72} />
          </mesh>
          {/* Built-in default monitor/keyboard ONLY when no explicit desktop items are placed on top */}
          {!hasDesktopItems && (
            <>
              <mesh position={[0, 0.786, 0.06]} receiveShadow>
                <boxGeometry args={[0.92, 0.012, 0.4]} />
                <meshStandardMaterial color="#303444" roughness={0.9} />
              </mesh>
              <mesh position={[0, 0.86, -0.18]} castShadow>
                <boxGeometry args={[0.08, 0.16, 0.06]} />
                <meshStandardMaterial color="#2C2F3C" roughness={0.5} />
              </mesh>
              <mesh position={[0, 0.795, -0.18]} castShadow>
                <boxGeometry args={[0.26, 0.02, 0.16]} />
                <meshStandardMaterial color="#2C2F3C" roughness={0.5} />
              </mesh>
              <RoundedBox args={[0.74, 0.44, 0.05]} radius={0.02} position={[0, 1.09, -0.16]} castShadow>
                <meshStandardMaterial color="#232631" roughness={0.45} />
              </RoundedBox>
              <mesh position={[0, 1.09, -0.132]}>
                <planeGeometry args={[0.68, 0.38]} />
                <meshStandardMaterial
                  color={isNight ? '#4A7BFF' : '#85B2FF'}
                  emissive={isNight ? '#4A7BFF' : '#7CA8F5'}
                  emissiveIntensity={isNight ? 0.8 : 0.3}
                  roughness={0.25}
                />
              </mesh>
              <RoundedBox args={[0.36, 0.025, 0.13]} radius={0.01} position={[-0.06, 0.805, 0.08]} castShadow>
                <meshStandardMaterial color="#E9D8F5" roughness={0.7} />
              </RoundedBox>
              <RoundedBox args={[0.07, 0.025, 0.11]} radius={0.015} position={[0.26, 0.805, 0.08]} castShadow>
                <meshStandardMaterial color="#2C2F3C" roughness={0.5} />
              </RoundedBox>
            </>
          )}
        </group>
      );

    case 'cat':
      return (
        <group>
          {/* Curled cozy cat body */}
          <RoundedBox args={[0.32, 0.17, 0.24]} radius={0.06} position={[0, 0.09, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.9} />
          </RoundedBox>
          {/* Cute white belly/paw patch (for cow/tuxedo/orange-white cats!) */}
          <mesh position={[0.02, 0.08, 0.11]} castShadow>
            <boxGeometry args={[0.16, 0.09, 0.04]} />
            <meshStandardMaterial color={accentColor} roughness={0.92} />
          </mesh>
          {/* Cat head */}
          <RoundedBox args={[0.19, 0.17, 0.18]} radius={0.05} position={[0.14, 0.17, 0.03]} castShadow>
            <meshStandardMaterial color={color} roughness={0.9} />
          </RoundedBox>
          {/* Pointy cat ears */}
          <mesh position={[0.1, 0.28, -0.02]} castShadow>
            <coneGeometry args={[0.04, 0.08, 4]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          <mesh position={[0.19, 0.28, 0.06]} castShadow>
            <coneGeometry args={[0.04, 0.08, 4]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          {/* Curled tail */}
          <RoundedBox args={[0.2, 0.055, 0.055]} radius={0.02} position={[-0.16, 0.06, 0.08]} rotation={[0, 0.5, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.9} />
          </RoundedBox>
          {/* Tiny eyes */}
          <mesh position={[0.23, 0.18, 0.0]}>
            <boxGeometry args={[0.02, 0.022, 0.02]} />
            <meshBasicMaterial color="#1E1828" />
          </mesh>
          <mesh position={[0.23, 0.18, 0.07]}>
            <boxGeometry args={[0.02, 0.022, 0.02]} />
            <meshBasicMaterial color="#1E1828" />
          </mesh>
        </group>
      );

    case 'clothes_rack':
      return (
        <group>
          {/* Bottom shelf */}
          <RoundedBox args={[0.92, 0.06, 0.4]} radius={0.02} position={[0, 0.1, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.75} />
          </RoundedBox>
          {/* Side poles + top rod */}
          <mesh position={[-0.42, 0.85, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 1.56, 10]} />
            <meshStandardMaterial color={color} roughness={0.65} />
          </mesh>
          <mesh position={[0.42, 0.85, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 1.56, 10]} />
            <meshStandardMaterial color={color} roughness={0.65} />
          </mesh>
          <mesh position={[0, 1.62, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 0.92, 10]} />
            <meshStandardMaterial color={color} roughness={0.65} />
          </mesh>
          {/* Hanging pastel clothes */}
          {[-0.24, -0.06, 0.12, 0.28].map((cx, idx) => (
            <RoundedBox
              key={cx}
              args={[0.14, 0.65 + (idx % 2) * 0.14, 0.28]}
              radius={0.03}
              position={[cx, 1.18, 0]}
              castShadow
            >
              <meshStandardMaterial
                color={['#F6D0DF', '#D6C4F0', '#FFF3D6', '#CFE4F7'][idx]}
                roughness={0.88}
              />
            </RoundedBox>
          ))}
        </group>
      );

    case 'ac_unit':
      return (
        <group>
          <RoundedBox args={[0.92, 0.3, 0.24]} radius={0.05} position={[0, 0, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.55} />
          </RoundedBox>
          {/* Air vent louver */}
          <mesh position={[0, -0.09, 0.115]}>
            <boxGeometry args={[0.78, 0.04, 0.03]} />
            <meshStandardMaterial color={accentColor} roughness={0.6} />
          </mesh>
          {/* Tiny green power LED */}
          <mesh position={[0.34, 0.04, 0.125]}>
            <boxGeometry args={[0.03, 0.018, 0.01]} />
            <meshBasicMaterial color="#7DF5B2" />
          </mesh>
        </group>
      );

    case 'chair':
      return (
        <group>
          {[-0.18, 0.18].map((lx) =>
            [-0.18, 0.18].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.21, lz]} castShadow>
                <cylinderGeometry args={[0.032, 0.025, 0.42, 10]} />
                <meshStandardMaterial color={WOOD} roughness={0.7} />
              </mesh>
            ))
          )}
          <RoundedBox args={[0.48, 0.11, 0.48]} radius={0.05} position={[0, 0.45, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.85} />
          </RoundedBox>
          {/* Adorable bunny-ear backrest */}
          <RoundedBox args={[0.42, 0.34, 0.09]} radius={0.045} position={[0, 0.66, -0.2]} castShadow>
            <meshStandardMaterial color={color} roughness={0.85} />
          </RoundedBox>
          <mesh position={[-0.11, 0.94, -0.2]} rotation={[0, 0, 0.12]} castShadow>
            <capsuleGeometry args={[0.055, 0.18, 8, 12]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
          <mesh position={[0.11, 0.94, -0.2]} rotation={[0, 0, -0.12]} castShadow>
            <capsuleGeometry args={[0.055, 0.18, 8, 12]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
        </group>
      );

    case 'wardrobe':
      return (
        <group>
          {/* Main tall cabinet body (faithful to real wardrobe color, no purple lid) */}
          <RoundedBox args={[1.34, 2.26, 0.58]} radius={0.03} position={[0, 1.15, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.78} />
          </RoundedBox>
          {/* Bottom recessed plinth / kickboard */}
          <mesh position={[0, 0.05, 0.01]} castShadow>
            <boxGeometry args={[1.3, 0.1, 0.54]} />
            <meshStandardMaterial color="#DCD7CE" roughness={0.85} />
          </mesh>
          {/* Left & right tall hinged doors with subtle center gap */}
          <RoundedBox args={[0.62, 2.1, 0.035]} radius={0.015} position={[-0.33, 1.18, 0.295]} castShadow>
            <meshStandardMaterial color={color} roughness={0.74} />
          </RoundedBox>
          <RoundedBox args={[0.62, 2.1, 0.035]} radius={0.015} position={[0.33, 1.18, 0.295]} castShadow>
            <meshStandardMaterial color={color} roughness={0.74} />
          </RoundedBox>
          {/* Center vertical door seam */}
          <mesh position={[0, 1.18, 0.314]}>
            <boxGeometry args={[0.016, 2.08, 0.01]} />
            <meshStandardMaterial color="#B8B2A8" roughness={0.9} />
          </mesh>
          {/* Classic 3-tier horizontal recessed panel lines on each door */}
          {[-0.33, 0.33].map((dx) =>
            [0.52, 1.18, 1.82].map((py) => (
              <mesh key={`${dx}-${py}`} position={[dx, py, 0.314]}>
                <boxGeometry args={[0.46, 0.46, 0.008]} />
                <meshStandardMaterial color="#E6E2DA" roughness={0.84} />
              </mesh>
            ))
          )}
          {/* Sleek vertical matte-metal bar handles */}
          <mesh position={[-0.065, 1.06, 0.33]} castShadow>
            <boxGeometry args={[0.024, 0.24, 0.03]} />
            <meshStandardMaterial color="#4A4A52" roughness={0.4} metalness={0.35} />
          </mesh>
          <mesh position={[0.065, 1.06, 0.33]} castShadow>
            <boxGeometry args={[0.024, 0.24, 0.03]} />
            <meshStandardMaterial color="#4A4A52" roughness={0.4} metalness={0.35} />
          </mesh>
        </group>
      );

    case 'nightstand':
      return (
        <group>
          <RoundedBox args={[0.52, 0.52, 0.46]} radius={0.06} position={[0, 0.28, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.8} />
          </RoundedBox>
          <mesh position={[0, 0.38, 0.25]}>
            <sphereGeometry args={[0.035, 12, 12]} />
            <meshStandardMaterial color={accentColor} roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.18, 0.25]}>
            <sphereGeometry args={[0.035, 12, 12]} />
            <meshStandardMaterial color={accentColor} roughness={0.5} />
          </mesh>
          {/* Cute tiny pastel alarm clock */}
          <mesh position={[0.08, 0.62, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.08, 0.05, 16]} />
            <meshStandardMaterial color="#D8C4F2" roughness={0.6} />
          </mesh>
        </group>
      );

    case 'bookshelf':
      return (
        <group>
          <RoundedBox args={[1.0, 1.5, 0.38]} radius={0.06} position={[0, 0.76, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.8} />
          </RoundedBox>
          {[0.36, 0.76, 1.16].map((sy, rowIdx) => (
            <group key={sy} position={[0, sy, 0.08]}>
              <mesh position={[0, 0, -0.02]}>
                <boxGeometry args={[0.88, 0.28, 0.26]} />
                <meshStandardMaterial color="#FFF9F3" roughness={0.9} />
              </mesh>
              {/* Colorful pastel books */}
              {[-0.3, -0.18, -0.06, 0.12, 0.26].map((bx, i) => (
                <RoundedBox
                  key={bx}
                  args={[0.085, 0.21 + ((i + rowIdx) % 2) * 0.03, 0.2]}
                  radius={0.015}
                  position={[bx, -0.01, 0.04]}
                  castShadow
                >
                  <meshStandardMaterial
                    color={
                      ['#C9B6E4', '#F9D5E5', '#CBEAD9', '#FFF0C2', '#CFE4F7'][
                        (i + rowIdx) % 5
                      ]
                    }
                    roughness={0.75}
                  />
                </RoundedBox>
              ))}
            </group>
          ))}
        </group>
      );

    case 'tv_stand':
      return (
        <group>
          {/* Console */}
          <RoundedBox args={[1.48, 0.44, 0.46]} radius={0.06} position={[0, 0.26, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={isPixel ? '#645A8E' : color} roughness={0.78} />
          </RoundedBox>
          {/* Retro cute rounded TV */}
          <RoundedBox args={[0.88, 0.56, 0.26]} radius={0.06} position={[0, 0.76, -0.02]} castShadow>
            <meshStandardMaterial color={isPixel ? '#4B4474' : CREAM} roughness={0.72} />
          </RoundedBox>
          {/* Retro Rabbit-Ear Antennas */}
          <mesh position={[-0.14, 1.15, -0.02]} rotation={[0, 0, 0.42]}>
            <boxGeometry args={[0.025, 0.26, 0.025]} />
            <meshStandardMaterial color="#342C54" roughness={0.6} />
          </mesh>
          <mesh position={[0.14, 1.15, -0.02]} rotation={[0, 0, -0.42]}>
            <boxGeometry args={[0.025, 0.26, 0.025]} />
            <meshStandardMaterial color="#342C54" roughness={0.6} />
          </mesh>
          {/* Glowing pastel / retro CRT blue screen */}
          <RoundedBox args={[0.74, 0.42, 0.04]} radius={0.03} position={[0, 0.76, 0.11]}>
            <meshStandardMaterial
              color={isPixel ? '#4974E0' : accentColor}
              emissive={isPixel ? '#4A7BFF' : accentColor}
              emissiveIntensity={isNight ? 0.95 : 0.35}
              roughness={0.3}
            />
          </RoundedBox>
          {isPixel && isNight && (
            <PixelDitherGlow position={[0, 0.76, 0.3]} scale={1.55} tint="#7CA6FF" />
          )}
        </group>
      );

    case 'floor_lamp':
      return (
        <group>
          <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.22, 0.08, 18]} />
            <meshStandardMaterial color={accentColor} roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.68, 0]} castShadow>
            <cylinderGeometry args={[0.035, 0.04, 1.24, 12]} />
            <meshStandardMaterial color={CREAM} roughness={0.65} />
          </mesh>
          <mesh position={[0, 1.32, 0]} castShadow>
            <sphereGeometry args={[0.26, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
            <meshStandardMaterial
              color={color}
              emissive={isLit ? '#FFE29A' : '#000000'}
              emissiveIntensity={isLit ? (isNight ? 1.3 : 0.5) : 0}
              roughness={0.55}
            />
          </mesh>
          {isLit && (
            <>
              <pointLight
                position={[0, 1.15, 0]}
                color="#FFD9A0"
                intensity={isNight ? 3.2 : 0.8}
                distance={5.2}
                decay={2}
              />
              {isPixel && (
                <PixelDitherGlow position={[0, 1.22, 0.18]} scale={2.1} tint="#FFD09B" />
              )}
            </>
          )}
        </group>
      );

    case 'table_lamp':
      return (
        <group scale={0.58}>
          <mesh position={[0, 0.16, 0]} castShadow>
            <cylinderGeometry args={[0.14, 0.17, 0.32, 16]} />
            <meshStandardMaterial color={accentColor} roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.48, 0]} castShadow>
            <sphereGeometry args={[0.2, 18, 16]} />
            <meshStandardMaterial
              color={color}
              emissive={isLit ? '#FFDDA6' : '#000000'}
              emissiveIntensity={isLit ? (isNight ? 1.25 : 0.45) : 0}
              roughness={0.55}
            />
          </mesh>
          {isLit && (
            <>
              <pointLight
                position={[0, 0.48, 0]}
                color="#FFD8A6"
                intensity={isNight ? 2.4 : 0.6}
                distance={4.2}
                decay={2}
              />
              {isPixel && (
                <PixelDitherGlow position={[0, 0.48, 0.16]} scale={2.4} tint="#FFC999" />
              )}
            </>
          )}
        </group>
      );

    case 'rug':
      return (
        <group position={[0, 0.02, 0]}>
          <RoundedBox args={[2.05, 0.035, 1.5]} radius={0.015} receiveShadow>
            <meshStandardMaterial color={color} roughness={0.95} />
          </RoundedBox>
          <RoundedBox args={[1.75, 0.04, 1.2]} radius={0.015} receiveShadow>
            <meshStandardMaterial color={accentColor} roughness={0.95} />
          </RoundedBox>
          <mesh position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.24, 5]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
        </group>
      );

    case 'plant':
      return (
        <group scale={0.68}>
          {/* Chubby pastel pot */}
          <mesh position={[0, 0.18, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.16, 0.34, 18]} />
            <meshStandardMaterial color={accentColor} roughness={0.72} />
          </mesh>
          <mesh position={[0, 0.34, 0]}>
            <cylinderGeometry args={[0.17, 0.17, 0.04, 16]} />
            <meshStandardMaterial color="#B99C85" roughness={0.9} />
          </mesh>
          {/* Plump stylized leaves */}
          {[
            [0, 0.62, 0, 0.22],
            [-0.14, 0.52, 0.1, 0.16],
            [0.15, 0.54, -0.08, 0.17],
            [0.06, 0.72, 0.09, 0.14],
            [-0.1, 0.66, -0.1, 0.15],
          ].map(([x, y, z, r], i) => (
            <mesh key={i} position={[x, y, z]} castShadow>
              <sphereGeometry args={[r, 14, 12]} />
              <meshStandardMaterial color={color} roughness={0.8} />
            </mesh>
          ))}
          {/* Tiny blossom */}
          <mesh position={[0.08, 0.84, 0.1]}>
            <sphereGeometry args={[0.055, 12, 12]} />
            <meshStandardMaterial color="#FFF0B8" roughness={0.6} />
          </mesh>
        </group>
      );

    case 'vanity':
      return (
        <group>
          <RoundedBox args={[1.0, 0.18, 0.52]} radius={0.05} position={[0, 0.66, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.78} />
          </RoundedBox>
          {[-0.42, 0.42].map((lx) =>
            [-0.2, 0.2].map((lz) => (
              <mesh key={`${lx}-${lz}`} position={[lx, 0.3, lz]} castShadow>
                <cylinderGeometry args={[0.035, 0.028, 0.6, 10]} />
                <meshStandardMaterial color={CREAM} roughness={0.7} />
              </mesh>
            ))
          )}
          {/* Round pearl mirror */}
          <mesh position={[0, 1.06, -0.2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.28, 0.28, 0.05, 24]} />
            <meshStandardMaterial color={accentColor} roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.06, -0.17]}>
            <circleGeometry args={[0.23, 24]} />
            <meshStandardMaterial color="#E6F3FF" roughness={0.12} metalness={0.55} />
          </mesh>
        </group>
      );

    case 'mirror':
      return (
        <group>
          <RoundedBox args={[0.58, 1.48, 0.09]} radius={0.06} position={[0, 0.78, 0]} rotation={[-0.08, 0, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.75} />
          </RoundedBox>
          <mesh position={[0, 0.78, 0.05]} rotation={[-0.08, 0, 0]}>
            <planeGeometry args={[0.44, 1.32]} />
            <meshStandardMaterial color="#EBF6FF" roughness={0.1} metalness={0.6} />
          </mesh>
        </group>
      );

    case 'plushie':
      return (
        <group scale={0.62}>
          {/* Sitting StellaLou plush body */}
          <mesh position={[0, 0.16, 0]} castShadow>
            <sphereGeometry args={[0.16, 16, 14]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
          {/* Head */}
          <mesh position={[0, 0.37, 0.02]} castShadow>
            <sphereGeometry args={[0.145, 16, 14]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
          {/* Long iconic bunny ears */}
          <mesh position={[-0.06, 0.6, -0.01]} rotation={[0.08, 0, 0.16]} castShadow>
            <capsuleGeometry args={[0.04, 0.22, 8, 12]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
          <mesh position={[0.06, 0.6, -0.01]} rotation={[0.08, 0, -0.16]} castShadow>
            <capsuleGeometry args={[0.04, 0.22, 8, 12]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
          {/* Pink ballet ribbon */}
          <mesh position={[0, 0.26, 0.13]} castShadow>
            <sphereGeometry args={[0.045, 10, 10]} />
            <meshStandardMaterial color={accentColor} roughness={0.75} />
          </mesh>
          {/* Eyes */}
          <mesh position={[-0.05, 0.39, 0.15]}>
            <sphereGeometry args={[0.018, 10, 10]} />
            <meshStandardMaterial color="#3A2848" roughness={0.2} />
          </mesh>
          <mesh position={[0.05, 0.39, 0.15]}>
            <sphereGeometry args={[0.018, 10, 10]} />
            <meshStandardMaterial color="#3A2848" roughness={0.2} />
          </mesh>
        </group>
      );

    case 'pet_bed':
      return (
        <group position={[0, 0.12, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <torusGeometry args={[0.26, 0.11, 14, 24]} />
            <meshStandardMaterial color={color} roughness={0.92} />
          </mesh>
          <mesh position={[0, -0.04, 0]} receiveShadow>
            <cylinderGeometry args={[0.26, 0.26, 0.08, 20]} />
            <meshStandardMaterial color={accentColor} roughness={0.95} />
          </mesh>
        </group>
      );

    case 'wall_art':
      return (
        <group>
          {/* Cute wooden easel legs */}
          <mesh position={[-0.18, 0.5, 0]} rotation={[0, 0, -0.14]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 1.05, 8]} />
            <meshStandardMaterial color={WOOD} roughness={0.75} />
          </mesh>
          <mesh position={[0.18, 0.5, 0]} rotation={[0, 0, 0.14]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 1.05, 8]} />
            <meshStandardMaterial color={WOOD} roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.48, -0.18]} rotation={[0.32, 0, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.025, 1.0, 8]} />
            <meshStandardMaterial color={WOOD} roughness={0.75} />
          </mesh>
          {/* Canvas frame */}
          <RoundedBox args={[0.56, 0.64, 0.06]} radius={0.03} position={[0, 0.72, 0.05]} rotation={[-0.12, 0, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.78} />
          </RoundedBox>
          <mesh position={[0, 0.72, 0.085]} rotation={[-0.12, 0, 0]}>
            <planeGeometry args={[0.44, 0.52]} />
            <meshStandardMaterial color={accentColor} roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.78, 0.095]} rotation={[-0.12, 0, 0]}>
            <circleGeometry args={[0.1, 16]} />
            <meshBasicMaterial color="#FFF3C4" />
          </mesh>
        </group>
      );

    case 'plant_stand':
      return (
        <group>
          {/* 4 slim vertical frame poles */}
          {[-0.32, 0.32].map((px) =>
            [-0.16, 0.16].map((pz) => (
              <mesh key={`${px}-${pz}`} position={[px, 0.66, pz]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 1.32, 8]} />
                <meshStandardMaterial color={color} roughness={0.65} />
              </mesh>
            ))
          )}
          {/* 3 shelves with cute potted plants */}
          {[0.25, 0.72, 1.18].map((sy, idx) => (
            <group key={sy} position={[0, sy, 0]}>
              <RoundedBox args={[0.68, 0.04, 0.36]} radius={0.015} castShadow receiveShadow>
                <meshStandardMaterial color={color} roughness={0.75} />
              </RoundedBox>
              {/* Left & right mini potted plants on each tier */}
              {[-0.16, 0.16].map((ox, pIdx) => (
                <group key={ox} position={[ox, 0.02, 0]}>
                  <mesh position={[0, 0.06, 0]} castShadow>
                    <cylinderGeometry args={[0.065, 0.05, 0.12, 10]} />
                    <meshStandardMaterial
                      color={(idx + pIdx) % 2 === 0 ? '#E8C4A2' : '#F4ECE1'}
                      roughness={0.85}
                    />
                  </mesh>
                  <mesh position={[0, 0.18, 0]} castShadow>
                    <sphereGeometry args={[0.1, 10, 8]} />
                    <meshStandardMaterial
                      color={(idx + pIdx) % 2 === 0 ? accentColor : '#7BC47F'}
                      roughness={0.88}
                    />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
        </group>
      );

    case 'wall_cabinet':
      return (
        <group position={[0, 1.48, -0.04]}>
          {/* Hanging cabinet main body */}
          <RoundedBox args={[1.12, 0.48, 0.32]} radius={0.03} position={[0, 0.24, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.78} />
          </RoundedBox>
          {/* Left & right cabinet doors */}
          <RoundedBox args={[0.51, 0.42, 0.03]} radius={0.015} position={[-0.27, 0.24, 0.165]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.74} />
          </RoundedBox>
          <RoundedBox args={[0.51, 0.42, 0.03]} radius={0.015} position={[0.27, 0.24, 0.165]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.74} />
          </RoundedBox>
          {/* Cabinet door handles */}
          <mesh position={[-0.06, 0.24, 0.19]}>
            <boxGeometry args={[0.025, 0.1, 0.025]} />
            <meshStandardMaterial color="#8A7E72" roughness={0.5} />
          </mesh>
          <mesh position={[0.06, 0.24, 0.19]}>
            <boxGeometry args={[0.025, 0.1, 0.025]} />
            <meshStandardMaterial color="#8A7E72" roughness={0.5} />
          </mesh>
          {/* Open lower shelf with mini books */}
          <RoundedBox args={[1.1, 0.04, 0.26]} radius={0.01} position={[0, -0.1, -0.02]} castShadow>
            <meshStandardMaterial color={color} roughness={0.78} />
          </RoundedBox>
          <mesh position={[-0.32, -0.01, 0.02]} castShadow>
            <boxGeometry args={[0.08, 0.14, 0.16]} />
            <meshStandardMaterial color="#E69A8D" roughness={0.85} />
          </mesh>
          <mesh position={[-0.22, -0.02, 0.02]} castShadow>
            <boxGeometry args={[0.07, 0.12, 0.16]} />
            <meshStandardMaterial color="#8FB8DE" roughness={0.85} />
          </mesh>
          <mesh position={[0.26, -0.02, 0.02]} castShadow>
            <boxGeometry args={[0.16, 0.12, 0.16]} />
            <meshStandardMaterial color="#F2D388" roughness={0.85} />
          </mesh>
        </group>
      );

    case 'guitar':
      return (
        <group rotation={[-0.14, 0, 0]}>
          {/* Floor stand */}
          <mesh position={[0, 0.04, 0]} castShadow>
            <boxGeometry args={[0.32, 0.04, 0.28]} />
            <meshStandardMaterial color="#3A3446" roughness={0.7} />
          </mesh>
          {/* Lower & upper guitar body */}
          <RoundedBox args={[0.38, 0.26, 0.11]} radius={0.05} position={[0, 0.24, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.68} />
          </RoundedBox>
          <RoundedBox args={[0.3, 0.22, 0.11]} radius={0.045} position={[0, 0.44, 0]} castShadow>
            <meshStandardMaterial color={color} roughness={0.68} />
          </RoundedBox>
          {/* Sound hole & bridge */}
          <mesh position={[0, 0.36, 0.06]}>
            <cylinderGeometry args={[0.06, 0.06, 0.01, 14]} />
            <meshStandardMaterial color="#2A1D16" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.21, 0.062]}>
            <boxGeometry args={[0.14, 0.035, 0.02]} />
            <meshStandardMaterial color={accentColor} roughness={0.7} />
          </mesh>
          {/* Guitar neck & fretboard */}
          <mesh position={[0, 0.78, 0.015]} castShadow>
            <boxGeometry args={[0.075, 0.5, 0.045]} />
            <meshStandardMaterial color={accentColor} roughness={0.72} />
          </mesh>
          {/* Headstock */}
          <RoundedBox args={[0.11, 0.14, 0.04]} radius={0.015} position={[0, 1.07, 0.015]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.7} />
          </RoundedBox>
        </group>
      );

    case 'custom_prop': {
      const parts: ProceduralPart[] =
        customParts && customParts.length > 0
          ? customParts
          : [
              { shape: 'box', pos: [0, 0.32, 0], size: [0.56, 0.64, 0.44], color },
              { shape: 'box', pos: [0, 0.66, 0], size: [0.58, 0.06, 0.46], color: accentColor },
            ];
      const yOffset = mount === 'wall' ? 1.38 : 0;
      return (
        <group position={[0, yOffset, 0]}>
          {parts.map((p, idx) => {
            const rot = p.rot || [0, 0, 0];
            if (p.shape === 'cylinder') {
              const rTop = Math.max(0.02, p.size[0] / 2);
              const rBot = Math.max(0.02, (p.size[2] || p.size[0]) / 2);
              return (
                <mesh key={idx} position={p.pos} rotation={rot} castShadow receiveShadow>
                  <cylinderGeometry args={[rTop, rBot, p.size[1], 14]} />
                  <meshStandardMaterial color={p.color || color} roughness={0.78} />
                </mesh>
              );
            }
            if (p.shape === 'sphere') {
              const r = Math.max(0.03, p.size[0] / 2);
              return (
                <mesh key={idx} position={p.pos} rotation={rot} castShadow receiveShadow>
                  <sphereGeometry args={[r, 14, 12]} />
                  <meshStandardMaterial color={p.color || color} roughness={0.8} />
                </mesh>
              );
            }
            const minDim = Math.min(p.size[0], p.size[1], p.size[2]);
            if (minDim < 0.025) {
              return (
                <mesh key={idx} position={p.pos} rotation={rot} castShadow receiveShadow>
                  <boxGeometry args={[p.size[0], p.size[1], p.size[2]]} />
                  <meshStandardMaterial color={p.color || color} roughness={0.74} />
                </mesh>
              );
            }
            return (
              <RoundedBox
                key={idx}
                args={[p.size[0], p.size[1], p.size[2]]}
                radius={Math.min(0.02, minDim * 0.18)}
                position={p.pos}
                rotation={rot}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial color={p.color || color} roughness={0.76} />
              </RoundedBox>
            );
          })}
        </group>
      );
    }

    case 'monitor':
      return (
        <group>
          <mesh position={[0, 0.02, 0]} castShadow>
            <boxGeometry args={[0.22, 0.03, 0.16]} />
            <meshStandardMaterial color="#3A3548" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.12, -0.02]} castShadow>
            <boxGeometry args={[0.06, 0.18, 0.04]} />
            <meshStandardMaterial color="#3A3548" roughness={0.6} />
          </mesh>
          <RoundedBox args={[0.56, 0.34, 0.04]} radius={0.015} position={[0, 0.27, 0]} castShadow>
            <meshStandardMaterial color={color || '#2E2A3B'} roughness={0.5} />
          </RoundedBox>
          <mesh position={[0, 0.27, 0.024]}>
            <planeGeometry args={[0.5, 0.28]} />
            <meshStandardMaterial
              color={isNight ? '#3B5C8A' : '#BFE4FF'}
              emissive={isNight ? '#4A78B8' : '#D4ECFF'}
              emissiveIntensity={isNight ? 0.85 : 0.45}
            />
          </mesh>
        </group>
      );

    case 'laptop':
      return (
        <group>
          {/* Sleek laptop base */}
          <RoundedBox args={[0.42, 0.018, 0.29]} radius={0.006} position={[0, 0.009, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color || '#2C2E36'} roughness={0.42} metalness={0.28} />
          </RoundedBox>
          {/* Recessed dark keyboard deck */}
          <mesh position={[0, 0.02, -0.025]}>
            <boxGeometry args={[0.35, 0.004, 0.14]} />
            <meshStandardMaterial color="#1A1C22" roughness={0.8} />
          </mesh>
          {/* Trackpad */}
          <mesh position={[0, 0.02, 0.085]}>
            <boxGeometry args={[0.13, 0.003, 0.075]} />
            <meshStandardMaterial color="#3A3D47" roughness={0.45} metalness={0.2} />
          </mesh>
          {/* Open lid & bezel */}
          <group position={[0, 0.018, -0.135]} rotation={[-0.22, 0, 0]}>
            <RoundedBox args={[0.42, 0.27, 0.014]} radius={0.006} position={[0, 0.135, 0]} castShadow>
              <meshStandardMaterial color={color || '#2C2E36'} roughness={0.4} metalness={0.28} />
            </RoundedBox>
            {/* Dark editor pane (left) */}
            <mesh position={[-0.085, 0.138, 0.009]}>
              <planeGeometry args={[0.19, 0.22]} />
              <meshStandardMaterial
                color="#1E2436"
                emissive="#2E3B5E"
                emissiveIntensity={isNight ? 0.9 : 0.45}
              />
            </mesh>
            {/* Light browser/chat pane (right) */}
            <mesh position={[0.1, 0.138, 0.009]}>
              <planeGeometry args={[0.17, 0.22]} />
              <meshStandardMaterial
                color="#F9E8F2"
                emissive="#F4D8EA"
                emissiveIntensity={isNight ? 0.7 : 0.35}
              />
            </mesh>
          </group>
        </group>
      );

    case 'mug':
      return (
        <group>
          <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.062, 0.056, 0.155, 16]} />
            <meshStandardMaterial color={color || '#D7EAEF'} roughness={0.28} metalness={0.08} />
          </mesh>
          <mesh position={[0, 0.145, 0]}>
            <cylinderGeometry args={[0.052, 0.052, 0.014, 16]} />
            <meshStandardMaterial color={accentColor || '#BFE0EC'} roughness={0.2} />
          </mesh>
          {/* Decorative printed band on front */}
          <mesh position={[0, 0.095, 0.06]}>
            <boxGeometry args={[0.055, 0.032, 0.006]} />
            <meshStandardMaterial color="#4D78B8" roughness={0.5} />
          </mesh>
          <mesh position={[-0.068, 0.08, 0]} rotation={[0, 0, Math.PI / 2]}>
            <torusGeometry args={[0.036, 0.011, 8, 14]} />
            <meshStandardMaterial color={color || '#D7EAEF'} roughness={0.3} />
          </mesh>
        </group>
      );

    case 'speaker':
      return (
        <group>
          <RoundedBox args={[0.18, 0.26, 0.16]} radius={0.025} position={[0, 0.13, 0]} castShadow>
            <meshStandardMaterial color={color || '#3D3648'} roughness={0.7} />
          </RoundedBox>
          <mesh position={[0, 0.18, 0.082]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.042, 0.042, 0.01, 14]} />
            <meshStandardMaterial color={accentColor || '#D4B483'} roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.08, 0.082]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.052, 0.052, 0.01, 14]} />
            <meshStandardMaterial color="#251F30" roughness={0.6} />
          </mesh>
        </group>
      );

    case 'headphones':
      return (
        <group>
          <mesh position={[0, 0.015, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.065, 0.025, 14]} />
            <meshStandardMaterial color="#E6D5F5" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.12, 0]} castShadow>
            <cylinderGeometry args={[0.014, 0.014, 0.21, 10]} />
            <meshStandardMaterial color="#D4C2E8" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.19, 0]} castShadow>
            <torusGeometry args={[0.075, 0.016, 8, 18, Math.PI]} />
            <meshStandardMaterial color={color || '#F3E8F9'} roughness={0.6} />
          </mesh>
          <mesh position={[-0.075, 0.15, 0]} castShadow>
            <boxGeometry args={[0.036, 0.07, 0.055]} />
            <meshStandardMaterial color={accentColor || '#BFA4E8'} roughness={0.7} />
          </mesh>
          <mesh position={[0.075, 0.15, 0]} castShadow>
            <boxGeometry args={[0.036, 0.07, 0.055]} />
            <meshStandardMaterial color={accentColor || '#BFA4E8'} roughness={0.7} />
          </mesh>
        </group>
      );

    case 'storage_box':
    default:
      return (
        <group scale={0.78}>
          <RoundedBox args={[0.5, 0.4, 0.44]} radius={0.07} position={[0, 0.2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color={color} roughness={0.86} />
          </RoundedBox>
          <RoundedBox args={[0.54, 0.09, 0.48]} radius={0.04} position={[0, 0.42, 0]} castShadow>
            <meshStandardMaterial color={accentColor} roughness={0.82} />
          </RoundedBox>
          {/* Cute ribbon bow on front */}
          <mesh position={[0, 0.24, 0.23]} castShadow>
            <sphereGeometry args={[0.055, 12, 12]} />
            <meshStandardMaterial color="#F7C9DC" roughness={0.75} />
          </mesh>
        </group>
      );
  }
}
