const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const FormData = require("form-data");

const app = express();
const PORT = 3001;

// Isaac's FastAPI URL (update this when his service is ready)
const FASTAPI_URL = process.env.FASTAPI_URL || "http://localhost:8000";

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

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Fitza AI backend is running" });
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

// Score outfit - forwards image to Isaac's FastAPI ML service
app.post("/api/score", upload.single("image"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No image uploaded" });
  }

  try {
    // Build form data with the image to send to FastAPI
    const formData = new FormData();
    formData.append("file", fs.createReadStream(req.file.path));

    // Send image to FastAPI for ML scoring
    const mlResponse = await fetch(`${FASTAPI_URL}/analyze`, {
      method: "POST",
      body: formData,
      headers: formData.getHeaders(),
    });

    if (!mlResponse.ok) {
      throw new Error(`FastAPI returned status ${mlResponse.status}`);
    }

    const result = await mlResponse.json();

    res.json({
      message: "Outfit scored successfully",
      scores: result,
    });
  } catch (error) {
    // If FastAPI isn't running, return placeholder so frontend still works
    res.json({
      message: "ML service not available yet",
      scores: {
        color_harmony: null,
        item_compatibility: null,
        style_consistency: null,
      },
      note: "Waiting for FastAPI ML service",
      error: error.message,
    });
  }
});

// ---- START SERVER ----
app.listen(PORT, () => {
  console.log(`Fitza AI backend running on http://localhost:${PORT}`);
  console.log(`FastAPI ML service expected at ${FASTAPI_URL}`);
});