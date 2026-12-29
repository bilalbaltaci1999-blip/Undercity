// Exact world coordinate configuration: 12 km × 12 km = 144 km²
export const WORLD_SIZE = 12000;
export const WORLD_HALF = WORLD_SIZE / 2; // ±6000 m
export const CHUNK_SIZE = 500; // 500 m × 500 m per streaming cell
export const CHUNK_GRID = WORLD_SIZE / CHUNK_SIZE; // 24 × 24 = 576 chunks
export const WATER_LEVEL = -1.2;
export const COAST_BASE_Z = 3020;

// Canonical road deck geometry offsets shared by rendering, vehicles, player & NPCs
export const ROAD_CENTER_OFFSET = 0.12;
export const ROAD_SLAB_THICKNESS = 0.28;
export const ROAD_SURFACE_OFFSET = ROAD_CENTER_OFFSET + ROAD_SLAB_THICKNESS * 0.5; // +0.26 m exact asphalt top
export const SIDEWALK_HEIGHT_ABOVE_ROAD = 0.10; // sidewalk sits crisply 10 cm above asphalt
export const CURB_HEIGHT_ABOVE_ROAD = 0.12; // concrete curb lip sits 12 cm above asphalt




export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  const cx = Math.floor((x + WORLD_HALF) / CHUNK_SIZE);
  const cz = Math.floor((z + WORLD_HALF) / CHUNK_SIZE);
  return { cx, cz };
}

export function chunkCenter(cx: number, cz: number): { x: number; z: number } {
  return {
    x: cx * CHUNK_SIZE - WORLD_HALF + CHUNK_SIZE * 0.5,
    z: cz * CHUNK_SIZE - WORLD_HALF + CHUNK_SIZE * 0.5,
  };
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function isValidChunk(cx: number, cz: number): boolean {
  return cx >= 0 && cx < CHUNK_GRID && cz >= 0 && cz < CHUNK_GRID;
}

export function clampToWorld(v: number, margin = 80): number {
  const limit = WORLD_HALF - margin;
  return Math.max(-limit, Math.min(limit, v));
}

export function hash2D(ix: number, iz: number, seed = 1337): number {
  let h = Math.imul(ix ^ seed, 374761393) + Math.imul(iz ^ (seed * 7), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smoothValueNoise(x: number, z: number, scale: number, seed = 101): number {
  const sx = x / scale;
  const sz = z / scale;
  const ix = Math.floor(sx);
  const iz = Math.floor(sz);
  const fx = sx - ix;
  const fz = sz - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2D(x: number, z: number, baseScale: number, octaves = 3, seed = 101): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let scale = baseScale;
  for (let i = 0; i < octaves; i++) {
    value += smoothValueNoise(x, z, scale, seed + i * 73) * amp;
    norm += amp;
    amp *= 0.5;
    scale *= 0.5;
  }
  return value / norm;
}
