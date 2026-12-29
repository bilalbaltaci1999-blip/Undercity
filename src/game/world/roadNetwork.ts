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
    this.segments.push({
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
    });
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
    kind: RoadSegment['kind'],
    trafficLights = false
  ): void {
    for (let x = minX; x <= maxX; x += stepX) {
      for (let z = minZ; z < maxZ; z += stepZ) {
        this.addEdge(x, z, x, z + stepZ, width, lanes, kind, trafficLights, trafficLights);
      }
    }
    for (let z = minZ; z <= maxZ; z += stepZ) {
      for (let x = minX; x < maxX; x += stepX) {
        this.addEdge(x, z, x + stepX, z, width, lanes, kind, trafficLights, trafficLights);
      }
    }
  }

  private buildNetwork(): void {
    // 1. Central Metropolis Clean Dense Grid (ŞEHİR MERKEZİ)
    const cxMin = -1500;
    const cxMax = 1500;
    const czMin = -1250;
    const czMax = 1500;

    for (let x = cxMin; x <= cxMax; x += 250) {
      for (let z = czMin; z < czMax; z += 250) {
        // Leave clean stadium oval pad at (-950, 1250) with no dangling stub at (-1000, 1250)
        if (Math.hypot(x + 950, z + 125 - 1250) < 185) continue;
        // Split (-250, -250)->(-250, 0) at diagonal intersection (-250, -125)
        if (x === -250 && z === -250) {
          this.addEdge(-250, -250, -250, -125, 10.5, 2, 'street', false, true);
          this.addEdge(-250, -125, -250, 0, 10.5, 2, 'street', true, true);
          continue;
        }
        const isMain = x % 500 === 0;
        this.addEdge(x, z, x, z + 250, isMain ? 16 : 10.5, isMain ? 4 : 2, isMain ? 'arterial' : 'street', isMain, isMain);
      }
    }
    for (let z = czMin; z <= czMax; z += 250) {
      for (let x = cxMin; x < cxMax; x += 250) {
        // Exclude both segments touching (-1000, 1250) so no dangling stub pokes into the stadium wall
        if (Math.hypot(x + 125 + 950, z - 1250) < 185) continue;
        const isMain = z % 500 === 0;
        this.addEdge(x, z, x + 250, z, isMain ? 16 : 10.5, isMain ? 4 : 2, isMain ? 'arterial' : 'street', isMain, isMain);
      }
    }

    // Two clean diagonal grand boulevards breaking up downtown uniformity
    this.addPolyline(
      [
        { x: -1500, z: -1250 },
        { x: -1000, z: -750 },
        { x: -500, z: -250 },
        { x: -250, z: -125 },
        { x: 0, z: 0 },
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
      ],
      18,
      4,
      'arterial'
    );

    // 2. Sweeping Arched Inner Island Expressway (iconic curved ring around Downtown!)
    const archedRing: WorldPoint[] = [
      { x: -1780, z: -1450 },
      { x: -1050, z: -1820 },
      { x: -350, z: -1950 },
      { x: 0, z: -1935 },
      { x: 420, z: -1920 },
      { x: 1180, z: -1750 },
      { x: 1850, z: -1350 },
      { x: 2250, z: -720 },
      { x: 2450, z: 0 },
      { x: 2420, z: 720 },
      { x: 2150, z: 1520 },
      { x: 1650, z: 1980 },
      { x: 920, z: 2120 },
      { x: 0, z: 2050 },
      { x: -950, z: 1950 },
      { x: -1650, z: 1650 },
      { x: -1920, z: 950 },
      { x: -1780, z: 150 },
      { x: -1720, z: -650 },
      { x: -1780, z: -1450 },
    ];
    this.addPolyline(archedRing, 24, 6, 'highway');

    // Connect Central Grid cleanly into the Arched Expressway
    const innerLinks: Array<[WorldPoint, WorldPoint]> = [
      [{ x: 0, z: -1250 }, { x: 0, z: -1935 }],
      [{ x: -1000, z: -1250 }, { x: -1050, z: -1820 }],
      [{ x: 1000, z: -1250 }, { x: 1180, z: -1750 }],
      [{ x: 1500, z: 0 }, { x: 2450, z: 0 }],
      [{ x: 1500, z: 750 }, { x: 2420, z: 720 }],
      [{ x: 1500, z: 1500 }, { x: 2150, z: 1520 }],
      [{ x: 0, z: 1500 }, { x: 0, z: 2050 }],
      [{ x: -1500, z: 0 }, { x: -1780, z: 150 }],
      [{ x: -1500, z: -750 }, { x: -1720, z: -650 }],
      [{ x: -1500, z: 750 }, { x: -1920, z: 950 }],
    ];
    for (const [a, b] of innerLinks) {
      this.addEdge(a.x, a.z, b.x, b.z, 18, 4, 'highway');
    }

    // 3. West International Airport (HAVALİMANI — Twin Parallel Runways + Connected Taxiways & Perimeter Loop!)
    this.addPolyline(
      [
        { x: -4520, z: -720 },
        { x: -4450, z: -720 },
        { x: -3580, z: -720 },
        { x: -2720, z: -720 },
        { x: -2640, z: -720 },
      ],
      44,
      2,
      'runway'
    ); // North Runway
    this.addPolyline(
      [
        { x: -4520, z: -320 },
        { x: -4450, z: -320 },
        { x: -3580, z: -320 },
        { x: -2720, z: -320 },
        { x: -2640, z: -320 },
      ],
      44,
      2,
      'runway'
    ); // South Runway
    // Taxiway connectors & Terminal Loop (fully connected to north & south perimeter loop!)
    this.addEdge(-4450, -720, -4450, -320, 22, 2, 'arterial');
    this.addEdge(-3580, -720, -3580, -320, 22, 2, 'arterial');
    this.addEdge(-2720, -720, -2720, -320, 22, 2, 'arterial');
    this.addEdge(-3580, -1020, -3580, -720, 18, 2, 'arterial');
    this.addEdge(-3580, -320, -3650, 160, 18, 2, 'arterial');
    this.addPolyline(
      [
        { x: -4680, z: -1020 },
        { x: -3580, z: -1020 },
        { x: -2600, z: -1020 },
        { x: -2520, z: -60 },
        { x: -2650, z: 160 },
        { x: -3650, z: 160 },
        { x: -4580, z: 160 },
        { x: -4750, z: -480 },
        { x: -4680, z: -1020 },
      ],
      16,
      4,
      'arterial'
    );
    // Grand Highway Bridges crossing the winding West River into Downtown!
    this.addEdge(-2520, -60, -1720, -650, 20, 4, 'highway');
    this.addEdge(-2650, 160, -1780, 150, 22, 4, 'highway');
    this.addEdge(-2600, -1020, -1780, -1450, 20, 4, 'highway');

    // 4. Southwest Harbor & Port Docklands (LİMAN) + West Town Grid
    this.addRectGrid(-3220, -2080, 1920, 2600, 380, 340, 14, 2, 'street');
    this.addRectGrid(-4150, -3150, 580, 1340, 500, 380, 13, 2, 'street');
    // Port -> Airport & West Coast highway links
    this.addEdge(-3220, 1920, -3650, 1340, 18, 4, 'highway');
    this.addEdge(-3650, 580, -3650, 160, 18, 4, 'highway');
    this.addEdge(-4150, 960, -4780, 880, 16, 4, 'arterial');
    // Grand Harbor Highway Bridges east across SW Bay straight to Downtown & South Beach!
    this.addEdge(-2080, 1920, -1650, 1650, 22, 4, 'highway');
    this.addEdge(-2080, 2600, -1250, 2650, 20, 4, 'highway');
    this.addEdge(-3150, 960, -1920, 950, 20, 4, 'highway');

    // 5. East Motorsport Raceway Complex (YARIŞ PİSTİ)
    const racePts: WorldPoint[] = [];
    const raceSegs = 28;
    for (let i = 0; i < raceSegs; i++) {
      const a = (i / raceSegs) * Math.PI * 2;
      const rx = 3750 + Math.cos(a) * 620 + Math.cos(a * 2) * 140;
      const rz = -380 + Math.sin(a) * 410 + Math.sin(a * 3) * 65;
      racePts.push({ x: Math.round(rx), z: Math.round(rz) });
    }
    this.addPolyline(racePts, 20, 4, 'race', true);
    // Raceway access links into East Expressway
    this.addEdge(2450, 0, racePts[14].x, racePts[14].z, 18, 4, 'arterial');
    this.addEdge(2250, -720, racePts[18].x, racePts[18].z, 16, 2, 'arterial');

    // 6. Southeast Logistics & Warehouse District (DEPO BÖLGESİ — exact 350m grid multiple 860..1910)
    this.addRectGrid(2650, 4050, 860, 1910, 350, 350, 14, 2, 'street');
    this.addEdge(2420, 720, 2650, 860, 18, 4, 'highway');
    this.addEdge(2150, 1520, 2650, 1560, 18, 4, 'highway');
    this.addEdge(3350, 860, racePts[8].x, racePts[8].z, 16, 2, 'arterial');

    // 7. South Golden Beach Boulevard (GÜNEY PLAJI) + Scenic Wooden Beach Piers
    const beachPts: WorldPoint[] = [
      { x: -1250, z: 2650 },
      { x: -550, z: 2740 },
      { x: 150, z: 2720 },
      { x: 950, z: 2680 },
      { x: 1750, z: 2580 },
      { x: 2550, z: 2420 },
      { x: 3350, z: 2220 },
      { x: 4050, z: 1920 },
    ];
    this.addPolyline(beachPts, 18, 4, 'coastal');
    this.addEdge(0, 2050, 150, 2720, 16, 4, 'arterial');
    this.addEdge(920, 2120, 950, 2680, 14, 2, 'arterial');
    this.addEdge(-950, 1950, -1250, 2650, 14, 2, 'arterial');
    this.addEdge(1650, 1980, 1750, 2580, 14, 2, 'arterial');
    // Beach Boardwalk Piers jutting into southern turquoise surf!
    this.addEdge(150, 2720, 150, 3080, 10, 2, 'coastal');
    this.addEdge(-550, 2740, -680, 3050, 10, 2, 'coastal');

    // 8. Complete Outer Island Coastal Ring Highway & Scenic Mountain Passes
    const outerLoop: WorldPoint[] = [
      { x: 4050, z: 1920 },
      { x: 4650, z: 1120 },
      { x: 4850, z: 120 },
      { x: 4680, z: -980 },
      { x: 4120, z: -1820 },
      { x: 3350, z: -2650 }, // NE Desert Canyon skirt
      { x: 2350, z: -3320 },
      { x: 1250, z: -3650 }, // East of Crater Lake
      { x: 0, z: -3820 }, // North rim of Crater Lake
      { x: -1150, z: -3680 }, // KIZIL KANYON mountain pass
      { x: -2350, z: -3150 },
      { x: -3480, z: -2350 },
      { x: -4580, z: -1650 },
      { x: -4980, z: -480 }, // Far West Airport Coast
      { x: -4780, z: 880 },
      { x: -4250, z: 1920 },
      { x: -3220, z: 1920 },
    ];
    this.addPolyline(outerLoop, 16, 2, 'mountain');

    // Central North Scenic Highway straight up from snapped ring node (0, -1935) to Crater Lake (0, -2860)
    this.addPolyline(
      [
        { x: 0, z: -1935 },
        { x: 120, z: -2420 },
        { x: 0, z: -2860 }, // South shore of Crater Lake
      ],
      16,
      2,
      'highway'
    );
    // Crater Lake loop hugging the turquoise water rim!
    this.addPolyline(
      [
        { x: 0, z: -2860 },
        { x: -520, z: -3120 },
        { x: -520, z: -3560 },
        { x: 0, z: -3820 },
        { x: 520, z: -3560 },
        { x: 520, z: -3120 },
        { x: 0, z: -2860 },
      ],
      12,
      2,
      'mountain'
    );

    // East Forest & NE Desert Canyon connector roads
    this.addPolyline(
      [
        { x: 1850, z: -1350 },
        { x: 1680, z: -2250 },
        { x: 1250, z: -3650 },
      ],
      14,
      2,
      'mountain'
    );
    this.addPolyline(
      [
        { x: 1850, z: -1350 },
        { x: 2950, z: -1480 },
        { x: 4120, z: -1820 },
      ],
      16,
      2,
      'arterial'
    );
    // NW KIZIL KANYON scenic pass linking Airport <-> Mountains <-> Villas
    this.addPolyline(
      [
        { x: -2600, z: -1020 },
        { x: -2450, z: -2150 },
        { x: -2350, z: -3150 },
      ],
      14,
      2,
      'mountain'
    );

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
