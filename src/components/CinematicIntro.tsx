import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { HudSnapshot } from '../game/types';
import heroDusk from '../assets/images/undercity_hero_dusk_1798567758742.jpg';
import heroNight from '../assets/images/undercity_hero_night_1798567760090.jpg';
import heroCoast from '../assets/images/undercity_hero_coast_1798567773322.jpg';

export interface LaunchSpawn {
  x: number;
  z: number;
  timeOfDay?: number;
}

interface CinematicIntroProps {
  hud: HudSnapshot;
  lowPower: boolean;
  hasProgress: boolean;
  onRegisterIntroTick: (cb: ((t: number, duration: number) => void) | null) => void;
  onStartGame: (spawn?: LaunchSpawn) => void;
  onSkipIntro: () => void;
  onHover: () => void;
}

interface HeroSlide {
  id: string;
  src: string;
  shortLabel: string;
  title: string;
  mood: string;
  description: string;
  position: string;
  motionClass: string;
  spawn: LaunchSpawn;
}

const SLIDE_DURATION_MS = 7500;

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'downtown',
    src: heroDusk,
    shortLabel: 'Merkez',
    title: 'Merkez Meydanı',
    mood: 'Gün Batımı',
    description: 'Gökdelenler, köprü trafiği ve merkez meydanda oyuna başla.',
    position: '72% 52%',
    motionClass: 'uc-ken-burns-a',
    spawn: { x: 0, z: 12, timeOfDay: 18.4 },
  },
  {
    id: 'marina',
    src: heroNight,
    shortLabel: 'Liman',
    title: 'Gece Limanı',
    mood: 'Neon & Yağmur',
    description: 'Yağmurlu iskele, vinçler ve neon ışıklı sahil yoluna in.',
    position: '76% 50%',
    motionClass: 'uc-ken-burns-b',
    spawn: { x: -2520, z: 2220, timeOfDay: 22.15 },
  },
  {
    id: 'raceway',
    src: heroCoast,
    shortLabel: 'Pist',
    title: 'Sahil & Pist',
    mood: 'Yarış & Marina',
    description: 'Palmiyeli bulvarlar ve açık yarış pistinden tam gaz çık.',
    position: '68% 54%',
    motionClass: 'uc-ken-burns-a',
    spawn: { x: 3610, z: -15, timeOfDay: 16.35 },
  },
];

const INTRO_QUOTES: Array<{ text: string; start: number; end: number }> = [
  { text: 'Her şehrin bir hikâyesi vardır.', start: 2.2, end: 5.7 },
  { text: 'Bu şehirde herkesin bir sırrı var.', start: 6.0, end: 9.5 },
  { text: 'Güç kazanılır. Saygı hak edilir.', start: 9.8, end: 13.3 },
  { text: 'Kuralları sen belirle.', start: 13.6, end: 17.0 },
];

const LOADING_TIPS: string[] = [
  'M tuşu ile tam haritayı ve GPS rotasını açabilirsin.',
  'E tuşu ile araçlara binip inebilir, atölyelerde aracını özelleştirebilirsin.',
  'Yarış pistindeki başlangıç kapısından geçerek tur süreni geliştirebilirsin.',
  'Boşluk tuşu ile yaya iken zıplayabilir, araçta el freniyle drift yapabilirsin.',
  'Ayarlar, ses ve grafik seçeneklerine oyun içindeki üst menüden ulaşabilirsin.',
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

function HeroArtworkBackdrop({
  activeIndex,
  disableMotion,
}: {
  activeIndex: number;
  disableMotion: boolean;
}) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-[#07080b]">
      {HERO_SLIDES.map((slide, idx) => {
        const active = idx === activeIndex;
        return (
          <img
            key={slide.id}
            src={slide.src}
            alt=""
            decoding="async"
            loading={idx === 0 ? 'eager' : 'lazy'}
            style={{ objectPosition: slide.position }}
            className={`absolute inset-0 h-full w-full object-cover select-none transition-opacity duration-[1200ms] ease-in-out ${
              active ? 'opacity-100' : 'opacity-0'
            } ${!disableMotion && active ? slide.motionClass : ''}`}
          />
        );
      })}

      {/* Balanced GTA-style atmospheric vignette & directional readability scrims */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#050608]/95 via-[#050608]/22 to-[#050608]/58" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#050608]/72 via-[#050608]/18 to-transparent" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_46%,rgba(5,6,8,0.52)_100%)]" />
    </div>
  );
}

export function CinematicIntro({
  hud,
  lowPower,
  hasProgress,
  onRegisterIntroTick,
  onStartGame,
  onSkipIntro,
  onHover,
}: CinematicIntroProps) {
  const [tipIndex, setTipIndex] = useState(0);
  const [slideIndex, setSlideIndex] = useState(0);
  const [slideCycleKey, setSlideCycleKey] = useState(0);
  const actionLockRef = useRef(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const registerRef = useRef(onRegisterIntroTick);
  registerRef.current = onRegisterIntroTick;

  const onStartGameRef = useRef(onStartGame);
  onStartGameRef.current = onStartGame;

  const onSkipIntroRef = useRef(onSkipIntro);
  onSkipIntroRef.current = onSkipIntro;

  const slideIndexRef = useRef(slideIndex);
  slideIndexRef.current = slideIndex;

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

  const selectSlide = (nextIdx: number) => {
    const normalized = ((nextIdx % HERO_SLIDES.length) + HERO_SLIDES.length) % HERO_SLIDES.length;
    setSlideIndex(normalized);
    setSlideCycleKey((k) => k + 1);
  };

  // Reset action lock whenever phase changes
  useEffect(() => {
    actionLockRef.current = false;
  }, [hud.phase]);

  // Auto-advance stylized key-art scenes during loading & main menu (resets cleanly on manual pick/swipe)
  useEffect(() => {
    if (hud.phase !== 'loading' && hud.phase !== 'menu') return;
    const id = window.setInterval(() => {
      setSlideIndex((i) => (i + 1) % HERO_SLIDES.length);
      setSlideCycleKey((k) => k + 1);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(id);
  }, [hud.phase, slideCycleKey]);

  // Rotate short gameplay tips strictly during loading phase
  useEffect(() => {
    if (hud.phase !== 'loading') return;
    const id = window.setInterval(() => {
      setTipIndex((i) => (i + 1) % LOADING_TIPS.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, [hud.phase]);

  // Allow keyboard skip (Space / Enter / Esc) during cinematic intro
  useEffect(() => {
    if (hud.phase !== 'intro') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        if (actionLockRef.current) return;
        actionLockRef.current = true;
        onSkipIntroRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.phase]);

  // Allow ArrowLeft/ArrowRight to browse city scenes and Enter/Space to start on desktop
  useEffect(() => {
    if (hud.phase !== 'menu') return;
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const onInteractive =
        active &&
        (active.tagName === 'BUTTON' ||
          active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'A' ||
          active.isContentEditable);

      if (e.code === 'ArrowRight') {
        e.preventDefault();
        setSlideIndex((i) => (i + 1) % HERO_SLIDES.length);
        setSlideCycleKey((k) => k + 1);
        return;
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setSlideIndex((i) => (i - 1 + HERO_SLIDES.length) % HERO_SLIDES.length);
        setSlideCycleKey((k) => k + 1);
        return;
      }
      if (onInteractive || (e.code !== 'Enter' && e.code !== 'Space')) return;
      e.preventDefault();
      if (actionLockRef.current) return;
      actionLockRef.current = true;
      onStartGameRef.current(HERO_SLIDES[slideIndexRef.current].spawn);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.phase]);

  // Drive every intro overlay element directly from WebGL rAF clock (zero React re-renders)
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

  const handleStartWithSpawn = (spawn: LaunchSpawn) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    onStartGame(spawn);
  };

  const handleSkipClick = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    onSkipIntro();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartXRef.current = t.clientX;
    touchStartYRef.current = t.clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current;
    const startY = touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    if (startX === null || startY === null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      selectSlide(dx < 0 ? slideIndex + 1 : slideIndex - 1);
    }
  };

  const activeSlide = HERO_SLIDES[slideIndex];

  // ==================== 1. GTA-STYLE KEY-ART LOADING SCREEN ====================
  if (hud.phase === 'loading') {
    const pct = Math.max(0, Math.min(100, Math.round(hud.loadProgress)));
    return (
      <div className="fixed inset-0 z-40 flex flex-col justify-between overflow-hidden bg-[#07080b] pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:p-10 md:p-12">
        <HeroArtworkBackdrop activeIndex={slideIndex} disableMotion={lowFx} />

        {/* Subtle top scene caption */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div
            className="flex items-center gap-2 font-display text-[11px] sm:text-xs font-semibold tracking-[0.22em] text-[#F2F2EE]/88 uppercase"
            style={{ textShadow: '0 2px 10px rgba(0,0,0,0.9)' }}
          >
            <span className="h-1.5 w-1.5 bg-[#E53945] shrink-0" />
            <span className="truncate">{activeSlide.title}</span>
          </div>
          <span className="font-mono-num text-[11px] text-[#F2F2EE]/75 shrink-0" style={{ textShadow: '0 2px 10px rgba(0,0,0,0.9)' }}>
            {String(slideIndex + 1).padStart(2, '0')} / {String(HERO_SLIDES.length).padStart(2, '0')}
          </span>
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-5 sm:gap-8">
          <div className="shrink-0">
            <h1 className="uc-gta-title font-display text-[clamp(2.4rem,8vw,4.75rem)] font-bold tracking-[0.07em] leading-none uppercase select-none">
              UNDERCITY
            </h1>
            <div className="mt-2.5 h-[3px] w-20 -skew-x-12 bg-[#E53945]" />
          </div>

          <div className="w-full md:max-w-md">
            <div className="flex items-center justify-between gap-4 text-xs mb-2">
              <span className="text-[#F2F2EE] font-medium truncate">{hud.loadStatus}</span>
              <span className="font-mono-num text-[#F2F2EE] font-semibold shrink-0">{pct}%</span>
            </div>

            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label="Oyun yükleme ilerlemesi"
              className="relative h-[3px] w-full overflow-hidden bg-white/20"
            >
              <div
                className="absolute inset-y-0 left-0 w-full origin-left bg-[#E53945] transition-transform duration-150 ease-out"
                style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }}
              />
            </div>

            <p
              key={tipIndex}
              className="uc-menu-reveal mt-3 min-h-[2.2rem] text-[11px] sm:text-xs text-[#F2F2EE]/82 leading-relaxed"
              style={{ textShadow: '0 2px 10px rgba(0,0,0,0.9)' }}
            >
              {LOADING_TIPS[tipIndex]}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 2. CINEMATIC INTRO SEQUENCE ====================
  if (hud.phase === 'intro') {
    return (
      <div className="fixed inset-0 z-40 overflow-hidden select-none">
        <div
          ref={blackoutRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#050608] will-change-[opacity]"
          style={{ opacity: 1 }}
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(6,7,10,0.68)_100%)]"
        />

        <div
          ref={logoGlowRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(229,57,69,0.16),transparent_62%)] will-change-[opacity]"
          style={{ opacity: 0 }}
        />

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
              <h1 className="uc-gta-title font-display text-5xl sm:text-7xl md:text-8xl lg:text-9xl font-bold tracking-[0.12em] leading-none uppercase">
                UNDERCITY
              </h1>
              {!lowFx && (
                <div
                  aria-hidden="true"
                  className="uc-sheen-bar pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                />
              )}
            </div>
            <div
              ref={logoLineRef}
              className="mx-auto mt-4 h-[3px] origin-center bg-[#E53945] will-change-transform"
              style={{ width: 'min(360px, 68vw)', transform: 'scaleX(0)' }}
            />
            <p
              className="mt-3.5 font-display text-sm sm:text-base md:text-lg tracking-[0.28em] text-[#F2F2EE]/90 uppercase"
              style={{ textShadow: '0 2px 14px rgba(0,0,0,0.88)' }}
            >
              Kural Tanımayan Şehir
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSkipClick}
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-50 inline-flex min-h-[44px] items-center gap-1.5 rounded-[3px] bg-[#0a0c10]/74 hover:bg-[#1b1f27]/90 border border-white/20 px-4 text-xs font-display font-semibold tracking-[0.12em] text-[#F2F2EE] backdrop-blur-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945] cursor-pointer whitespace-nowrap"
        >
          <span>ATLA</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </button>

        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 left-0 right-0 h-[2px] bg-white/15 z-50"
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

  // ==================== 3. RESPONSIVE GTA-INSPIRED KEY-ART MAIN MENU ====================
  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="fixed inset-0 z-30 flex flex-col justify-between overflow-hidden bg-[#07080b] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.9rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-8 sm:py-6 lg:px-12 lg:py-8"
    >
      <HeroArtworkBackdrop activeIndex={slideIndex} disableMotion={lowFx} />

      {/* Desktop side arrows for browsing city key art */}
      <button
        type="button"
        onClick={() => selectSlide(slideIndex - 1)}
        aria-label="Önceki sahne"
        className="hidden lg:flex fixed left-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/35 border border-white/15 text-[#F2F2EE]/80 hover:bg-black/60 hover:text-[#F2F2EE] hover:border-white/35 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945]"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={() => selectSlide(slideIndex + 1)}
        aria-label="Sonraki sahne"
        className="hidden lg:flex fixed right-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/35 border border-white/15 text-[#F2F2EE]/80 hover:bg-black/60 hover:text-[#F2F2EE] hover:border-white/35 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945]"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Top Editorial Bar (active scene caption + interactive story progress bars; zero in-game controls) */}
      <header className="relative z-10 flex items-center justify-between gap-4">
        <div
          key={activeSlide.id}
          className="uc-menu-reveal flex items-center gap-2 min-w-0 font-display text-[11px] sm:text-xs font-semibold tracking-[0.2em] text-[#F2F2EE] uppercase"
          style={{ textShadow: '0 2px 10px rgba(0,0,0,0.92)' }}
        >
          <span className="h-2 w-2 bg-[#E53945] shrink-0" />
          <span className="truncate">{activeSlide.title}</span>
          <span aria-hidden="true" className="hidden sm:inline text-white/45">·</span>
          <span className="hidden sm:inline text-[#F2F2EE]/75 whitespace-nowrap">{activeSlide.mood}</span>
        </div>

        <div
          role="tablist"
          aria-label="Şehir sahneleri"
          className="flex items-center gap-1.5 sm:gap-2 shrink-0"
        >
          {HERO_SLIDES.map((slide, idx) => {
            const isActive = idx === slideIndex;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`${slide.title} sahnesini göster`}
                onClick={() => selectSlide(idx)}
                className="flex min-h-[44px] items-center px-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945] rounded-[2px]"
              >
                <span className="relative block h-[3px] w-10 sm:w-16 md:w-20 overflow-hidden bg-white/28">
                  {isActive && (
                    <span
                      key={slideCycleKey}
                      className={`block h-full w-full bg-[#E53945] ${lowFx ? '' : 'uc-slide-progress'}`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Bottom Composition: bold title + pure launch modes (no Settings/Garage/Map/Audio controls) */}
      <div className="relative z-10 flex flex-col gap-4 sm:gap-5 uc-menu-reveal">
        {/* Title Lockup + Primary Play CTA */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-8">
          <div className="min-w-0">
            <h1 className="uc-gta-title font-display text-[clamp(2.6rem,9.5vw,5.75rem)] font-bold tracking-[0.06em] leading-[0.94] uppercase select-none">
              UNDERCITY
            </h1>
            <div className="mt-2 sm:mt-2.5 flex items-center gap-3">
              <span className="h-[3px] w-12 sm:w-16 -skew-x-12 bg-[#E53945] shrink-0" />
              <p
                className="font-display text-[11px] sm:text-xs font-semibold tracking-[0.26em] text-[#F2F2EE]/90 uppercase whitespace-nowrap"
                style={{ textShadow: '0 2px 10px rgba(0,0,0,0.92)' }}
              >
                Kural Tanımayan Şehir
              </p>
            </div>
            <p
              key={`desc-${activeSlide.id}`}
              className="uc-menu-reveal mt-2 max-w-md text-xs sm:text-sm text-[#F2F2EE]/82 leading-snug"
              style={{ textShadow: '0 2px 12px rgba(0,0,0,0.95)' }}
            >
              {activeSlide.description}
            </p>
          </div>

          <div className="flex flex-col items-stretch md:items-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleStartWithSpawn(activeSlide.spawn)}
              onMouseEnter={onHover}
              className="group inline-flex h-13 sm:h-14 w-full md:w-auto md:min-w-[238px] items-center justify-between gap-5 rounded-[3px] border border-white/30 bg-[#E53945] px-6 sm:px-7 font-display text-sm sm:text-base font-bold tracking-[0.14em] text-[#F2F2EE] shadow-[0_12px_36px_rgba(0,0,0,0.58)] transition-all duration-150 hover:bg-[#cf2c38] hover:border-white/55 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2F2EE] cursor-pointer whitespace-nowrap"
            >
              <span className="transition-transform duration-150 group-hover:translate-x-1">
                {hasProgress ? 'DEVAM ET' : `OYNA · ${activeSlide.shortLabel.toUpperCase()}`}
              </span>
              <Play className="w-4 h-4 fill-current shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
            </button>

            <span
              className="hidden [@media(hover:hover)_and_(pointer:fine)]:inline font-mono-num text-[11px] tracking-wide text-[#F2F2EE]/72"
              style={{ textShadow: '0 2px 8px rgba(0,0,0,0.92)' }}
            >
              Enter: Başla · ← →: Sahne
            </span>
          </div>
        </div>

        {/* GTA-style Quick-Launch District Strip (Desktop & Landscape Tablet: full horizontal cards; Portrait Mobile: compact 3-up preview grid) */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {HERO_SLIDES.map((slide, idx) => {
            const active = idx === slideIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onMouseEnter={() => {
                  onHover();
                  selectSlide(idx);
                }}
                onFocus={() => selectSlide(idx)}
                onClick={() => {
                  if (active) {
                    handleStartWithSpawn(slide.spawn);
                  } else {
                    selectSlide(idx);
                  }
                }}
                className={`group relative flex flex-col md:flex-row md:items-center overflow-hidden rounded-[3px] border text-left backdrop-blur-sm transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E53945] ${
                  active
                    ? 'border-[#E53945] bg-[#12151c]/88 shadow-[0_8px_24px_rgba(0,0,0,0.48)]'
                    : 'border-white/18 bg-[#0b0d12]/68 hover:border-white/40 hover:bg-[#12151c]/82'
                }`}
              >
                {/* Crisp cropped key-art thumbnail */}
                <div className="relative h-14 w-full md:h-[68px] md:w-28 lg:h-[76px] lg:w-36 shrink-0 overflow-hidden bg-black">
                  <img
                    src={slide.src}
                    alt={slide.title}
                    style={{ objectPosition: slide.position }}
                    className={`h-full w-full object-cover transition-transform duration-300 ${
                      active ? 'scale-105' : 'opacity-80 group-hover:opacity-100 group-hover:scale-105'
                    }`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0b0d12]/55" />
                </div>

                {/* Compact label */}
                <div className="flex flex-1 items-center justify-between gap-2 px-2.5 py-2 md:px-3.5 md:py-2 min-w-0">
                  <div className="min-w-0">
                    <div
                      className={`font-display text-[11px] sm:text-xs md:text-sm font-bold tracking-[0.06em] uppercase truncate ${
                        active ? 'text-[#F2F2EE]' : 'text-[#F2F2EE]/82 group-hover:text-[#F2F2EE]'
                      }`}
                    >
                      <span className="md:hidden">{slide.shortLabel}</span>
                      <span className="hidden md:inline">{slide.title}</span>
                    </div>
                    <div className="hidden md:block mt-0.5 text-[11px] text-[#AEB5BE] truncate">
                      {slide.mood}
                    </div>
                  </div>
                  <Play
                    className={`hidden sm:block w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                      active
                        ? 'fill-[#E53945] text-[#E53945] translate-x-0.5'
                        : 'text-white/45 group-hover:text-[#F2F2EE]'
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
