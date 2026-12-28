import { RoadNode, RoadSegment, WorldPoint } from '../types';
import { groundHeightAt } from './terrain';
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
      y: Math.max(0.02, groundHeightAt(sx, sz)),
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

    // Prevent duplicate segments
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

  private buildNetwork(): void {
    // 1. Primary urban arterial grid (500 m spacing across expanded 5 × 5 km basin)
    const gridMinX = -2500;
    const gridMaxX = 2500;
    const gridMinZ = -2000;
    const gridMaxZ = 2500;
    const majorStep = 500;

    // Split inner core [-1500..1500] at 250 m so EVERY inner street crossing is a real graph node
    const inInnerX = (x: number) => x >= -1500 && x <= 1500;
    const inInnerZ = (z: number) => z >= -1000 && z <= 1000;

    for (let x = gridMinX; x <= gridMaxX; x += majorStep) {
      for (let z = gridMinZ; z < gridMaxZ; z += majorStep) {
        // Leave Grand Park interior lush green (x=0, z=-1500..-1000)
        if (x === 0 && z === -1500) continue;
        // Skip Stadium footprint around (-1450, 1280)
        if (x === -1500 && z === 1000) continue;
        const isMain = Math.abs(x) <= 500 || z === 0;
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
        const isMain = Math.abs(z) <= 500 || z === 1000;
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

    // 2. Dense inner local streets (250 m blocks inside expanded 3 × 2 km urban core)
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

    // Secondary Stadium ring access around (-1450, 1280)
    this.addEdge(-1500, 1000, -1750, 1000, 14, 2, 'arterial');
    this.addEdge(-1750, 1000, -1750, 1500, 14, 2, 'arterial');
    this.addEdge(-1750, 1500, -1500, 1500, 14, 2, 'arterial');

    // 3. Coastal Boulevard (connecting Airport, Lighthouse, Beach, Nightlife & Marina)
    const coastPts: WorldPoint[] = [
      { x: -3200, z: 2680 },
      { x: -2500, z: 2740 },
      { x: -2000, z: 2720 },
      { x: -1500, z: 2700 },
      { x: -1000, z: 2700 },
      { x: -500, z: 2740 },
      { x: 0, z: 2760 },
      { x: 500, z: 2760 },
      { x: 1000, z: 2740 },
      { x: 1500, z: 2740 },
      { x: 2000, z: 2760 },
      { x: 2500, z: 2720 },
      { x: 3100, z: 2640 },
    ];
    this.addPolyline(coastPts, 18, 4, 'coastal');

    // Vertical feeders to Coastline
    for (const x of [-2500, -2000, -1500, -1000, -500, 0, 500, 1000, 1500, 2000, 2500]) {
      const nearest = coastPts.find((p) => p.x === x);
      if (nearest) {
        this.addEdge(x, 2500, x, nearest.z, 14, 2, 'arterial', true, false);
      }
    }

    // 4. Expanded Outer Ring Highway (Çevre Otoyolu — 28-segment beltway around R ≈ 2780)
    const ringPts: WorldPoint[] = [];
    const ringCount = 28;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const rx = Math.cos(a) * 2780;
      const rz = Math.sin(a) * 2780;
      ringPts.push({ x: Math.round(rx), z: Math.round(Math.min(rz, 2360)) });
    }
    this.addPolyline(ringPts, 24, 6, 'highway', true);

    // Connect expanded city grid edges cleanly to the Ring Highway
    const ringLinks: Array<[WorldPoint, WorldPoint]> = [
      [{ x: 0, z: -2000 }, ringPts[21]], // North
      [{ x: 2500, z: 0 }, ringPts[0]], // East
      [{ x: -2500, z: 0 }, ringPts[14]], // West
      [{ x: 0, z: 2000 }, ringPts[7]], // South
      [{ x: 2000, z: -1500 }, ringPts[24]], // NE
      [{ x: -2000, z: -1500 }, ringPts[18]], // NW
      [{ x: 2000, z: 1500 }, ringPts[3]], // SE
      [{ x: -2000, z: 1500 }, ringPts[10]], // SW
    ];
    for (const [p0, p1] of ringLinks) {
      this.addEdge(p0.x, p0.z, p1.x, p1.z, 20, 4, 'highway');
    }

    // 5. North Radial Highway + Winding Mountain Road up to z = -4950
    const mountainPts: WorldPoint[] = [ringPts[21]];
    for (let z = -3050; z >= -4950; z -= 300) {
      mountainPts.push({
        x: Math.round(Math.sin(z * 0.0022) * 320),
        z,
      });
    }
    this.addPolyline(mountainPts, 14, 2, 'mountain');

    // Northern Scenic Cross-Mountain Pass (connects Batıkent -> Mountain Summit -> Forest)
    this.addPolyline(
      [
        { x: -3950, z: -850 },
        { x: -3600, z: -2250 },
        { x: -2600, z: -3650 },
        { x: -1200, z: -4350 },
        mountainPts[mountainPts.length - 2],
      ],
      12,
      2,
      'mountain'
    );

    // 6. East Radial Highway -> Logistics, Industrial, Raceway, Forest & Eastern Outskirts
    this.addPolyline(
      [
        ringPts[0],
        { x: 3150, z: -260 },
        { x: 3450, z: -680 },
        { x: 4300, z: -680 },
        { x: 5100, z: -350 },
      ],
      20,
      4,
      'highway'
    );
    // Logistics & Industrial expanded loop + East Suburb grid
    this.addPolyline(
      [
        { x: 2500, z: 1500 },
        { x: 3100, z: 1450 },
        { x: 3550, z: 750 },
        { x: 3150, z: -260 },
      ],
      16,
      4,
      'arterial'
    );
    this.addEdge(3550, 750, 4250, 750, 12, 2, 'street');
    this.addEdge(4250, 750, 4300, -680, 12, 2, 'street');
    this.addEdge(3100, 1450, 3100, 2640, 14, 2, 'arterial');
    // Branch north into Forest Reserve
    this.addPolyline(
      [
        { x: 3450, z: -1820 },
        { x: 3650, z: -2900 },
        { x: 3900, z: -3900 },
        { x: 2600, z: -4350 },
        mountainPts[mountainPts.length - 2],
      ],
      12,
      2,
      'mountain'
    );

    // 7. West Radial Highway -> Expanded Outlying Town (Batıkent) & Airport
    this.addPolyline(
      [
        ringPts[14],
        { x: -3350, z: -150 },
        { x: -3950, z: -350 },
        { x: -4950, z: -350 },
      ],
      20,
      4,
      'highway'
    );
    // Expanded Batıkent town street grid
    this.addPolyline(
      [
        { x: -3950, z: -850 },
        { x: -4550, z: -850 },
        { x: -4550, z: 350 },
        { x: -3950, z: 350 },
        { x: -3950, z: -350 },
        { x: -3950, z: -850 },
      ],
      11.5,
      2,
      'street'
    );
    this.addEdge(-4550, -350, -3950, -350, 11.5, 2, 'street');
    this.addEdge(-4950, -350, -4950, 350, 11.5, 2, 'street');
    this.addEdge(-4950, 350, -4550, 350, 11.5, 2, 'street');

    // Highway to Airport terminal + Terminal Apron Loop
    this.addPolyline(
      [
        { x: -2500, z: 1500 },
        { x: -2650, z: 1960 },
        { x: -2850, z: 2050 },
        { x: -3200, z: 2680 },
      ],
      18,
      4,
      'highway'
    );
    this.addEdge(-3950, 350, -3450, 1750, 14, 2, 'arterial');
    this.addEdge(-3450, 1750, -2650, 1960, 14, 2, 'arterial');
    this.addEdge(-3450, 1750, -3450, 2240, 14, 2, 'arterial');

    // 8. Airport Main Runway (visual & drivable wide asphalt strip)
    this.addEdge(-3650, 2240, -2050, 2240, 48, 2, 'runway');

    // 9. Raceway Closed Asphalt Circuit at (3450, -1250)
    const racePts: WorldPoint[] = [];
    const raceSegs = 28;
    for (let i = 0; i < raceSegs; i++) {
      const a = (i / raceSegs) * Math.PI * 2;
      const rx = 3450 + Math.cos(a) * 460 + Math.cos(a * 2) * 85;
      const rz = -1250 + Math.sin(a) * 280;
      racePts.push({ x: Math.round(rx), z: Math.round(rz) });
    }
    this.addPolyline(racePts, 20, 4, 'race', true);
    // Pit lane entry connecting East Highway to Raceway
    this.addEdge(3450, -680, racePts[7].x, racePts[7].z, 16, 2, 'arterial');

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

  /**
   * Real A* pathfinding on the connected road graph for GPS routing.
   */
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
    while (open.size > 0 && iterations++ < 4000) {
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

  /**
   * Snaps any world coordinate onto the nearest safe road centerline & heading
   * so map teleports never drop the player inside a building or ocean.
   */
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
