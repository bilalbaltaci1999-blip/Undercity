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
    // 1. Primary urban arterial grid (500 m spacing aligned cleanly across chunks)
    // Covers central metro from x = -2000..+2000, z = -2000..+2500
    const gridMinX = -2000;
    const gridMaxX = 2000;
    const gridMinZ = -2000;
    const gridMaxZ = 2500;
    const majorStep = 500;

    for (let x = gridMinX; x <= gridMaxX; x += majorStep) {
      for (let z = gridMinZ; z < gridMaxZ; z += majorStep) {
        // Leave Grand Park interior green (x=0, z=-1500..-1000)
        if (x === 0 && z === -1500) continue;
        const isMain = x === 0 || z === 0 || x === 500 || x === -500 || z === 500 || z === -500;
        const width = isMain ? 18 : 14;
        const lanes = isMain ? 4 : 2;
        this.addEdge(x, z, x, z + majorStep, width, lanes, 'arterial', true, true);
      }
    }

    for (let z = gridMinZ; z <= gridMaxZ; z += majorStep) {
      for (let x = gridMinX; x < gridMaxX; x += majorStep) {
        const isMain = z === 0 || z === 500 || z === -500 || z === 1000;
        const width = isMain ? 18 : 14;
        const lanes = isMain ? 4 : 2;
        this.addEdge(x, z, x + majorStep, z, width, lanes, 'arterial', true, true);
      }
    }

    // 2. Dense inner local streets (125 m / 250 m blocks inside core downtown/skyscrapers/financial/oldtown)
    const innerCoords = [-1000, -750, -500, -250, 0, 250, 500, 750, 1000];
    for (const x of innerCoords) {
      for (let z = -1000; z < 1000; z += 250) {
        if (x % 500 === 0 && z % 500 === 0 && z + 250 <= 1000) {
          this.addEdge(x, z, x, z + 250, 16, 4, 'arterial', true, true);
          this.addEdge(x, z + 250, x, z + 500, 16, 4, 'arterial', true, true);
        } else if (x % 500 !== 0) {
          this.addEdge(x, z, x, z + 250, 10.5, 2, 'street');
        }
      }
    }
    for (const z of innerCoords) {
      for (let x = -1000; x < 1000; x += 250) {
        if (z % 500 !== 0) {
          this.addEdge(x, z, x + 250, z, 10.5, 2, 'street');
        }
      }
    }

    // 3. Coastal Boulevard (connecting Airport, Beach, Nightlife, and Marina)
    const coastPts: WorldPoint[] = [
      { x: -3200, z: 2680 },
      { x: -2400, z: 2740 },
      { x: -1600, z: 2720 },
      { x: -1000, z: 2680 },
      { x: -500, z: 2740 },
      { x: 0, z: 2760 },
      { x: 500, z: 2760 },
      { x: 1000, z: 2740 },
      { x: 1500, z: 2740 },
      { x: 2000, z: 2760 },
      { x: 2600, z: 2700 },
    ];
    this.addPolyline(coastPts, 18, 4, 'coastal');

    // Vertical feeders to Coastline
    for (const x of [-1500, -1000, -500, 0, 500, 1000, 1500, 2000]) {
      const nearest = coastPts.find((p) => p.x === x);
      if (nearest) {
        this.addEdge(x, 2500, x, nearest.z, 14, 2, 'arterial', true, false);
      }
    }

    // 4. Outer Ring Highway (Çevre Otoyolu — 24-segment smooth beltway around R ≈ 2250..2550)
    const ringPts: WorldPoint[] = [];
    const ringCount = 24;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const rx = Math.cos(a) * 2350;
      const rz = Math.sin(a) * 2350;
      // Keep southern arc slightly inland from beach
      ringPts.push({ x: Math.round(rx), z: Math.round(Math.min(rz, 2320)) });
    }
    this.addPolyline(ringPts, 24, 6, 'highway', true);

    // Connect city grid edges directly to the Ring Highway
    const ringLinks: Array<[WorldPoint, WorldPoint]> = [
      [{ x: 0, z: -2000 }, ringPts[18]], // North
      [{ x: 2000, z: 0 }, ringPts[0]], // East
      [{ x: -2000, z: 0 }, ringPts[12]], // West
      [{ x: 0, z: 2000 }, ringPts[6]], // South
      [{ x: 1500, z: -1500 }, ringPts[21]], // NE
      [{ x: -1500, z: -1500 }, ringPts[15]], // NW
      [{ x: 1500, z: 1500 }, ringPts[3]], // SE
      [{ x: -1500, z: 1500 }, ringPts[9]], // SW
    ];
    for (const [p0, p1] of ringLinks) {
      this.addEdge(p0.x, p0.z, p1.x, p1.z, 20, 4, 'highway');
    }

    // 5. North Radial Highway + Winding Mountain Road up to z = -5000
    const mountainPts: WorldPoint[] = [{ x: 0, z: -2350 }];
    for (let z = -2650; z >= -4950; z -= 300) {
      mountainPts.push({
        x: Math.round(Math.sin(z * 0.0022) * 320),
        z,
      });
    }
    this.addPolyline(mountainPts, 14, 2, 'mountain');

    // 6. East Radial Highway -> Logistics, Industrial, Raceway, Forest & Eastern Outskirts
    this.addPolyline(
      [
        { x: 2350, z: 0 },
        { x: 2680, z: -320 },
        { x: 3450, z: -680 },
        { x: 4300, z: -680 },
        { x: 5100, z: -350 },
      ],
      20,
      4,
      'highway'
    );
    // Logistics & Industrial loop
    this.addPolyline(
      [
        { x: 2000, z: 1500 },
        { x: 2350, z: 1450 },
        { x: 2950, z: 1450 },
        { x: 3250, z: 700 },
        { x: 2680, z: -320 },
      ],
      16,
      4,
      'arterial'
    );
    // Branch north into Forest Reserve
    this.addPolyline(
      [
        { x: 3450, z: -1820 },
        { x: 3650, z: -2900 },
        { x: 3900, z: -3900 },
        { x: 2600, z: -4350 },
        { x: 320, z: -4450 },
      ],
      12,
      2,
      'mountain'
    );

    // 7. West Radial Highway -> Outlying Town (Batıkent) & Airport
    this.addPolyline(
      [
        { x: -2350, z: 0 },
        { x: -3100, z: -150 },
        { x: -3950, z: -350 },
        { x: -4950, z: -350 },
      ],
      20,
      4,
      'highway'
    );
    // Town local loop
    this.addPolyline(
      [
        { x: -3950, z: -350 },
        { x: -3950, z: -850 },
        { x: -4450, z: -850 },
        { x: -4450, z: 250 },
        { x: -3950, z: 250 },
        { x: -3950, z: -350 },
      ],
      11,
      2,
      'street'
    );
    // Highway to Airport terminal
    this.addPolyline(
      [
        { x: -2350, z: 1500 },
        { x: -2550, z: 1950 },
        { x: -2850, z: 2050 },
        { x: -3200, z: 2680 },
      ],
      18,
      4,
      'highway'
    );
    this.addEdge(-3950, 250, -3450, 1750, 14, 2, 'arterial');
    this.addEdge(-3450, 1750, -2550, 1950, 14, 2, 'arterial');

    // 8. Airport Main Runway (visual & drivable wide asphalt strip)
    this.addEdge(-3600, 2240, -2100, 2240, 48, 2, 'runway');

    // 9. Raceway Closed Asphalt Circuit at (3450, -1250)
    const racePts: WorldPoint[] = [];
    const raceSegs = 24;
    for (let i = 0; i < raceSegs; i++) {
      const a = (i / raceSegs) * Math.PI * 2;
      const rx = 3450 + Math.cos(a) * 460 + Math.cos(a * 2) * 85;
      const rz = -1250 + Math.sin(a) * 280;
      racePts.push({ x: Math.round(rx), z: Math.round(rz) });
    }
    this.addPolyline(racePts, 20, 4, 'race', true);
    // Pit lane entry connecting East Highway to Raceway
    this.addEdge(3450, -680, racePts[6].x, racePts[6].z, 16, 2, 'arterial');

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
}
