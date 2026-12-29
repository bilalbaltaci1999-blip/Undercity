import { useState } from 'react';
import { Car, DoorOpen, Heart, Save, ShieldCheck, X } from 'lucide-react';
import { HudSnapshot } from '../game/types';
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
}: InteriorModalProps) {
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const prop = PROPERTIES.find((p) => p.id === propertyId);
  if (!prop) return null;

  const isOwned = hud.ownedProperties.includes(prop.id);
  const inside = hud.activeInterior?.propertyId === prop.id;
  const canAfford = hud.cash >= prop.price;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="hud-panel-solid w-full max-w-md rounded-xl border border-white/15 overflow-hidden shadow-2xl">
        <div
          className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3"
          style={{
            background: `linear-gradient(135deg, #10141c 0%, ${prop.accentColor}22 100%)`,
          }}
        >
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              {inside ? 'Güvenli Bölge · İç Mekân' : prop.districtName}
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-0.5">
              {inside ? prop.interiorLabel : prop.name}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">{prop.description}</p>
          </div>
          <button
            onClick={() => {
              if (inside) onExitInterior();
              onClose();
            }}
            className="p-1.5 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {feedback && (
          <div
            className={`px-5 py-2 text-xs font-medium border-b border-white/10 ${
              feedback.ok ? 'bg-emerald-600/20 text-emerald-300' : 'bg-red-600/20 text-red-300'
            }`}
          >
            {feedback.message}
          </div>
        )}

        <div className="p-5 space-y-4">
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
                className={`w-full py-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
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
              className="w-full py-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <DoorOpen className="w-4 h-4" />
              Güvenli Eve Gir
            </button>
          ) : (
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

              <div className="space-y-2">
                <button
                  onClick={() => {
                    onRest();
                    setFeedback({
                      ok: true,
                      message: 'Dinlendiniz. Sağlığınız yenilendi ve aranma temizlendi.',
                    });
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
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
                    className="py-2.5 px-3 rounded-lg bg-white/5 border border-white/15 hover:bg-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Car className="w-4 h-4" />
                    Garaj
                  </button>
                  <button
                    onClick={() => {
                      onSave();
                      setFeedback({ ok: true, message: 'İlerleme kaydedildi.' });
                    }}
                    className="py-2.5 px-3 rounded-lg bg-white/5 border border-white/15 hover:bg-white/10 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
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
                  className="w-full py-2.5 rounded-lg bg-red-600/20 border border-red-500/40 hover:bg-red-600/35 text-xs font-semibold text-red-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <DoorOpen className="w-4 h-4" />
                  Dışarı Çık (Kapı Önü)
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Bu güvenli bölge paneli üzerinden dinlenip ilerlemenizi kaydedebilirsiniz. Çıkışta
                giriş yaptığınız kapı koordinatına dönersiniz.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
