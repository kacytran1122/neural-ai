const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");

const app = express();
const PORT = 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Set up image upload (stores in /uploads folder)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({ storage });

// ---- API ROUTES ----

// Health check route
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Fitza AI backend is running" });
});

// Image upload route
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

// Score outfit route (placeholder for now)
app.post("/api/score", (req, res) => {
  res.json({
    message: "Score endpoint ready",
    score: null,
    note: "ML model not connected yet",
  });
});

// ---- START SERVER ----
app.listen(PORT, () => {
  console.log(`Fitza AI backend running on http://localhost:${PORT}`);
});