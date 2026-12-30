// server.ts
import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var IS_PROD = process.env.NODE_ENV === "production";
var ALLOWED_VOICES = /* @__PURE__ */ new Set(["Puck", "Charon", "Kore", "Fenrir", "Zephyr"]);
var ALLOWED_EMOTIONS = /* @__PURE__ */ new Set([
  "neutral",
  "calm",
  "happy",
  "excited",
  "angry",
  "surprised",
  "fear",
  "sad",
  "serious",
  "sarcastic"
]);
var ALLOWED_ROLES = /* @__PURE__ */ new Set([
  "narrator",
  "protagonist",
  "kerem",
  "selin",
  "police",
  "shopkeeper",
  "mechanic",
  "informant",
  "citizen_m",
  "citizen_f"
]);
var ROLE_STYLE = {
  narrator: "Turkish cinematic film narrator, warm resonant baritone, measured pacing, natural breath pauses",
  protagonist: "Turkish young man, natural grounded street voice, confident yet human",
  kerem: "Turkish older street mentor, husky steady voice, reassuring tone",
  selin: "Turkish sharp-witted woman, crisp modern Istanbul accent, composed",
  police: "Turkish police officer, firm authoritative voice, clear radio-ready articulation",
  shopkeeper: "Turkish friendly neighborhood shopkeeper, warm everyday conversational tone",
  mechanic: "Turkish experienced auto mechanic, practical relaxed tone",
  informant: "Turkish cautious street informant, hushed alert voice, slightly tense",
  citizen_m: "Turkish everyday male city resident, natural conversational delivery",
  citizen_f: "Turkish everyday female city resident, natural conversational delivery"
};
var EMOTION_STYLE = {
  neutral: "natural everyday conversational tone",
  calm: "calm, relaxed, unhurried",
  happy: "warm, smiling, lightly cheerful",
  excited: "energetic, enthusiastic, slightly brisk pace",
  angry: "tense, firm, irritated with sharper emphasis",
  surprised: "genuinely startled, rising pitch inflection",
  fear: "anxious, breathless, hesitant",
  sad: "subdued, soft, slightly slower pace",
  serious: "serious, focused, deliberate pacing",
  sarcastic: "dry, lightly ironic, understated"
};
var apiKey = (process.env.GEMINI_API_KEY || "").trim();
var audioAi = apiKey ? new GoogleGenAI({
  apiKey,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
}) : null;
var MAX_CACHE_ENTRIES = 120;
var ttsCache = /* @__PURE__ */ new Map();
function getCachedWav(key) {
  const hit = ttsCache.get(key);
  if (!hit) return null;
  hit.lastUsed = Date.now();
  return hit.wav;
}
function setCachedWav(key, wav) {
  if (ttsCache.has(key)) {
    ttsCache.set(key, { wav, lastUsed: Date.now() });
    return;
  }
  if (ttsCache.size >= MAX_CACHE_ENTRIES) {
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [k, v] of ttsCache.entries()) {
      if (v.lastUsed < oldestTime) {
        oldestTime = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, { wav, lastUsed: Date.now() });
}
var RATE_WINDOW_MS = 6e4;
var RATE_MAX_REQ = 45;
var rateBuckets = /* @__PURE__ */ new Map();
function isRateLimited(ip) {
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
function sanitizeText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 800);
}
function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("TTS_TIMEOUT")), ms);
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
async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "12kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, ttsConfigured: Boolean(audioAi) });
  });
  app.post("/api/tts", async (req, res) => {
    const clientIp = (req.ip || req.socket.remoteAddress || "unknown").slice(0, 64);
    if (isRateLimited(clientIp)) {
      res.status(429).json({ error: "RATE_LIMITED", message: "\xC7ok fazla ses iste\u011Fi g\xF6nderildi." });
      return;
    }
    const body = req.body;
    const text = sanitizeText(body?.text);
    const voice = typeof body?.voice === "string" && ALLOWED_VOICES.has(body.voice) ? body.voice : "Charon";
    const emotion = typeof body?.emotion === "string" && ALLOWED_EMOTIONS.has(body.emotion) ? body.emotion : "neutral";
    const role = typeof body?.role === "string" && ALLOWED_ROLES.has(body.role) ? body.role : "citizen_m";
    if (!text || text.length < 2) {
      res.status(400).json({ error: "INVALID_TEXT", message: "Seslendirilecek metin ge\xE7ersiz." });
      return;
    }
    if (!audioAi) {
      res.status(503).json({
        error: "TTS_UNAVAILABLE",
        fallback: "browser",
        message: "Sunucu taraf\u0131 T\xFCrk\xE7e TTS anahtar\u0131 tan\u0131ml\u0131 de\u011Fil."
      });
      return;
    }
    const cacheKey = `${voice}|${role}|${emotion}|${text}`;
    const cached = getCachedWav(cacheKey);
    if (cached) {
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-TTS-Cache", "HIT");
      res.send(cached);
      return;
    }
    const style = `${ROLE_STYLE[role] || ROLE_STYLE.citizen_m}. Emotion: ${EMOTION_STYLE[emotion] || EMOTION_STYLE.neutral}. Speak strictly in natural Istanbul Turkish with crisp pronunciation and realistic pauses. Read the entire text completely from start to finish without omitting or cutting off any word.`;
    try {
      const interaction = await withTimeout(
        audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text,
              annotations: [{ type: "speech_metadata", style }]
            }
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ language: "tr-TR", voice }]
          },
          store: false
        }),
        15e3
      );
      const base64Audio = interaction?.output_audio?.data;
      if (!base64Audio || typeof base64Audio !== "string") {
        res.status(502).json({ error: "EMPTY_AUDIO", fallback: "browser" });
        return;
      }
      const wav = Buffer.from(base64Audio, "base64");
      if (wav.length < 44) {
        res.status(502).json({ error: "INVALID_AUDIO", fallback: "browser" });
        return;
      }
      setCachedWav(cacheKey, wav);
      res.setHeader("Content-Type", interaction?.output_audio?.mime_type || "audio/wav");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-TTS-Cache", "MISS");
      res.send(wav);
    } catch (err) {
      const isTimeout = err instanceof Error && err.message === "TTS_TIMEOUT";
      console.error("[api/tts]", isTimeout ? "Request timed out" : "Synthesis failed");
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout ? "TTS_TIMEOUT" : "TTS_FAILED",
        fallback: "browser"
      });
    }
  });
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { maxAge: "1h" }));
      app.get("/{*splat}", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    } else {
      app.get("/{*splat}", (_req, res) => {
        res.status(503).send("Build output missing. Run npm run build.");
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`UNDERCITY server listening on http://0.0.0.0:${PORT} (TTS: ${audioAi ? "Gemini active" : "browser fallback"})`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
