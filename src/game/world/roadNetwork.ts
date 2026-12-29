import { RoadNode, RoadSegment, WorldPoint } from '../types';
import { roadDeckYAt } from './terrain';
import { CHUNK_SIZE, WORLD_HALF } from './worldConfig';

export class RoadNetwork {
  public readonly nodes: RoadNode[] = [];
  public readonly segments: RoadSegment[] = [];
  private readonly nodeKeyMap = new Map<string, number>();
  private readonly chunkSegments = new Map<string, RoadSegment[]>();

  constructor() {
    this.buildNetwork();
    this.indexChunks();
  }

  private snap(v: number): number {
    return Math.round(v * 2) / 2;
  }

  private getOrCreateNode(x: number, z: number, hasTrafficLight = false): number {
    const sx = this.snap(x);
    const sz = this.snap(z);
    const key = `${sx},${sz}`;
    const existing = this.nodeKeyMap.get(key);
    if (existing !== undefined) {
      if (hasTrafficLight) this.nodes[existing].hasTrafficLight = true;
      return existing;
    }
    const id = this.nodes.length;
    const node: RoadNode = {
      id,
      x: sx,
      z: sz,
      y: Math.max(0.02, roadDeckYAt(sx, sz)),
      isIntersection: false,
      hasTrafficLight,
      neighbors: [],
    };
    this.nodes.push(node);
    this.nodeKeyMap.set(key, id);
    return id;
  }

  private addEdge(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    lanes: number,
    kind: RoadSegment['kind'],
    trafficLightA = false,
    trafficLightB = false
  ): void {
    const a = this.getOrCreateNode(ax, az, trafficLightA);
    const b = this.getOrCreateNode(bx, bz, trafficLightB);
    if (a === b) return;
    const na = this.nodes[a];
    const nb = this.nodes[b];

    if (na.neighbors.includes(b)) return;
    na.neighbors.push(b);
    nb.neighbors.push(a);

    const len = Math.hypot(nb.x - na.x, nb.z - na.z);
    const seg: RoadSegment = {
      id: this.segments.length,
      a,
      b,
      ax: na.x,
      az: na.z,
      bx: nb.x,
      bz: nb.z,
      width,
      lanes,
      kind,
      length: len,
      minX: Math.min(na.x, nb.x) - width * 0.5,
      maxX: Math.max(na.x, nb.x) + width * 0.5,
      minZ: Math.min(na.z, nb.z) - width * 0.5,
      maxZ: Math.max(na.z, nb.z) + width * 0.5,
    };
    this.segments.push(seg);
  }

  private addPolyline(
    pts: WorldPoint[],
    width: number,
    lanes: number,
    kind: RoadSegment['kind'],
    closed = false
  ): void {
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      this.addEdge(p0.x, p0.z, p1.x, p1.z, width, lanes, kind);
    }
  }

  private addRectGrid(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    stepX: number,
    stepZ: number,
    width: number,
    lanes: number,
    kind: RoadSegment['kind']
  ): void {
    for (let x = minX; x <= maxX; x += stepX) {
      for (let z = minZ; z < maxZ; z += stepZ) {
        this.addEdge(x, z, x, z + stepZ, width, lanes, kind);
      }
    }
    for (let z = minZ; z <= maxZ; z += stepZ) {
      for (let x = minX; x < maxX; x += stepX) {
        this.addEdge(x, z, x + stepX, z, width, lanes, kind);
      }
    }
  }

  private buildNetwork(): void {
    // 1. Primary Central Metropolis Grid (expanded 4.5 × 4.5 km urban basin)
    const gridMinX = -2000;
    const gridMaxX = 2500;
    const gridMinZ = -2000;
    const gridMaxZ = 2500;
    const majorStep = 500;

    const inInnerX = (x: number) => x >= -1500 && x <= 1500;
    const inInnerZ = (z: number) => z >= -1000 && z <= 1000;

    for (let x = gridMinX; x <= gridMaxX; x += majorStep) {
      for (let z = gridMinZ; z < gridMaxZ; z += majorStep) {
        // Leave Grand Park interior lush green
        if (x === 0 && z === -1500) continue;
        // Skip Stadium footprint around (-1450, 1280)
        if (x === -1500 && z === 1000) continue;
        // Don't cut into West Channel tip around x=-2000..
        const isMain = Math.abs(x) <= 500 || x === 1500 || x === -1500;
        const width = isMain ? 18 : 14;
        const lanes = isMain ? 4 : 2;
        if (inInnerX(x) && inInnerZ(z) && inInnerZ(z + majorStep)) {
          this.addEdge(x, z, x, z + 250, width, lanes, 'arterial', true, true);
          this.addEdge(x, z + 250, x, z + 500, width, lanes, 'arterial', true, true);
        } else {
          this.addEdge(x, z, x, z + majorStep, width, lanes, 'arterial', true, true);
        }
      }
    }

    for (let z = gridMinZ; z <= gridMaxZ; z += majorStep) {
      for (let x = gridMinX; x < gridMaxX; x += majorStep) {
        const isMain = Math.abs(z) <= 500 || z === 1000 || z === 2000;
        const width = isMain ? 18 : 14;
        const lanes = isMain ? 4 : 2;
        if (inInnerZ(z) && inInnerX(x) && inInnerX(x + majorStep)) {
          this.addEdge(x, z, x + 250, z, width, lanes, 'arterial', true, true);
          this.addEdge(x + 250, z, x + 500, z, width, lanes, 'arterial', true, true);
        } else {
          this.addEdge(x, z, x + majorStep, z, width, lanes, 'arterial', true, true);
        }
      }
    }

    // 2. Dense inner local streets (250 m blocks inside 3 × 2 km core)
    const innerXs: number[] = [];
    for (let x = -1500; x <= 1500; x += 250) innerXs.push(x);
    const innerZs: number[] = [];
    for (let z = -1000; z <= 1000; z += 250) innerZs.push(z);

    for (const x of innerXs) {
      if (x % 500 === 0) continue;
      for (let i = 0; i < innerZs.length - 1; i++) {
        this.addEdge(x, innerZs[i], x, innerZs[i + 1], 10.5, 2, 'street');
      }
    }
    for (const z of innerZs) {
      if (z % 500 === 0) continue;
      for (let i = 0; i < innerXs.length - 1; i++) {
        this.addEdge(innerXs[i], z, innerXs[i + 1], z, 10.5, 2, 'street');
      }
    }

    // Diagonal Grand Boulevards for authentic non-boxy metropolitan layout!
    this.addPolyline(
      [
        { x: -2000, z: -1500 },
        { x: -1500, z: -1000 },
        { x: -1000, z: -500 },
        { x: -500, z: 0 },
      ],
      18,
      4,
      'arterial'
    );
    this.addPolyline(
      [
        { x: 500, z: 0 },
        { x: 1000, z: 500 },
        { x: 1500, z: 1000 },
        { x: 2000, z: 1500 },
      ],
      18,
      4,
      'arterial'
    );
    // Southwest Diagonal (Old Town -> Nightlife -> Beach)
    this.addPolyline(
      [
        { x: -1000, z: 1000 },
        { x: -1000, z: 1500 },
        { x: -500, z: 2000 },
        { x: 0, z: 2500 },
      ],
      16,
      4,
      'arterial'
    );

    // Secondary Stadium ring access around (-1450, 1280)
    this.addEdge(-1500, 1000, -1750, 1000, 14, 2, 'arterial');
    this.addEdge(-1750, 1000, -1750, 1500, 14, 2, 'arterial');
    this.addEdge(-1750, 1500, -1500, 1500, 14, 2, 'arterial');

    // 3. Organic Grand Coastal & Perimeter Expressway (replaces rigid geometric circle!)
    const expressPts: WorldPoint[] = [
      // South-west Airport Coast -> Central Beach -> Marina -> Bridge over East Channel -> East Island
      { x: -4650, z: 2680 },
      { x: -3750, z: 2820 },
      { x: -2900, z: 2780 },
      { x: -2000, z: 2720 },
      { x: -1180, z: 2760 },
      { x: -500, z: 2740 },
      { x: 0, z: 2760 },
      { x: 750, z: 2740 },
      { x: 1500, z: 2680 },
      { x: 2250, z: 2660 },
      { x: 2850, z: 2580 },
      { x: 3750, z: 2580 }, // East Strait SOUTH BRIDGE
      { x: 4650, z: 2480 },
      { x: 4950, z: 1850 },
      { x: 4980, z: 950 },
      { x: 4920, z: 150 },
      { x: 4820, z: -850 },
      { x: 4550, z: -1950 },
      { x: 4450, z: -2950 },
      { x: 3950, z: -3950 },
      { x: 2950, z: -4350 },
      { x: 1950, z: -4450 },
      { x: 950, z: -4480 },
      { x: 0, z: -4750 },
      { x: -1100, z: -4450 },
      { x: -2450, z: -4050 },
      { x: -3650, z: -3150 },
      { x: -4450, z: -2050 },
      { x: -4920, z: -950 },
      { x: -4980, z: 150 },
      { x: -4650, z: 450 },
      { x: -4650, z: 1580 }, // West Strait COASTAL BRIDGE
      { x: -4650, z: 2680 },
    ];
    this.addPolyline(expressPts, 22, 4, 'highway');

    // Connect Southern Central Metropolis to Coastal Boulevard
    for (const x of [-2000, -1500, -1000, -500, 0, 500, 1000, 1500, 2000, 2500]) {
      this.addEdge(x, 2500, x, x === -2000 ? 2720 : x === 0 ? 2760 : 2700, 14, 2, 'arterial', true, false);
    }

    // 4. Inner Urban Beltway (sweeps organically around central metro core & links hubs)
    const innerBelt: WorldPoint[] = [
      { x: -2000, z: -2000 },
      { x: -1000, z: -2250 },
      { x: 0, z: -2150 },
      { x: 1000, z: -2250 },
      { x: 2200, z: -1850 },
      { x: 2780, z: -1000 },
      { x: 2880, z: 0 },
      { x: 2850, z: 1000 },
      { x: 2850, z: 2000 },
      { x: 2500, z: 2500 },
    ];
    this.addPolyline(innerBelt, 20, 4, 'highway');
    // Connect beltway cleanly into Central Grid
    this.addEdge(-1000, -2000, -1000, -2250, 16, 4, 'arterial');
    this.addEdge(1000, -2000, 1000, -2250, 16, 4, 'arterial');
    this.addEdge(2000, -2000, 2200, -1850, 16, 4, 'arterial');
    this.addEdge(2500, -1000, 2780, -1000, 16, 4, 'arterial');
    this.addEdge(2500, 0, 2880, 0, 18, 4, 'highway');
    this.addEdge(2500, 1000, 2850, 1000, 16, 4, 'arterial');
    this.addEdge(2500, 2000, 2850, 2000, 16, 4, 'arterial');

    // 5. Batıkent — FULL Sprawling Second City across West Strait (NW Peninsula)
    this.addRectGrid(-4800, -3300, -1050, 350, 375, 350, 13, 2, 'street');
    // West main arterial corridor connecting Central Metropolis -> Batıkent -> West Coast
    this.addPolyline(
      [
        { x: -2000, z: 0 },
        { x: -2550, z: -200 },
        { x: -3300, z: -350 },
        { x: -4050, z: -350 },
        { x: -4800, z: -350 },
        { x: -4920, z: -950 },
      ],
      20,
      4,
      'highway'
    );
    // NW Hills link (Villas <-> Batıkent)
    this.addPolyline(
      [
        { x: -2000, z: -1500 },
        { x: -2750, z: -1350 },
        { x: -3300, z: -1050 },
      ],
      16,
      2,
      'mountain'
    );
    this.addEdge(-4800, 350, -4650, 450, 16, 4, 'highway');

    // 2 additional grand HIGHWAY BRIDGES across Batı Boğazı (Batıkent <-> Airport Peninsula!)
    this.addPolyline(
      [
        { x: -3675, z: 350 },
        { x: -3675, z: 1620 }, // Mid West Strait Bridge
        { x: -3650, z: 2240 },
      ],
      18,
      4,
      'highway'
    );
    this.addPolyline(
      [
        { x: -2925, z: 350 },
        { x: -2780, z: 1580 }, // East West Strait Bridge
        { x: -2650, z: 1960 },
      ],
      18,
      4,
      'highway'
    );

    // 6. Airport Peninsula Local Network & International Runway
    this.addEdge(-3650, 2240, -2050, 2240, 50, 2, 'runway');
    this.addPolyline(
      [
        { x: -4650, z: 1580 },
        { x: -3675, z: 1620 },
        { x: -2780, z: 1580 },
        { x: -2000, z: 1500 },
      ],
      18,
      4,
      'highway'
    );
    this.addEdge(-2650, 1960, -2000, 2000, 16, 4, 'arterial');
    this.addEdge(-2650, 1960, -2900, 2780, 14, 2, 'arterial');
    this.addEdge(-3650, 2240, -3750, 2820, 14, 2, 'arterial');
    this.addEdge(-4650, 1580, -4050, 2000, 14, 2, 'arterial');

    // 7. Doğu Adası — FULL Playable Island City across East Strait!
    this.addRectGrid(3750, 4850, 550, 2150, 365, 400, 13, 2, 'street');
    // Connect East Island grid cleanly to outer East Coast Expressway
    this.addEdge(4850, 950, 4980, 950, 14, 2, 'arterial');
    this.addEdge(4850, 1750, 4950, 1850, 14, 2, 'arterial');
    this.addEdge(4480, 2150, 4650, 2480, 14, 2, 'arterial');

    // 2 additional grand bridges over Doğu Boğazı (Mainland <-> East Island!)
    this.addEdge(2850, 1450, 3750, 1350, 18, 4, 'highway'); // Mid Industrial-Island Bridge
    this.addEdge(2850, 600, 3750, 550, 18, 4, 'highway'); // North Island Bridge
    // East Logistics -> Raceway -> North East Island loop
    this.addPolyline(
      [
        { x: 2880, z: 0 },
        { x: 3550, z: -260 },
        { x: 4250, z: -260 },
        { x: 4820, z: -850 },
      ],
      18,
      4,
      'highway'
    );
    this.addEdge(3750, 550, 4250, -260, 14, 2, 'arterial');

    // 8. Raceway Closed Asphalt Circuit at (3550, -1250)
    const racePts: WorldPoint[] = [];
    const raceSegs = 28;
    for (let i = 0; i < raceSegs; i++) {
      const a = (i / raceSegs) * Math.PI * 2;
      const rx = 3550 + Math.cos(a) * 460 + Math.cos(a * 2) * 85;
      const rz = -1250 + Math.sin(a) * 280;
      racePts.push({ x: Math.round(rx), z: Math.round(rz) });
    }
    this.addPolyline(racePts, 20, 4, 'race', true);
    this.addEdge(3550, -260, racePts[7].x, racePts[7].z, 16, 2, 'arterial');
    this.addEdge(racePts[0].x, racePts[0].z, 4820, -850, 14, 2, 'arterial');

    // 9. Northeast Golden Desert — Kızıl Kanyon & Kızılkent Town Grid!
    this.addRectGrid(2050, 2850, -4300, -3750, 400, 275, 11.5, 2, 'street');
    this.addEdge(2450, -4300, 2950, -4350, 14, 2, 'arterial');
    this.addEdge(2050, -4300, 1950, -4450, 14, 2, 'arterial');
    // Curving Canyon scenic highway around Kanyon Gölü (2200, -3150)
    this.addPolyline(
      [
        { x: 2200, z: -1850 },
        { x: 1750, z: -2650 },
        { x: 1720, z: -3350 },
        { x: 2050, z: -3750 },
      ],
      14,
      2,
      'mountain'
    );
    this.addPolyline(
      [
        { x: 3550, z: -1820 },
        { x: 3150, z: -2850 },
        { x: 2780, z: -3450 },
        { x: 2850, z: -3750 },
      ],
      14,
      2,
      'mountain'
    );
    // East Forest winding trail
    this.addPolyline(
      [
        { x: 2850, z: -3750 },
        { x: 3650, z: -3250 },
        { x: 4450, z: -2950 },
      ],
      12,
      2,
      'mountain'
    );

    // 10. North Alpine Mountains — Winding Switchback Pass & Kuzey Gölü Scenic Loop
    const mountainPts: WorldPoint[] = [{ x: 0, z: -2150 }];
    for (let z = -2650; z >= -5050; z -= 300) {
      mountainPts.push({
        x: Math.round(Math.sin(z * 0.0022) * 320),
        z,
      });
    }
    this.addPolyline(mountainPts, 14, 2, 'mountain');
    this.addEdge(mountainPts[mountainPts.length - 2].x, mountainPts[mountainPts.length - 2].z, 0, -4750, 14, 2, 'mountain');

    // Scenic loop hugging Kuzey Gölü (-1450, -3380)
    this.addPolyline(
      [
        { x: -1000, z: -2250 },
        { x: -1050, z: -2850 },
        { x: -1450, z: -2880 },
        { x: -2050, z: -3150 },
        { x: -2450, z: -4050 },
      ],
      13,
      2,
      'mountain'
    );
    this.addEdge(-1050, -2850, mountainPts[2].x, mountainPts[2].z, 12, 2, 'mountain');
    // Connect NW Villas to Alpine Lake pass
    this.addEdge(-2750, -1350, -2050, -3150, 12, 2, 'mountain');

    // Mark true intersections
    for (const node of this.nodes) {
      if (node.neighbors.length >= 3) {
        node.isIntersection = true;
      }
    }
  }

  private indexChunks(): void {
    for (const seg of this.segments) {
      const minCx = Math.floor((seg.minX + WORLD_HALF) / CHUNK_SIZE);
      const maxCx = Math.floor((seg.maxX + WORLD_HALF) / CHUNK_SIZE);
      const minCz = Math.floor((seg.minZ + WORLD_HALF) / CHUNK_SIZE);
      const maxCz = Math.floor((seg.maxZ + WORLD_HALF) / CHUNK_SIZE);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = `${cx}_${cz}`;
          let arr = this.chunkSegments.get(key);
          if (!arr) {
            arr = [];
            this.chunkSegments.set(key, arr);
          }
          arr.push(seg);
        }
      }
    }
  }

  public getSegmentsInChunk(cx: number, cz: number): RoadSegment[] {
    return this.chunkSegments.get(`${cx}_${cz}`) ?? [];
  }

  public getTotalRoadKm(): number {
    let total = 0;
    for (const seg of this.segments) total += seg.length;
    return total / 1000;
  }

  public distanceToNearestRoad(x: number, z: number): { dist: number; segment: RoadSegment | null } {
    const cx = Math.floor((x + WORLD_HALF) / CHUNK_SIZE);
    const cz = Math.floor((z + WORLD_HALF) / CHUNK_SIZE);
    let minDist = Infinity;
    let best: RoadSegment | null = null;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.chunkSegments.get(`${cx + dx}_${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          const vx = s.bx - s.ax;
          const vz = s.bz - s.az;
          const lenSq = vx * vx + vz * vz;
          const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / lenSq)) : 0;
          const px = s.ax + vx * t;
          const pz = s.az + vz * t;
          const d = Math.hypot(x - px, z - pz) - s.width * 0.5;
          if (d < minDist) {
            minDist = d;
            best = s;
          }
        }
      }
    }
    return { dist: minDist, segment: best };
  }

  public isPointOnRoad(x: number, z: number, extraMargin = 0): boolean {
    const { dist } = this.distanceToNearestRoad(x, z);
    return dist <= extraMargin;
  }

  public findNearestNode(x: number, z: number): RoadNode {
    let best = this.nodes[0];
    let bestD = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  public findRoute(fromX: number, fromZ: number, toX: number, toZ: number): WorldPoint[] {
    const start = this.findNearestNode(fromX, fromZ).id;
    const goalNode = this.findNearestNode(toX, toZ);
    const goal = goalNode.id;
    if (start === goal) {
      return [
        { x: fromX, z: fromZ },
        { x: toX, z: toZ },
      ];
    }

    const open = new Set<number>([start]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[start, 0]]);
    const fScore = new Map<number, number>([
      [start, Math.hypot(this.nodes[start].x - goalNode.x, this.nodes[start].z - goalNode.z)],
    ]);

    let iterations = 0;
    while (open.size > 0 && iterations++ < 6000) {
      let current = -1;
      let lowestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < lowestF) {
          lowestF = f;
          current = id;
        }
      }
      if (current === -1) break;
      if (current === goal) {
        const path: WorldPoint[] = [{ x: toX, z: toZ }];
        let cur: number | undefined = current;
        while (cur !== undefined) {
          const n = this.nodes[cur];
          path.push({ x: n.x, z: n.z });
          cur = cameFrom.get(cur);
        }
        path.push({ x: fromX, z: fromZ });
        path.reverse();
        return path;
      }

      open.delete(current);
      const curNode = this.nodes[current];
      const curG = gScore.get(current) ?? Infinity;

      for (const next of curNode.neighbors) {
        const nn = this.nodes[next];
        const step = Math.hypot(nn.x - curNode.x, nn.z - curNode.z);
        const tentativeG = curG + step;
        if (tentativeG < (gScore.get(next) ?? Infinity)) {
          cameFrom.set(next, current);
          gScore.set(next, tentativeG);
          fScore.set(next, tentativeG + Math.hypot(nn.x - goalNode.x, nn.z - goalNode.z));
          open.add(next);
        }
      }
    }

    return [
      { x: fromX, z: fromZ },
      { x: toX, z: toZ },
    ];
  }

  public computeRouteLength(route: WorldPoint[]): number {
    let len = 0;
    for (let i = 1; i < route.length; i++) {
      len += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
    }
    return len;
  }

  public findSafeRoadPoint(x: number, z: number): { x: number; z: number; heading: number } {
    let bestDist = Infinity;
    let bestX = x;
    let bestZ = z;
    let bestHeading = Math.PI;
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      const vx = s.bx - s.ax;
      const vz = s.bz - s.az;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 0 ? Math.max(0.05, Math.min(0.95, ((x - s.ax) * vx + (z - s.az) * vz) / lenSq)) : 0.5;
      const px = s.ax + vx * t;
      const pz = s.az + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestX = px;
        bestZ = pz;
        bestHeading = Math.atan2(vx, vz);
      }
    }
    return { x: bestX, z: bestZ, heading: bestHeading };
  }
}
