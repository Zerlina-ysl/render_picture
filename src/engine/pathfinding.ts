import { FURNITURE_CATALOG, type FurnitureInstance } from '../../shared/types';

export interface GridPoint {
  gx: number;
  gz: number;
}

export interface WorldPoint {
  x: number;
  z: number;
}

export class RoomNavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly roomWidth: number;
  readonly roomDepth: number;
  readonly blocked: Uint8Array;

  constructor(roomWidth: number, roomDepth: number, furniture: FurnitureInstance[], cellSize = 0.28) {
    this.roomWidth = roomWidth;
    this.roomDepth = roomDepth;
    this.cellSize = cellSize;
    this.cols = Math.max(8, Math.floor(roomWidth / cellSize));
    this.rows = Math.max(8, Math.floor(roomDepth / cellSize));
    this.blocked = new Uint8Array(this.cols * this.rows);

    this.markFurniture(furniture);
  }

  private idx(gx: number, gz: number): number {
    return gz * this.cols + gx;
  }

  inBounds(gx: number, gz: number): boolean {
    return gx >= 0 && gx < this.cols && gz >= 0 && gz < this.rows;
  }

  isWalkable(gx: number, gz: number): boolean {
    if (!this.inBounds(gx, gz)) return false;
    return this.blocked[this.idx(gx, gz)] === 0;
  }

  worldToGrid(x: number, z: number): GridPoint {
    const gx = Math.floor((x + this.roomWidth / 2) / this.cellSize);
    const gz = Math.floor((z + this.roomDepth / 2) / this.cellSize);
    return {
      gx: Math.max(0, Math.min(this.cols - 1, gx)),
      gz: Math.max(0, Math.min(this.rows - 1, gz)),
    };
  }

  gridToWorld(gx: number, gz: number): WorldPoint {
    return {
      x: -this.roomWidth / 2 + (gx + 0.5) * this.cellSize,
      z: -this.roomDepth / 2 + (gz + 0.5) * this.cellSize,
    };
  }

  private markFurniture(furniture: FurnitureInstance[]) {
    for (const item of furniture) {
      const def = FURNITURE_CATALOG[item.catalogKey];
      if (!def || def.walkable) continue;
      // Tabletop items sit ON TOP of desks/tables and must NEVER block floor navigation
      if (
        item.onSurfaceId ||
        item.catalogKey === 'monitor' ||
        item.catalogKey === 'laptop' ||
        item.catalogKey === 'mug' ||
        item.catalogKey === 'speaker' ||
        item.catalogKey === 'headphones' ||
        item.catalogKey === 'table_lamp'
      ) {
        continue;
      }

      const pad =
        item.catalogKey === 'computer_desk' || item.catalogKey === 'desk' ? 0.22 : 0.16;
      const w = def.defaultSize[0] * item.scale * 0.82;
      const d = def.defaultSize[1] * item.scale * 0.82;
      const rotNorm = Math.abs(Math.sin(item.rotation));
      const halfW = (rotNorm > 0.7 ? d : w) / 2 + pad;
      const halfD = (rotNorm > 0.7 ? w : d) / 2 + pad;

      const minG = this.worldToGrid(item.x - halfW, item.z - halfD);
      const maxG = this.worldToGrid(item.x + halfW, item.z + halfD);

      for (let gz = minG.gz; gz <= maxG.gz; gz++) {
        for (let gx = minG.gx; gx <= maxG.gx; gx++) {
          this.blocked[this.idx(gx, gz)] = 1;
        }
      }
    }
  }

  findNearestWalkable(target: WorldPoint): GridPoint | null {
    const start = this.worldToGrid(target.x, target.z);
    if (this.isWalkable(start.gx, start.gz)) return start;

    for (let r = 1; r <= Math.max(this.cols, this.rows); r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = start.gx + dx;
          const nz = start.gz + dz;
          if (this.isWalkable(nx, nz)) return { gx: nx, gz: nz };
        }
      }
    }
    return null;
  }

  pickRandomWalkable(): WorldPoint {
    const candidates: GridPoint[] = [];
    for (let gz = 1; gz < this.rows - 1; gz++) {
      for (let gx = 1; gx < this.cols - 1; gx++) {
        if (this.isWalkable(gx, gz)) {
          candidates.push({ gx, gz });
        }
      }
    }
    if (candidates.length === 0) return { x: 0, z: 0 };
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    return this.gridToWorld(pick.gx, pick.gz);
  }

  getInteractionAnchor(item: FurnitureInstance): WorldPoint {
    const def = FURNITURE_CATALOG[item.catalogKey];
    const [ox, rawOz] = def.interaction.offset;
    const minSafeFront = (def.defaultSize[1] * item.scale * 0.82) / 2 + 0.36;
    const oz =
      item.catalogKey === 'chair'
        ? -(def.defaultSize[1] * item.scale * 0.82) / 2 - 0.38 // stand cleanly behind the chair backrest
        : Math.max(rawOz, minSafeFront);
    const cos = Math.cos(item.rotation);
    const sin = Math.sin(item.rotation);
    const worldX = item.x + (ox * cos + oz * sin);
    const worldZ = item.z + (-ox * sin + oz * cos);
    const nearest = this.findNearestWalkable({ x: worldX, z: worldZ });
    if (!nearest) return { x: 0, z: 0 };
    return this.gridToWorld(nearest.gx, nearest.gz);
  }

  /**
   * A* pathfinding on 8-directional grid with corner-cutting prevention.
   */
  findPath(from: WorldPoint, to: WorldPoint): WorldPoint[] {
    const start = this.findNearestWalkable(from);
    const goal = this.findNearestWalkable(to);
    if (!start || !goal) return [];
    if (start.gx === goal.gx && start.gz === goal.gz) return [this.gridToWorld(goal.gx, goal.gz)];

    const total = this.cols * this.rows;
    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const openSet: number[] = [];

    const startIdx = this.idx(start.gx, start.gz);
    const goalIdx = this.idx(goal.gx, goal.gz);

    const heuristic = (ax: number, az: number, bx: number, bz: number) =>
      Math.hypot(ax - bx, az - bz);

    gScore[startIdx] = 0;
    fScore[startIdx] = heuristic(start.gx, start.gz, goal.gx, goal.gz);
    openSet.push(startIdx);

    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [-1, 1, 1.414],
      [1, -1, 1.414],
      [-1, -1, 1.414],
    ];

    while (openSet.length > 0) {
      let bestPos = 0;
      for (let i = 1; i < openSet.length; i++) {
        if (fScore[openSet[i]] < fScore[openSet[bestPos]]) {
          bestPos = i;
        }
      }
      const current = openSet.splice(bestPos, 1)[0];
      if (current === goalIdx) {
        const path: WorldPoint[] = [];
        let cur = current;
        while (cur !== -1) {
          const gx = cur % this.cols;
          const gz = Math.floor(cur / this.cols);
          path.push(this.gridToWorld(gx, gz));
          cur = cameFrom[cur];
        }
        path.reverse();
        return path.slice(1); // omit current tile
      }

      closed[current] = 1;
      const cx = current % this.cols;
      const cz = Math.floor(current / this.cols);

      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!this.isWalkable(nx, nz)) continue;
        // Prevent diagonal clipping through furniture corners
        if (dx !== 0 && dz !== 0) {
          if (!this.isWalkable(cx + dx, cz) || !this.isWalkable(cx, cz + dz)) continue;
        }
        const nIdx = this.idx(nx, nz);
        if (closed[nIdx]) continue;

        const tentativeG = gScore[current] + cost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + heuristic(nx, nz, goal.gx, goal.gz);
          if (!openSet.includes(nIdx)) {
            openSet.push(nIdx);
          }
        }
      }
    }

    return [];
  }
}
