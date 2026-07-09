require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const http = require("http");
const https = require("https");
const { Pool } = require("pg");

const db = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  : null;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toDbUserId = (str) => (str && UUID_RE.test(str) ? str : null);

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3001;
const ML_PORT = parseInt(process.env.ML_PORT || "5001", 10);
const UPLOAD_DIR = path.join(__dirname, "uploads");
const FLASK_SERVER_PATH = path.join(__dirname, "..", "ml", "flask_server.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";

let flaskReady = false;
let ultralyticsAvailable = true;
const FLASK_MAX_RETRIES = 10;
let flaskRetryCount = 0;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  if (req.path === "/api/analyze" || req.path === "/api/score") {
    res.set("Cache-Control", "no-store");
  }
  next();
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname)),
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// --- Flask process management ---

function startFlaskProcess() {
  console.log("Starting Flask ML server...");
  const flask = spawn(PYTHON_BIN, [FLASK_SERVER_PATH], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, ML_PORT: String(ML_PORT) },
    windowsHide: true,
  });

  flask.stdout.on("data", (chunk) => process.stdout.write(`[flask] ${chunk}`));
  flask.stderr.on("data", (chunk) => process.stderr.write(`[flask] ${chunk}`));

  flask.on("exit", (code) => {
    flaskReady = false;
    if (flaskRetryCount >= FLASK_MAX_RETRIES) {
      console.error(`Flask failed ${FLASK_MAX_RETRIES} times - giving up. Restart the server to try again.`);
      return;
    }
    const delay = Math.min(2000 * Math.pow(2, flaskRetryCount), 30000);
    flaskRetryCount++;
    console.warn(`Flask exited (code ${code}), retry ${flaskRetryCount}/${FLASK_MAX_RETRIES} in ${delay}ms...`);
    setTimeout(() => {
      startFlaskProcess();
      waitForFlask(300000)
        .then(() => { flaskReady = true; flaskRetryCount = 0; console.log("Flask ML server ready - analysis re-enabled."); })
        .catch((err) => { console.error("Flask restart failed:", err.message); });
    }, delay);
  });
}

function waitForFlask(maxWaitMs = 120000) {
  const deadline = Date.now() + maxWaitMs;
  return new Promise((resolve, reject) => {
    function check() {
      const req = http.get(`http://127.0.0.1:${ML_PORT}/health`, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          if (res.statusCode === 200) {
            try {
              const body = JSON.parse(data);
              if (body.ultralytics === false) ultralyticsAvailable = false;
            } catch {}
            return resolve();
          }
          schedule();
        });
      });
      req.setTimeout(1500, () => { req.destroy(); schedule(); });
      req.on("error", () => schedule());
    }

    function schedule() {
      if (Date.now() >= deadline) return reject(new Error("Flask did not start within timeout"));
      setTimeout(check, 1500);
    }

    check();
  });
}

function callFlaskAnalyzer(imagePath) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ imagePath });
    const options = {
      hostname: "127.0.0.1",
      port: ML_PORT,
      path: "/analyze",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    };

    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode !== 200) return reject(new Error(parsed.error || `Flask returned ${res.statusCode}`));
          resolve(parsed);
        } catch {
          reject(new Error("Flask returned invalid JSON"));
        }
      });
    });

    req.setTimeout(12000, () => { req.destroy(); reject(new Error("Flask analyzer timed out")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// --- Simple per-IP rate limiter for the analyze endpoint ---

const analyzeRateLimit = (() => {
  const hits = new Map();
  const WINDOW_MS = 60_000;
  // Analysis fires every 750 ms — 80 req/min per user. 120 gives headroom while
  // still blocking runaway clients on the deployed server.
  const MAX_REQ = parseInt(process.env.RATE_LIMIT_MAX || "120", 10);

  setInterval(() => {
    const now = Date.now();
    for (const [ip, times] of hits) {
      if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(ip);
    }
  }, WINDOW_MS);

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_REQ) {
      return res.status(429).json({ error: "Too many requests. Please wait before scanning again." });
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
})();

// --- Weather proxy (OpenWeatherMap) ---

function httpsGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("error", reject);
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { reject(new Error("Invalid JSON from weather API")); }
      });
    });
    req.setTimeout(8000, () => { req.destroy(); reject(new Error("Weather API timeout")); });
    req.on("error", reject);
  });
}

// --- Gemini AI recommendation ---

function describeHex(hex) {
  if (!hex || hex.length < 7) return "unknown colour";
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16), g = ((n >> 8) & 0xff), b = (n & 0xff);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const brightness = (max + min) / 510;
  const sat = max === min ? 0 : (max - min) / (brightness > 0.5 ? 510 - max - min : max + min);
  if (sat < 0.12) {
    if (brightness < 0.18) return "black";
    if (brightness > 0.82) return "white";
    return brightness < 0.45 ? "dark grey" : "light grey";
  }
  const d = max - min;
  let h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  const dark = brightness < 0.35, light = brightness > 0.65;
  if (h < 20)  return dark ? "dark red / maroon" : light ? "blush / dusty rose" : "red";
  if (h < 45)  return dark ? "rust / burnt orange" : light ? "peach" : "orange";
  if (h < 70)  return dark ? "olive / khaki" : light ? "cream / straw" : "yellow";
  if (h < 155) return dark ? "dark green / forest" : light ? "mint / sage" : "green";
  if (h < 200) return dark ? "dark teal" : light ? "sky blue" : "teal / cyan";
  if (h < 255) return dark ? "navy / dark blue" : light ? "powder blue" : "blue";
  if (h < 310) return dark ? "dark purple / plum" : light ? "lavender" : "purple / violet";
  return dark ? "dark wine / burgundy" : light ? "pink" : "magenta / hot pink";
}

function buildGeminiPrompt({ overall, colorHarmony, compatibility, verdict, detections, weather, location }) {
  const items = (detections || [])
    .filter((d) => d.label && d.label !== "person")
    .map((d) => {
      const garment = d.clothingType || d.label;
      const color = d.clothingColor ? describeHex(d.clothingColor) : "colour unknown";
      return `${garment} (${color})`;
    });

  const weakArea = colorHarmony <= compatibility ? "colour harmony" : "item compatibility";
  const weakScore = colorHarmony <= compatibility ? colorHarmony : compatibility;

  const lines = [
    "You are an opinionated expert fashion stylist with 15 years of experience in editorial, personal styling, and street fashion.",
    "You give honest, specific, deeply reasoned advice grounded in colour theory, silhouette, and occasion context.",
    "",
    "The user has just scanned their outfit. Here is what was detected:",
    ...items.map((i) => `- ${i}`),
    `- The weakest scoring area is ${weakArea} (${weakScore}/100) — this is the problem to solve.`,
  ];

  if (weather && weather.temp != null) {
    lines.push(
      `- Current conditions: ${weather.temp}°C, ${weather.description}` +
      (weather.rainPercent != null ? `, ${weather.rainPercent}% chance of rain` : "")
    );
  }
  if (location && location.city) {
    lines.push(`- Location: ${location.city}${location.country ? `, ${location.country}` : ""}`);
  }

  lines.push(
    "",
    "Write your recommendation in direct, flowing prose — no bullet points, no numbered lists, no headers.",
    "Rules:",
    "- Your FIRST sentence must be a clear, actionable fix: exactly what to change, swap, or add.",
    "- Do NOT restate the scores or repeat back what you were given. The user already sees the numbers.",
    `- DO briefly explain, from first principles of ${weakArea === "colour harmony" ? "colour theory (warm vs cool tones, value contrast, analogous vs complementary relationships)" : "fashion styling (silhouette balance, formality matching, texture mixing)"}, WHY this specific combination isn't working.`,
    "- If weather or location data is present, connect it naturally to the recommendation.",
    "Write 2–3 sentences total. Sound like a trusted expert talking directly to the person, not a generated report.",
  );

  return lines.join("\n");
}

function geminiRequest(body, apiKey) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "generativelanguage.googleapis.com",
        path: `/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try { resolve({ status: res.statusCode, parsed: JSON.parse(data) }); }
          catch { reject(new Error("Gemini returned invalid JSON")); }
        });
      },
    );
    req.setTimeout(10000, () => { req.destroy(); reject(new Error("Gemini timeout")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function callGeminiRecommend(payload) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const body = JSON.stringify({
    contents: [{ parts: [{ text: buildGeminiPrompt(payload) }] }],
    generationConfig: { maxOutputTokens: 512, temperature: 0.9, thinkingConfig: { thinkingBudget: 0 } },
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const retryDelay = 0;
    if (attempt > 0 && retryDelay > 0) await new Promise((r) => setTimeout(r, retryDelay));

    let status, parsed;
    try {
      ({ status, parsed } = await geminiRequest(body, apiKey));
    } catch (err) {
      console.error(`[gemini/recommend] network error on attempt ${attempt + 1}: ${err.message}`);
      throw err;
    }

    if (status === 429) {
      console.warn(`[gemini/recommend] 429 rate limit on attempt ${attempt + 1} — ${attempt === 0 ? "retrying" : "giving up"}`);
      continue;
    }

    if (status !== 200) {
      const apiError = parsed?.error?.message || parsed?.error || JSON.stringify(parsed).slice(0, 300);
      console.error(`[gemini/recommend] HTTP ${status} on attempt ${attempt + 1}: ${apiError}`);
      return null;
    }

    const candidate = parsed?.candidates?.[0];
    const text = candidate?.content?.parts?.[0]?.text;
    const finishReason = candidate?.finishReason;

    if (finishReason === "MAX_TOKENS") {
      console.warn("[gemini/recommend] response truncated by MAX_TOKENS — consider raising maxOutputTokens");
    }

    if (finishReason === "SAFETY") {
      const ratings = candidate?.safetyRatings?.map((r) => `${r.category}=${r.probability}`).join(", ") || "none";
      console.warn(`[gemini/recommend] blocked by safety filter — ratings: ${ratings}`);
      return null;
    }

    if (!text) {
      const blockReason = parsed?.promptFeedback?.blockReason;
      const safetyRatings = parsed?.promptFeedback?.safetyRatings?.map((r) => `${r.category}=${r.probability}`).join(", ");
      console.error(
        `[gemini/recommend] empty text on attempt ${attempt + 1} — ` +
        `status=${status} finishReason=${finishReason}` +
        (blockReason ? ` blockReason=${blockReason}` : "") +
        (safetyRatings ? ` safetyRatings=${safetyRatings}` : "") +
        ` body=${JSON.stringify(parsed).slice(0, 400)}`
      );
      return null;
    }

    return text.trim();
  }

  console.error("[gemini/recommend] all attempts exhausted — returning null to caller");
  return null;
}

// --- Gemini image generation ---

function callGeminiGenerateOutfit(description) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Promise.resolve(null);

  const prompt =
    `Professional fashion product photo of: ${description}. ` +
    "Clean white or neutral background, full item clearly visible, high detail, studio lighting.";

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
  });

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "generativelanguage.googleapis.com",
        path: `/v1beta/models/gemini-2.5-flash-preview-image-generation:generateContent?key=${apiKey}`,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode !== 200) {
              const apiError = parsed?.error?.message || parsed?.error || JSON.stringify(parsed).slice(0, 300);
              console.error(`[gemini/generate-outfit] HTTP ${res.statusCode}: ${apiError}`);
              return resolve(null);
            }
            const candidate = parsed?.candidates?.[0];
            const parts = candidate?.content?.parts || [];
            const imagePart = parts.find((p) => p.inlineData);
            if (!imagePart) {
              const finishReason = candidate?.finishReason;
              const blockReason = parsed?.promptFeedback?.blockReason;
              console.error(
                `[gemini/generate-outfit] no image in response — finishReason=${finishReason}` +
                (blockReason ? ` blockReason=${blockReason}` : "") +
                ` body=${JSON.stringify(parsed).slice(0, 400)}`
              );
            }
            resolve(imagePart
              ? { imageData: imagePart.inlineData.data, mimeType: imagePart.inlineData.mimeType || "image/png" }
              : null);
          } catch {
            reject(new Error("Gemini image generation returned invalid JSON"));
          }
        });
      }
    );
    req.setTimeout(45000, () => { req.destroy(); reject(new Error("Gemini image generation timed out")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// --- OpenAI DALL-E image generation ---

function callOpenAIGenerateOutfit(description) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return Promise.resolve(null);

  const prompt =
    `Professional fashion product photo of: ${description}. ` +
    "Clean white or neutral background, full item clearly visible, high detail, studio lighting.";

  const body = JSON.stringify({
    model: "dall-e-3",
    prompt,
    n: 1,
    size: "1024x1024",
    response_format: "b64_json",
  });

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.openai.com",
        path: "/v1/images/generations",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode !== 200) {
              const msg = parsed?.error?.message || `OpenAI returned ${res.statusCode}`;
              return reject(new Error(msg));
            }
            const b64 = parsed?.data?.[0]?.b64_json;
            resolve(b64 ? { imageData: b64, mimeType: "image/png" } : null);
          } catch {
            reject(new Error("OpenAI image generation returned invalid JSON"));
          }
        });
      }
    );
    req.setTimeout(60000, () => { req.destroy(); reject(new Error("OpenAI image generation timed out")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// --- Shared Gemini HTTP helper ---

function geminiPost(model, body, apiKey, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "generativelanguage.googleapis.com",
        path: `/v1beta/models/${model}:generateContent?key=${apiKey}`,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try { resolve(JSON.parse(data)); }
          catch { reject(new Error("Invalid JSON from Gemini")); }
        });
      }
    );
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error("Gemini request timed out")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// POST /api/wardrobe-visualize - upload clothing images, get 3 AI outfit combinations
app.post("/api/wardrobe-visualize", upload.array("images", 15), async (req, res) => {
  const files = req.files || [];
  if (!files.length) {
    return res.status(400).json({ error: "At least one clothing image is required" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    files.forEach((f) => fs.unlink(f.path, () => {}));
    return res.status(503).json({ error: "Gemini AI not configured - GEMINI_API_KEY missing" });
  }

  const style = (req.body?.style || "").trim() || "casual";
  const occasion = (req.body?.occasion || "").trim();
  const weatherHint = (req.body?.weather || "").trim();

  try {
    // Step 1: Analyze each garment via multimodal Gemini
    const imageParts = files.map((f) => ({
      inlineData: {
        data: fs.readFileSync(f.path).toString("base64"),
        mimeType: f.mimetype || "image/jpeg",
      },
    }));

    const analyzePrompt = {
      text:
        `You are a fashion expert. Analyze each clothing item in these ${files.length} image(s) in order.\n` +
        "For each image describe: type (e.g. top, jeans, dress, shoes, bag, jacket), color, pattern, style (casual/formal/smart-casual), and a short description.\n" +
        "Return a JSON array with one object per image in order. Format exactly:\n" +
        '[{"item":1,"type":"...","color":"...","pattern":"...","style":"...","description":"..."}]\n' +
        "Return only valid JSON, no markdown fences.",
    };

    const step1Body = JSON.stringify({
      contents: [{ parts: [...imageParts, analyzePrompt] }],
      generationConfig: { maxOutputTokens: 1024, temperature: 0.3 },
    });

    const step1Result = await geminiPost("gemini-2.5-flash", step1Body, apiKey, 30000);
    const rawText1 = step1Result?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
    let garments = [];
    try {
      const m = rawText1.match(/\[[\s\S]*\]/);
      garments = m ? JSON.parse(m[0]) : [];
    } catch { garments = []; }

    // Step 2: Plan 3 outfit combinations
    const garmentList = garments.length
      ? garments.map((g) => `Item ${g.item}: ${g.type} — ${g.color}${g.pattern ? ` (${g.pattern})` : ""} — ${g.style} — ${g.description}`).join("\n")
      : files.map((_, i) => `Item ${i + 1}: clothing item`).join("\n");

    const contextLines = [`Preferred style: ${style}`];
    if (occasion) contextLines.push(`Occasion: ${occasion}`);
    if (weatherHint) contextLines.push(`Weather: ${weatherHint}`);

    const planPrompt =
      `You are a professional stylist. Given these clothing items:\n${garmentList}\n\nConstraints:\n${contextLines.join("\n")}\n\n` +
      "Create exactly 3 distinct, cohesive outfit combinations using items from the list above.\n" +
      "Return a JSON array of exactly 3 outfits. Format:\n" +
      '[{"name":"...","items":[1,2],"description":"2-3 sentence description of the look and why it works.","imagePrompt":"Detailed prompt for a full-body fashion illustration of this outfit on a model, describing each piece, colors, and overall aesthetic."}]\n' +
      "Return only valid JSON.";

    const step2Body = JSON.stringify({
      contents: [{ parts: [{ text: planPrompt }] }],
      generationConfig: { maxOutputTokens: 1024, temperature: 0.7 },
    });

    const step2Result = await geminiPost("gemini-2.5-flash", step2Body, apiKey, 30000);
    const rawText2 = step2Result?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
    let outfitPlans = [];
    try {
      const m = rawText2.match(/\[[\s\S]*\]/);
      outfitPlans = m ? JSON.parse(m[0]) : [];
    } catch { outfitPlans = []; }

    // Step 3: Generate an image for each outfit plan (sequential to avoid rate limits)
    const outfits = [];
    for (const plan of outfitPlans.slice(0, 3)) {
      try {
        const imgPrompt =
          `Fashion editorial illustration: ${plan.imagePrompt} ` +
          "Clean white background, full body, high detail, studio lighting, professional fashion photography.";

        const step3Body = JSON.stringify({
          contents: [{ parts: [{ text: imgPrompt }] }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        });

        const step3Result = await geminiPost("gemini-2.5-flash-preview-image-generation", step3Body, apiKey, 60000);
        const parts = step3Result?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p) => p.inlineData);

        outfits.push({
          name: plan.name,
          items: plan.items,
          description: plan.description,
          imageData: imgPart?.inlineData?.data || null,
          mimeType: imgPart?.inlineData?.mimeType || "image/png",
        });
      } catch (err) {
        console.error(`[gemini/wardrobe-visualize] image generation failed for outfit "${plan.name}": ${err.message}`);
        outfits.push({
          name: plan.name,
          items: plan.items,
          description: plan.description,
          imageData: null,
          mimeType: "image/png",
        });
      }
    }

    res.json({ outfits });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    files.forEach((f) => fs.unlink(f.path, () => {}));
  }
});

// POST /api/generate-outfit - describe clothing, get a generated image saved to DB
app.post("/api/generate-outfit", async (req, res) => {
  const { description, userId } = req.body || {};
  if (!description?.trim()) return res.status(400).json({ error: "Description is required" });

  try {
    // Try OpenAI DALL-E first, fall back to Gemini
    let result = await callOpenAIGenerateOutfit(description.trim());
    if (!result) result = await callGeminiGenerateOutfit(description.trim());
    if (!result) return res.status(503).json({ error: "Image generation not available - set OPENAI_API_KEY or GEMINI_API_KEY" });

    let savedId = null;
    if (db) {
      try {
        const dbRes = await db.query(
          `INSERT INTO generated_outfits (user_id, description, image_data, mime_type) VALUES ($1, $2, $3, $4) RETURNING id`,
          [toDbUserId(userId), description.trim(), result.imageData, result.mimeType]
        );
        savedId = dbRes.rows[0].id;
      } catch (dbErr) {
        console.error("DB persist error (generate-outfit):", dbErr.message);
      }
    }

    res.json({ imageData: result.imageData, mimeType: result.mimeType, id: savedId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/generated-outfits?userId= - fetch a user's generation history
app.get("/api/generated-outfits", async (req, res) => {
  if (!db) return res.json([]);
  const { userId } = req.query;
  try {
    const rows = await db.query(
      `SELECT id, description, image_data, mime_type, created_at FROM generated_outfits WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [toDbUserId(userId)]
    );
    res.json(rows.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/geoip - server-side IP geolocation fallback (used when browser geolocation is blocked)
// Calls ipapi.co from the backend's own IP, cached for 1 h to avoid rate limits.
let geoipCache = null;
let geoipCacheTime = 0;
const GEOIP_TTL = 3_600_000;

app.get("/api/geoip", async (req, res) => {
  const now = Date.now();
  if (geoipCache && now - geoipCacheTime < GEOIP_TTL) return res.json(geoipCache);
  try {
    const { status, body } = await httpsGet("https://ipapi.co/json/");
    if (status !== 200 || body.error) return res.json({ lat: null, lon: null, city: "", country: "" });
    const result = {
      lat: body.latitude ?? null,
      lon: body.longitude ?? null,
      city: body.city ?? "",
      country: body.country_name ?? "",
    };
    geoipCache = result;
    geoipCacheTime = now;
    res.json(result);
  } catch {
    res.json({ lat: null, lon: null, city: "", country: "" });
  }
});

// --- OpenAI styling recommendation (same prompt as Gemini, uses gpt-4o-mini) ---

async function callOpenAIRecommend(payload) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const prompt = buildGeminiPrompt(payload);
  const body = JSON.stringify({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    max_tokens: 512,
    temperature: 0.9,
  });

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.openai.com",
        path: "/v1/chat/completions",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode !== 200) {
              console.error(`[openai/recommend] HTTP ${res.statusCode}: ${parsed?.error?.message || JSON.stringify(parsed).slice(0, 200)}`);
              return resolve(null);
            }
            const text = parsed?.choices?.[0]?.message?.content;
            resolve(text ? text.trim() : null);
          } catch {
            reject(new Error("OpenAI recommend returned invalid JSON"));
          }
        });
      },
    );
    req.setTimeout(10000, () => { req.destroy(); reject(new Error("OpenAI recommend timeout")); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// POST /api/recommend - tries Gemini first, falls back to OpenAI; 503 if neither key is set
app.post("/api/recommend", async (req, res) => {
  const { overall, colorHarmony, compatibility, verdict, detections, weather, location } = req.body || {};
  if (overall == null) return res.status(400).json({ error: "Missing outfit score data" });
  try {
    let rec = await callGeminiRecommend({ overall, colorHarmony, compatibility, verdict, detections, weather, location });
    if (!rec) rec = await callOpenAIRecommend({ overall, colorHarmony, compatibility, verdict, detections, weather, location });
    if (!rec) return res.status(503).json({ error: "AI not configured", configured: false });
    res.json({ recommendation: rec });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Nominatim reverse geocoding - returns names in the local OSM language.
function nominatimReverse(lat, lon, lang) {
  return new Promise((resolve, reject) => {
    const headers = {
      "User-Agent": "FitzaAI/1.0 (outfit-analyzer; contact: teambuilder808@gmail.com)",
      Accept: "application/json",
    };
    if (lang) headers["Accept-Language"] = lang;
    const req = https.request(
      { hostname: "nominatim.openstreetmap.org",
        path: `/reverse?lat=${lat}&lon=${lon}&format=json&zoom=10`,
        method: "GET", headers },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try { resolve(JSON.parse(data)); }
          catch { reject(new Error("Invalid JSON from Nominatim")); }
        });
      },
    );
    req.setTimeout(6000, () => { req.destroy(); reject(new Error("Nominatim timeout")); });
    req.on("error", reject);
    req.end();
  });
}

// GET /api/location?lat=&lon=
// Returns city and country from a single Nominatim call. No API key required.
app.get("/api/location", async (req, res) => {
  const latNum = parseFloat(req.query.lat);
  const lonNum = parseFloat(req.query.lon);
  if (isNaN(latNum) || isNaN(lonNum)) {
    return res.status(400).json({ error: "lat and lon must be valid numbers" });
  }
  try {
    const raw = await nominatimReverse(latNum, lonNum, null);
    const city = raw.address?.city || raw.address?.town || raw.address?.village || raw.address?.county || "";
    const country = raw.address?.country ?? "";
    res.json({ city, country });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// GET /api/weather?lat=&lon=
// Requires OPENWEATHER_API_KEY env var (free key at openweathermap.org).
// Returns: { temp, description, rainPercent, icon, city }
app.get("/api/weather", async (req, res) => {
  const latNum = parseFloat(req.query.lat);
  const lonNum = parseFloat(req.query.lon);
  if (isNaN(latNum) || isNaN(lonNum)) {
    return res.status(400).json({ error: "lat and lon must be valid numbers" });
  }

  const apiKey = process.env.OPENWEATHER_API_KEY;
  if (!apiKey) {
    // Return placeholder data so the UI renders even without a key configured.
    return res.json({ temp: null, description: "Weather unavailable", rainPercent: null, icon: "01d", city: "Unknown", configured: false });
  }

  try {
    // Use /forecast (3-hour steps) so we get pop (probability of precipitation).
    const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${latNum}&lon=${lonNum}&cnt=2&units=metric&appid=${apiKey}`;
    const { status, body } = await httpsGet(url);
    if (status !== 200) {
      const reason = status === 401 ? "API key not yet active" : (body.message || `Weather API error (${status})`);
      return res.json({ temp: null, description: reason, rainPercent: null, icon: "01d", city: "", configured: true, available: false });
    }

    const item = body.list?.[0];
    res.json({
      temp: item ? Math.round(item.main.temp) : null,
      description: item?.weather?.[0]?.description ?? "",
      rainPercent: item ? Math.round((item.pop ?? 0) * 100) : null,
      icon: item?.weather?.[0]?.icon ?? "01d",
      city: body.city?.name ?? "",
      configured: true,
      available: true,
    });
  } catch (err) {
    res.json({ temp: null, description: err.message, rainPercent: null, icon: "01d", city: "", configured: true, available: false });
  }
});

// --- API routes ---

app.get("/api/health", (req, res) => {
  if (!flaskReady) return res.status(503).json({ status: "warming_up", message: "ML server is loading" });
  res.json({ status: "ok", authRequired: false, message: "Fitza AI backend is running", ultralytics: ultralyticsAvailable });
});

app.post("/api/upload", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image uploaded" });
  res.json({ message: "Image uploaded successfully", filename: req.file.filename, path: req.file.path });
  fs.unlink(req.file.path, () => {});
});

app.post(["/api/analyze", "/api/score"], analyzeRateLimit, upload.single("image"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image uploaded" });

  if (!flaskReady) {
    fs.unlink(req.file.path, () => {});
    return res.status(503).json({ error: "ML server is still warming up" });
  }

  try {
    const result = await callFlaskAnalyzer(req.file.path);

    if (db) {
      (async () => {
        try {
          const userId = req.headers["x-user-id"] || null;
          let weather = null;
          let location = null;
          try { weather = req.body?.weather ? JSON.parse(req.body.weather) : null; } catch {}
          try { location = req.body?.location ? JSON.parse(req.body.location) : null; } catch {}

          const sessionRes = await db.query(
            `INSERT INTO outfit_sessions (user_id, city, country, weather) VALUES ($1, $2, $3, $4) RETURNING id`,
            [toDbUserId(userId), location?.city || null, location?.country || null, weather]
          );
          const sessionId = sessionRes.rows[0].id;

          await db.query(
            `INSERT INTO outfit_scores (session_id, overall, harmony, compatibility, verdict) VALUES ($1, $2, $3, $4, $5)`,
            [sessionId, result.score?.overall ?? null, result.score?.colorHarmony ?? null, result.score?.compatibility ?? null, result.score?.verdict ?? null]
          );

          if (Array.isArray(result.detections)) {
            for (const d of result.detections) {
              await db.query(
                `INSERT INTO detections (session_id, label, confidence, clothing_color, bbox) VALUES ($1, $2, $3, $4, $5)`,
                [sessionId, d.label, d.confidence, d.clothingColor, JSON.stringify({ x: d.x, y: d.y, w: d.w, h: d.h })]
              );
            }
          }
        } catch (dbErr) {
          console.error("DB persist error:", dbErr.message);
        }
      })();
    }

    res.json({ message: "Outfit analyzed successfully", ...result });
  } catch (error) {
    res.status(500).json({ message: "Outfit analyzer failed", error: error.message });
  } finally {
    fs.unlink(req.file.path, () => {});
  }
});

// --- Startup ---

app.listen(PORT, () => {
  console.log(`Fitza AI backend running on http://localhost:${PORT}`);
});

if (db) {
  db.query(`
    CREATE TABLE IF NOT EXISTS outfit_sessions (
      id SERIAL PRIMARY KEY,
      user_id TEXT,
      city TEXT,
      country TEXT,
      weather JSONB,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS outfit_scores (
      id SERIAL PRIMARY KEY,
      session_id INTEGER REFERENCES outfit_sessions(id) ON DELETE CASCADE,
      overall INTEGER,
      harmony INTEGER,
      compatibility INTEGER,
      verdict TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS detections (
      id SERIAL PRIMARY KEY,
      session_id INTEGER REFERENCES outfit_sessions(id) ON DELETE CASCADE,
      label TEXT,
      confidence REAL,
      clothing_color TEXT,
      bbox JSONB,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS generated_outfits (
      id SERIAL PRIMARY KEY,
      user_id TEXT,
      description TEXT NOT NULL,
      image_data TEXT,
      mime_type TEXT DEFAULT 'image/png',
      created_at TIMESTAMPTZ DEFAULT now()
    );
  `).catch((err) => console.error("DB setup error:", err.message));
}

startFlaskProcess();
waitForFlask(300000)
  .then(() => {
    flaskReady = true;
    flaskRetryCount = 0;
    console.log("Flask ML server ready - analysis enabled.");
  })
  .catch((err) => {
    console.error("Flask startup failed:", err.message);
  });
