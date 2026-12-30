import { GRAPHICS_PROFILES, GraphicsConfig, GraphicsQuality } from '../types';

export type ShadowLevel = 'off' | 'low' | 'medium' | 'high';
export type ReflectionLevel = 'off' | 'studio' | 'sky';

export interface GraphicsSettings {
  renderScale: number; // multiplier on the profile's device pixel ratio
  shadows: ShadowLevel;
  reflections: ReflectionLevel;
  viewDistance: number; // fog / far-plane multiplier
  msaa: 0 | 2 | 4; // used while post-processing is on
  bloom: boolean;
  postProcessing: boolean;
  textureFiltering: 1 | 4 | 8; // anisotropic filtering level
  lensEffect: boolean;
}

const STORAGE_KEY = 'undercity_gfx_v1';

const PROFILE_DEFAULTS: Record<GraphicsQuality, GraphicsSettings> = {
  low: { renderScale: 1, shadows: 'off', reflections: 'studio', viewDistance: 1, msaa: 0, bloom: false, postProcessing: false, textureFiltering: 1, lensEffect: false },
  medium: { renderScale: 1, shadows: 'medium', reflections: 'studio', viewDistance: 1, msaa: 2, bloom: false, postProcessing: true, textureFiltering: 4, lensEffect: false },
  high: { renderScale: 1, shadows: 'high', reflections: 'studio', viewDistance: 1, msaa: 4, bloom: true, postProcessing: true, textureFiltering: 4, lensEffect: false },
  ultra: { renderScale: 1, shadows: 'high', reflections: 'studio', viewDistance: 1, msaa: 4, bloom: true, postProcessing: true, textureFiltering: 8, lensEffect: true },
};

const SHADOW_SIZES: Record<Exclude<ShadowLevel, 'off'>, number> = { low: 512, medium: 1024, high: 2048 };

/** Keeps only known keys with valid values, so a stale or hand-edited save cannot break rendering. */
function sanitize(raw: unknown): Partial<GraphicsSettings> {
  const out: Partial<GraphicsSettings> = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if ([0.6, 0.8, 1].includes(r.renderScale as number)) out.renderScale = r.renderScale as number;
  if (['off', 'low', 'medium', 'high'].includes(r.shadows as string)) out.shadows = r.shadows as ShadowLevel;
  if (['off', 'studio', 'sky'].includes(r.reflections as string)) out.reflections = r.reflections as ReflectionLevel;
  if ([0.7, 1, 1.25].includes(r.viewDistance as number)) out.viewDistance = r.viewDistance as number;
  if ([0, 2, 4].includes(r.msaa as number)) out.msaa = r.msaa as 0 | 2 | 4;
  if (typeof r.bloom === 'boolean') out.bloom = r.bloom;
  if (typeof r.postProcessing === 'boolean') out.postProcessing = r.postProcessing;
  if ([1, 4, 8].includes(r.textureFiltering as number)) out.textureFiltering = r.textureFiltering as 1 | 4 | 8;
  if (typeof r.lensEffect === 'boolean') out.lensEffect = r.lensEffect;
  return out;
}

export function loadGraphicsOverrides(): Partial<GraphicsSettings> {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function saveGraphicsOverrides(overrides: Partial<GraphicsSettings>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // private mode / quota: settings simply stay for this session
  }
}

export function resolveGraphicsSettings(
  quality: GraphicsQuality,
  overrides: Partial<GraphicsSettings>
): GraphicsSettings {
  return { ...PROFILE_DEFAULTS[quality], ...overrides };
}

/** The profile config with the user's per-option overrides applied. */
export function effectiveConfig(quality: GraphicsQuality, s: GraphicsSettings): GraphicsConfig {
  const base = GRAPHICS_PROFILES[quality];
  return {
    ...base,
    shadows: s.shadows !== 'off',
    shadowMapSize:
      s.shadows === 'off'
        ? base.shadowMapSize
        : quality === 'ultra' && s.shadows === 'high'
          ? base.shadowMapSize
          : SHADOW_SIZES[s.shadows],
    fogNear: base.fogNear * s.viewDistance,
    fogFar: base.fogFar * s.viewDistance,
    // Never pull the far plane closer than the profile: the sky dome sits far out.
    cameraFar: base.cameraFar * Math.max(1, s.viewDistance),
  };
}
