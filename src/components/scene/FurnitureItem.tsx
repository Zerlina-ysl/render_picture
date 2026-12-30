import { useEffect, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ArtStyle, FurnitureInstance } from '../../../shared/types';
import { FurnitureModel } from './FurnitureModels';

interface FurnitureItemProps {
  item: FurnitureInstance;
  index: number;
  baseY?: number;
  hasDesktopItems?: boolean;
  isNight: boolean;
  artStyle: ArtStyle;
  onSelectOrInteract: (item: FurnitureInstance) => void;
}

export function FurnitureItem({
  item,
  index,
  baseY = 0,
  hasDesktopItems = false,
  isNight,
  artStyle,
  onSelectOrInteract,
}: FurnitureItemProps) {
  const groupRef = useRef<THREE.Group>(null);
  const spawnProgress = useRef(0);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, []);

  useFrame((_, rawDelta) => {
    if (!groupRef.current) return;
    const delta = Math.min(0.05, rawDelta);
    // Smooth bouncy pop-in staggered by index
    const delay = index * 0.05;
    spawnProgress.current = Math.min(1, spawnProgress.current + delta * 2.8);
    const t = Math.max(0, (spawnProgress.current - delay * 0.35) / Math.max(0.2, 1 - delay * 0.35));
    const clamped = Math.min(1, t);
    // Overshoot spring curve
    const spring = clamped < 1 ? 1 + Math.sin(clamped * Math.PI) * 0.12 * (1 - clamped) : 1;
    const hoverBoost = hovered ? 1.04 : 1;
    // Slight miniature dollhouse scale (0.82) so furniture feels delicate and room feels airy
    const s = clamped * spring * item.scale * 0.82 * hoverBoost;
    const smooth = 1 - Math.exp(-14 * delta);

    groupRef.current.scale.set(s, s, s);
    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, item.x, smooth);
    groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, baseY, smooth);
    groupRef.current.position.z = THREE.MathUtils.lerp(groupRef.current.position.z, item.z, smooth);
    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      item.rotation,
      smooth
    );
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelectOrInteract(item);
  };

  return (
    <group
      ref={groupRef}
      position={[item.x, baseY, item.z]}
      rotation={[0, item.rotation, 0]}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
    >
      <FurnitureModel
        catalogKey={item.catalogKey}
        color={item.color}
        accentColor={item.accentColor}
        isLit={item.isLit}
        isNight={isNight}
        artStyle={artStyle}
        customParts={item.customParts}
        mount={item.mount}
        hasDesktopItems={hasDesktopItems}
      />
    </group>
  );
}
