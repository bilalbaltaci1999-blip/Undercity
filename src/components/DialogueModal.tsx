import { useEffect, useRef, useState } from 'react';
import { History, Loader2, Volume2, VolumeX, X } from 'lucide-react';
import { DialogueHudState } from '../game/types';

interface DialogueModalProps {
  dialogue: DialogueHudState;
  voiceEnabled: boolean;
  muted: boolean;
  subtitlesEnabled: boolean;
  onSelectChoice: (choiceId: string) => void;
  onToggleVoice: () => void;
  onClose: () => void;
}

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
  const [showHistory, setShowHistory] = useState(false);

  const lastPadAtRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isThinking = Boolean(dialogue.isThinking || dialogue.phase === 'npc_thinking');
  const isSpeaking = dialogue.voiceStatus === 'speaking';
  const isLoadingVoice = dialogue.voiceStatus === 'loading' && voiceEnabled && !muted && !isThinking;
  const quickChoices = dialogue.choices.slice(0, 3);
  const canChoose = !isThinking && quickChoices.length > 0;

  const messages = dialogue.history?.length
    ? dialogue.history
    : [
        {
          id: 'current',
          speaker: dialogue.speaker,
          isPlayer: dialogue.speakerIsPlayer,
          text: dialogue.text,
          emotion: dialogue.emotion,
          timestamp: 0,
        },
      ];

  const lastNpcMsg = [...messages].reverse().find((m) => !m.isPlayer) ?? messages[messages.length - 1];
  const lastPlayerMsg = [...messages].reverse().find((m) => m.isPlayer) ?? null;

  useEffect(() => {
    setSelectedIdx(0);
  }, [dialogue.npcId, dialogue.turnCount]);

  useEffect(() => {
    setShowHistory(false);
  }, [dialogue.npcId]);

  useEffect(() => {
    if (!showHistory) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [showHistory, messages.length, isThinking]);

  // Keyboard shortcuts: 1-3 select choice, arrows navigate, Enter confirms, Escape closes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showHistory) {
          setShowHistory(false);
          return;
        }
        onClose();
        return;
      }

      if (!canChoose) return;

      if (e.key >= '1' && e.key <= '3') {
        const idx = parseInt(e.key, 10) - 1;
        const choice = quickChoices[idx];
        if (choice) {
          e.preventDefault();
          e.stopPropagation();
          onSelectChoice(choice.id);
        }
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + quickChoices.length) % quickChoices.length);
      } else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % quickChoices.length);
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        const choice = quickChoices[selectedIdx];
        if (choice) onSelectChoice(choice.id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [canChoose, quickChoices, selectedIdx, showHistory, onSelectChoice, onClose]);

  // Lightweight gamepad support
  useEffect(() => {
    if (!canChoose || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (now - lastPadAtRef.current < 210) return;
      const pad = navigator.getGamepads()[0];
      if (!pad) return;
      const prev = pad.buttons[14]?.pressed || pad.buttons[12]?.pressed || pad.axes[0] < -0.65;
      const next = pad.buttons[15]?.pressed || pad.buttons[13]?.pressed || pad.axes[0] > 0.65;
      const confirm = pad.buttons[0]?.pressed;
      const cancel = pad.buttons[1]?.pressed;
      if (prev) {
        lastPadAtRef.current = now;
        setSelectedIdx((i) => (i - 1 + quickChoices.length) % quickChoices.length);
      } else if (next) {
        lastPadAtRef.current = now;
        setSelectedIdx((i) => (i + 1) % quickChoices.length);
      } else if (confirm) {
        lastPadAtRef.current = now;
        const choice = quickChoices[selectedIdx];
        if (choice) onSelectChoice(choice.id);
      } else if (cancel) {
        lastPadAtRef.current = now;
        onClose();
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [canChoose, quickChoices, selectedIdx, onSelectChoice, onClose]);

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 pointer-events-none flex justify-center px-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
      role="dialog"
      aria-label={`${dialogue.npcName} ile diyalog`}
    >
      <div className="pointer-events-auto w-full max-w-2xl rounded-2xl bg-[#0c0f16]/88 backdrop-blur-lg border border-white/12 shadow-[0_20px_50px_rgba(0,0,0,0.6)] overflow-hidden">
        {/* Thin top accent */}
        <div
          className={`h-[2px] w-full transition-colors duration-300 ${
            isThinking
              ? 'bg-gradient-to-r from-amber-500/25 via-amber-400 to-amber-500/25 animate-pulse'
              : isSpeaking
                ? 'bg-gradient-to-r from-transparent via-amber-400/90 to-transparent'
                : 'bg-gradient-to-r from-transparent via-white/25 to-transparent'
          }`}
        />

        <div className="px-4 sm:px-5 pt-3 pb-3.5 space-y-2.5">
          {/* Minimal header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-[15px] font-bold tracking-wide text-amber-300 truncate">
                {dialogue.npcName}
              </span>
              <span className="text-[11px] text-zinc-400 truncate">
                {dialogue.npcRoleLabel}
              </span>

              {isThinking && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-200/90 ml-1 shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Düşünüyor
                </span>
              )}
              {!isThinking && isLoadingVoice && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 ml-1 shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Ses
                </span>
              )}
              {!isThinking && !isLoadingVoice && isSpeaking && (
                <span className="inline-flex items-end gap-[2px] h-2.5 ml-1 shrink-0" aria-label="Konuşuyor">
                  <span className="w-[2px] h-1.5 bg-amber-300 rounded-full animate-pulse" />
                  <span className="w-[2px] h-2.5 bg-amber-200 rounded-full animate-bounce" />
                  <span className="w-[2px] h-1.5 bg-amber-300 rounded-full animate-pulse" />
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  title={showHistory ? 'Geçmişi Gizle' : 'Geçmiş'}
                  aria-label="Konuşma Geçmişi"
                  className={`h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    showHistory
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/10'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span className="font-mono-num">{messages.length}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleVoice}
                title={voiceEnabled && !muted ? 'Sesi Kapat' : 'Sesi Aç'}
                aria-label={voiceEnabled && !muted ? 'Sesi Kapat' : 'Sesi Aç'}
                className="w-7 h-7 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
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
                title="Kapat (Esc)"
                aria-label="Konuşmayı Bitir"
                className="w-7 h-7 rounded-lg text-zinc-400 hover:text-white hover:bg-[#E53945]/85 flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Speech content */}
          {showHistory ? (
            <div
              ref={scrollRef}
              className="max-h-[30vh] sm:max-h-[210px] overflow-y-auto space-y-2 pr-1 pt-0.5 scroll-smooth"
            >
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.isPlayer ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-3 py-2 text-[13px] leading-relaxed break-words ${
                      msg.isPlayer
                        ? 'bg-white/12 text-zinc-100 rounded-tr-sm'
                        : 'bg-black/35 border border-white/10 text-zinc-50 rounded-tl-sm'
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-semibold mb-0.5 ${
                        msg.isPlayer ? 'text-sky-300' : 'text-amber-300'
                      }`}
                    >
                      {msg.isPlayer ? 'Sen' : dialogue.npcName}
                    </span>
                    {msg.text}
                  </div>
                </div>
              ))}
              {isThinking && (
                <div className="flex items-center gap-2 text-xs text-zinc-400 px-1 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                  <span>Cevaplıyor...</span>
                </div>
              )}
            </div>
          ) : (
            (subtitlesEnabled || isThinking || !voiceEnabled || muted) && (
              <div className="space-y-1">
                {lastPlayerMsg && (
                  <p className="text-[11.5px] text-zinc-400 truncate">
                    <span className="text-sky-300/90 font-medium">Sen:</span> {lastPlayerMsg.text}
                  </p>
                )}
                {isThinking ? (
                  <div className="flex items-center gap-2 text-[13.5px] text-zinc-300 py-0.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                    <span>Cevaplıyor...</span>
                  </div>
                ) : (
                  <p className="text-[14px] sm:text-[15.5px] leading-relaxed text-zinc-50 font-normal break-words">
                    “{lastNpcMsg?.text || dialogue.text}”
                  </p>
                )}
              </div>
            )
          )}

          {dialogue.chatError && (
            <p className="text-[11.5px] text-red-300/90 leading-snug">{dialogue.chatError}</p>
          )}

          {/* Ready-made on-screen choices only */}
          {canChoose && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {quickChoices.map((choice, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => onSelectChoice(choice.id)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] sm:text-[12.5px] leading-snug border transition-all cursor-pointer active:scale-[0.98] text-left ${
                      active
                        ? 'bg-white/16 border-white/30 text-white'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-zinc-200'
                    }`}
                  >
                    <span className="hidden sm:inline font-mono-num text-[10px] text-zinc-400 mr-1.5">
                      {idx + 1}
                    </span>
                    {choice.text}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
