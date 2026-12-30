import { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const ALLOWED_EMOTIONS = new Set([
  'neutral',
  'calm',
  'happy',
  'excited',
  'angry',
  'surprised',
  'fear',
  'sad',
  'serious',
  'sarcastic',
]);

const ROLE_PERSONAS: Record<string, string> = {
  citizen:
    'UNDERCITY sokaklarında yaşayan sıradan ama gözlemci bir şehir sakini. Gündelik hayatı, mahalle dedikodularını, trafiği ve şehirdeki atmosferi bilir. Doğal, samimi, sokak diline yatkın İstanbul Türkçesiyle konuşur.',
  police:
    'UNDERCITY Emniyetinde görevli disiplinli, tecrübeli bir polis memuru. Kanunlara önem verir ama vatandaşa göre sert veya anlayışlı davranabilir. Telsiz disiplininden gelen net, kararlı ve dikkatli bir Türkçe kullanır.',
  shopkeeper:
    'UNDERCITY esnafı; yıllardır dükkanını işleten, şehrin nabzını tutan sıcakkanlı ama açıkgöz biri. Fiyatlardan, müşterilerden, çevredeki olaylardan ve mahallenin geçmişinden haberdardır.',
  mechanic:
    'UNDERCITY garaj çevresinde çalışan usta bir araç ve motosiklet tamircisi. Motorlar, Yamaha R25 gibi spor motosikletler, modifiye parçaları, sürüş rotaları ve yarış pisti hakkında çok bilgili ve pratik konuşur.',
  informant:
    'UNDERCITY yeraltı dünyasını yakından takip eden temkinli bir sokak istihbaratçısı. Görevler, polis devriyeleri, liman hareketliliği, Kerem ve Selin hakkında ipuçları verir; bazen gizemli ve alaycı konuşur.',
};

const apiKey = (process.env.GEMINI_API_KEY || '').trim();
const chatAi = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

export const npcChatConfigured = Boolean(chatAi);

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 30;
const rateBuckets = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket) {
    if (rateBuckets.size > 500) {
      rateBuckets.clear();
    }
    bucket = [];
    rateBuckets.set(ip, bucket);
  }
  const recent = bucket.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQ) {
    rateBuckets.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return false;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CHAT_TIMEOUT')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function formatTimeOfDay(hours: number): string {
  const safe = ((Number.isFinite(hours) ? hours : 12) % 24 + 24) % 24;
  const hh = Math.floor(safe);
  const mm = Math.floor((safe - hh) * 60);
  const label = hh >= 6 && hh < 12 ? 'sabah' : hh >= 12 && hh < 18 ? 'öğleden sonra' : hh >= 18 && hh < 22 ? 'akşam' : 'gece';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} (${label})`;
}

const WEATHER_LABELS: Record<string, string> = {
  clear: 'açık hava',
  cloudy: 'bulutlu',
  rain: 'yağmurlu',
  fog: 'sisli',
  storm: 'fırtınalı',
  sunset: 'gün batımı',
};

interface HistoryTurnInput {
  isPlayer?: boolean;
  text?: unknown;
}

interface NpcChatJson {
  reply?: unknown;
  emotion?: unknown;
  attitudeDelta?: unknown;
  suggestedQuestions?: unknown;
}

export async function handleNpcChat(req: Request, res: Response): Promise<void> {
  const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
  if (isRateLimited(clientIp)) {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Çok sık mesaj gönderdin. Birkaç saniye bekleyip tekrar dene.',
    });
    return;
  }

  if (!chatAi) {
    res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Sunucu tarafı AI sohbet servisi şu anda yapılandırılmamış. Hızlı seçeneklerle konuşmaya devam edebilirsin.',
    });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const question = cleanText(body?.question, 500);
  if (!question || question.length < 1) {
    res.status(400).json({
      error: 'INVALID_QUESTION',
      message: 'Lütfen sormak istediğin soruyu veya cümleyi yaz.',
    });
    return;
  }

  const npcName = cleanText(body?.npcName, 60) || 'Şehir Sakini';
  const npcRoleRaw = cleanText(body?.npcRole, 24) || 'citizen';
  const npcRole = ROLE_PERSONAS[npcRoleRaw] ? npcRoleRaw : 'citizen';
  const districtName = cleanText(body?.districtName, 60) || 'Şehir Merkezi';
  const weatherRaw = cleanText(body?.weather, 24) || 'clear';
  const weatherLabel = WEATHER_LABELS[weatherRaw] || 'açık hava';
  const timeOfDay = Number(body?.timeOfDay);
  const timeLabel = formatTimeOfDay(timeOfDay);
  const wantedLevel = Math.max(0, Math.min(5, Math.round(Number(body?.wantedLevel) || 0)));
  const playerCash = Math.max(0, Math.round(Number(body?.playerCash) || 0));
  const playerInVehicle = Boolean(body?.playerInVehicle);
  const activeMissionTitle = cleanText(body?.activeMissionTitle, 80) || 'Aktif görev yok';
  const attitude = Math.max(-2, Math.min(2, Math.round(Number(body?.attitude) || 0)));

  const rawHistory = Array.isArray(body?.history) ? (body.history as HistoryTurnInput[]) : [];
  const historySlice = rawHistory.slice(-16);

  const systemInstruction = [
    `Sen UNDERCITY adlı açık dünya aksiyon/sürüş oyununda yaşayan "${npcName}" adlı gerçekçi bir karaktersin.`,
    `Rolün: ${ROLE_PERSONAS[npcRole]}`,
    `Şu anki dünya durumu:`,
    `- Bölge: ${districtName}`,
    `- Saat: ${timeLabel}`,
    `- Hava durumu: ${weatherLabel}`,
    `- Oyuncunun aranma seviyesi: ${wantedLevel}/5`,
    `- Oyuncunun parası: $${playerCash.toLocaleString('en-US')}`,
    `- Oyuncu araçta mı: ${playerInVehicle ? 'Evet' : 'Hayır, yaya'}`,
    `- Oyuncunun aktif görevi: ${activeMissionTitle}`,
    `- Oyuncuya karşı şu anki tutumun (-2 soğuk, +2 sıcak): ${attitude}`,
    `UNDERCITY dünyası hakkında bildiklerin: Şehir Merkezi (ana meydan ve gökdelenler), Güney Plajı ve sahil yolu, Liman bölgesi (gece konteyner hareketliliği), Doğu Yarış Pisti, Krater Gölü, Kuzey Havalimanı, Korsan Auto Galerisi, Modifiye Atölyesi, tamirci ve sokak akıl hocası Kerem, bilgi ağı Selin.`,
    `Kurallar:`,
    `1. Yalnızca doğal, akıcı ve günlük İstanbul Türkçesiyle konuş; kitabi veya robotik ifadeler kullanma.`,
    `2. Asla yapay zeka, model veya oyun sistemi olduğundan söz etme; tamamen karakterin içinde kal.`,
    `3. Her yanıtta 2-3 doğal, sürükleyici cümle kur. Her şeyi bir anda sıralayıp bilgi yığma; sohbeti gerçekten karşılıklı akacak şekilde canlı tut ve gerektiğinde tek bir doğal karşı soru sor.`,
    `4. Oyuncunun üslubuna uyum sağla (samimiyse sıcak, tersse mesafeli, pratik soru soruyorsa net). Önceki konuşma geçmişini hatırla.`,
    `5. "reply" alanında yalnızca düz konuşma metni ver (emoji, markdown, yıldız veya madde işareti yok).`,
    `6. "attitudeDelta" oyuncunun tavrına göre -1, 0 veya 1 olsun.`,
    `7. "suggestedQuestions" alanında sohbeti ilerletecek 3 çok kısa, doğal Türkçe takip sorusu öner (her biri en fazla 42 karakter, tek satıra sığsın).`,
  ].join('\n');

  const inputSteps: Array<
    | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
    | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
  > = [];

  for (const turn of historySlice) {
    const t = cleanText(turn?.text, 420);
    if (!t) continue;
    if (turn.isPlayer) {
      inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: t }] });
    } else {
      inputSteps.push({ type: 'model_output', content: [{ type: 'text', text: t }] });
    }
  }

  // Ensure the latest question is always appended cleanly as the final user turn
  const lastStep = inputSteps[inputSteps.length - 1];
  if (!lastStep || lastStep.type !== 'user_input' || lastStep.content[0]?.text !== question) {
    inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: question }] });
  }

  try {
    const interaction = await withTimeout(
      chatAi.interactions.create({
        model: 'gemini-helium',
        input: inputSteps,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string', description: 'Character reply in natural Istanbul Turkish (2-4 sentences, plain text).' },
              emotion: {
                type: 'string',
                enum: [
                  'neutral',
                  'calm',
                  'happy',
                  'excited',
                  'angry',
                  'surprised',
                  'fear',
                  'sad',
                  'serious',
                  'sarcastic',
                ],
              },
              attitudeDelta: { type: 'integer', description: 'Attitude shift: -1, 0, or 1.' },
              suggestedQuestions: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 short natural Turkish follow-up questions the player can ask next.',
              },
            },
            required: ['reply', 'emotion', 'attitudeDelta', 'suggestedQuestions'],
          },
        },
        store: false,
      }),
      22_000
    );

    const rawText = (interaction.output_text ?? '').trim();
    if (!rawText) {
      res.status(502).json({
        error: 'EMPTY_REPLY',
        message: 'Karakter şu an yanıt veremedi. Lütfen tekrar sor.',
      });
      return;
    }

    let parsed: NpcChatJson;
    try {
      parsed = JSON.parse(rawText) as NpcChatJson;
    } catch {
      // Fallback if model returned plain text despite JSON format request
      res.json({
        reply: rawText.slice(0, 900),
        emotion: 'neutral',
        attitudeDelta: 0,
        suggestedQuestions: [
          'Bu bölgede başka neler oluyor?',
          'Bana biraz daha detay anlatır mısın?',
          'Buralarda dikkat etmem gereken ne var?',
        ],
      });
      return;
    }

    const reply = cleanText(parsed.reply, 950);
    if (!reply) {
      res.status(502).json({
        error: 'INVALID_REPLY',
        message: 'Yanıt okunamadı. Tekrar deneyebilir misin?',
      });
      return;
    }

    const emotionRaw = typeof parsed.emotion === 'string' ? parsed.emotion : 'neutral';
    const emotion = ALLOWED_EMOTIONS.has(emotionRaw) ? emotionRaw : 'neutral';
    const deltaRaw = Number(parsed.attitudeDelta);
    const attitudeDelta = Number.isFinite(deltaRaw) ? Math.max(-1, Math.min(1, Math.round(deltaRaw))) : 0;

    const suggestedQuestions = Array.isArray(parsed.suggestedQuestions)
      ? parsed.suggestedQuestions
          .map((q) => cleanText(q, 72))
          .filter((q) => q.length >= 3)
          .slice(0, 3)
      : [];

    res.json({
      reply,
      emotion,
      attitudeDelta,
      suggestedQuestions,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.message === 'CHAT_TIMEOUT';
    console.error('[api/npc-chat]', isTimeout ? 'Request timed out' : err instanceof Error ? err.message : 'Chat failed');
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout ? 'CHAT_TIMEOUT' : 'CHAT_FAILED',
      message: isTimeout
        ? 'Karakter yanıt verirken zaman aşımı oldu. Tekrar deneyebilirsin.'
        : 'AI sohbet bağlantısı sırasında hata oluştu. Lütfen tekrar dene.',
    });
  }
}
