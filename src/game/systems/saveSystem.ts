import {
  ACCENT_SWATCHES,
  AccentColorId,
  CharacterAppearance,
  DEFAULT_APPEARANCE,
  DistrictId,
  GraphicsQuality,
  OUTFIT_PRESETS,
  OutfitPresetId,
} from '../types';

export const SAVE_STORAGE_KEY = 'undercity_save_v2';
export const SAVE_BACKUP_KEY = 'undercity_save_v2_backup';
export const SAVE_VERSION = 2;

export interface SaveDataV2 {
  version: number;
  savedAt: number;
  cash: number;
  reputation: number;
  health: number;
  discoveredDistricts: DistrictId[];
  completedMissionIds: string[];
  claimedRewardIds: string[]; // Anti-double-reward idempotency ledger
  ownedItemIds: string[];
  ownedPropertyIds: string[];
  completedEventCount: number;
  crimeCount: number;
  bestRaceLap: number | null;
  appearance: CharacterAppearance;
  settings: {
    quality: GraphicsQuality | null;
    muted: boolean;
    masterVolume: number;
    sfxVolume: number;
    ambienceVolume: number;
    autoTime: boolean;
    skipIntroAuto: boolean;
    voiceEnabled: boolean;
    subtitlesEnabled: boolean;
    voiceVolume: number;
  };
}

export function sanitizeAppearance(raw: unknown): CharacterAppearance {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_APPEARANCE };
  }
  const obj = raw as Partial<CharacterAppearance>;
  const nameRaw = typeof obj.displayName === 'string' ? obj.displayName.trim() : '';
  const displayName = nameRaw.length > 0 ? nameRaw.slice(0, 24) : DEFAULT_APPEARANCE.displayName;
  const outfitId: OutfitPresetId = OUTFIT_PRESETS.some((p) => p.id === obj.outfitId)
    ? (obj.outfitId as OutfitPresetId)
    : DEFAULT_APPEARANCE.outfitId;
  const accentId: AccentColorId = ACCENT_SWATCHES.some((a) => a.id === obj.accentId)
    ? (obj.accentId as AccentColorId)
    : DEFAULT_APPEARANCE.accentId;
  const sunglasses = typeof obj.sunglasses === 'boolean' ? obj.sunglasses : DEFAULT_APPEARANCE.sunglasses;
  return { displayName, outfitId, accentId, sunglasses };
}

export function createDefaultSave(): SaveDataV2 {
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    cash: 1250,
    reputation: 0,
    health: 100,
    discoveredDistricts: ['downtown'],
    completedMissionIds: [],
    claimedRewardIds: [],
    ownedItemIds: [],
    ownedPropertyIds: [],
    completedEventCount: 0,
    crimeCount: 0,
    bestRaceLap: null,
    appearance: { ...DEFAULT_APPEARANCE },
    settings: {
      quality: null,
      muted: false,
      masterVolume: 0.8,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
      autoTime: true,
      skipIntroAuto: false,
      voiceEnabled: true,
      subtitlesEnabled: true,
      voiceVolume: 0.92,
    },
  };
}

function sanitizeStringArray(value: unknown, maxLen = 300): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length && out.length < maxLen; i++) {
    const item = value[i];
    if (typeof item === 'string' && item.length > 0 && item.length <= 80 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function parseAndValidateSave(
  raw: string,
  defaults: SaveDataV2
): { data: SaveDataV2; migrated: boolean } | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveDataV2> & { settings?: Partial<SaveDataV2['settings']> };
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    const q = parsed.settings?.quality;
    const validQuality: GraphicsQuality | null =
      q === 'low' || q === 'medium' || q === 'high' || q === 'ultra' ? q : null;

    const merged: SaveDataV2 = {
      version: SAVE_VERSION,
      savedAt: clampFinite(parsed.savedAt, 0, Date.now() + 24 * 60 * 60 * 1000, Date.now()),
      cash: Math.round(clampFinite(parsed.cash, 0, 99_999_999, defaults.cash)),
      reputation: Math.round(clampFinite(parsed.reputation, 0, 9_999_999, defaults.reputation)),
      health: Math.round(clampFinite(parsed.health, 10, 100, defaults.health)),
      discoveredDistricts: Array.from(
        new Set(['downtown', ...sanitizeStringArray(parsed.discoveredDistricts, 40)])
      ) as DistrictId[],
      completedMissionIds: sanitizeStringArray(parsed.completedMissionIds, 200),
      claimedRewardIds: sanitizeStringArray(parsed.claimedRewardIds, 600),
      ownedItemIds: sanitizeStringArray(parsed.ownedItemIds, 200),
      ownedPropertyIds: sanitizeStringArray(parsed.ownedPropertyIds, 50),
      completedEventCount: Math.round(clampFinite(parsed.completedEventCount, 0, 999_999, 0)),
      crimeCount: Math.round(clampFinite(parsed.crimeCount, 0, 999_999, 0)),
      bestRaceLap:
        typeof parsed.bestRaceLap === 'number' && Number.isFinite(parsed.bestRaceLap) && parsed.bestRaceLap > 1
          ? Number(parsed.bestRaceLap.toFixed(2))
          : null,
      appearance: sanitizeAppearance(parsed.appearance),
      settings: {
        quality: validQuality,
        muted: Boolean(parsed.settings?.muted),
        masterVolume: clampFinite(parsed.settings?.masterVolume, 0, 1, 0.8),
        sfxVolume: clampFinite(parsed.settings?.sfxVolume, 0, 1, 0.85),
        ambienceVolume: clampFinite(parsed.settings?.ambienceVolume, 0, 1, 0.65),
        autoTime: parsed.settings?.autoTime !== false,
        skipIntroAuto: Boolean(parsed.settings?.skipIntroAuto),
        voiceEnabled: parsed.settings?.voiceEnabled !== false,
        subtitlesEnabled: parsed.settings?.subtitlesEnabled !== false,
        voiceVolume: clampFinite(parsed.settings?.voiceVolume, 0, 1, 0.92),
      },
    };

    const migrated = (parsed.version ?? 1) < SAVE_VERSION;
    return { data: merged, migrated };
  } catch {
    return null;
  }
}

/**
 * Loads and validates save data from localStorage.
 * Recovers from SAVE_BACKUP_KEY if the primary entry is corrupted.
 * Migrates legacy v1 keys without deleting existing progress.
 */
export function loadSaveData(): { data: SaveDataV2; recovered: boolean; migrated: boolean } {
  const defaults = createDefaultSave();
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (raw) {
      const primary = parseAndValidateSave(raw, defaults);
      if (primary) {
        return { data: primary.data, recovered: false, migrated: primary.migrated };
      }
      // Primary entry corrupted — attempt automatic recovery from backup snapshot
      const backupRaw = localStorage.getItem(SAVE_BACKUP_KEY);
      if (backupRaw) {
        const backup = parseAndValidateSave(backupRaw, defaults);
        if (backup) {
          return { data: backup.data, recovered: true, migrated: backup.migrated };
        }
      }
      return { data: defaults, recovered: true, migrated: false };
    }

    // Check backup before falling back to legacy v1 or defaults
    const backupRaw = localStorage.getItem(SAVE_BACKUP_KEY);
    if (backupRaw) {
      const backup = parseAndValidateSave(backupRaw, defaults);
      if (backup) {
        return { data: backup.data, recovered: true, migrated: backup.migrated };
      }
    }

    // Non-destructive migration from legacy v1 keys
    let migrated = false;
    const legacyDiscovered = localStorage.getItem('undercity_discovered_v1');
    if (legacyDiscovered) {
      try {
        const arr = JSON.parse(legacyDiscovered);
        const list = sanitizeStringArray(arr) as DistrictId[];
        if (list.length > 0) {
          defaults.discoveredDistricts = Array.from(new Set(['downtown', ...list]));
          migrated = true;
        }
      } catch {
        // ignore corrupt legacy entry
      }
    }
    const legacyLap = parseFloat(localStorage.getItem('undercity_best_lap_v1') ?? '');
    if (Number.isFinite(legacyLap) && legacyLap > 1) {
      defaults.bestRaceLap = Number(legacyLap.toFixed(2));
      migrated = true;
    }
    const legacyQuality = localStorage.getItem('undercity_quality_v1');
    if (legacyQuality === 'low' || legacyQuality === 'medium' || legacyQuality === 'high' || legacyQuality === 'ultra') {
      defaults.settings.quality = legacyQuality;
      migrated = true;
    }
    const legacySkip = localStorage.getItem('undercity_skip_intro_v1');
    if (legacySkip === '1') {
      defaults.settings.skipIntroAuto = true;
      migrated = true;
    }
    return { data: defaults, recovered: false, migrated };
  } catch {
    return { data: defaults, recovered: true, migrated: false };
  }
}

let writeInFlight = false;

/**
 * Safely persists save data, preserves the previous valid snapshot as a backup,
 * and verifies readback so UI only reports saved when confirmed.
 */
export function persistSaveData(data: SaveDataV2): { ok: boolean; savedAt: number } {
  // Never report success for a write that was skipped. The settings UI uses
  // this result as a confirmation, so a concurrent save must fail explicitly.
  if (writeInFlight) {
    return { ok: false, savedAt: data.savedAt };
  }
  writeInFlight = true;
  const savedAt = Date.now();
  try {
    // Rotate last known good save into backup before overwriting primary key
    const existingRaw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (existingRaw && parseAndValidateSave(existingRaw, createDefaultSave()) !== null) {
      localStorage.setItem(SAVE_BACKUP_KEY, existingRaw);
    }

    // Normalize runtime data before writing, even if a caller passes malformed values.
    const normalized = parseAndValidateSave(JSON.stringify(data), createDefaultSave());
    if (!normalized) return { ok: false, savedAt };
    const payload: SaveDataV2 = {
      ...normalized.data,
      version: SAVE_VERSION,
      savedAt,
    };
    const serialized = JSON.stringify(payload);
    localStorage.setItem(SAVE_STORAGE_KEY, serialized);
    // Keep legacy keys in sync gently for backwards safety
    localStorage.setItem('undercity_discovered_v1', JSON.stringify(payload.discoveredDistricts));
    if (payload.bestRaceLap !== null) {
      localStorage.setItem('undercity_best_lap_v1', String(payload.bestRaceLap));
    }
    if (payload.settings.quality) {
      localStorage.setItem('undercity_quality_v1', payload.settings.quality);
    }
    localStorage.setItem('undercity_skip_intro_v1', payload.settings.skipIntroAuto ? '1' : '0');

    // Readback verification
    const verify = localStorage.getItem(SAVE_STORAGE_KEY);
    // Compare the complete payload, not just its length: equal-length corruption
    // must not be mistaken for a successful save.
    const ok = verify === serialized;
    return { ok, savedAt };
  } catch {
    return { ok: false, savedAt };
  } finally {
    writeInFlight = false;
  }
}
