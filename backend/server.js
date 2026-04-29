const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

const app = express();
const PORT = process.env.PORT || 3001;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const ANALYZER_PATH = path.join(__dirname, "..", "ml", "analyze_outfit.py");
const LIGHT_ANALYZER_PATH = path.join(__dirname, "..", "ml", "analyze_outfit_light.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python";
const USE_HEAVY_ANALYZER = process.env.USE_HEAVY_ANALYZER === "true";

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Middleware
app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  if (req.path === "/api/analyze" || req.path === "/api/score") {
    res.set("Cache-Control", "no-store");
  }
  next();
});

// Set up image upload (stores in /uploads folder)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({ storage });

function runPythonAnalyzer(scriptPath, imagePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [scriptPath, imagePath], {
      cwd: path.join(__dirname, ".."),
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);

    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(stderr || stdout || `Analyzer exited with code ${code}`));
      }

      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Analyzer returned invalid JSON: ${stdout || stderr || error.message}`));
      }
    });
  });
}

async function analyzeOutfit(imagePath) {
  if (!USE_HEAVY_ANALYZER) {
    return runPythonAnalyzer(LIGHT_ANALYZER_PATH, imagePath);
  }

  try {
    return await runPythonAnalyzer(ANALYZER_PATH, imagePath);
  } catch (error) {
    console.warn(`Primary analyzer unavailable, using lightweight analyzer: ${error.message}`);
    return runPythonAnalyzer(LIGHT_ANALYZER_PATH, imagePath);
  }
}

// ---- API ROUTES ----

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", authRequired: false, message: "Fitza AI backend is running" });
});

// Image upload only
app.post("/api/upload", upload.single("image"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No image uploaded" });
  }

  res.json({
    message: "Image uploaded successfully",
    filename: req.file.filename,
    path: req.file.path,
  });
});

// Analyze a camera frame with the local ML pipeline.
app.post(["/api/analyze", "/api/score"], upload.single("image"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No image uploaded" });
  }

  try {
    const result = await analyzeOutfit(req.file.path);
    res.json({
      message: "Outfit analyzed successfully",
      ...result,
    });
  } catch (error) {
    res.status(500).json({
      message: "Outfit analyzer failed",
      error: error.message,
    });
  } finally {
    fs.unlink(req.file.path, () => {});
  }
});

// ---- START SERVER ----
app.listen(PORT, () => {
  console.log(`Fitza AI backend running on http://localhost:${PORT}`);
  console.log(`Local analyzer: ${USE_HEAVY_ANALYZER ? ANALYZER_PATH : LIGHT_ANALYZER_PATH}`);
});
