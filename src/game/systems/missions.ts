import { ActiveMissionHud, MissionDef, MissionHudItem, MissionStatus } from '../types';

export const MISSION_DEFS: MissionDef[] = [
  {
    id: 'm-welcome-drive',
    title: 'İlk Tur: Şehir Merkezi',
    category: 'story',
    summary: 'Merkez Garaj irtibatıyla buluş ve Korsan Galerisine uğrayıp rotanı belirle.',
    giverName: 'Kerem',
    startX: 42,
    startZ: -38,
    rewardCash: 900,
    rewardRep: 80,
    steps: [
      { id: 's1', type: 'talk', label: 'Merkez Garaj noktasındaki irtibata ulaş', x: 42, z: -38, radius: 24 },
      { id: 's2', type: 'reach', label: 'Korsan Auto & Moto Galerisine git', x: -360, z: 960, radius: 34 },
      { id: 's3', type: 'reach', label: 'Şehir Merkezi meydanına geri dön', x: 0, z: 12, radius: 32 },
    ],
  },
  {
    id: 'm-harbor-express',
    title: 'Liman Kuryesi',
    category: 'delivery',
    summary: 'Merkezden acil paketi al, zaman dolmadan Liman iskelesine teslim et.',
    giverName: 'Selin',
    startX: 3250,
    startZ: 1380,
    rewardCash: 1650,
    rewardRep: 140,
    requiresMissionId: 'm-welcome-drive',
    repeatable: true,
    steps: [
      { id: 's1', type: 'pickup', label: 'Merkez paket teslim noktasından yükü al', x: 28, z: 24, radius: 26 },
      { id: 's2', type: 'deliver', label: 'Yükü Liman iskelesine ulaştır', x: -2520, z: 2220, radius: 42, timerSec: 210 },
    ],
  },
  {
    id: 'm-airport-run',
    title: 'Pist Zamanı',
    category: 'street',
    summary: 'Havalimanı Terminaline yüksek hızda ulaş ve dönüş hattını tamamla.',
    giverName: 'Mert',
    startX: 1120,
    startZ: 160,
    rewardCash: 2200,
    rewardRep: 185,
    requiresMissionId: 'm-welcome-drive',
    repeatable: true,
    steps: [
      { id: 's1', type: 'reach', label: 'UNDERCITY Modifiye Atölyesinden çıkış yap', x: 1120, z: 160, radius: 34 },
      { id: 's2', type: 'deliver', label: 'Havalimanı Terminaline zamanında ulaş', x: -3320, z: -500, radius: 52, timerSec: 260 },
    ],
  },
  {
    id: 'm-coastal-tour',
    title: 'Sahil Hattı Keşfi',
    category: 'exploration',
    summary: 'Güney Plajı, Stadyum ve Doğu Pisti güzergâhını gezerek şehir bilgisini artır.',
    giverName: 'Ayşe',
    startX: 180,
    startZ: 2740,
    rewardCash: 1850,
    rewardRep: 160,
    minDiscovered: 2,
    steps: [
      { id: 's1', type: 'reach', label: 'Güney Plajı İskelesine uğra', x: 180, z: 2740, radius: 42 },
      { id: 's2', type: 'reach', label: 'UNDERCITY Stadyumu çevresini kontrol et', x: -950, z: 1250, radius: 48 },
      { id: 's3', type: 'reach', label: 'Doğu Pisti Padok alanına ulaş', x: 3750, z: -160, radius: 52 },
    ],
  },
  {
    id: 'm-canyon-signal',
    title: 'Krater Gölü Sinyali',
    category: 'story',
    summary: 'Kuzey dağ yollarından Krater Gölü seyir noktasına ulaş ve şifreli paketi al.',
    giverName: 'Kerem',
    startX: 0,
    startZ: -2860,
    rewardCash: 2900,
    rewardRep: 240,
    requiresMissionId: 'm-coastal-tour',
    steps: [
      { id: 's1', type: 'pickup', label: 'Krater Gölü seyir noktasındaki sinyali al', x: 0, z: -2860, radius: 46 },
      { id: 's2', type: 'deliver', label: 'Depo Bölgesi garajına teslim et', x: 3250, z: 1380, radius: 48, timerSec: 320 },
    ],
  },
  {
    id: 'm-logistics-loop',
    title: 'Depo Ekspres Hattı',
    category: 'delivery',
    summary: 'Sanayi bölgesinden alınan kargoyu Galeriye sağlam biçimde teslim et.',
    giverName: 'Selin',
    startX: 3250,
    startZ: 1380,
    rewardCash: 1400,
    rewardRep: 115,
    repeatable: true,
    steps: [
      { id: 's1', type: 'pickup', label: 'Depo Bölgesi kargo rampasına git', x: 3205, z: 1345, radius: 36 },
      { id: 's2', type: 'deliver', label: 'Kargoyu Merkez Garaj önüne bırak', x: 42, z: -38, radius: 38, timerSec: 220 },
    ],
  },
  {
    id: 'm-night-coast-express',
    title: 'Gece Vardiyası: Sahil Ekspresi',
    category: 'delivery',
    summary: 'Gece teslimatını Modifiye Atölyesinden başlat, sahil deposundan paketi al ve Liman iskelesine süre dolmadan ulaştır.',
    giverName: 'Mert',
    startX: 1120,
    startZ: 160,
    rewardCash: 2750,
    rewardRep: 210,
    requiresMissionId: 'm-welcome-drive',
    repeatable: true,
    steps: [
      { id: 's1', type: 'reach', label: 'Modifiye Atölyesindeki gece vardiyasını başlat', x: 1120, z: 160, radius: 36 },
      { id: 's2', type: 'pickup', label: 'Güney Plajı teslimat deposundan paketi al', x: 240, z: 2635, radius: 44 },
      { id: 's3', type: 'deliver', label: 'Paketi Liman iskelesine süre dolmadan ulaştır', x: -2520, z: 2220, radius: 48, timerSec: 360 },
    ],
  },
  {
    id: 'm-city-landmark-tour',
    title: 'Şehrin Nabzı',
    category: 'exploration',
    summary: 'Şehrin üç önemli noktasını ziyaret ederek UNDERCITY hakkında daha fazla bilgi topla.',
    giverName: 'Ayşe',
    startX: 240,
    startZ: 2635,
    rewardCash: 2100,
    rewardRep: 175,
    minDiscovered: 4,
    steps: [
      { id: 's1', type: 'reach', label: 'Güney Plajı İskelesinden keşfe başla', x: 180, z: 2740, radius: 44 },
      { id: 's2', type: 'reach', label: 'UNDERCITY Stadyumu çevresini ziyaret et', x: -950, z: 1250, radius: 50 },
      { id: 's3', type: 'reach', label: 'Doğu Pisti Padok alanına ulaş ve keşfi tamamla', x: 3750, z: -160, radius: 54 },
    ],
  },
];

export interface MissionStepResult {
  completedMission?: MissionDef;
  advancedStep?: { mission: MissionDef; stepLabel: string; targetX: number; targetZ: number };
  failedMission?: MissionDef;
}

export class MissionSystem {
  private readonly completedIds: Set<string>;
  private readonly failedIds = new Set<string>();
  private readonly cancelledIds = new Set<string>();
  private activeId: string | null = null;
  private stepIndex = 0;
  private stepTimeLeft: number | null = null;
  private completionCounter = 0;

  constructor(completedMissionIds: string[]) {
    this.completedIds = new Set(completedMissionIds);
    this.completionCounter = this.completedIds.size;
  }

  public getCompletedIds(): string[] {
    return Array.from(this.completedIds);
  }

  public getCompletedCount(): number {
    return this.completionCounter;
  }

  public getActiveMissionId(): string | null {
    return this.activeId;
  }

  public getStatus(def: MissionDef, discoveredCount: number): MissionStatus {
    if (this.activeId === def.id) return 'active';
    if (this.completedIds.has(def.id) && !def.repeatable) return 'completed';
    if (def.requiresMissionId && !this.completedIds.has(def.requiresMissionId)) return 'locked';
    if (def.minDiscovered && discoveredCount < def.minDiscovered) return 'locked';
    if (this.failedIds.has(def.id)) return 'failed';
    if (this.cancelledIds.has(def.id)) return 'cancelled';
    return 'available';
  }

  public startMission(id: string, discoveredCount: number): {
    ok: boolean;
    message: string;
    mission?: MissionDef;
    firstStep?: MissionDef['steps'][0];
  } {
    const def = MISSION_DEFS.find((m) => m.id === id);
    if (!def) return { ok: false, message: 'Görev bulunamadı.' };
    if (this.activeId) {
      return { ok: false, message: 'Önce mevcut görevi tamamla veya iptal et.' };
    }
    const status = this.getStatus(def, discoveredCount);
    if (status === 'locked') {
      return { ok: false, message: 'Bu görev henüz açılmadı.' };
    }
    if (status === 'completed' && !def.repeatable) {
      return { ok: false, message: 'Bu görev zaten tamamlandı.' };
    }
    this.failedIds.delete(def.id);
    this.cancelledIds.delete(def.id);
    this.activeId = def.id;
    this.stepIndex = 0;
    const first = def.steps[0];
    this.stepTimeLeft = first.timerSec ?? null;
    return {
      ok: true,
      message: `${def.title} başladı.`,
      mission: def,
      firstStep: first,
    };
  }

  public cancelActiveMission(): { ok: boolean; missionTitle?: string } {
    if (!this.activeId) return { ok: false };
    const def = MISSION_DEFS.find((m) => m.id === this.activeId);
    this.cancelledIds.add(this.activeId);
    this.activeId = null;
    this.stepIndex = 0;
    this.stepTimeLeft = null;
    return { ok: true, missionTitle: def?.title };
  }

  public update(dt: number, px: number, pz: number): MissionStepResult {
    if (!this.activeId) return {};
    const def = MISSION_DEFS.find((m) => m.id === this.activeId);
    if (!def) {
      this.activeId = null;
      return {};
    }
    const step = def.steps[this.stepIndex];
    if (!step) {
      this.activeId = null;
      return {};
    }

    if (this.stepTimeLeft !== null) {
      this.stepTimeLeft -= dt;
      if (this.stepTimeLeft <= 0) {
        this.failedIds.add(def.id);
        this.activeId = null;
        this.stepIndex = 0;
        this.stepTimeLeft = null;
        return { failedMission: def };
      }
    }

    const dist = Math.hypot(px - step.x, pz - step.z);
    if (dist <= step.radius) {
      this.stepIndex++;
      if (this.stepIndex >= def.steps.length) {
        // Completed mission!
        this.completedIds.add(def.id);
        this.completionCounter++;
        this.activeId = null;
        this.stepIndex = 0;
        this.stepTimeLeft = null;
        return { completedMission: def };
      } else {
        const next = def.steps[this.stepIndex];
        this.stepTimeLeft = next.timerSec ?? null;
        return {
          advancedStep: {
            mission: def,
            stepLabel: next.label,
            targetX: next.x,
            targetZ: next.z,
          },
        };
      }
    }

    return {};
  }

  public getActiveHud(px: number, pz: number): ActiveMissionHud | null {
    if (!this.activeId) return null;
    const def = MISSION_DEFS.find((m) => m.id === this.activeId);
    if (!def) return null;
    const step = def.steps[this.stepIndex];
    if (!step) return null;
    return {
      id: def.id,
      title: def.title,
      stepIndex: this.stepIndex,
      stepCount: def.steps.length,
      stepLabel: step.label,
      targetX: step.x,
      targetZ: step.z,
      distanceM: Math.round(Math.hypot(px - step.x, pz - step.z)),
      timeLeftSec: this.stepTimeLeft !== null ? Math.max(0, Math.ceil(this.stepTimeLeft)) : null,
      rewardCash: def.rewardCash,
    };
  }

  public getSummary(discoveredCount: number): MissionHudItem[] {
    return MISSION_DEFS.map((m) => ({
      id: m.id,
      title: m.title,
      category: m.category,
      summary: m.summary,
      giverName: m.giverName,
      status: this.getStatus(m, discoveredCount),
      rewardCash: m.rewardCash,
      rewardRep: m.rewardRep,
      startX: m.startX,
      startZ: m.startZ,
      repeatable: Boolean(m.repeatable),
    }));
  }
}
