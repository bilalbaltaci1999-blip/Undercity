import { useState } from 'react';
import { Check, ShoppingBag, X } from 'lucide-react';
import { HudSnapshot } from '../game/types';
import { SHOPS, SHOP_ITEMS } from '../game/systems/economy';

interface ShopModalProps {
  shopId: string;
  hud: HudSnapshot;
  onClose: () => void;
  onBuyItem: (itemId: string) => { ok: boolean; message: string };
}

export function ShopModal({ shopId, hud, onClose, onBuyItem }: ShopModalProps) {
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const shop = SHOPS.find((s) => s.id === shopId);
  const items = SHOP_ITEMS.filter((i) => i.shopId === shopId);

  if (!shop) return null;

  const handleBuy = (itemId: string) => {
    const res = onBuyItem(itemId);
    setFeedback(res);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="hud-panel-solid w-full max-w-md rounded-xl border border-white/15 overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3 bg-[#10141c]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-emerald-400 text-[11px] font-semibold uppercase tracking-wider">
              <ShoppingBag className="w-3.5 h-3.5" />
              Mağaza
            </div>
            <h2 className="font-display text-lg font-bold text-white truncate mt-0.5">
              {shop.name}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">{shop.subtitle}</p>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <button
              onClick={onClose}
              className="p-1.5 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Kapat"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="text-xs font-mono-num font-bold text-emerald-400">
              ${hud.cash.toLocaleString('tr-TR')}
            </div>
          </div>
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

        <div className="p-4 space-y-2.5 max-h-[60vh] overflow-y-auto">
          {items.map((item) => {
            const owned = item.kind === 'permanent' && hud.ownedItems.includes(item.id);
            const canAfford = hud.cash >= item.price;
            return (
              <div
                key={item.id}
                className="p-3.5 rounded-lg bg-[#141922] border border-white/10 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white truncate">{item.name}</span>
                    {item.kind === 'permanent' && (
                      <span className="px-1.5 py-0.5 text-[9px] font-semibold uppercase rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 shrink-0">
                        Kalıcı
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{item.description}</p>
                </div>
                <div className="shrink-0">
                  {owned ? (
                    <span className="px-3 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Alındı
                    </span>
                  ) : (
                    <button
                      onClick={() => handleBuy(item.id)}
                      disabled={!canAfford}
                      className={`px-3 py-1.5 rounded text-xs font-semibold font-mono-num transition-colors cursor-pointer ${
                        canAfford
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      ${item.price.toLocaleString('tr-TR')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
