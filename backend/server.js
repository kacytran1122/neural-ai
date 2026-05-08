const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const http = require("http");
const https = require("https");

const app = express();
const PORT = process.env.PORT || 3001;
const ML_PORT = parseInt(process.env.ML_PORT || "5001", 10);
const UPLOAD_DIR = path.join(__dirname, "uploads");
const FLASK_SERVER_PATH = path.join(__dirname, "..", "ml", "flask_server.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python";

let flaskReady = false;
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
      console.error(`Flask failed ${FLASK_MAX_RETRIES} times — giving up. Restart the server to try again.`);
      return;
    }
    const delay = Math.min(2000 * Math.pow(2, flaskRetryCount), 30000);
    flaskRetryCount++;
    console.warn(`Flask exited (code ${code}), retry ${flaskRetryCount}/${FLASK_MAX_RETRIES} in ${delay}ms...`);
    setTimeout(startFlaskProcess, delay);
  });
}

function waitForFlask(maxWaitMs = 120000) {
  const deadline = Date.now() + maxWaitMs;
  return new Promise((resolve, reject) => {
    function check() {
      const req = http.get(`http://127.0.0.1:${ML_PORT}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        schedule();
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
  const MAX_REQ = 30;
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
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { reject(new Error("Invalid JSON from weather API")); }
      });
    });
    req.setTimeout(8000, () => { req.destroy(); reject(new Error("Weather API timeout")); });
    req.on("error", reject);
  });
}

// Country code (ISO 3166-1 alpha-2, lowercase) → primary native language tag.
// English-speaking countries map to "en" so Nominatim skips the second call.
const COUNTRY_NATIVE_LANG = {
  jp:"ja", cn:"zh", tw:"zh", hk:"zh", kr:"ko", th:"th", vn:"vi",
  id:"id", my:"ms", ph:"fil", mm:"my", kh:"km", la:"lo", mn:"mn",
  in:"hi", pk:"ur", bd:"bn", np:"ne", lk:"si",
  ir:"fa", sa:"ar", ae:"ar", eg:"ar", iq:"ar", sy:"ar", jo:"ar",
  lb:"ar", om:"ar", kw:"ar", bh:"ar", qa:"ar", ye:"ar",
  il:"he", tr:"tr",
  de:"de", at:"de", ch:"de",
  fr:"fr", be:"fr",
  es:"es", mx:"es", ar:"es", co:"es", cl:"es", pe:"es",
  ve:"es", ec:"es", bo:"es", py:"es", uy:"es", cr:"es",
  gt:"es", hn:"es", sv:"es", ni:"es", pa:"es", do:"es", cu:"es",
  it:"it", pt:"pt", br:"pt",
  nl:"nl", pl:"pl", cz:"cs", sk:"sk", hu:"hu",
  ro:"ro", bg:"bg", hr:"hr", rs:"sr", si:"sl",
  ru:"ru", ua:"uk", by:"be",
  se:"sv", no:"no", dk:"da", fi:"fi",
  gr:"el", lt:"lt", lv:"lv", ee:"et",
  us:"en", gb:"en", au:"en", ca:"en", nz:"en", ie:"en", za:"en",
};

// Nominatim reverse geocoding with optional Accept-Language header.
// Without a language header, Nominatim returns names in the local OSM language.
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
// Returns city and country in the native language of the country (Nominatim/OSM).
// No API key required.
app.get("/api/location", async (req, res) => {
  const latNum = parseFloat(req.query.lat);
  const lonNum = parseFloat(req.query.lon);
  if (isNaN(latNum) || isNaN(lonNum)) {
    return res.status(400).json({ error: "lat and lon must be valid numbers" });
  }
  try {
    // First call — no language header → Nominatim returns local OSM name.
    const raw = await nominatimReverse(latNum, lonNum, null);
    const countryCode = (raw.address?.country_code ?? "").toLowerCase();
    const nativeLang = COUNTRY_NATIVE_LANG[countryCode] ?? null;

    let city = raw.address?.city || raw.address?.town || raw.address?.village || raw.address?.county || "";
    let country = raw.address?.country ?? "";

    // If the local OSM name is not in the native script (e.g. Nominatim returned
    // English for a non-English country), make a second targeted call.
    if (nativeLang && nativeLang !== "en") {
      try {
        const native = await nominatimReverse(latNum, lonNum, nativeLang);
        const nCity = native.address?.city || native.address?.town || native.address?.village || native.address?.county || "";
        const nCountry = native.address?.country ?? "";
        if (nCity) city = nCity;
        if (nCountry) country = nCountry;
      } catch {
        // fall through — keep what the first call returned
      }
    }

    res.json({ city, country, lang: nativeLang ?? "en" });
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
    if (status !== 200) return res.status(502).json({ error: body.message || "Weather API error" });

    const item = body.list?.[0];
    res.json({
      temp: item ? Math.round(item.main.temp) : null,
      description: item?.weather?.[0]?.description ?? "",
      rainPercent: item ? Math.round((item.pop ?? 0) * 100) : null,
      icon: item?.weather?.[0]?.icon ?? "01d",
      city: body.city?.name ?? "",
      configured: true,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// --- API routes ---

app.get("/api/health", (req, res) => {
  if (!flaskReady) return res.status(503).json({ status: "warming_up", message: "ML server is loading" });
  res.json({ status: "ok", authRequired: false, message: "Fitza AI backend is running" });
});

app.post("/api/upload", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image uploaded" });
  res.json({ message: "Image uploaded successfully", filename: req.file.filename, path: req.file.path });
});

app.post(["/api/analyze", "/api/score"], analyzeRateLimit, upload.single("image"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image uploaded" });

  if (!flaskReady) {
    fs.unlink(req.file.path, () => {});
    return res.status(503).json({ error: "ML server is still warming up" });
  }

  try {
    const result = await callFlaskAnalyzer(req.file.path);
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

startFlaskProcess();
waitForFlask(120000)
  .then(() => {
    flaskReady = true;
    flaskRetryCount = 0;
    console.log("Flask ML server ready — analysis enabled.");
  })
  .catch((err) => {
    console.error("Flask startup failed:", err.message);
  });
