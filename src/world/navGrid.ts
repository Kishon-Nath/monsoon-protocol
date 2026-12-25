import {
  NAV_CELL_SIZE,
  NAV_GRID_SIZE,
  WORLD_HALF,
} from '../core/constants.ts';
import { clamp, getTerrainSlopeDeg, isInsidePierAABB } from '../core/math.ts';
import type { AABB, Vec2, WalkablePlatform } from '../core/types.ts';
import { getWalkableHeight } from './levelBlueprint.ts';

/**
 * 140x140 (2m cell) baked 2D walkability grid + A* pathfinder + local separation steering.
 * Pure TypeScript with zero Three.js dependencies.
 */
export class NavGrid {
  public readonly size = NAV_GRID_SIZE;
  public readonly cellSize = NAV_CELL_SIZE;
  /** 1 = walkable, 0 = blocked */
  public readonly cells: Uint8Array;

  constructor(cells?: Uint8Array) {
    this.cells = cells ?? new Uint8Array(this.size * this.size).fill(1);
  }

  public worldToCell(x: number, z: number): { cx: number; cz: number } {
    const cx = clamp(Math.floor((x + WORLD_HALF) / this.cellSize), 0, this.size - 1);
    const cz = clamp(Math.floor((z + WORLD_HALF) / this.cellSize), 0, this.size - 1);
    return { cx, cz };
  }

  public cellToWorld(cx: number, cz: number): Vec2 {
    return {
      x: -WORLD_HALF + (cx + 0.5) * this.cellSize,
      z: -WORLD_HALF + (cz + 0.5) * this.cellSize,
    };
  }

  public isCellWalkable(cx: number, cz: number): boolean {
    if (cx < 0 || cz < 0 || cx >= this.size || cz >= this.size) return false;
    return this.cells[cz * this.size + cx] === 1;
  }

  public setCellWalkable(cx: number, cz: number, walkable: boolean): void {
    if (cx < 0 || cz < 0 || cx >= this.size || cz >= this.size) return;
    this.cells[cz * this.size + cx] = walkable ? 1 : 0;
  }

  public bakeFromWorld(
    colliders: ReadonlyArray<AABB>,
    platforms: ReadonlyArray<WalkablePlatform>,
  ): void {
    const margin = 0.45;
    for (let cz = 0; cz < this.size; cz++) {
      for (let cx = 0; cx < this.size; cx++) {
        const { x, z } = this.cellToWorld(cx, cz);
        const ground = getWalkableHeight(x, z, platforms, Infinity);

        // Border buffer
        if (Math.abs(x) > WORLD_HALF - 10 || Math.abs(z) > WORLD_HALF - 10) {
          this.setCellWalkable(cx, cz, false);
          continue;
        }

        // Deep water check (pier deck stays walkable via ground.height)
        if (ground.height < -0.5 && !isInsidePierAABB(x, z, 0.2)) {
          this.setCellWalkable(cx, cz, false);
          continue;
        }

        // Steep cliff check (skip when on a constructed platform/ramp)
        if (ground.surface !== 'metal' && ground.surface !== 'wood' && ground.surface !== 'stone') {
          if (getTerrainSlopeDeg(x, z) > 40) {
            this.setCellWalkable(cx, cz, false);
            continue;
          }
        }

        // Static building AABB check
        let blocked = false;
        for (const box of colliders) {
          if (!box.blocksNav) continue;
          if (box.minY > ground.height + 1.5 || box.maxY < ground.height + 0.35) continue;
          if (
            x >= box.minX - margin &&
            x <= box.maxX + margin &&
            z >= box.minZ - margin &&
            z <= box.maxZ + margin
          ) {
            blocked = true;
            break;
          }
        }
        this.setCellWalkable(cx, cz, !blocked);
      }
    }
  }

  private findNearestWalkableCell(cx: number, cz: number, maxRadius = 6): { cx: number; cz: number } {
    if (this.isCellWalkable(cx, cz)) return { cx, cz };
    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (this.isCellWalkable(nx, nz)) return { cx: nx, cz: nz };
        }
      }
    }
    return { cx, cz };
  }

  /**
   * 8-directional A* pathfinder with corner-cutting prevention.
   * Returns world-space waypoints excluding the start cell.
   */
  public findPath(start: Vec2, goal: Vec2, maxIterations = 2400): Vec2[] {
    const sRaw = this.worldToCell(start.x, start.z);
    const gRaw = this.worldToCell(goal.x, goal.z);
    const s = this.findNearestWalkableCell(sRaw.cx, sRaw.cz);
    const g = this.findNearestWalkableCell(gRaw.cx, gRaw.cz);

    const total = this.size * this.size;
    const startIdx = s.cz * this.size + s.cx;
    const goalIdx = g.cz * this.size + g.cx;
    if (startIdx === goalIdx) return [goal];

    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const inOpen = new Uint8Array(total);

    // Lightweight binary min-heap on open list
    const heap: number[] = [startIdx];
    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(g.cx - s.cx, g.cz - s.cz);
    inOpen[startIdx] = 1;

    const pushHeap = (idx: number): void => {
      heap.push(idx);
      let i = heap.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (fScore[heap[parent]] <= fScore[heap[i]]) break;
        const tmp = heap[parent];
        heap[parent] = heap[i];
        heap[i] = tmp;
        i = parent;
      }
    };

    const popHeap = (): number => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const len = heap.length;
        while (true) {
          const left = i * 2 + 1;
          const right = left + 1;
          let smallest = i;
          if (left < len && fScore[heap[left]] < fScore[heap[smallest]]) smallest = left;
          if (right < len && fScore[heap[right]] < fScore[heap[smallest]]) smallest = right;
          if (smallest === i) break;
          const tmp = heap[i];
          heap[i] = heap[smallest];
          heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    const dirs: ReadonlyArray<[number, number, number]> = [
      [1, 0, 1.0],
      [-1, 0, 1.0],
      [0, 1, 1.0],
      [0, -1, 1.0],
      [1, 1, 1.4142],
      [-1, 1, 1.4142],
      [1, -1, 1.4142],
      [-1, -1, 1.4142],
    ];

    let iterations = 0;
    let bestClosestIdx = startIdx;
    let bestClosestDist = fScore[startIdx];

    while (heap.length > 0 && iterations < maxIterations) {
      iterations++;
      const current = popHeap();
      if (current === goalIdx) {
        return this.reconstructPath(cameFrom, current, startIdx);
      }
      closed[current] = 1;

      const cx = current % this.size;
      const cz = Math.floor(current / this.size);

      const hCur = Math.hypot(g.cx - cx, g.cz - cz);
      if (hCur < bestClosestDist) {
        bestClosestDist = hCur;
        bestClosestIdx = current;
      }

      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!this.isCellWalkable(nx, nz)) continue;

        // Prevent cutting diagonally through blocked corners
        if (dx !== 0 && dz !== 0) {
          if (!this.isCellWalkable(cx + dx, cz) || !this.isCellWalkable(cx, cz + dz)) {
            continue;
          }
        }

        const nIdx = nz * this.size + nx;
        if (closed[nIdx]) continue;

        const tentativeG = gScore[current] + cost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + Math.hypot(g.cx - nx, g.cz - nz);
          if (!inOpen[nIdx]) {
            inOpen[nIdx] = 1;
            pushHeap(nIdx);
          }
        }
      }
    }

    if (bestClosestIdx !== startIdx) {
      return this.reconstructPath(cameFrom, bestClosestIdx, startIdx);
    }
    return [];
  }

  private reconstructPath(
    cameFrom: Int32Array,
    endIdx: number,
    startIdx: number,
  ): Vec2[] {
    const rev: Vec2[] = [];
    let cur = endIdx;
    while (cur !== -1 && cur !== startIdx) {
      const cx = cur % this.size;
      const cz = Math.floor(cur / this.size);
      rev.push(this.cellToWorld(cx, cz));
      cur = cameFrom[cur];
    }
    rev.reverse();
    return rev;
  }
}

/** Local separation steering so guards don't overlap on tight trails. */
export function computeSeparationForce(
  selfId: string,
  x: number,
  z: number,
  neighbors: ReadonlyArray<{ id: string; x: number; z: number; alive: boolean }>,
  radius = 1.4,
): Vec2 {
  let fx = 0;
  let fz = 0;
  for (const n of neighbors) {
    if (!n.alive || n.id === selfId) continue;
    const dx = x - n.x;
    const dz = z - n.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001 && d < radius) {
      const push = (radius - d) / radius;
      fx += (dx / d) * push;
      fz += (dz / d) * push;
    }
  }
  return { x: fx, z: fz };
}
