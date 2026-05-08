const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const http = require("http");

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
