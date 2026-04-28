const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3001;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const ANALYZER_PATH = path.join(__dirname, "..", "ml", "analyze_outfit.py");
const LIGHT_ANALYZER_PATH = path.join(__dirname, "..", "ml", "analyze_outfit_light.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python";
const TOKEN_SECRET = process.env.TOKEN_SECRET || "fitza-local-dev-secret";

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

if (!fs.existsSync(USERS_FILE)) {
  fs.writeFileSync(USERS_FILE, JSON.stringify({ users: [] }, null, 2));
}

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

function readUsers() {
  return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
}

function writeUsers(data) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(data, null, 2));
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 64, "sha512").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.passwordHash, "hex"));
}

function createToken(user) {
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      email: user.email,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, signature] = token.split(".");
  const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");

  if (signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;

  const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  if (!data.exp || Date.now() > data.exp) return null;
  return data;
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const session = verifyToken(token);

  if (!session) {
    return res.status(401).json({ error: "Please log in first" });
  }

  req.user = session;
  next();
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    role: user.role || "",
    location: user.location || "",
    email: user.email,
  };
}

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
  res.json({ status: "ok", message: "Fitza AI backend is running" });
});

app.post("/api/auth/signup", (req, res) => {
  const name = String(req.body.name || "").trim();
  const role = String(req.body.role || "").trim();
  const location = String(req.body.location || "").trim();
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");

  if (!name || !email || password.length < 6) {
    return res.status(400).json({ error: "Name, valid email, and 6+ character password are required" });
  }

  const data = readUsers();
  if (data.users.some((user) => user.email === email)) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }

  const { salt, hash } = hashPassword(password);
  const user = {
    id: crypto.randomUUID(),
    name,
    role,
    location,
    email,
    salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };

  data.users.push(user);
  writeUsers(data);

  res.status(201).json({
    token: createToken(user),
    user: publicUser(user),
  });
});

app.post("/api/auth/login", (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");
  const data = readUsers();
  const user = data.users.find((entry) => entry.email === email);

  if (!user || !verifyPassword(password, user)) {
    return res.status(401).json({ error: "Email or password is incorrect" });
  }

  res.json({
    token: createToken(user),
    user: publicUser(user),
  });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const data = readUsers();
  const user = data.users.find((entry) => entry.id === req.user.id);

  if (!user) {
    return res.status(401).json({ error: "Session user no longer exists" });
  }

  res.json({ user: publicUser(user) });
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
  console.log(`Local analyzer: ${ANALYZER_PATH}`);
});
