import {
  DialogueChoiceHud,
  DialogueChoiceTone,
  DialogueHudState,
  DialogueMessage,
  NpcRole,
  VoiceEmotion,
  VoiceRole,
  WeatherMode,
} from '../types';

export interface DialogueContext {
  npcId: string;
  npcName: string;
  npcRole: NpcRole;
  npcVoiceRole: VoiceRole;
  districtName: string;
  timeOfDay: number;
  weather: WeatherMode;
  wantedLevel: number;
  activeMissionTitle: string | null;
  playerCash: number;
  playerInVehicle: boolean;
}

export interface DialogueChoiceEffect {
  attitudeDelta?: number;
  cashDelta?: number;
  repDelta?: number;
  wantedDelta?: number;
  gpsTarget?: { name: string; x: number; z: number };
  triggerMissionId?: string;
}

interface DialogueChoiceDef {
  id: string;
  text: string;
  playerLine: string;
  playerEmotion: VoiceEmotion;
  tone: DialogueChoiceTone;
  nextNodeId: string | null;
  effect?: DialogueChoiceEffect;
  minAttitude?: number;
}

interface DialogueNodeDef {
  id: string;
  text: string;
  emotion: VoiceEmotion;
  choices: DialogueChoiceDef[];
}

interface NpcMemory {
  attitude: number; // -2..+2
  lastTalkAt: number;
  talkCount: number;
  recentLines: string[];
  lastChoiceTone: DialogueChoiceTone | null;
}

export interface DialogueActionResult {
  hud: DialogueHudState | null;
  speak?: {
    speaker: string;
    role: VoiceRole;
    emotion: VoiceEmotion;
    text: string;
    isPlayer: boolean;
    onDonePhase: 'awaiting_choice' | 'npc_reply' | 'close';
    pendingNpcNode?: { text: string; emotion: VoiceEmotion; nextChoices: DialogueChoiceDef[]; isEnd: boolean };
  };
  effect?: DialogueChoiceEffect;
  endedReason?: 'user' | 'distance' | 'complete' | 'cancelled';
}

export const NPC_ROLE_LABELS: Record<NpcRole, string> = {
  citizen: 'Şehir Sakini',
  police: 'Polis Memuru',
  shopkeeper: 'Esnaf',
  mechanic: 'Usta Tamirci',
  informant: 'Sokak İstihbaratı',
};

const MAX_MEMORY_NPCS = 80;
const NPC_REOPEN_COOLDOWN_MS = 1200;

export class DialogueSystem {
  private memories = new Map<string, NpcMemory>();
  private activeCtx: DialogueContext | null = null;
  private activeChoices: DialogueChoiceDef[] = [];
  private activeHud: DialogueHudState | null = null;
  private turnCount = 0;
  private pendingNpcReply: {
    text: string;
    emotion: VoiceEmotion;
    nextChoices: DialogueChoiceDef[];
    isEnd: boolean;
  } | null = null;
  private sessionSeq = 0;
  private msgSeq = 0;
  private history: DialogueMessage[] = [];
  private aiReady = true;

  public isActive(): boolean {
    return this.activeHud !== null && this.activeHud.active;
  }

  public getActiveNpcId(): string | null {
    return this.activeCtx?.npcId ?? null;
  }

  public getActiveContext(): DialogueContext | null {
    return this.activeCtx;
  }

  public getAttitude(): number {
    if (!this.activeCtx) return 0;
    return this.memories.get(this.activeCtx.npcId)?.attitude ?? 0;
  }

  public getHistory(): DialogueMessage[] {
    return this.history.map((m) => ({ ...m }));
  }

  public setAiReady(ready: boolean): void {
    this.aiReady = ready;
    if (this.activeHud) {
      this.activeHud.aiReady = ready;
    }
  }

  public getHudState(): DialogueHudState | null {
    return this.activeHud
      ? {
          ...this.activeHud,
          choices: [...this.activeHud.choices],
          history: this.history.map((m) => ({ ...m })),
        }
      : null;
  }

  private pushMessage(speaker: string, isPlayer: boolean, text: string, emotion?: VoiceEmotion): void {
    const clean = text.trim();
    if (!clean) return;
    this.history.push({
      id: `msg_${++this.msgSeq}`,
      speaker,
      isPlayer,
      text: clean,
      emotion,
      timestamp: Date.now(),
    });
    if (this.history.length > 40) {
      this.history = this.history.slice(-40);
    }
  }

  private buildOpenFollowUpChoices(ctx: DialogueContext): DialogueChoiceDef[] {
    const byRole: Record<NpcRole, string[]> = {
      police: [
        'Bölgede durum nasıl?',
        'Dikkat etmem gereken yer var mı?',
        'Bugün olağandışı bir şey oldu mu?',
      ],
      shopkeeper: [
        'İşler nasıl gidiyor?',
        'Burada en iyi mekan neresi?',
        'Son zamanlarda ne konuşuluyor?',
      ],
      mechanic: [
        'Motorumu nasıl hızlandırırım?',
        'Yarış pisti bugün canlı mı?',
        'En sağlam araç sence hangisi?',
      ],
      informant: [
        'Liman tarafında ne dönüyor?',
        'Hızlı iş var mı buralarda?',
        'Kerem ve Selin ne yapıyor?',
      ],
      citizen: [
        'Bu mahallede hayat nasıl?',
        'Gece gezmek güvenli mi?',
        'Bana önereceğin bir yer var mı?',
      ],
    };
    const prompts = byRole[ctx.npcRole] ?? byRole.citizen;
    return prompts.map((text, idx) => ({
      id: `ai_follow_${idx}_${this.turnCount}`,
      text,
      playerLine: text,
      playerEmotion: 'neutral' as VoiceEmotion,
      tone: 'continue' as DialogueChoiceTone,
      nextNodeId: null,
    }));
  }

  public getChoiceDef(choiceId: string): DialogueChoiceDef | null {
    return this.activeChoices.find((c) => c.id === choiceId) ?? null;
  }

  private getMemory(npcId: string): NpcMemory {
    let mem = this.memories.get(npcId);
    if (!mem) {
      if (this.memories.size >= MAX_MEMORY_NPCS) {
        let oldestKey: string | null = null;
        let oldestAt = Infinity;
        for (const [k, v] of this.memories.entries()) {
          if (v.lastTalkAt < oldestAt) {
            oldestAt = v.lastTalkAt;
            oldestKey = k;
          }
        }
        if (oldestKey) this.memories.delete(oldestKey);
      }
      mem = { attitude: 0, lastTalkAt: 0, talkCount: 0, recentLines: [], lastChoiceTone: null };
      this.memories.set(npcId, mem);
    }
    return mem;
  }

  private pickUnrepeated(mem: NpcMemory, candidates: string[]): string {
    const fresh = candidates.filter((c) => !mem.recentLines.includes(c));
    const pool = fresh.length > 0 ? fresh : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    mem.recentLines.push(chosen);
    if (mem.recentLines.length > 6) mem.recentLines.shift();
    return chosen;
  }

  private buildOpeningNode(ctx: DialogueContext, mem: NpcMemory): DialogueNodeDef {
    const isNight = ctx.timeOfDay >= 20 || ctx.timeOfDay < 6;
    const isRain = ctx.weather === 'rain' || ctx.weather === 'storm';

    // Returning NPC greeting based on memory
    if (mem.talkCount > 0 && mem.attitude <= -1) {
      return {
        id: 'open',
        text: this.pickUnrepeated(mem, [
          'Yine mi sen? Bu sefer fazla uzatma.',
          'Geçen sefer pek hoş ayrılmadık. Ne istiyorsun?',
        ]),
        emotion: 'angry',
        choices: [
          {
            id: 'apologize',
            text: 'Kusura bakma, biraz gergindim.',
            playerLine: 'Kusura bakma, geçen sefer biraz gergindim. Temiz bir sayfa açalım.',
            playerEmotion: 'calm',
            tone: 'friendly',
            nextNodeId: 'calm_down',
            effect: { attitudeDelta: 1, repDelta: 2 },
          },
          {
            id: 'short_q',
            text: 'Sadece bir soru soracağım.',
            playerLine: 'Uzun sürmeyecek, sadece kısa bir şey soracağım.',
            playerEmotion: 'neutral',
            tone: 'neutral',
            nextNodeId: 'ask_info',
          },
          {
            id: 'leave',
            text: 'Neyse, boş ver.',
            playerLine: 'Neyse, boş ver. Kolay gelsin.',
            playerEmotion: 'neutral',
            tone: 'end',
            nextNodeId: null,
          },
        ],
      };
    }

    if (ctx.npcRole === 'police') {
      if (ctx.wantedLevel > 0) {
        return {
          id: 'open',
          text: 'Dur bakalım! Telsizden senin eşkâlin geçti. Neler oluyor burada?',
          emotion: 'angry',
          choices: [
            {
              id: 'coop',
              text: 'Yanlış anlaşılma memur bey.',
              playerLine: 'Sakin olun memur bey, kesinlikle bir yanlış anlaşılma var.',
              playerEmotion: 'calm',
              tone: 'friendly',
              nextNodeId: 'police_warn',
              effect: { attitudeDelta: 1, wantedDelta: -18 },
            },
            {
              id: 'deny',
              text: 'Hiçbir şey bilmiyorum.',
              playerLine: 'Benim bir alakam yok, sokakta sadece yürüyordum.',
              playerEmotion: 'serious',
              tone: 'neutral',
              nextNodeId: 'police_warn',
            },
            {
              id: 'defy',
              text: 'İşim var, çekil önümden.',
              playerLine: 'Şu an uğraşamam memur bey, işim var.',
              playerEmotion: 'angry',
              tone: 'tough',
              nextNodeId: 'police_angry',
              effect: { attitudeDelta: -2, wantedDelta: 22 },
            },
          ],
        };
      }
      return {
        id: 'open',
        text: this.pickUnrepeated(mem, [
          isNight
            ? 'Gece devriyesindeyiz. Buralar sakin görünüyor, bir şey mi fark ettin?'
            : 'İyi günler. Trafik yoğun, hız sınırına dikkat et. Yardım lazım mı?',
          'Hey, bir dakika! Bu civarda şüpheli bir hareket gördün mü?',
        ]),
        emotion: 'serious',
        choices: [
          {
            id: 'tip_ok',
            text: 'Her şey yolunda, teşekkürler.',
            playerLine: 'Her şey yolunda memur bey, kolay gelsin.',
            playerEmotion: 'happy',
            tone: 'friendly',
            nextNodeId: 'police_friendly',
            effect: { attitudeDelta: 1, repDelta: 3 },
          },
          {
            id: 'ask_area',
            text: 'Bölge güvenli mi?',
            playerLine: `${ctx.districtName} civarı bugün nasıl, dikkat etmem gereken bir yer var mı?`,
            playerEmotion: 'neutral',
            tone: 'neutral',
            nextNodeId: 'police_tip',
          },
          {
            id: 'joke',
            text: 'Suçlu avındaysanız önce kahve için.',
            playerLine: 'Devriye uzun görünüyor, bu tempoya bir kahve şart.',
            playerEmotion: 'happy',
            tone: 'funny',
            nextNodeId: 'police_smile',
            effect: { attitudeDelta: 1 },
          },
          {
            id: 'leave',
            text: 'Şu an acelem var.',
            playerLine: 'Şu an acelem var, sonra görüşürüz.',
            playerEmotion: 'neutral',
            tone: 'end',
            nextNodeId: null,
          },
        ],
      };
    }

    if (ctx.npcRole === 'shopkeeper') {
      return {
        id: 'open',
        text: this.pickUnrepeated(mem, [
          isRain
            ? 'Bu yağmurda iyi ıslandın dostum. İçeri geçip bir şeyler bakmak ister misin?'
            : `Hoş geldin! ${ctx.districtName} tarafında bugün işler hareketli. Sana ne lazım?`,
          'Hey, bir dakika! Yeni mallar geldi, ilgini çekebilir.',
        ]),
        emotion: 'happy',
        choices: [
          {
            id: 'ask_news',
            text: 'Söyle, ne oldu?',
            playerLine: 'Söyle bakalım, buralarda yeni ne var?',
            playerEmotion: 'neutral',
            tone: 'friendly',
            nextNodeId: 'shop_news',
            effect: { attitudeDelta: 1 },
          },
          {
            id: 'ask_route',
            text: 'Yakınlarda iyi bir yer öner.',
            playerLine: 'Şehirde uğramaya değer bir yer önerir misin?',
            playerEmotion: 'calm',
            tone: 'continue',
            nextNodeId: 'shop_tip',
            effect: { gpsTarget: { name: 'Korsan Auto & Moto Galerisi', x: -360, z: 960 } },
          },
          {
            id: 'joke',
            text: 'Fiyatlar yine roket mi?',
            playerLine: 'Etiketler yine ateş pahası değildir umarım.',
            playerEmotion: 'sarcastic',
            tone: 'funny',
            nextNodeId: 'shop_laugh',
            effect: { attitudeDelta: 1 },
          },
          {
            id: 'leave',
            text: 'Sadece bakıyordum, sağ ol.',
            playerLine: 'Şimdilik bir şey lazım değil, kolay gelsin.',
            playerEmotion: 'calm',
            tone: 'end',
            nextNodeId: null,
          },
        ],
      };
    }

    if (ctx.npcRole === 'mechanic') {
      return {
        id: 'open',
        text: this.pickUnrepeated(mem, [
          'Motorun sesinden anlarım. Modifiye mi lazım yoksa sadece yol mu soruyorsun?',
          'Hey, bir dakika! Doğu pistinde bu gece sağlam yarış dönüyor, haberin olsun.',
        ]),
        emotion: 'excited',
        choices: [
          {
            id: 'ask_race',
            text: 'Yarış pisti nerede?',
            playerLine: 'Kulağa iyi geliyor. Pistin konumunu haritama işaretleyebilir misin?',
            playerEmotion: 'excited',
            tone: 'friendly',
            nextNodeId: 'mech_race',
            effect: { attitudeDelta: 1, gpsTarget: { name: 'Doğu Yarış Pisti', x: 3750, z: -160 } },
          },
          {
            id: 'ask_tune',
            text: 'Modifiye atölyesi açık mı?',
            playerLine: 'Atölyede sağlam parça kaldı mı?',
            playerEmotion: 'neutral',
            tone: 'continue',
            nextNodeId: 'mech_tune',
            effect: { gpsTarget: { name: 'UNDERCITY Modifiye Atölyesi', x: 1120, z: 160 } },
          },
          {
            id: 'tough',
            text: 'Arabama kendim bakarım.',
            playerLine: 'Sağ ol usta ama kendi makineme kendim bakarım.',
            playerEmotion: 'serious',
            tone: 'tough',
            nextNodeId: 'mech_respect',
          },
          {
            id: 'leave',
            text: 'Sonra uğrarım.',
            playerLine: 'Şimdilik vaktim yok, sonra uğrarım.',
            playerEmotion: 'neutral',
            tone: 'end',
            nextNodeId: null,
          },
        ],
      };
    }

    if (ctx.npcRole === 'informant') {
      return {
        id: 'open',
        text: this.pickUnrepeated(mem, [
          'Sessiz ol. Bu köşede konuşanlar genelde iyi bir iş kapar. Dinliyor musun?',
          'Hey, bir dakika! Sana şehirle ilgili kimsenin bilmediği bir bilgi verebilirim.',
        ]),
        emotion: 'serious',
        choices: [
          {
            id: 'listen',
            text: 'Söyle, ne duydun?',
            playerLine: 'Anlat bakalım, ne duydun?',
            playerEmotion: 'serious',
            tone: 'neutral',
            nextNodeId: 'info_secret',
            effect: { attitudeDelta: 1, repDelta: 6 },
          },
          {
            id: 'suspicious',
            text: 'Bir sorun mu var?',
            playerLine: 'Bir sorun mu var? Neden bu kadar gizli konuşuyorsun?',
            playerEmotion: 'serious',
            tone: 'tough',
            nextNodeId: 'info_tense',
          },
          {
            id: 'cash_tip',
            text: 'Boş laf istemem, sadede gel.',
            playerLine: 'Vaktim değerli, işe yarayacak bir şey varsa doğrudan söyle.',
            playerEmotion: 'angry',
            tone: 'tough',
            nextNodeId: 'info_secret',
            effect: { attitudeDelta: -1, repDelta: 4 },
          },
          {
            id: 'leave',
            text: 'Bu işlere girmem.',
            playerLine: 'Bana göre değil, yoluma devam edeyim.',
            playerEmotion: 'calm',
            tone: 'end',
            nextNodeId: null,
          },
        ],
      };
    }

    // Everyday Citizen (context-aware across time, weather, mission, district)
    const openingLine = ctx.activeMissionTitle
      ? `Hey, bir dakika! Bu civarda seni daha önce görmedim. "${ctx.activeMissionTitle}" için mi buralardasın?`
      : isRain
        ? `Hey, bir dakika! Bu yağmur hiç duracak gibi değil. ${ctx.districtName} trafiği yine kilitlendi.`
        : isNight
          ? `Hey, bir dakika! Gece bu saatte ${ctx.districtName} sokakları pek tekin olmaz.`
          : `Hey, bir dakika! Sana bir şey soracağım. ${ctx.districtName} tarafında ilk kez mi geziyorsun?`;

    const pool = [
      openingLine,
      'Hey, bir dakika! Şehirde bugün bir hareketlilik var, sen de fark ettin mi?',
      `Pardon! ${ctx.districtName} hakkında aradığın bir yer varsa tarif edebilirim.`,
    ];

    return {
      id: 'open',
      text: this.pickUnrepeated(mem, pool),
      emotion: isRain ? 'surprised' : isNight ? 'serious' : 'neutral',
      choices: [
        {
          id: 'friendly',
          text: 'Söyle, ne oldu?',
          playerLine: 'Söyle, ne oldu? Dinliyorum.',
          playerEmotion: 'calm',
          tone: 'friendly',
          nextNodeId: 'citizen_talk',
          effect: { attitudeDelta: 1 },
        },
        {
          id: 'hurry',
          text: 'Şu an acelem var.',
          playerLine: 'Şu an gerçekten acelem var, başka zaman konuşalım.',
          playerEmotion: 'neutral',
          tone: 'end',
          nextNodeId: null,
        },
        {
          id: 'tough',
          text: 'Bir sorun mu var?',
          playerLine: 'Bir sorun mu var? Kısa kes.',
          playerEmotion: 'angry',
          tone: 'tough',
          nextNodeId: 'citizen_tense',
          effect: { attitudeDelta: -1 },
        },
        {
          id: 'joke',
          text: 'Yabancı değilim, bu şehrin sahibiyim.',
          playerLine: 'Yabancı sayılmam, yakında herkes adımı ezberleyecek.',
          playerEmotion: 'happy',
          tone: 'funny',
          nextNodeId: 'citizen_laugh',
          effect: { attitudeDelta: 1, repDelta: 2 },
        },
      ],
    };
  }

  private resolveNextNode(nodeId: string, ctx: DialogueContext): DialogueNodeDef {
    switch (nodeId) {
      case 'calm_down':
        return {
          id: nodeId,
          text: 'Tamam, mesele değil. Herkesin kötü günü olur. Ne soracaktın?',
          emotion: 'calm',
          choices: [
            {
              id: 'ask_city',
              text: 'Buralarda neler oluyor?',
              playerLine: 'Son zamanlarda şehirde dikkat çeken bir şey var mı?',
              playerEmotion: 'neutral',
              tone: 'continue',
              nextNodeId: 'citizen_talk',
            },
            {
              id: 'bye',
              text: 'Sağ ol, kolay gelsin.',
              playerLine: 'Anlayışın için sağ ol, görüşürüz.',
              playerEmotion: 'happy',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'ask_info':
        return {
          id: nodeId,
          text: 'Güney Plajı ve Liman tarafı bugün kalabalık. Limandan hızlı işler çıkabiliyor.',
          emotion: 'neutral',
          choices: [
            {
              id: 'mark_port',
              text: 'Limanı haritada göster.',
              playerLine: 'Güzel bilgi, Limanı haritama işaretler misin?',
              playerEmotion: 'neutral',
              tone: 'friendly',
              nextNodeId: 'end_friendly',
              effect: { gpsTarget: { name: 'UNDERCITY Limanı', x: -2520, z: 2220 } },
            },
            {
              id: 'bye',
              text: 'Teşekkürler, bu kadar yeter.',
              playerLine: 'Teşekkürler, ihtiyacım olanı aldım.',
              playerEmotion: 'calm',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'police_warn':
        return {
          id: nodeId,
          text: 'Bu seferlik geçiyorum ama hızına ve çevrene dikkat et. Seni izliyoruz.',
          emotion: 'serious',
          choices: [
            {
              id: 'ok',
              text: 'Anlaşıldı memur bey.',
              playerLine: 'Anlaşıldı memur bey, dikkatli olacağım.',
              playerEmotion: 'calm',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'police_angry':
        return {
          id: nodeId,
          text: 'O tavrı bir kenara bırak! Telsize bildiriyorum, uzaklaşma!',
          emotion: 'angry',
          choices: [
            {
              id: 'back_off',
              text: 'Tamam, çekiliyorum.',
              playerLine: 'Tamam, uzatmayalım. Gidiyorum.',
              playerEmotion: 'serious',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'police_friendly':
        return {
          id: nodeId,
          text: 'İyi yolculuklar. Bir sorun olursa çekinmeden haber ver.',
          emotion: 'happy',
          choices: [],
        };
      case 'police_tip':
        return {
          id: nodeId,
          text: 'Merkez genelde sakin ama sanayi ve liman kavşağında gece kontrolleri sıkılaşıyor.',
          emotion: 'calm',
          choices: [
            {
              id: 'thanks',
              text: 'Uyarı için sağ ol.',
              playerLine: 'Uyarı için teşekkürler, aklımda olacak.',
              playerEmotion: 'happy',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'police_smile':
        return {
          id: nodeId,
          text: 'Haha, fena fikir değil. Yine de kemerini takmayı unutma!',
          emotion: 'happy',
          choices: [],
        };
      case 'shop_news':
        return {
          id: nodeId,
          text: 'Kerem merkez garajda güvenilir bir sürücü arıyormuş. Bir uğrarsan fena kazanmazsın.',
          emotion: 'happy',
          choices: [
            {
              id: 'mark_garage',
              text: 'Merkez Garajı işaretle.',
              playerLine: 'İyiymiş! Merkez Garajın yolunu göstersene.',
              playerEmotion: 'excited',
              tone: 'friendly',
              nextNodeId: 'end_friendly',
              effect: { gpsTarget: { name: 'Merkez Garaj', x: 42, z: -38 } },
            },
            {
              id: 'bye',
              text: 'Uğrarım, teşekkürler.',
              playerLine: 'Teşekkürler, fırsat bulunca uğrarım.',
              playerEmotion: 'happy',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'shop_tip':
        return {
          id: nodeId,
          text: 'Korsan Auto Galerisini haritana attım. Yeni araçlara göz atmak istersen tam orası.',
          emotion: 'calm',
          choices: [],
        };
      case 'shop_laugh':
        return {
          id: nodeId,
          text: 'Hahaha! Ekonomi malum ama tanıdıklara her zaman güzellik yaparız.',
          emotion: 'happy',
          choices: [],
        };
      case 'mech_race':
        return {
          id: nodeId,
          text: 'Doğu Pistini işaretledim. Virajlara girerken el frenini ayarında kullan!',
          emotion: 'excited',
          choices: [],
        };
      case 'mech_tune':
        return {
          id: nodeId,
          text: 'Tabii açık! Konumu bıraktım. Janttan motora her şey var.',
          emotion: 'happy',
          choices: [],
        };
      case 'mech_respect':
        return {
          id: nodeId,
          text: 'Saygı duydum. İhtiyacın olursa anahtarlar burada.',
          emotion: 'calm',
          choices: [],
        };
      case 'info_secret':
        return {
          id: nodeId,
          text: 'Krater Gölü seyir noktasında gece yarısı şifreli bir paket bırakılıyor. Dikkatli gidersen büyük ödül var.',
          emotion: 'serious',
          choices: [
            {
              id: 'mark_lake',
              text: 'Krater Gölünü işaretle.',
              playerLine: 'Konumu bırak, gidip kontrol edeceğim.',
              playerEmotion: 'serious',
              tone: 'friendly',
              nextNodeId: 'end_friendly',
              effect: { gpsTarget: { name: 'Krater Gölü Seyir Noktası', x: 0, z: -2860 }, repDelta: 5 },
            },
            {
              id: 'bye',
              text: 'Bilgi için sağ ol.',
              playerLine: 'Sağ ol, bu bilgi işime yarar.',
              playerEmotion: 'calm',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'info_tense':
        return {
          id: nodeId,
          text: 'Polis kameraları her yerde. Sadece gerçekten güvenebileceğim kişilere konuşurum.',
          emotion: 'fear',
          choices: [
            {
              id: 'reassure',
              text: 'Bana güvenebilirsin.',
              playerLine: 'Merak etme, benim ağzım sıkıdır. Anlatabilirsin.',
              playerEmotion: 'calm',
              tone: 'friendly',
              nextNodeId: 'info_secret',
              effect: { attitudeDelta: 1 },
            },
            {
              id: nodeId + '_end',
              text: 'Peki, sen bilirsin.',
              playerLine: 'Sen bilirsin, zorlamayacağım.',
              playerEmotion: 'neutral',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'citizen_talk':
        return {
          id: nodeId,
          text: `Az önce ${ctx.districtName} kavşağında polisler hızlı bir aracı kovalıyordu. Bu arada Sahil Yolu bu saatlerde harika görünüyor.`,
          emotion: 'excited',
          choices: [
            {
              id: 'mark_beach',
              text: 'Sahil Yolunu göster.',
              playerLine: 'İyiymiş, Güney Plajını haritama işaretle bakalım.',
              playerEmotion: 'happy',
              tone: 'friendly',
              nextNodeId: 'end_friendly',
              effect: { gpsTarget: { name: 'Güney Plajı İskelesi', x: 180, z: 2740 }, repDelta: 3 },
            },
            {
              id: 'bye',
              text: 'Haber verdiğin için teşekkürler.',
              playerLine: 'Sağ ol, kendime dikkat ederim.',
              playerEmotion: 'calm',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'citizen_tense':
        return {
          id: nodeId,
          text: 'Hey, sakin ol! Sadece adres ya da kısa bir laf atacaktım. Kavga aramıyorum.',
          emotion: 'fear',
          choices: [
            {
              id: 'soften',
              text: 'Kusura bakma, biraz sert çıktım.',
              playerLine: 'Kusura bakma, günüm yoğun geçti. Ne diyecektin?',
              playerEmotion: 'calm',
              tone: 'friendly',
              nextNodeId: 'citizen_talk',
              effect: { attitudeDelta: 1 },
            },
            {
              id: 'leave',
              text: 'Tamam, yoluna devam et.',
              playerLine: 'Tamam, sorun yok. Yoluna devam et.',
              playerEmotion: 'neutral',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'citizen_laugh':
        return {
          id: nodeId,
          text: 'Haha, özgüvenini sevdim! Öyleyse ilk iş Merkez Garajda Keremle görüş, şehirde herkes ondan bahsediyor.',
          emotion: 'happy',
          choices: [
            {
              id: 'bye',
              text: 'Eyvallah, görüşürüz.',
              playerLine: 'Eyvallah dostum, görüşmek üzere.',
              playerEmotion: 'happy',
              tone: 'end',
              nextNodeId: null,
            },
          ],
        };
      case 'end_friendly':
      default:
        return {
          id: 'end_friendly',
          text: 'Haritada işaretledim. Kendine iyi bak, yollarda görüşürüz!',
          emotion: 'happy',
          choices: [],
        };
    }
  }

  private toChoiceHud(choices: DialogueChoiceDef[]): DialogueChoiceHud[] {
    return choices.map((c) => ({ id: c.id, text: c.text, tone: c.tone, disabled: false }));
  }

  public startDialogue(ctx: DialogueContext): DialogueActionResult | null {
    // Guard against duplicate overlapping dialogue sessions
    if (this.isActive()) return null;

    const mem = this.getMemory(ctx.npcId);
    const now = Date.now();
    if (mem.lastTalkAt > 0 && now - mem.lastTalkAt < NPC_REOPEN_COOLDOWN_MS) {
      return null;
    }

    this.sessionSeq++;
    this.activeCtx = ctx;
    this.turnCount = 1;
    this.pendingNpcReply = null;
    this.history = [];
    mem.lastTalkAt = now;
    mem.talkCount++;

    const node = this.buildOpeningNode(ctx, mem);
    const cleanedOpening = node.choices.filter((c) => c.tone !== 'end').slice(0, 3);
    const initialChoices =
      cleanedOpening.length > 0 ? cleanedOpening : this.buildOpenFollowUpChoices(ctx);
    this.activeChoices = initialChoices;
    this.pushMessage(ctx.npcName, false, node.text, node.emotion);

    this.activeHud = {
      active: true,
      npcId: ctx.npcId,
      npcName: ctx.npcName,
      npcRole: ctx.npcRole,
      npcRoleLabel: NPC_ROLE_LABELS[ctx.npcRole],
      npcVoiceRole: ctx.npcVoiceRole,
      emotion: node.emotion,
      speaker: ctx.npcName,
      speakerIsPlayer: false,
      text: node.text,
      phase: 'npc_speaking',
      voiceStatus: 'loading',
      voiceSource: 'text',
      choices: this.toChoiceHud(initialChoices),
      history: this.getHistory(),
      isThinking: false,
      chatError: null,
      aiReady: this.aiReady,
      attitude: mem.attitude,
      turnCount: this.turnCount,
      canClose: true,
      districtName: ctx.districtName,
    };

    return {
      hud: this.getHudState(),
      speak: {
        speaker: ctx.npcName,
        role: ctx.npcVoiceRole,
        emotion: node.emotion,
        text: node.text,
        isPlayer: false,
        onDonePhase: 'awaiting_choice',
      },
    };
  }

  public selectChoice(choiceId: string): DialogueActionResult | null {
    if (!this.activeCtx || !this.activeHud) return null;
    if (this.activeHud.phase !== 'awaiting_choice' && this.activeHud.phase !== 'npc_speaking') {
      return null;
    }
    const choice = this.activeChoices.find((c) => c.id === choiceId);
    if (!choice) return null;

    const mem = this.getMemory(this.activeCtx.npcId);
    mem.lastChoiceTone = choice.tone;
    if (choice.effect?.attitudeDelta) {
      mem.attitude = Math.max(-2, Math.min(2, mem.attitude + choice.effect.attitudeDelta));
    }

    this.turnCount++;

    const nextNode = choice.nextNodeId ? this.resolveNextNode(choice.nextNodeId, this.activeCtx) : null;
    const isExplicitEnd = choice.tone === 'end';

    // Always record the exact text the player clicked so UI & transcript match 1:1
    this.pushMessage('Sen', true, choice.text, choice.playerEmotion);

    if (isExplicitEnd || !nextNode) {
      this.pendingNpcReply = null;
      return this.endDialogue('complete');
    }

    // Filter out redundant 'end' choices from scripted follow-ups since header already has a crisp 'Bitir' button
    const rawNext = nextNode.choices.filter((c) => c.tone !== 'end');
    const nextChoices =
      rawNext.length > 0 ? rawNext.slice(0, 3) : this.buildOpenFollowUpChoices(this.activeCtx);

    // Respond immediately as the NPC (eliminates awkward mismatched player TTS delay!)
    this.activeChoices = nextChoices;
    this.pendingNpcReply = null;
    this.pushMessage(this.activeCtx.npcName, false, nextNode.text, nextNode.emotion);

    this.activeHud = {
      ...this.activeHud,
      speaker: this.activeCtx.npcName,
      speakerIsPlayer: false,
      emotion: nextNode.emotion,
      text: nextNode.text,
      phase: 'npc_speaking',
      voiceStatus: 'loading',
      isThinking: false,
      chatError: null,
      attitude: mem.attitude,
      turnCount: this.turnCount,
      choices: this.toChoiceHud(nextChoices),
      history: this.getHistory(),
    };

    return {
      hud: this.getHudState(),
      effect: choice.effect,
      speak: {
        speaker: this.activeCtx.npcName,
        role: this.activeCtx.npcVoiceRole,
        emotion: nextNode.emotion,
        text: nextNode.text,
        isPlayer: false,
        onDonePhase: 'awaiting_choice',
      },
    };
  }

  public beginPlayerQuestion(questionText: string): DialogueActionResult | null {
    if (!this.activeCtx || !this.activeHud) return null;
    const clean = questionText.trim().slice(0, 500);
    if (!clean) return null;

    this.turnCount++;
    this.pendingNpcReply = null;
    this.pushMessage('Sen', true, clean, 'neutral');

    this.activeHud = {
      ...this.activeHud,
      speaker: 'Sen',
      speakerIsPlayer: true,
      emotion: 'neutral',
      text: clean,
      phase: 'npc_thinking',
      voiceStatus: 'idle',
      isThinking: true,
      chatError: null,
      turnCount: this.turnCount,
      choices: [],
      history: this.getHistory(),
    };

    return { hud: this.getHudState() };
  }

  public applyAiReply(
    reply: string,
    emotion: VoiceEmotion,
    attitudeDelta: number,
    suggestedQuestions: string[]
  ): DialogueActionResult | null {
    if (!this.activeCtx || !this.activeHud) return null;
    const mem = this.getMemory(this.activeCtx.npcId);
    if (attitudeDelta !== 0) {
      mem.attitude = Math.max(-2, Math.min(2, mem.attitude + attitudeDelta));
    }

    const cleanSuggested = suggestedQuestions
      .map((q) => q.trim())
      .filter((q) => q.length >= 3)
      .slice(0, 3);

    const choices: DialogueChoiceDef[] = cleanSuggested.map((q, idx) => ({
      id: `ai_sugg_${this.turnCount}_${idx}`,
      text: q,
      playerLine: q,
      playerEmotion: 'neutral',
      tone: 'continue',
      nextNodeId: null,
    }));

    this.activeChoices = choices;
    this.pushMessage(this.activeCtx.npcName, false, reply, emotion);

    this.activeHud = {
      ...this.activeHud,
      speaker: this.activeCtx.npcName,
      speakerIsPlayer: false,
      emotion,
      text: reply,
      phase: 'npc_speaking',
      voiceStatus: 'loading',
      isThinking: false,
      chatError: null,
      aiReady: true,
      attitude: mem.attitude,
      choices: this.toChoiceHud(choices),
      history: this.getHistory(),
    };

    return {
      hud: this.getHudState(),
      speak: {
        speaker: this.activeCtx.npcName,
        role: this.activeCtx.npcVoiceRole,
        emotion,
        text: reply,
        isPlayer: false,
        onDonePhase: 'awaiting_choice',
      },
    };
  }

  public applyAiError(message: string): DialogueActionResult | null {
    if (!this.activeCtx || !this.activeHud) return null;
    const fallbackChoices = this.buildOpenFollowUpChoices(this.activeCtx);
    this.activeChoices = fallbackChoices;
    this.activeHud = {
      ...this.activeHud,
      phase: 'awaiting_choice',
      voiceStatus: 'idle',
      isThinking: false,
      chatError: message,
      choices: this.toChoiceHud(fallbackChoices),
      history: this.getHistory(),
    };
    return { hud: this.getHudState() };
  }

  public advanceAfterPlayerSpeech(): DialogueActionResult | null {
    if (!this.activeCtx || !this.activeHud) return null;
    const reply = this.pendingNpcReply;
    this.pendingNpcReply = null;
    if (!reply) {
      return this.endDialogue('complete');
    }

    this.activeChoices = reply.nextChoices;
    this.pushMessage(this.activeCtx.npcName, false, reply.text, reply.emotion);
    this.activeHud = {
      ...this.activeHud,
      speaker: this.activeCtx.npcName,
      speakerIsPlayer: false,
      emotion: reply.emotion,
      text: reply.text,
      phase: reply.isEnd ? 'ending' : 'npc_speaking',
      voiceStatus: 'loading',
      isThinking: false,
      choices: this.toChoiceHud(reply.nextChoices),
      history: this.getHistory(),
    };

    return {
      hud: this.getHudState(),
      speak: {
        speaker: this.activeCtx.npcName,
        role: this.activeCtx.npcVoiceRole,
        emotion: reply.emotion,
        text: reply.text,
        isPlayer: false,
        onDonePhase: reply.isEnd ? 'close' : 'awaiting_choice',
      },
    };
  }

  public markSpeechFinished(): DialogueActionResult | null {
    if (!this.activeHud) return null;
    if (this.activeHud.phase === 'npc_speaking') {
      if (this.activeChoices.length === 0 && this.activeCtx) {
        const follow = this.buildOpenFollowUpChoices(this.activeCtx);
        this.activeChoices = follow;
        this.activeHud = {
          ...this.activeHud,
          phase: 'awaiting_choice',
          voiceStatus: 'idle',
          choices: this.toChoiceHud(follow),
          history: this.getHistory(),
        };
        return { hud: this.getHudState() };
      }
      this.activeHud = {
        ...this.activeHud,
        phase: 'awaiting_choice',
        voiceStatus: 'idle',
      };
      return { hud: this.getHudState() };
    }
    if (this.activeHud.phase === 'player_speaking') {
      return this.advanceAfterPlayerSpeech();
    }
    if (this.activeHud.phase === 'ending') {
      return this.endDialogue('complete');
    }
    return { hud: this.getHudState() };
  }

  public syncVoiceState(status: 'idle' | 'loading' | 'speaking', source: 'gemini' | 'browser' | 'text'): void {
    if (!this.activeHud) return;
    this.activeHud.voiceStatus = status;
    this.activeHud.voiceSource = source;
  }

  public getSessionSeq(): number {
    return this.sessionSeq;
  }

  public endDialogue(reason: 'user' | 'distance' | 'complete' | 'cancelled'): DialogueActionResult {
    this.activeCtx = null;
    this.activeChoices = [];
    this.pendingNpcReply = null;
    this.activeHud = null;
    this.history = [];
    return { hud: null, endedReason: reason };
  }

  public reset(): void {
    this.endDialogue('cancelled');
  }
}
