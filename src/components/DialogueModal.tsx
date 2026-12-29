import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Volume2, VolumeX, X } from 'lucide-react';
import { DialogueChoiceTone, DialogueHudState, VoiceEmotion } from '../game/types';

interface DialogueModalProps {
  dialogue: DialogueHudState;
  voiceEnabled: boolean;
  muted: boolean;
  subtitlesEnabled: boolean;
  onSelectChoice: (choiceId: string) => void;
  onToggleVoice: () => void;
  onClose: () => void;
}

const EMOTION_LABELS: Record<VoiceEmotion, { label: string; color: string }> = {
  neutral: { label: 'Sakin', color: 'text-zinc-300 border-white/15 bg-white/5' },
  calm: { label: 'Rahat', color: 'text-sky-300 border-sky-400/35 bg-sky-500/10' },
  happy: { label: 'Neşeli', color: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/10' },
  excited: { label: 'Heyecanlı', color: 'text-amber-300 border-amber-400/35 bg-amber-500/10' },
  angry: { label: 'Gergin', color: 'text-red-300 border-red-400/40 bg-red-500/15' },
  surprised: { label: 'Şaşkın', color: 'text-fuchsia-300 border-fuchsia-400/35 bg-fuchsia-500/10' },
  fear: { label: 'Tedirgin', color: 'text-orange-300 border-orange-400/35 bg-orange-500/10' },
  sad: { label: 'Üzgün', color: 'text-indigo-300 border-indigo-400/35 bg-indigo-500/10' },
  serious: { label: 'Ciddi', color: 'text-amber-200 border-amber-300/35 bg-amber-500/10' },
  sarcastic: { label: 'Alaycı', color: 'text-violet-300 border-violet-400/35 bg-violet-500/10' },
};

const TONE_BADGE: Record<DialogueChoiceTone, { label: string; className: string }> = {
  friendly: { label: 'Dostça', className: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10' },
  neutral: { label: 'Tarafsız', className: 'text-zinc-300 border-white/15 bg-white/5' },
  tough: { label: 'Sert', className: 'text-red-300 border-red-400/35 bg-red-500/15' },
  funny: { label: 'Espri', className: 'text-amber-300 border-amber-400/30 bg-amber-500/10' },
  continue: { label: 'Devam', className: 'text-sky-300 border-sky-400/30 bg-sky-500/10' },
  end: { label: 'Bitir', className: 'text-zinc-400 border-white/15 bg-white/5' },
};

const ATTITUDE_DOTS = [-2, -1, 0, 1, 2];

export function DialogueModal({
  dialogue,
  voiceEnabled,
  muted,
  subtitlesEnabled,
  onSelectChoice,
  onToggleVoice,
  onClose,
}: DialogueModalProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const lastPadAtRef = useRef(0);

  const canChoose =
    dialogue.choices.length > 0 &&
    (dialogue.phase === 'awaiting_choice' || dialogue.phase === 'npc_speaking');

  // Reset highlighted choice whenever a new dialogue node arrives
  useEffect(() => {
    setSelectedIdx(0);
  }, [dialogue.npcId, dialogue.turnCount, dialogue.phase]);

  // Keyboard shortcuts: 1-4 quick reply, arrows move highlight, Enter confirms, Escape closes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!canChoose) return;

      if (e.key >= '1' && e.key <= '4') {
        const idx = parseInt(e.key, 10) - 1;
        const choice = dialogue.choices[idx];
        if (choice) {
          e.preventDefault();
          e.stopPropagation();
          onSelectChoice(choice.id);
        }
        return;
      }
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + dialogue.choices.length) % dialogue.choices.length);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % dialogue.choices.length);
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        const choice = dialogue.choices[selectedIdx];
        if (choice) onSelectChoice(choice.id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [canChoose, dialogue.choices, selectedIdx, onSelectChoice, onClose]);

  // Optional lightweight gamepad navigation while dialogue is open
  useEffect(() => {
    if (!canChoose || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (now - lastPadAtRef.current < 210) return;
      const pads = navigator.getGamepads();
      const pad = pads[0];
      if (!pad) return;
      const up = pad.buttons[12]?.pressed || pad.axes[1] < -0.65;
      const down = pad.buttons[13]?.pressed || pad.axes[1] > 0.65;
      const confirm = pad.buttons[0]?.pressed;
      const cancel = pad.buttons[1]?.pressed;
      if (up) {
        lastPadAtRef.current = now;
        setSelectedIdx((i) => (i - 1 + dialogue.choices.length) % dialogue.choices.length);
      } else if (down) {
        lastPadAtRef.current = now;
        setSelectedIdx((i) => (i + 1) % dialogue.choices.length);
      } else if (confirm) {
        lastPadAtRef.current = now;
        const choice = dialogue.choices[selectedIdx];
        if (choice) onSelectChoice(choice.id);
      } else if (cancel) {
        lastPadAtRef.current = now;
        onClose();
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [canChoose, dialogue.choices, selectedIdx, onSelectChoice, onClose]);

  const emo = EMOTION_LABELS[dialogue.emotion] ?? EMOTION_LABELS.neutral;
  const isSpeaking = dialogue.voiceStatus === 'speaking';
  const isLoading = dialogue.voiceStatus === 'loading' && voiceEnabled && !muted;
  const showLine = subtitlesEnabled || dialogue.speakerIsPlayer || canChoose || !voiceEnabled || muted;

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 pointer-events-none flex justify-center px-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
      role="dialog"
      aria-label={`${dialogue.npcName} ile diyalog`}
    >
      <div className="pointer-events-auto w-full max-w-3xl rounded-xl bg-gradient-to-t from-[#090b10]/96 via-[#10141c]/94 to-[#121722]/90 backdrop-blur-md border border-white/15 shadow-[0_18px_55px_rgba(0,0,0,0.65)] overflow-hidden transition-all duration-200">
        {/* Accent top bar */}
        <div
          className={`h-[2px] w-full transition-colors duration-300 ${
            dialogue.speakerIsPlayer
              ? 'bg-gradient-to-r from-sky-500/20 via-sky-400 to-sky-500/20'
              : dialogue.emotion === 'angry'
                ? 'bg-gradient-to-r from-red-600/20 via-red-500 to-red-600/20'
                : 'bg-gradient-to-r from-amber-500/20 via-amber-400 to-red-500/30'
          }`}
        />

        <div className="px-4 sm:px-5 pt-3 pb-3.5 space-y-2.5">
          {/* Header: NPC identity, role, emotion, attitude, voice indicator & controls */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                  dialogue.speakerIsPlayer
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span
                    className={`font-display text-sm sm:text-[15px] font-bold tracking-wide truncate ${
                      dialogue.speakerIsPlayer ? 'text-sky-300' : 'text-amber-300'
                    }`}
                  >
                    {dialogue.speakerIsPlayer ? 'Sen' : dialogue.npcName}
                  </span>
                  {!dialogue.speakerIsPlayer && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded border border-white/15 bg-white/5 text-zinc-300">
                      {dialogue.npcRoleLabel}
                    </span>
                  )}
                  <span className={`px-1.5 py-0.5 text-[10px] font-medium rounded border ${emo.color}`}>
                    {emo.label}
                  </span>
                </div>

                {/* Status line + relationship dots */}
                <div className="flex items-center gap-2 mt-0.5 text-[10px] text-zinc-400">
                  <span className="truncate">{dialogue.districtName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="flex items-center gap-0.5" title="NPC Tutumu">
                    {ATTITUDE_DOTS.map((step) => (
                      <span
                        key={step}
                        className={`w-1.5 h-1.5 rounded-full ${
                          step <= dialogue.attitude
                            ? dialogue.attitude < 0
                              ? 'bg-red-400'
                              : dialogue.attitude > 0
                                ? 'bg-emerald-400'
                                : 'bg-amber-300'
                            : 'bg-white/15'
                        }`}
                      />
                    ))}
                  </span>

                  {/* Live speech state */}
                  {isLoading && (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Ses hazırlanıyor</span>
                    </span>
                  )}
                  {!isLoading && isSpeaking && (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <span className="inline-flex items-end gap-[2px] h-2.5">
                        <span className="w-[2px] h-2 bg-emerald-400 rounded-full animate-pulse" />
                        <span className="w-[2px] h-2.5 bg-emerald-300 rounded-full animate-bounce" />
                        <span className="w-[2px] h-1.5 bg-emerald-400 rounded-full animate-pulse" />
                      </span>
                      <span>
                        {dialogue.voiceSource === 'gemini' ? 'Türkçe Dublaj' : 'Konuşuyor'}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleVoice}
                title={voiceEnabled && !muted ? 'Dublajı Kapat' : 'Dublajı Aç'}
                aria-label={voiceEnabled && !muted ? 'Dublajı Kapat' : 'Dublajı Aç'}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                {voiceEnabled && !muted ? (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                title="Konuşmayı Bitir (Esc)"
                aria-label="Konuşmayı Bitir"
                className="h-8 px-2.5 rounded-lg bg-white/5 hover:bg-red-600/80 border border-white/10 flex items-center gap-1 text-[11px] font-medium text-zinc-200 hover:text-white cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Kapat</span>
              </button>
            </div>
          </div>

          {/* Active spoken subtitle line */}
          {showLine && (
            <div className="rounded-lg bg-black/35 border border-white/10 px-3.5 py-2.5">
              <p className="text-[13px] sm:text-[15px] leading-relaxed font-medium text-zinc-100 break-words">
                “{dialogue.text}”
              </p>
            </div>
          )}

          {/* Reply options */}
          {canChoose ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
              {dialogue.choices.map((choice, idx) => {
                const badge = TONE_BADGE[choice.tone] ?? TONE_BADGE.neutral;
                const active = idx === selectedIdx;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => onSelectChoice(choice.id)}
                    className={`group min-h-[44px] w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.99] ${
                      active
                        ? 'bg-red-600/20 border-red-400/75 text-white shadow-[0_0_0_1px_rgba(248,113,113,0.2)]'
                        : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-5 h-5 rounded text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-red-500 text-white'
                            : 'bg-white/10 text-zinc-300 group-hover:bg-white/20'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="text-xs sm:text-[13px] font-medium leading-snug line-clamp-2">
                        {choice.text}
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider rounded border shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-0.5 px-0.5">
              <span>
                {dialogue.phase === 'player_speaking'
                  ? 'Yanıtın seslendiriliyor...'
                  : 'Diyalog devam ediyor...'}
              </span>
              <span className="hidden sm:inline font-mono-num text-zinc-500">ESC · Çık</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
