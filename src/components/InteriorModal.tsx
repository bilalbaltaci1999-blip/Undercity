import { useEffect, useState } from 'react';
import {
  Car,
  Check,
  DoorClosed,
  DoorOpen,
  Glasses,
  Heart,
  Save,
  ShieldCheck,
  Shirt,
  X,
} from 'lucide-react';
import {
  ACCENT_SWATCHES,
  CharacterAppearance,
  HudSnapshot,
  OUTFIT_PRESETS,
} from '../game/types';
import { PROPERTIES } from '../game/systems/economy';

interface InteriorModalProps {
  hud: HudSnapshot;
  propertyId: string;
  onClose: () => void;
  onBuyProperty: (id: string) => { ok: boolean; message: string };
  onEnterProperty: (id: string) => void;
  onRest: () => void;
  onSave: () => void;
  onOpenGarage: (label: string) => void;
  onExitInterior: () => void;
  onSetAppearance: (patch: Partial<CharacterAppearance>) => void;
}

export function InteriorModal({
  hud,
  propertyId,
  onClose,
  onBuyProperty,
  onEnterProperty,
  onRest,
  onSave,
  onOpenGarage,
  onExitInterior,
  onSetAppearance,
}: InteriorModalProps) {
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [tab, setTab] = useState<'overview' | 'wardrobe'>('overview');
  const [nameDraft, setNameDraft] = useState(hud.appearance.displayName);

  useEffect(() => {
    setNameDraft(hud.appearance.displayName);
  }, [hud.appearance.displayName]);

  const prop = PROPERTIES.find((p) => p.id === propertyId);
  const isOwned = prop ? hud.ownedProperties.includes(prop.id) : false;
  const inside = prop ? hud.activeInterior?.propertyId === prop.id : false;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (inside) onExitInterior();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inside, onExitInterior, onClose]);

  if (!prop) return null;

  const canAfford = hud.cash >= prop.price;
  const activeOutfit =
    OUTFIT_PRESETS.find((p) => p.id === hud.appearance.outfitId) ?? OUTFIT_PRESETS[0];

  const handleSaveName = () => {
    const cleaned = nameDraft.trim().slice(0, 24);
    if (!cleaned) {
      setFeedback({ ok: false, message: 'Geçerli bir karakter adı girin.' });
      return;
    }
    onSetAppearance({ displayName: cleaned });
    setFeedback({ ok: true, message: `Karakter adı "${cleaned}" olarak kaydedildi.` });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4">
      <div className="hud-panel-solid w-full max-w-md max-h-[90vh] flex flex-col rounded-xl border border-white/15 overflow-hidden shadow-2xl">
        <div
          className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3 shrink-0"
          style={{
            background: `linear-gradient(135deg, #10141c 0%, ${prop.accentColor}22 100%)`,
          }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
              {inside ? (
                <DoorClosed className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              {inside ? 'Güvenli Bölge · Kapı Kilitli' : prop.districtName}
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-0.5 truncate">
              {inside ? prop.interiorLabel : prop.name}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">{prop.description}</p>
          </div>
          <button
            onClick={() => {
              if (inside) onExitInterior();
              onClose();
            }}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {inside && (
          <div className="grid grid-cols-2 border-b border-white/10 bg-[#0f131a] shrink-0">
            <button
              onClick={() => setTab('overview')}
              className={`min-h-[44px] text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                tab === 'overview'
                  ? 'border-sky-400 text-white bg-white/[0.04]'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Güvenli Ev
            </button>
            <button
              onClick={() => setTab('wardrobe')}
              className={`min-h-[44px] text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                tab === 'wardrobe'
                  ? 'border-red-500 text-white bg-white/[0.04]'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Shirt className="w-3.5 h-3.5" />
              Gardırop
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`px-5 py-2 text-xs font-medium border-b border-white/10 shrink-0 ${
              feedback.ok ? 'bg-emerald-600/20 text-emerald-300' : 'bg-red-600/20 text-red-300'
            }`}
          >
            {feedback.message}
          </div>
        )}

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {!isOwned ? (
            <>
              <div className="p-3.5 rounded-lg bg-[#141922] border border-white/10 flex items-center justify-between">
                <div>
                  <div className="text-xs text-zinc-400">Satış Fiyatı</div>
                  <div className="font-mono-num text-xl font-bold text-emerald-400">
                    ${prop.price.toLocaleString('tr-TR')}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-zinc-400">Bakiye</div>
                  <div className="font-mono-num text-sm font-semibold text-white">
                    ${hud.cash.toLocaleString('tr-TR')}
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  const res = onBuyProperty(prop.id);
                  setFeedback(res);
                  if (res.ok) {
                    onEnterProperty(prop.id);
                  }
                }}
                disabled={!canAfford}
                className={`w-full min-h-[48px] py-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  canAfford
                    ? 'bg-sky-600 hover:bg-sky-700 text-white'
                    : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                }`}
              >
                {canAfford ? 'Mülkü Satın Al ve Gir' : 'Yetersiz Bakiye'}
              </button>
            </>
          ) : !inside ? (
            <button
              onClick={() => onEnterProperty(prop.id)}
              className="w-full min-h-[48px] py-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <DoorOpen className="w-4 h-4" />
              Güvenli Eve Gir
            </button>
          ) : tab === 'overview' ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-lg bg-[#141922] border border-white/10">
                  <div className="text-zinc-400">Sağlık</div>
                  <div className="font-mono-num text-base font-bold text-emerald-400 mt-0.5">
                    {hud.health}/{hud.maxHealth}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#141922] border border-white/10">
                  <div className="text-zinc-400">Aranma</div>
                  <div className="font-mono-num text-base font-bold text-white mt-0.5">
                    {hud.wantedLevel > 0 ? `${hud.wantedLevel} Yıldız` : 'Temiz'}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#141922] border border-white/10 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-400">Aktif Karakter</div>
                  <div className="text-sm font-semibold text-white truncate">
                    {hud.appearance.displayName} · {activeOutfit.name}
                  </div>
                </div>
                <button
                  onClick={() => setTab('wardrobe')}
                  className="shrink-0 min-h-[38px] px-3 rounded-md bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white cursor-pointer"
                >
                  Değiştir
                </button>
              </div>

              <div className="space-y-2">
                <button
                  onClick={() => {
                    onRest();
                    setFeedback({
                      ok: true,
                      message: 'Dinlendiniz. Sağlığınız yenilendi ve aranma temizlendi.',
                    });
                  }}
                  className="w-full min-h-[46px] py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Heart className="w-4 h-4" />
                  Dinlen ve İyileş (Aranmayı Sıfırla)
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      onExitInterior();
                      onClose();
                      onOpenGarage(`${prop.name} Garajı`);
                    }}
                    className="min-h-[44px] py-2.5 px-3 rounded-lg bg-white/5 border border-white/15 hover:bg-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Car className="w-4 h-4" />
                    Garaj
                  </button>
                  <button
                    onClick={() => {
                      onSave();
                      setFeedback({ ok: true, message: 'İlerleme ve görünüm kaydedildi.' });
                    }}
                    className="min-h-[44px] py-2.5 px-3 rounded-lg bg-white/5 border border-white/15 hover:bg-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    Kaydet
                  </button>
                </div>
                <button
                  onClick={() => {
                    onExitInterior();
                    onClose();
                  }}
                  className="w-full min-h-[44px] py-2.5 rounded-lg bg-red-600/20 border border-red-500/40 hover:bg-red-600/35 text-xs font-semibold text-red-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <DoorOpen className="w-4 h-4" />
                  Dışarı Çık (Güvenli Kapı Önü)
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                İçerideyken kapılar kilitlidir ve aranma seviyeniz hızla düşer. Çıkışta duvar
                kontrolü yapılmış güvenli bir noktaya bırakılırsınız.
              </p>
            </>
          ) : (
            <>
              {/* Display Name */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Karakter Adı
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={24}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Örn. Gezgin"
                    className="flex-1 min-h-[42px] px-3 rounded-lg bg-[#141922] border border-white/15 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                  />
                  <button
                    onClick={handleSaveName}
                    className="min-h-[42px] px-4 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-semibold text-white cursor-pointer"
                  >
                    Kaydet
                  </button>
                </div>
              </div>

              {/* Outfit Presets */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Kıyafet Tarzı
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {OUTFIT_PRESETS.map((preset) => {
                    const selected = hud.appearance.outfitId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        onClick={() => {
                          onSetAppearance({ outfitId: preset.id });
                          setFeedback({ ok: true, message: `Kıyafet: ${preset.name}` });
                        }}
                        className={`min-h-[46px] px-3 py-2 rounded-lg border flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-red-500 bg-red-500/15 text-white'
                            : 'border-white/10 bg-[#141922] text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: preset.swatchCss }}
                        />
                        <span className="text-xs font-medium truncate flex-1">{preset.name}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-red-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent Color */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Vurgu Rengi
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {ACCENT_SWATCHES.map((sw) => {
                    const selected = hud.appearance.accentId === sw.id;
                    return (
                      <button
                        key={sw.id}
                        onClick={() => {
                          onSetAppearance({ accentId: sw.id });
                          setFeedback({ ok: true, message: `Vurgu rengi: ${sw.name}` });
                        }}
                        className={`min-h-[40px] px-2.5 rounded-lg border flex items-center gap-2 text-xs font-medium cursor-pointer ${
                          selected
                            ? 'border-white bg-white/10 text-white'
                            : 'border-white/10 bg-[#141922] text-zinc-400 hover:text-zinc-200'
                        }`}
                        aria-label={sw.name}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/30"
                          style={{ backgroundColor: sw.css }}
                        />
                        {sw.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sunglasses / Visor Toggle */}
              <button
                onClick={() => {
                  const next = !hud.appearance.sunglasses;
                  onSetAppearance({ sunglasses: next });
                  setFeedback({
                    ok: true,
                    message: next ? 'Gözlük / vizör takıldı.' : 'Gözlük / vizör çıkarıldı.',
                  });
                }}
                className="w-full min-h-[46px] px-3.5 rounded-lg bg-[#141922] border border-white/15 hover:border-white/30 flex items-center justify-between text-xs font-semibold text-white cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Glasses className="w-4 h-4 text-sky-400" />
                  Gözlük / Vizör Aksesuarı
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    hud.appearance.sunglasses
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-zinc-700/40 text-zinc-400 border border-white/10'
                  }`}
                >
                  {hud.appearance.sunglasses ? 'Açık' : 'Kapalı'}
                </span>
              </button>

              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Görünüm tercihleriniz cihazınıza otomatik kaydedilir. Dışarı çıktığınızda karakter
                modelinize hemen uygulanır.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
