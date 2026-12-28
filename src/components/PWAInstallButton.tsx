import { useState } from 'react';
import { Download, Share, PlusSquare, X, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'launch' | 'settings';
}

export function PWAInstallButton({ variant = 'launch' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  // On desktop non-iOS without prompt yet, hide only on launch screen to keep UI clean
  if (!isInstallable && !isIOS && variant === 'launch') {
    return null;
  }

  const label = isInstallable
    ? 'Uygulamayı Kur'
    : isIOS
      ? 'iPhone / iPad’e Kur'
      : 'Ana Ekrana Ekle';

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'launch' ? (
        <button
          onClick={handleClick}
          className="px-4 py-3.5 bg-black/60 hover:bg-black/80 border border-white/20 text-zinc-100 font-medium text-sm rounded flex items-center gap-2 transition-colors cursor-pointer"
        >
          {isInstallable ? <Download className="w-4 h-4 text-red-400" /> : <Share className="w-4 h-4 text-red-400" />}
          {label}
        </button>
      ) : (
        <button
          onClick={handleClick}
          className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
        >
          <span>{label}</span>
          {isInstallable ? (
            <Download className="w-4 h-4 text-red-400" />
          ) : (
            <Share className="w-4 h-4 text-red-400" />
          )}
        </button>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="hud-panel-solid w-full max-w-sm rounded-md border border-white/15 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-semibold text-white">
                iOS / Ana Ekrana Kurulum
              </h3>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 text-zinc-400 hover:text-white rounded hover:bg-white/10 cursor-pointer"
                aria-label="Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 rounded bg-black/40 border border-white/10 mb-4">
              <img
                src="/apple-touch-icon.png"
                alt="UNDERCITY"
                className="w-12 h-12 rounded-xl shrink-0"
              />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-white">UNDERCITY</div>
                <div className="text-[11px] text-zinc-400">
                  Tam ekran, çevrimdışı çalışabilir oyun kısayolu
                </div>
              </div>
            </div>

            <ol className="space-y-3 text-xs text-zinc-200">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded bg-red-600 text-white font-mono-num font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span className="leading-relaxed">
                  Bu sayfayı <strong>Safari</strong> ile açın ve alt/üst çubuktaki{' '}
                  <Share className="inline w-3.5 h-3.5 text-red-400 mx-0.5" />{' '}
                  <strong>Paylaş</strong> simgesine dokunun.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded bg-red-600 text-white font-mono-num font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span className="leading-relaxed">
                  Listede aşağı kaydırıp{' '}
                  <PlusSquare className="inline w-3.5 h-3.5 text-red-400 mx-0.5" />{' '}
                  <strong>Ana Ekrana Ekle</strong> seçeneğine dokunun.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded bg-red-600 text-white font-mono-num font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <span className="leading-relaxed">
                  Sağ üstteki <strong>Ekle</strong> butonuna dokunun; oyun simgesi ana ekranınıza eklenecektir.
                </span>
              </li>
            </ol>

            <button
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded cursor-pointer"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 hud-panel px-3 py-1.5 rounded flex items-center gap-2 text-[11px] text-amber-300 border border-amber-500/40">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Çevrimdışı mod — önbellek kullanılıyor</span>
    </div>
  );
}
