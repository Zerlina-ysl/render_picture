import {
  FURNITURE_CATALOG,
  type FurnitureCatalogKey,
  type FurnitureInstance,
} from '../shared/types.js';

interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const TABLETOP_KEYS = new Set<FurnitureCatalogKey>([
  'table_lamp',
  'plushie',
  'cat',
  'plant',
  'wall_cabinet',
  'ac_unit',
  'monitor',
  'laptop',
  'mug',
  'speaker',
  'headphones',
]);
const SURFACE_KEYS = new Set<FurnitureCatalogKey>([
  'desk',
  'computer_desk',
  'nightstand',
  'coffee_table',
  'bed',
  'vanity',
]);

function isTabletopItem(item: FurnitureInstance): boolean {
  return Boolean(item.onSurfaceId) || TABLETOP_KEYS.has(item.catalogKey);
}

export function getFootprint(item: FurnitureInstance): { halfW: number; halfD: number } {
  const def = FURNITURE_CATALOG[item.catalogKey];
  const w = def.defaultSize[0] * item.scale * 0.82;
  const d = def.defaultSize[1] * item.scale * 0.82;
  const rotNorm = Math.abs(Math.sin(item.rotation));
  const effW = rotNorm > 0.7 ? d : w;
  const effD = rotNorm > 0.7 ? w : d;
  return { halfW: effW / 2, halfD: effD / 2 };
}

function getBox(item: FurnitureInstance, margin = 0.04): Box2D {
  const { halfW, halfD } = getFootprint(item);
  return {
    minX: item.x - halfW - margin,
    maxX: item.x + halfW + margin,
    minZ: item.z - halfD - margin,
    maxZ: item.z + halfD + margin,
  };
}

function overlapAmount(a: Box2D, b: Box2D): { dx: number; dz: number } | null {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= 0 || oz <= 0) return null;
  return { dx: ox, dz: oz };
}

/**
 * Gentle, Faithful 2D Layout Solver:
 * - Respects AI-provided positions & rotations (never forcefully rotates furniture!)
 * - Clamps furniture neatly inside room bounds
 * - Allows tabletop items (table_lamp, plushie) to rest on desks/nightstands/beds without pushing them away
 * - Only gently separates heavy overlapping floor-level furniture (> 0.16m overlap)
 */
export function solveRoomLayout(
  items: FurnitureInstance[],
  roomWidth: number,
  roomDepth: number
): FurnitureInstance[] {
  const wallMargin = 0.12;
  const halfRoomW = roomWidth / 2 - wallMargin;
  const halfRoomD = roomDepth / 2 - wallMargin;

  const solved = items.map((item) => ({ ...item }));
  const origPosById = new Map<string, { x: number; z: number }>();
  for (const item of solved) {
    origPosById.set(item.id, { x: item.x, z: item.z });
  }

  // 1. Clamp FLOOR items inside room bounds & gentle wall-snap ONLY if already very close (< 0.35m)
  for (const item of solved) {
    if (isTabletopItem(item)) continue;
    const def = FURNITURE_CATALOG[item.catalogKey];
    const { halfW, halfD } = getFootprint(item);

    item.x = Math.max(-halfRoomW + halfW, Math.min(halfRoomW - halfW, item.x));
    item.z = Math.max(-halfRoomD + halfD, Math.min(halfRoomD - halfD, item.z));

    if (def.wallSnap) {
      const backTarget = -halfRoomD + halfD;
      const leftTarget = -halfRoomW + halfW;
      if (Math.abs(item.z - backTarget) < 0.35) {
        item.z = backTarget;
      }
      if (Math.abs(item.x - leftTarget) < 0.35) {
        item.x = leftTarget;
      }
    }
  }

  // 2. Gentle collision separation for solid FLOOR furniture ONLY (never touch rugs or tabletop items!)
  const solidItems = solved.filter(
    (it) => !FURNITURE_CATALOG[it.catalogKey].walkable && !isTabletopItem(it)
  );

  for (let iter = 0; iter < 8; iter++) {
    let anyOverlap = false;
    for (let i = 0; i < solidItems.length; i++) {
      for (let j = i + 1; j < solidItems.length; j++) {
        const a = solidItems[i];
        const b = solidItems[j];

        const ov = overlapAmount(getBox(a, 0.02), getBox(b, 0.02));
        if (!ov) continue;
        // Ignore minor cosmetic touching (< 0.14m, e.g. chair slightly tucked under desk)
        if (Math.min(ov.dx, ov.dz) < 0.14) continue;
        anyOverlap = true;

        if (ov.dx < ov.dz) {
          const dir = a.x <= b.x ? -1 : 1;
          const shift = (ov.dx - 0.1) / 2;
          a.x += dir * shift;
          b.x -= dir * shift;
        } else {
          const dir = a.z <= b.z ? -1 : 1;
          const shift = (ov.dz - 0.1) / 2;
          a.z += dir * shift;
          b.z -= dir * shift;
        }

        for (const it of [a, b]) {
          const { halfW, halfD } = getFootprint(it);
          it.x = Math.max(-halfRoomW + halfW, Math.min(halfRoomW - halfW, it.x));
          it.z = Math.max(-halfRoomD + halfD, Math.min(halfRoomD - halfD, it.z));
        }
      }
    }
    if (!anyOverlap) break;
  }

  // 3. Keep tabletop items anchored cleanly on top of their host surface!
  const byId = new Map(solved.map((it) => [it.id, it]));
  const surfaceChildren = new Map<string, FurnitureInstance[]>();

  for (const item of solved) {
    if (!item.onSurfaceId) continue;
    const host = byId.get(item.onSurfaceId);
    const origHost = origPosById.get(item.onSurfaceId);
    if (!host || !origHost) continue;

    // Follow any floor shift applied to the host desk/table
    item.x += host.x - origHost.x;
    item.z += host.z - origHost.z;

    const list = surfaceChildren.get(host.id) || [];
    list.push(item);
    surfaceChildren.set(host.id, list);
  }

  // Gently separate overlapping tabletop items strictly WITHIN their host surface bounds
  for (const [hostId, children] of surfaceChildren.entries()) {
    const host = byId.get(hostId);
    if (!host) continue;
    const { halfW: hostHalfW, halfD: hostHalfD } = getFootprint(host);
    const boundW = Math.max(0.16, hostHalfW - 0.13);
    const boundD = Math.max(0.1, hostHalfD - 0.11);

    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < children.length; i++) {
        for (let j = i + 1; j < children.length; j++) {
          const a = children[i];
          const b = children[j];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minSep = 0.2;
          if (dist < minSep) {
            const push = (minSep - dist) / 2 + 0.01;
            const nx = dist > 0.001 ? dx / dist : 1;
            const nz = dist > 0.001 ? dz / dist : 0;
            a.x -= nx * push;
            a.z -= nz * push;
            b.x += nx * push;
            b.z += nz * push;
          }
        }
      }
      for (const ch of children) {
        ch.x = Math.max(host.x - boundW, Math.min(host.x + boundW, ch.x));
        ch.z = Math.max(host.z - boundD, Math.min(host.z + boundD, ch.z));
      }
    }
  }

  for (const item of solved) {
    item.x = Math.round(item.x * 100) / 100;
    item.z = Math.round(item.z * 100) / 100;
  }

  return solved;
}
