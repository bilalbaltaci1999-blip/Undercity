import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Wrench,
  Settings,
  LogOut,
} from 'lucide-react';
import { GRAPHICS_PROFILES, GraphicsQuality, HudSnapshot } from '../game/types';

interface CinematicIntroProps {
  hud: HudSnapshot;
  lowPower: boolean;
  onRegisterIntroTick: (cb: ((t: number, duration: number) => void) | null) => void;
  onStartGame: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onSkipIntro: () => void;
  onReplayIntro: () => void;
  onSetQuality: (q: GraphicsQuality) => void;
  onHover: () => void;
  onClickSound: (confirm?: boolean) => void;
}

const INTRO_QUOTES: Array<{ text: string; start: number; end: number }> = [
  { text: 'Her şehrin bir hikâyesi vardır.', start: 2.2, end: 5.7 },
  { text: 'Bu şehirde herkesin bir sırrı var.', start: 6.0, end: 9.5 },
  { text: 'Güç kazanılır. Saygı hak edilir.', start: 9.8, end: 13.3 },
  { text: 'Kuralları sen belirle.', start: 13.6, end: 17.0 },
];

const LOADING_TIPS: string[] = [
  'M tuşu ile 12 × 12 km tam haritayı ve GPS rotasını açabilirsin.',
  'E tuşu ile araçlara binip inebilir, atölyelerde aracını özelleştirebilirsin.',
  'Yarış pistindeki başlangıç kapısından geçerek tur süreni geliştirebilirsin.',
  'Boşluk tuşu ile yaya iken zıplayabilir, araçta el freniyle drift yapabilirsin.',
  'Hava durumu ve günün saatini Ayarlar menüsünden anında değiştirebilirsin.',
];

function computeQuoteVisual(t: number, start: number, end: number): { opacity: number; y: number; tracking: number } {
  const fadeIn = 0.72;
  const fadeOut = 0.75;
  if (t < start || t > end) return { opacity: 0, y: 14, tracking: 0.08 };
  const inProg = Math.min(1, (t - start) / fadeIn);
  const outProg = Math.min(1, (end - t) / fadeOut);
  const easeIn = 1 - Math.pow(1 - inProg, 3);
  const easeOut = 1 - Math.pow(1 - outProg, 2);
  const opacity = Math.min(easeIn, easeOut);
  const y = (1 - easeIn) * 14 - (1 - easeOut) * 6;
  const tracking = 0.04 + ((t - start) / Math.max(0.1, end - start)) * 0.035;
  return { opacity, y, tracking };
}

export function CinematicIntro({
  hud,
  lowPower,
  onRegisterIntroTick,
  onStartGame,
  onOpenGarage,
  onOpenSettings,
  onSkipIntro,
  onReplayIntro,
  onSetQuality,
  onHover,
  onClickSound,
}: CinematicIntroProps) {
  const [tipIndex, setTipIndex] = useState(0);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  const registerRef = useRef(onRegisterIntroTick);
  registerRef.current = onRegisterIntroTick;

  // Direct DOM refs for zero-re-render 60 FPS cinematic intro animation
  const blackoutRef = useRef<HTMLDivElement>(null);
  const logoGlowRef = useRef<HTMLDivElement>(null);
  const barTopRef = useRef<HTMLDivElement>(null);
  const barBottomRef = useRef<HTMLDivElement>(null);
  const quoteWrapRef = useRef<HTMLDivElement>(null);
  const quoteTextRef = useRef<HTMLParagraphElement>(null);
  const quoteLineRef = useRef<HTMLDivElement>(null);
  const logoWrapRef = useRef<HTMLDivElement>(null);
  const logoInnerRef = useRef<HTMLDivElement>(null);
  const logoLineRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const lastQuoteTextRef = useRef<string>('');

  const lowFx = lowPower || hud.quality === 'low';
  const introStartTimeRef = useRef(hud.introTime);
  const introDurationRef = useRef(hud.introDuration);
  introStartTimeRef.current = hud.introTime;
  introDurationRef.current = hud.introDuration;

  // Rotate concise gameplay tips strictly during loading phase
  useEffect(() => {
    if (hud.phase !== 'loading') return;
    const id = window.setInterval(() => {
      setTipIndex((i) => (i + 1) % LOADING_TIPS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [hud.phase]);

  // Allow keyboard skip (Space / Enter / Esc) during cinematic intro
  useEffect(() => {
    if (hud.phase !== 'intro') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        onSkipIntro();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.phase, onSkipIntro]);

  // Drive every intro overlay element directly from WebGL rAF clock (zero React re-renders!)
  useEffect(() => {
    if (hud.phase !== 'intro') {
      registerRef.current(null);
      return;
    }

    const applyFrame = (t: number, duration: number) => {
      const blackoutOpacity = Math.max(0, 1 - Math.max(0, (t - 0.15) / 2.2));
      if (blackoutRef.current) {
        blackoutRef.current.style.opacity = String(blackoutOpacity);
      }

      const barScale = t > 20.6 ? Math.max(0, 1 - (t - 20.6) / 1.4) : 1;
      const barTransform = `scaleY(${barScale})`;
      if (barTopRef.current) barTopRef.current.style.transform = barTransform;
      if (barBottomRef.current) barBottomRef.current.style.transform = barTransform;

      // Active quote
      let foundQuote: { text: string; start: number; end: number } | null = null;
      for (let i = 0; i < INTRO_QUOTES.length; i++) {
        const q = INTRO_QUOTES[i];
        if (t >= q.start && t <= q.end) {
          foundQuote = q;
          break;
        }
      }
      if (quoteWrapRef.current && quoteTextRef.current && quoteLineRef.current) {
        if (foundQuote) {
          const vis = computeQuoteVisual(t, foundQuote.start, foundQuote.end);
          quoteWrapRef.current.style.opacity = String(vis.opacity);
          quoteWrapRef.current.style.transform = `translate3d(0, ${vis.y}px, 0)`;
          if (lastQuoteTextRef.current !== foundQuote.text) {
            lastQuoteTextRef.current = foundQuote.text;
            quoteTextRef.current.textContent = foundQuote.text;
          }
          quoteTextRef.current.style.letterSpacing = `${vis.tracking}em`;
          quoteLineRef.current.style.transform = `scaleX(${Math.max(0.25, vis.opacity)})`;
        } else {
          quoteWrapRef.current.style.opacity = '0';
        }
      }

      // Metallic UNDERCITY logo reveal
      const logoStart = 17.35;
      const logoIn = Math.min(1, Math.max(0, (t - logoStart) / 1.15));
      const logoEase = 1 - Math.pow(1 - logoIn, 3);
      if (logoGlowRef.current) {
        logoGlowRef.current.style.opacity = t >= logoStart ? String(logoEase) : '0';
      }
      if (logoWrapRef.current && logoInnerRef.current && logoLineRef.current) {
        if (t >= logoStart) {
          logoWrapRef.current.style.visibility = 'visible';
          logoInnerRef.current.style.opacity = String(logoEase);
          logoInnerRef.current.style.transform = `scale(${1.08 - logoEase * 0.08}) translate3d(0, ${(1 - logoEase) * 16}px, 0)`;
          logoLineRef.current.style.transform = `scaleX(${logoEase})`;
        } else {
          logoWrapRef.current.style.visibility = 'hidden';
          logoInnerRef.current.style.opacity = '0';
        }
      }

      if (progressRef.current) {
        const timelineProgress = Math.min(1, Math.max(0, t / Math.max(0.1, duration)));
        progressRef.current.style.transform = `scaleX(${timelineProgress})`;
      }
    };

    lastQuoteTextRef.current = '';
    applyFrame(introStartTimeRef.current, introDurationRef.current);
    registerRef.current(applyFrame);
    return () => {
      registerRef.current(null);
    };
  }, [hud.phase]);

  // ==================== 1. REAL PROGRESSIVE LOADING SCREEN ====================
  if (hud.phase === 'loading') {
    const pct = Math.max(0, Math.min(100, Math.round(hud.loadProgress)));
    return (
      <div className="fixed inset-0 z-40 flex flex-col justify-between overflow-hidden bg-gradient-to-t from-[#08090c] via-[#0c0e14]/92 to-[#08090c] p-6 sm:p-10">
        {/* Subtle atmospheric drifting mist (skipped on software/low quality) */}
        {!lowFx && (
          <div
            aria-hidden="true"
            className="uc-fog-layer pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_20%_80%,rgba(229,57,69,0.14),transparent_52%),radial-gradient(ellipse_at_80%_25%,rgba(174,181,190,0.08),transparent_48%)]"
          />
        )}

        {/* Centered metallic wordmark */}
        <div className="relative z-10 flex flex-col items-center text-center my-auto px-4">
          <div className="relative inline-block overflow-hidden">
            <h1 className="uc-metallic-text font-display text-5xl sm:text-7xl md:text-8xl font-bold tracking-[0.14em] leading-none select-none">
              UNDERCITY
            </h1>
            {!lowFx && (
              <div
                aria-hidden="true"
                className="uc-sheen-bar pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
              />
            )}
          </div>
          <div className="mt-3 h-[2px] w-28 bg-gradient-to-r from-transparent via-[#E53945] to-transparent" />
          <p className="mt-3 font-display text-xs sm:text-sm tracking-[0.3em] text-[#AEB5BE] uppercase">
            The City Has No Rules
          </p>
        </div>

        {/* Real Progress Bar + Rotating Tips */}
        <div className="relative z-10 mx-auto w-full max-w-2xl">
          <div className="flex items-center justify-between gap-4 text-xs mb-2">
            <span className="text-[#F2F2EE] font-medium truncate">{hud.loadStatus}</span>
            <span className="font-mono-num text-[#E53945] font-semibold shrink-0">{pct}%</span>
          </div>

          <div className="relative h-[3px] w-full overflow-hidden bg-[#252B35]">
            <div
              className="absolute inset-y-0 left-0 w-full origin-left bg-gradient-to-r from-[#8f1d27] via-[#E53945] to-[#F2F2EE] transition-transform duration-150 ease-out"
              style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }}
            />
          </div>

          <div className="mt-3 min-h-[20px] flex items-center justify-between gap-3 text-[11px] sm:text-xs text-[#AEB5BE]">
            <span key={tipIndex} className="uc-menu-reveal truncate">
              {LOADING_TIPS[tipIndex]}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 2. CINEMATIC INTRO SEQUENCE ====================
  if (hud.phase === 'intro') {
    return (
      <div className="fixed inset-0 z-40 overflow-hidden select-none">
        {/* Initial pitch-black fade revealing awakening city lights (no CSS transition fighting rAF) */}
        <div
          ref={blackoutRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#050608] will-change-[opacity]"
          style={{ opacity: 1 }}
        />

        {/* Subtle dramatic vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(6,7,10,0.68)_100%)]"
        />

        {/* Subtle crimson ambient glow during logo reveal */}
        <div
          ref={logoGlowRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(229,57,69,0.16),transparent_62%)] will-change-[opacity]"
          style={{ opacity: 0 }}
        />

        {/* Anamorphic letterbox bars (top & bottom) */}
        <div
          ref={barTopRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-0 h-[7.5vh] max-h-14 origin-top bg-[#050608] will-change-transform"
        />
        <div
          ref={barBottomRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 inset-x-0 h-[7.5vh] max-h-14 origin-bottom bg-[#050608] will-change-transform"
        />

        {/* Center Narrative Quote Transitions */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
          <div
            ref={quoteWrapRef}
            className="text-center max-w-3xl will-change-[transform,opacity]"
            style={{ opacity: 0 }}
          >
            <p
              ref={quoteTextRef}
              className="font-display text-2xl sm:text-4xl md:text-5xl font-medium text-[#F2F2EE] leading-tight [text-wrap:balance]"
              style={{ textShadow: '0 4px 20px rgba(0,0,0,0.92)' }}
            />
            <div
              ref={quoteLineRef}
              className="mx-auto mt-4 h-[1px] w-[180px] origin-center bg-gradient-to-r from-transparent via-[#E53945]/90 to-transparent will-change-transform"
            />
          </div>
        </div>

        {/* Metallic Silver & Crimson UNDERCITY Logo Reveal */}
        <div
          ref={logoWrapRef}
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
          style={{ visibility: 'hidden' }}
        >
          <div
            ref={logoInnerRef}
            className="will-change-[transform,opacity]"
            style={{ opacity: 0 }}
          >
            <div className="relative inline-block overflow-hidden">
              <h1 className="uc-metallic-text font-display text-5xl sm:text-7xl md:text-8xl lg:text-9xl font-bold tracking-[0.16em] leading-none">
                UNDERCITY
              </h1>
              {!lowFx && (
                <div
                  aria-hidden="true"
                  className="uc-sheen-bar pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent"
                />
              )}
            </div>
            <div
              ref={logoLineRef}
              className="mx-auto mt-4 h-[2px] origin-center bg-gradient-to-r from-transparent via-[#E53945] to-transparent will-change-transform"
              style={{ width: 'min(420px, 72vw)', transform: 'scaleX(0)' }}
            />
            <p
              className="mt-3.5 font-display text-sm sm:text-base md:text-lg tracking-[0.34em] text-[#F2F2EE]/90 uppercase"
              style={{ textShadow: '0 2px 14px rgba(0,0,0,0.88)' }}
            >
              The City Has No Rules
            </p>
          </div>
        </div>

        {/* Minimal bottom timeline hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 left-0 right-0 h-[2px] bg-[#252B35]/60 z-50"
        >
          <div
            ref={progressRef}
            className="h-full w-full origin-left bg-[#E53945] will-change-transform"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>
    );
  }

  // ==================== 3. SEAMLESS LIVE MAIN MENU ====================
  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between overflow-hidden p-5 sm:p-8 md:p-10 bg-gradient-to-r from-[#0a0c10]/92 via-[#0d1016]/52 to-transparent">
      {/* Subtle bottom scrim ensuring legibility on landscape mobile */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090c]/88 via-transparent to-[#08090c]/48"
      />

      {/* Top row: minimal info left */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[11px] font-mono-num text-[#AEB5BE]">
          <span>12 × 12 km</span>
          <span aria-hidden="true">·</span>
          <span>21 Bölge</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline">Açık Dünya</span>
        </div>
      </div>

      {/* Main Menu Focal Anchor (Left-aligned so live night skyline dominates right side) */}
      <div className="relative z-10 max-w-md my-auto py-3 sm:py-6 uc-menu-reveal">
        <div className="relative inline-block overflow-hidden">
          <h1 className="uc-metallic-text font-display text-4xl sm:text-6xl md:text-7xl font-bold tracking-[0.12em] leading-none">
            UNDERCITY
          </h1>
          {!lowFx && (
            <div
              aria-hidden="true"
              className="uc-sheen-bar pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
            />
          )}
        </div>
        <div className="mt-2.5 h-[2px] w-24 bg-[#E53945]" />
        <p className="mt-2 font-display text-[11px] sm:text-xs tracking-[0.3em] text-[#AEB5BE] uppercase">
          The City Has No Rules
        </p>

        {/* Primary Menu Stack */}
        <nav
          aria-label="Ana Menü"
          className="mt-5 sm:mt-8 flex flex-col gap-2 sm:gap-2.5 w-full max-w-[270px] sm:max-w-[300px]"
        >
          <button
            onClick={() => onStartGame()}
            onMouseEnter={onHover}
            className="group relative h-11 sm:h-12 px-5 bg-[#E53945] hover:bg-[#c82b36] active:scale-[0.98] text-[#F2F2EE] font-display font-semibold text-sm sm:text-base tracking-[0.12em] rounded-[3px] flex items-center justify-between transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2F2EE] shadow-[0_8px_24px_rgba(229,57,69,0.28)]"
          >
            <span className="transition-transform duration-150 group-hover:translate-x-1 whitespace-nowrap">
              OYUNA BAŞLA
            </span>
            <Play className="w-4 h-4 fill-current shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
          </button>

          <button
            onClick={() => {
              onClickSound(false);
              onOpenGarage();
            }}
            onMouseEnter={onHover}
            className="group h-10 sm:h-11 px-5 bg-[#171A20]/84 hover:bg-[#252B35] border border-[#AEB5BE]/24 hover:border-[#E53945]/70 active:scale-[0.98] text-[#F2F2EE] font-display font-semibold text-xs sm:text-sm tracking-[0.12em] rounded-[3px] flex items-center justify-between transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945]"
          >
            <span className="transition-transform duration-150 group-hover:translate-x-1 whitespace-nowrap">
              GARAJ
            </span>
            <Wrench className="w-4 h-4 text-[#AEB5BE] group-hover:text-[#F2F2EE] shrink-0" />
          </button>

          <button
            onClick={() => {
              onClickSound(false);
              onOpenSettings();
            }}
            onMouseEnter={onHover}
            className="group h-10 sm:h-11 px-5 bg-[#171A20]/84 hover:bg-[#252B35] border border-[#AEB5BE]/24 hover:border-[#E53945]/70 active:scale-[0.98] text-[#F2F2EE] font-display font-semibold text-xs sm:text-sm tracking-[0.12em] rounded-[3px] flex items-center justify-between transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945]"
          >
            <span className="transition-transform duration-150 group-hover:translate-x-1 whitespace-nowrap">
              AYARLAR
            </span>
            <Settings className="w-4 h-4 text-[#AEB5BE] group-hover:text-[#F2F2EE] shrink-0" />
          </button>

          <button
            onClick={() => {
              onClickSound(false);
              setExitConfirmOpen(true);
            }}
            onMouseEnter={onHover}
            className="group h-10 sm:h-11 px-5 bg-[#171A20]/70 hover:bg-[#252B35] border border-[#AEB5BE]/18 hover:border-[#AEB5BE]/45 active:scale-[0.98] text-[#AEB5BE] hover:text-[#F2F2EE] font-display font-semibold text-xs sm:text-sm tracking-[0.12em] rounded-[3px] flex items-center justify-between transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AEB5BE]"
          >
            <span className="transition-transform duration-150 group-hover:translate-x-1 whitespace-nowrap">
              ÇIKIŞ
            </span>
            <LogOut className="w-4 h-4 shrink-0" />
          </button>
        </nav>

        {/* Compact mobile graphics quality selector */}
        <div className="mt-4 flex sm:hidden items-center gap-1.5">
          {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
            <button
              key={q}
              onClick={() => {
                onClickSound(false);
                onSetQuality(q);
              }}
              className={`px-3 py-1.5 text-[11px] font-medium rounded-[3px] border cursor-pointer whitespace-nowrap shrink-0 ${
                hud.quality === q
                  ? 'bg-[#E53945] border-[#E53945] text-[#F2F2EE]'
                  : 'bg-[#171A20]/80 border-[#AEB5BE]/20 text-[#AEB5BE]'
              }`}
            >
              {GRAPHICS_PROFILES[q].label}
            </button>
          ))}
        </div>
      </div>

      {/* Clean in-app Exit Confirmation Dialog (browser-safe, no window.alert/confirm) */}
      {exitConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="hud-panel-solid w-full max-w-sm rounded-[4px] p-6 uc-menu-reveal">
            <h2 className="font-display text-lg font-semibold text-[#F2F2EE]">
              Oyundan çıkılsın mı?
            </h2>
            <p className="mt-2 text-xs text-[#AEB5BE] leading-relaxed">
              Tarayıcı penceresini kapatabilir veya sinematik açılış ekranına dönebilirsin.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => {
                  onClickSound(false);
                  setExitConfirmOpen(false);
                }}
                className="px-4 py-2 text-xs font-medium text-[#F2F2EE] bg-[#252B35] hover:bg-[#323a47] rounded-[3px] cursor-pointer whitespace-nowrap"
              >
                İptal
              </button>
              <button
                onClick={() => {
                  onClickSound(false);
                  setExitConfirmOpen(false);
                  onReplayIntro();
                }}
                className="px-4 py-2 text-xs font-semibold text-[#F2F2EE] bg-[#E53945] hover:bg-[#c82b36] rounded-[3px] cursor-pointer whitespace-nowrap"
              >
                Açılışa Dön
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
