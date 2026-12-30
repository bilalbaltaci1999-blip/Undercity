import { ContactEntry, PropertyDef, ShopDef, ShopItemDef } from '../types';

export const SHOPS: ShopDef[] = [
  {
    id: 'shop-central-market',
    name: 'Merkez 24/7 Market',
    subtitle: 'İçecek, ilk yardım ve sokak ihtiyaçları',
    x: 28,
    z: 24,
    radius: 18,
    category: 'market',
  },
  {
    id: 'shop-downtown-gear',
    name: 'Vektor Ekipman & Güvenlik',
    subtitle: 'Koruyucu donanım, telsiz ve takip bozucu',
    x: -54,
    z: -14,
    radius: 18,
    category: 'gear',
  },
  {
    id: 'shop-beach-kiosk',
    name: 'Güney Plajı Büfe',
    subtitle: 'Dinlenme, enerji ve sahil ürünleri',
    x: 145,
    z: 2660,
    radius: 22,
    category: 'market',
  },
  {
    id: 'shop-logistics-supply',
    name: 'Depo Bölgesi Tedarik',
    subtitle: 'Tamir kitleri ve özel modüller',
    x: 3205,
    z: 1345,
    radius: 22,
    category: 'auto',
  },
];

export const SHOP_ITEMS: ShopItemDef[] = [
  // Merkez Market
  {
    id: 'item-energy-drink',
    shopId: 'shop-central-market',
    name: 'Enerji İçeceği',
    description: 'Sağlığı +35 yeniler.',
    price: 85,
    kind: 'consumable',
    healAmount: 35,
  },
  {
    id: 'item-medkit',
    shopId: 'shop-central-market',
    name: 'İlk Yardım Kiti',
    description: 'Sağlığı tamamen doldurur (+100).',
    price: 240,
    kind: 'consumable',
    healAmount: 100,
  },
  {
    id: 'item-coffee-pack',
    shopId: 'shop-central-market',
    name: 'Gece Kahvesi',
    description: 'Hızlı toparlanma sağlar (+20 sağlık).',
    price: 45,
    kind: 'consumable',
    healAmount: 20,
  },
  // Gear Shop
  {
    id: 'item-signal-jammer',
    shopId: 'shop-downtown-gear',
    name: 'Sinyal Bozucu (Tek Kullanım)',
    description: 'Aranma seviyesini anında düşürür ve polis takibini kırar.',
    price: 650,
    kind: 'consumable',
    clearWanted: true,
  },
  {
    id: 'item-kevlar-vest',
    shopId: 'shop-downtown-gear',
    name: 'Güçlendirilmiş Yelek',
    description: 'Çarpışma hasarını kalıcı olarak azaltır.',
    price: 1800,
    kind: 'permanent',
  },
  {
    id: 'item-city-scanner',
    shopId: 'shop-downtown-gear',
    name: 'Şehir Olay Tarayıcısı',
    description: 'Rastgele şehir olaylarından ekstra +25% ödül kazandırır.',
    price: 2400,
    kind: 'permanent',
  },
  // Beach Kiosk
  {
    id: 'item-beach-tonic',
    shopId: 'shop-beach-kiosk',
    name: 'Sahil Toniği',
    description: 'Sağlığı +50 yeniler.',
    price: 110,
    kind: 'consumable',
    healAmount: 50,
  },
  {
    id: 'item-sunset-shades',
    shopId: 'shop-beach-kiosk',
    name: 'Gece Vizörü',
    description: 'Koleksiyon ürünü · Saygınlık kazandırır.',
    price: 420,
    kind: 'permanent',
  },
  // Logistics Supply
  {
    id: 'item-turbo-kit',
    shopId: 'shop-logistics-supply',
    name: 'Özel Egzoz & Ayar Paketi',
    description: 'Sokak görevleri ve etkinlik ödüllerini +20% artırır.',
    price: 3200,
    kind: 'permanent',
  },
  {
    id: 'item-vip-courier-pass',
    shopId: 'shop-logistics-supply',
    name: 'VIP Kurye Kartı',
    description: 'Kalıcı ayrıcalık: görev ve şehir olayı ödüllerine +10% bonus.',
    price: 4600,
    kind: 'permanent',
  },
  {
    id: 'item-clean-plate',
    shopId: 'shop-logistics-supply',
    name: 'Geçici Plaka Seti',
    description: 'Polis radarından anında çıkmanı sağlar.',
    price: 550,
    kind: 'consumable',
    clearWanted: true,
  },
];

export const PROPERTIES: PropertyDef[] = [
  {
    id: 'prop-central-loft',
    name: 'Merkez Loft Dairesi',
    districtName: 'Şehir Merkezi',
    description: 'Güvenli sığınak, dinlenme noktası ve aranma sıfırlama alanı.',
    price: 3500,
    x: -42,
    z: 36,
    radius: 16,
    interiorLabel: 'Merkez Loft İç Mekânı',
    accentColor: '#e53945',
  },
  {
    id: 'prop-beach-villa',
    name: 'Güney Plajı Evi',
    districtName: 'Güney Plajı',
    description: 'Deniz kenarı özel güvenli ev. Dinlenip tamir ve iyileşme sağlar.',
    price: 7500,
    x: 240,
    z: 2635,
    radius: 20,
    interiorLabel: 'Plaj Evi İç Mekânı',
    accentColor: '#38bdf8',
  },
  {
    id: 'prop-hills-estate',
    name: 'Kuzeybatı Villa',
    districtName: 'Lüks Villalar',
    description: 'Yüksek tepelerde geniş garajlı güvenli malikane.',
    price: 14000,
    x: -1220,
    z: -1520,
    radius: 24,
    interiorLabel: 'Villa İç Mekânı',
    accentColor: '#f59e0b',
  },
  {
    id: 'prop-harbor-hideout',
    name: 'Liman Güvenli Deposu',
    districtName: 'Liman',
    description: 'Polisten gizlenmek için stratejik sanayi sığınağı.',
    price: 5200,
    x: -2495,
    z: 2180,
    radius: 22,
    interiorLabel: 'Liman Deposu İç Mekânı',
    accentColor: '#10b981',
  },
];

export const CONTACTS: ContactEntry[] = [
  {
    id: 'contact-kerem',
    name: 'Kerem',
    role: 'Şehir İrtibatı',
    district: 'Şehir Merkezi',
    actionType: 'mission_gps',
    x: 42,
    z: -38,
    message: 'Merkez Garaj çevresinde işler hareketlendi. Hazırsan GPS işaretini koy.',
  },
  {
    id: 'contact-selin',
    name: 'Selin',
    role: 'Lojistik Koordinatörü',
    district: 'Depo Bölgesi',
    actionType: 'mission_gps',
    x: 3250,
    z: 1380,
    message: 'Liman ve Depo hattında hızlı teslimatlar iyi kazandırıyor.',
  },
  {
    id: 'contact-mert',
    name: 'Mert',
    role: 'Otomotiv Ustası',
    district: 'Modifiye Atölyeleri',
    actionType: 'shop_gps',
    x: 1120,
    z: 160,
    message: 'Araç rengi ve performans ayarları için atölye her zaman açık.',
  },
  {
    id: 'contact-ayse',
    name: 'Ayşe',
    role: 'Emlak Danışmanı',
    district: 'Güney Plajı',
    actionType: 'property_gps',
    x: 240,
    z: 2635,
    message: 'Güvenli ev aldığında polis takibinden kurtulup dinlenebilirsin.',
  },
];

export interface EconomyTransaction {
  id: string;
  delta: number;
  reason: string;
  timestamp: number;
}

export class EconomySystem {
  public cash: number;
  public reputation: number;
  public ownedItems: Set<string>;
  public ownedProperties: Set<string>;
  private readonly claimedRewards: Set<string>;
  public readonly ledger: EconomyTransaction[] = [];

  constructor(
    initialCash: number,
    initialRep: number,
    ownedItems: string[],
    ownedProperties: string[],
    claimedRewardIds: string[]
  ) {
    this.cash = Number.isFinite(initialCash) ? Math.max(0, Math.round(initialCash)) : 0;
    this.reputation = Number.isFinite(initialRep) ? Math.max(0, Math.round(initialRep)) : 0;
    this.ownedItems = new Set(ownedItems);
    this.ownedProperties = new Set(ownedProperties);
    this.claimedRewards = new Set(claimedRewardIds);
  }

  public getClaimedRewardIds(): string[] {
    return Array.from(this.claimedRewards);
  }

  /**
   * Grants cash + reputation safely with optional idempotency rewardId
   * so no mission/event reward can ever be claimed twice.
   */
  public grantReward(cashAmount: number, repAmount: number, reason: string, rewardId?: string): boolean {
    if (rewardId && this.claimedRewards.has(rewardId)) {
      return false;
    }
    // Invalid reward values must never turn a valid save balance into NaN/Infinity.
    const safeCash = Number.isFinite(cashAmount) ? Math.max(0, Math.min(1_000_000_000, Math.round(cashAmount))) : 0;
    const safeRep = Number.isFinite(repAmount) ? Math.max(0, Math.min(1_000_000_000, Math.round(repAmount))) : 0;
    if (rewardId) this.claimedRewards.add(rewardId);

    this.cash = Math.min(9_000_000_000_000, this.cash + safeCash);
    this.reputation = Math.min(9_000_000_000_000, this.reputation + safeRep);
    this.record(safeCash, typeof reason === 'string' ? reason.slice(0, 160) : 'Ödül');
    return true;
  }

  public getEventBonusMultiplier(): number {
    let mult = 1;
    if (this.ownedItems.has('item-city-scanner')) mult += 0.25;
    if (this.ownedItems.has('item-turbo-kit')) mult += 0.2;
    if (this.ownedItems.has('item-vip-courier-pass')) mult += 0.1;
    return mult;
  }

  public hasDamageArmor(): boolean {
    return this.ownedItems.has('item-kevlar-vest');
  }

  public purchaseItem(itemId: string): {
    ok: boolean;
    message: string;
    item?: ShopItemDef;
  } {
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Ürün bulunamadı.' };
    if (item.kind === 'permanent' && this.ownedItems.has(item.id)) {
      return { ok: false, message: 'Bu ürüne zaten sahipsin.' };
    }
    if (this.cash < item.price) {
      return { ok: false, message: `Yetersiz bakiye. Gerekli: $${item.price.toLocaleString('tr-TR')}` };
    }
    this.cash -= item.price;
    if (item.kind === 'permanent') {
      this.ownedItems.add(item.id);
    }
    if (item.id === 'item-sunset-shades') {
      this.reputation += 40;
    }
    this.record(-item.price, `Satın alma: ${item.name}`);
    return { ok: true, message: `${item.name} satın alındı.`, item };
  }

  public purchaseProperty(propertyId: string): {
    ok: boolean;
    message: string;
    property?: PropertyDef;
  } {
    const prop = PROPERTIES.find((p) => p.id === propertyId);
    if (!prop) return { ok: false, message: 'Mülk bulunamadı.' };
    if (this.ownedProperties.has(prop.id)) {
      return { ok: false, message: 'Bu mülk zaten sana ait.' };
    }
    if (this.cash < prop.price) {
      return { ok: false, message: `Yetersiz bakiye. Gerekli: $${prop.price.toLocaleString('tr-TR')}` };
    }
    this.cash -= prop.price;
    this.ownedProperties.add(prop.id);
    this.reputation += 120;
    this.record(-prop.price, `Mülk alımı: ${prop.name}`);
    return { ok: true, message: `${prop.name} artık sana ait!`, property: prop };
  }

  private record(delta: number, reason: string): void {
    this.ledger.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      delta,
      reason,
      timestamp: Date.now(),
    });
    if (this.ledger.length > 40) this.ledger.length = 40;
  }
}
