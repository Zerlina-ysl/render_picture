import crypto from 'node:crypto';
import {
  FURNITURE_CATALOG,
  harmonizeToPastelColor,
  type FurnitureCatalogKey,
  type FurnitureInstance,
  type ProceduralPart,
  type Rarity,
  type WallOpening,
  type WallSide,
} from '../shared/types.js';
import { getCustomAsset, saveCustomAsset } from './db.js';
import { solveRoomLayout } from './layoutSolver.js';

export function sanitizeProceduralParts(raw: unknown, fallbackColor: string): ProceduralPart[] {
  if (!Array.isArray(raw)) return [];
  const out: ProceduralPart[] = [];
  for (const p of raw.slice(0, 14)) {
    if (!p || typeof p !== 'object') continue;
    const obj = p as Record<string, unknown>;
    const shape =
      obj.shape === 'cylinder' || obj.shape === 'sphere' ? obj.shape : 'box';
    const posArr = Array.isArray(obj.pos) ? obj.pos : [0, 0.12, 0];
    const sizeArr = Array.isArray(obj.size) ? obj.size : [0.2, 0.15, 0.2];
    const clampNum = (v: unknown, min: number, max: number, fb: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
    };
    const pos: [number, number, number] = [
      clampNum(posArr[0], -1.0, 1.0, 0),
      clampNum(posArr[1], 0.004, 2.2, 0.12),
      clampNum(posArr[2], -1.0, 1.0, 0),
    ];
    const size: [number, number, number] = [
      clampNum(sizeArr[0], 0.008, 1.8, 0.2),
      clampNum(sizeArr[1], 0.008, 2.2, 0.15),
      clampNum(sizeArr[2], 0.008, 1.6, 0.2),
    ];
    const rotArr = Array.isArray(obj.rot) ? obj.rot : undefined;
    const rot: [number, number, number] | undefined = rotArr
      ? [
          clampNum(rotArr[0], -3.15, 3.15, 0),
          clampNum(rotArr[1], -3.15, 3.15, 0),
          clampNum(rotArr[2], -3.15, 3.15, 0),
        ]
      : undefined;
    const color = harmonizeToPastelColor(
      typeof obj.color === 'string' ? obj.color : fallbackColor,
      fallbackColor
    );
    out.push({ shape, pos, size, color, ...(rot ? { rot } : {}) });
  }
  return out;
}

export type CardinalWall = 'north' | 'south' | 'east' | 'west';

export interface SemanticOpening {
  wall?: string;
  position?: string | number; // 'left' | 'center-left' | 'center' | 'center-right' | 'right' or -0.7..0.7
  pos?: number;
  width?: number;
}

export interface SemanticFurnitureNode {
  id?: string;
  catalog_key?: string;
  name_zh?: string;
  placement?: 'wall' | 'center' | 'in_front_of' | 'beside' | 'on_top_of';
  wall?: string; // north | south | east | west
  wall_position?: string | number; // left | center-left | center | center-right | right | c0..c4 or -1..1
  /** For on_top_of desktop items: front-to-back zone on the tabletop */
  depth_zone?: 'back' | 'center' | 'front';
  /** Direction the front (or foot of bed) faces: north | south | east | west. Enables side-against-wall beds! */
  facing?: string;
  /** Optional view-centric fields (code performs 180-deg mirror math automatically) */
  photo?: 1 | 2;
  screen_side?: 'front' | 'left' | 'right';
  screen_pos?: 'left' | 'center-left' | 'center' | 'center-right' | 'right' | 'near' | 'mid' | 'far';
  target_id?: string; // references another item's id for in_front_of / beside / on_top_of
  side?: 'left' | 'right'; // for 'beside'
  /** Optional fallback numeric coordinates if model still outputs x/z */
  x?: number;
  z?: number;
  rotation_deg?: number;
  scale?: number;
  color?: string;
  story?: string;
  rarity?: Rarity;
  /** Optional 3D procedural geometry blueprint returned by VLM for custom_prop items */
  custom_parts?: ProceduralPart[];
  mount?: 'floor' | 'wall';
}

function facingToRotation(facing: CardinalWall): number {
  switch (facing) {
    case 'south':
      return 0; // +Z
    case 'north':
      return Math.PI; // -Z
    case 'east':
      return Math.PI / 2; // +X
    case 'west':
      return -Math.PI / 2; // -X
  }
}

function defaultWallFacing(wall: CardinalWall): CardinalWall {
  switch (wall) {
    case 'north':
      return 'south';
    case 'south':
      return 'north';
    case 'west':
      return 'east';
    case 'east':
      return 'west';
  }
}

/**
 * Deterministic 180-degree camera-to-world mapper for door_window dual-shot mode.
 * Photo 1: standing at South door looking North.
 * Photo 2: standing at North window looking South.
 */
function resolveViewCentricWall(
  node: SemanticFurnitureNode
): { wall: CardinalWall; t: number } | null {
  if (!node.photo || !node.screen_side) return null;
  const pos = String(node.screen_pos || 'center').toLowerCase().trim();
  const lr = parseWallPos(pos);
  const depthVal =
    pos === 'near' ? -0.55 : pos === 'far' ? 0.55 : pos === 'mid' ? 0 : lr;

  if (node.photo === 1) {
    if (node.screen_side === 'front') return { wall: 'north', t: lr };
    if (node.screen_side === 'left') return { wall: 'west', t: depthVal }; // near=South(-), far=North(+)
    if (node.screen_side === 'right') return { wall: 'east', t: -depthVal }; // far=North(-), near=South(+)
  } else if (node.photo === 2) {
    if (node.screen_side === 'front') return { wall: 'south', t: lr };
    if (node.screen_side === 'left') return { wall: 'east', t: depthVal }; // near=North(-), far=South(+)
    if (node.screen_side === 'right') return { wall: 'west', t: -depthVal }; // far=South(-), near=North(+)
  }
  return null;
}

export function normalizeWall(raw?: string): CardinalWall | null {
  const s = (raw || '').toLowerCase().trim();
  if (s === 'north' || s === 'back' || s === 'n' || s === '北' || s === '后') return 'north';
  if (s === 'south' || s === 'front' || s === 's' || s === '南' || s === '前') return 'south';
  if (s === 'west' || s === 'left' || s === 'w' || s === '西' || s === '左') return 'west';
  if (s === 'east' || s === 'right' || s === 'e' || s === '东' || s === '右') return 'east';
  return null;
}

/**
 * Converts a semantic wall position ('left', 'center', 'right', or number)
 * into a normalized offset t in [-0.7, 0.7] along the wall's interior left-to-right axis.
 */
export function parseWallPos(raw?: string | number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(-0.85, Math.min(0.85, raw));
  }
  const s = String(raw || 'center').toLowerCase().trim();
  if (s === 'c0' || s === 'far-left' || s === '极左') return -0.78;
  if (s === 'left' || s === '左') return -0.68;
  if (s === 'c1' || s === 'center-left' || s === 'left-center' || s === '偏左') return -0.35;
  if (s === 'c2' || s === 'center' || s === '中') return 0;
  if (s === 'c3' || s === 'center-right' || s === 'right-center' || s === '偏右') return 0.35;
  if (s === 'right' || s === '右') return 0.68;
  if (s === 'c4' || s === 'far-right' || s === '极右') return 0.78;
  const num = Number(s);
  if (Number.isFinite(num)) return Math.max(-0.85, Math.min(0.85, num));
  return 0;
}

/**
 * Maps a wall + interior left-to-right offset (meters from wall center) + depth offset from wall
 * into exact 3D world (x, z, rotation) facing INTO the room.
 *
 * Interior-facing coordinate conventions:
 * - north wall (z = -D/2): faces +Z (rot = 0). Looking at north wall from center: left is -X, right is +X.
 * - south wall (z = +D/2): faces -Z (rot = PI). Looking at south wall from center: left is +X, right is -X.
 * - west  wall (x = -W/2): faces +X (rot = PI/2). Looking at west wall from center: left is +Z, right is -Z.
 * - east  wall (x = +W/2): faces -X (rot = -PI/2). Looking at east wall from center: left is -Z, right is +Z.
 */
function wallToWorld(
  wall: CardinalWall,
  alongMeters: number,
  fromWallMeters: number,
  roomW: number,
  roomD: number
): { x: number; z: number; rotation: number } {
  switch (wall) {
    case 'north':
      return { x: alongMeters, z: -roomD / 2 + fromWallMeters, rotation: 0 };
    case 'south':
      return { x: -alongMeters, z: roomD / 2 - fromWallMeters, rotation: Math.PI };
    case 'west':
      return { x: -roomW / 2 + fromWallMeters, z: -alongMeters, rotation: Math.PI / 2 };
    case 'east':
      return { x: roomW / 2 - fromWallMeters, z: alongMeters, rotation: -Math.PI / 2 };
  }
}

export function compileOpenings(
  rawList: SemanticOpening[] | undefined,
  defaultWidth: number,
  maxWidth: number
): WallOpening[] {
  if (!Array.isArray(rawList)) return [];
  const out: WallOpening[] = [];
  for (const item of rawList.slice(0, 4)) {
    const wall = normalizeWall(item?.wall);
    if (!wall) continue;
    const pos =
      typeof item.pos === 'number' ? parseWallPos(item.pos) : parseWallPos(item.position);
    const width = Math.max(0.8, Math.min(maxWidth, Number(item.width) || defaultWidth));
    out.push({ wall: wall as WallSide, pos, width });
  }
  return out;
}

/**
 * Compiles 4-wall semantic furniture nodes into exact, wall-aligned, properly oriented 3D coordinates.
 */
export function compileTopologyToFurniture(
  rawNodes: SemanticFurnitureNode[],
  roomW: number,
  roomD: number
): FurnitureInstance[] {
  const validNodes = rawNodes.filter(
    (n) => n && n.catalog_key && FURNITURE_CATALOG[n.catalog_key as FurnitureCatalogKey]
  );

  const placedById = new Map<string, FurnitureInstance>();
  const allPlaced: FurnitureInstance[] = [];

  const makeBase = (node: SemanticFurnitureNode): FurnitureInstance => {
    const key = node.catalog_key as FurnitureCatalogKey;
    const def = FURNITURE_CATALOG[key];
    const scale = Math.max(0.8, Math.min(1.22, Number(node.scale) || 1));
    const color = harmonizeToPastelColor(node.color || def.defaultColor, def.defaultColor);
    let customParts: ProceduralPart[] | undefined;
    let mount: 'floor' | 'wall' | undefined;
    if (key === 'custom_prop') {
      mount = node.mount === 'wall' ? 'wall' : 'floor';
      const sanitized = sanitizeProceduralParts(node.custom_parts, color);
      if (sanitized.length >= 1) {
        customParts = sanitized;
        saveCustomAsset(node.name_zh || '自定义摆件', mount, sanitized);
      } else {
        const cached = getCustomAsset(node.name_zh || '');
        if (cached) {
          customParts = cached.parts;
          mount = cached.mount;
        }
      }
    }
    return {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: key,
      nameZh: (node.name_zh || def.nameZh).slice(0, 14),
      x: 0,
      z: 0,
      rotation: 0,
      scale,
      color,
      accentColor: def.accentColor,
      isLit: key === 'floor_lamp' || key === 'table_lamp' ? true : undefined,
      ...(customParts ? { customParts, mount } : {}),
      story: (node.story || def.defaultStory).slice(0, 42),
      rarity:
        node.rarity === 'dreamy' || node.rarity === 'rare' ? node.rarity : 'common',
    };
  };

  // Partition nodes by placement pass
  const wallNodes: Array<{ node: SemanticFurnitureNode; wall: CardinalWall; t: number }> = [];
  const centerNodes: SemanticFurnitureNode[] = [];
  const relativeNodes: SemanticFurnitureNode[] = [];

  for (const node of validNodes.slice(0, 16)) {
    const placement = node.placement || (node.wall || node.screen_side ? 'wall' : 'center');
    if (
      (placement === 'in_front_of' || placement === 'beside' || placement === 'on_top_of') &&
      node.target_id
    ) {
      relativeNodes.push(node);
    } else if (placement === 'wall' || normalizeWall(node.wall) || node.screen_side) {
      const viewMapped = resolveViewCentricWall(node);
      const wall = viewMapped?.wall || normalizeWall(node.wall) || 'north';
      const t = viewMapped ? viewMapped.t : parseWallPos(node.wall_position);
      wallNodes.push({ node, wall, t });
    } else {
      centerNodes.push(node);
    }
  }

  // Pass 1: Place wall-mounted / wall-aligned furniture neatly along each of the 4 walls
  const walls: CardinalWall[] = ['north', 'south', 'east', 'west'];
  for (const wall of walls) {
    const group = wallNodes
      .filter((w) => w.wall === wall)
      .sort((a, b) => a.t - b.t);

    const wallLen = wall === 'north' || wall === 'south' ? roomW : roomD;
    const usableHalf = wallLen / 2 - 0.35;

    // First compute desired along-wall positions in meters, honoring explicit `facing` (side-against-wall!)
    const slots = group.map((entry) => {
      const inst = makeBase(entry.node);
      const def = FURNITURE_CATALOG[inst.catalogKey];
      const rawW = def.defaultSize[0] * inst.scale * 0.82;
      const rawD = def.defaultSize[1] * inst.scale * 0.82;
      const explicitFacing = normalizeWall(entry.node.facing);
      const facing = explicitFacing || defaultWallFacing(wall);
      const isSideAgainstWall =
        wall === 'north' || wall === 'south'
          ? facing === 'east' || facing === 'west'
          : facing === 'north' || facing === 'south';
      const alongSpan = isSideAgainstWall ? rawD : rawW;
      const perpDepth = isSideAgainstWall ? rawW : rawD;
      return {
        node: entry.node,
        inst,
        alongSpan,
        perpDepth,
        rotation: facingToRotation(facing),
        along: entry.t * usableHalf,
      };
    });

    // Gently prevent overlapping items on the same wall by spreading along the wall axis
    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < slots.length - 1; i++) {
        const a = slots[i];
        const b = slots[i + 1];
        const minGap = (a.alongSpan + b.alongSpan) / 2 + 0.08;
        const curGap = b.along - a.along;
        if (curGap < minGap) {
          const push = (minGap - curGap) / 2;
          a.along -= push;
          b.along += push;
        }
      }
      for (const s of slots) {
        const limit = Math.max(0.2, wallLen / 2 - s.alongSpan / 2 - 0.14);
        s.along = Math.max(-limit, Math.min(limit, s.along));
      }
    }

    for (const s of slots) {
      const fromWall = s.perpDepth / 2 + 0.12;
      const pos = wallToWorld(wall, s.along, fromWall, roomW, roomD);
      s.inst.x = pos.x;
      s.inst.z = pos.z;
      s.inst.rotation = s.rotation;
      allPlaced.push(s.inst);
      if (s.node.id) placedById.set(s.node.id, s.inst);
    }
  }

  // Pass 2: Center items (rugs, coffee tables, fallback numeric coordinates)
  const mainDesk = allPlaced.find(
    (it) => it.catalogKey === 'computer_desk' || it.catalogKey === 'desk'
  );
  for (const node of centerNodes) {
    const inst = makeBase(node);
    if (typeof node.x === 'number' && typeof node.z === 'number') {
      inst.x = Math.max(-1, Math.min(1, node.x)) * (roomW / 2 - 0.35);
      inst.z = Math.max(-1, Math.min(1, node.z)) * (roomD / 2 - 0.35);
    } else if (inst.catalogKey === 'rug' && mainDesk) {
      // Anchor workstation rug cleanly underneath the desk + chair zone instead of floating in empty center
      const fx = Math.sin(mainDesk.rotation);
      const fz = Math.cos(mainDesk.rotation);
      inst.x = mainDesk.x + fx * 0.85;
      inst.z = mainDesk.z + fz * 0.85;
    } else {
      inst.x = 0;
      inst.z = 0;
    }
    if (typeof node.rotation_deg === 'number') {
      inst.rotation = (Math.round(node.rotation_deg / 90) * 90 * Math.PI) / 180;
    }
    allPlaced.push(inst);
    if (node.id) placedById.set(node.id, inst);
  }

  // Pass 3: Relative items (in_front_of, beside, on_top_of)
  const onTopCount = new Map<string, number>();
  for (const node of relativeNodes) {
    const inst = makeBase(node);
    const target = node.target_id ? placedById.get(node.target_id) : undefined;
    if (!target) {
      allPlaced.push(inst);
      if (node.id) placedById.set(node.id, inst);
      continue;
    }

    const targetDef = FURNITURE_CATALOG[target.catalogKey];
    const myDef = FURNITURE_CATALOG[inst.catalogKey];
    // Target forward vector (when rotation=0, forward is +Z -> (sin(rot), cos(rot)))
    const fx = Math.sin(target.rotation);
    const fz = Math.cos(target.rotation);
    // Target right vector
    const rx = Math.cos(target.rotation);
    const rz = -Math.sin(target.rotation);

    if (node.placement === 'on_top_of') {
      const idx = onTopCount.get(target.id) || 0;
      onTopCount.set(target.id, idx + 1);
      const targetW = targetDef.defaultSize[0] * target.scale * 0.82;
      const targetD = targetDef.defaultSize[1] * target.scale * 0.82;
      const maxX = Math.max(0.26, targetW * 0.43);
      const maxZ = Math.max(0.12, targetD * 0.36);

      // Respect wall_position (left..right / c0..c4) AND depth_zone (back/center/front) accurately!
      const spreadSlots = [-0.76, -0.38, 0.0, 0.38, 0.76, -0.56, 0.56];
      const hasPosHint = node.wall_position !== undefined && node.wall_position !== '';
      const fracX = hasPosHint
        ? parseWallPos(node.wall_position)
        : spreadSlots[idx % spreadSlots.length];

      let fracZ: number;
      const dz = (node.depth_zone || '').toLowerCase().trim();
      if (dz === 'back' || dz === 'far' || dz === '后') {
        fracZ = -0.62;
      } else if (dz === 'front' || dz === 'near' || dz === '前') {
        fracZ = 0.62;
      } else if (dz === 'center' || dz === 'mid' || dz === '中') {
        fracZ = 0.0;
      } else {
        // Smart default: taller/monitor/appliance items toward back, mugs/notebooks toward front
        const isFrontLikely =
          inst.catalogKey === 'mug' ||
          /杯|本|笔|键盘|鼠标/.test(inst.nameZh);
        fracZ = isFrontLikely ? 0.52 : idx % 2 === 0 ? -0.45 : 0.38;
      }

      const xShift = fracX * maxX;
      const zShift = fracZ * maxZ;

      inst.x = target.x + rx * xShift + fx * zShift;
      inst.z = target.z + rz * xShift + fz * zShift;
      inst.onSurfaceId = target.id;
      const extraRot =
        typeof node.rotation_deg === 'number' && Number.isFinite(node.rotation_deg)
          ? (Math.max(-60, Math.min(60, node.rotation_deg)) * Math.PI) / 180
          : 0;
      inst.rotation = target.rotation + extraRot;
    } else if (node.placement === 'in_front_of') {
      const dist =
        (targetDef.defaultSize[1] * target.scale * 0.82) / 2 +
        (myDef.defaultSize[1] * inst.scale * 0.82) / 2 +
        0.14;
      inst.x = target.x + fx * dist;
      inst.z = target.z + fz * dist;
      // Chairs face the desk/vanity; coffee tables align parallel to sofa
      inst.rotation =
        inst.catalogKey === 'chair' ? target.rotation + Math.PI : target.rotation;
    } else if (node.placement === 'beside') {
      const dir = node.side === 'left' ? -1 : 1;
      const explicitFacing = normalizeWall(node.facing);
      const myRot = explicitFacing ? facingToRotation(explicitFacing) : target.rotation;
      const rotDiff = Math.abs(Math.sin(myRot - target.rotation));
      const myAlongSpan =
        (rotDiff > 0.7 ? myDef.defaultSize[1] : myDef.defaultSize[0]) * inst.scale * 0.82;
      const dist =
        (targetDef.defaultSize[0] * target.scale * 0.82) / 2 + myAlongSpan / 2 + 0.08;
      inst.x = target.x + rx * dist * dir;
      inst.z = target.z + rz * dist * dir;
      inst.rotation = myRot;
    }

    allPlaced.push(inst);
    if (node.id) placedById.set(node.id, inst);
  }

  return solveRoomLayout(allPlaced, roomW, roomD);
}
