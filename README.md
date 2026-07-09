# Fitza AI — Real-Time Outfit Scorer & AI Stylist

Fitza is a full-stack AI fashion assistant. Point your camera at your outfit and Fitza scores it live — identifying each garment, breaking down colour harmony and item compatibility, and returning a personalised styling tip in real time. Or open the **Matching** page to describe a piece and generate a coordinated look, or upload photos to have an outfit rated.

**Live app:** https://neural-ai-web.onrender.com &nbsp;·&nbsp; **API:** https://neural-ai-api.onrender.com

### Highlights

- 🎥 **Live outfit scanner** — webcam frames analysed every 750 ms with YOLOv8 person detection, pose-aligned garment regions, and oriented bounding boxes that track each limb
- 🧠 **Garment-aware scoring** — zero-shot **CLIP** garment classification, colour-harmony analysis, and a Polyvore-trained **GNN** for item compatibility, blended with a garment-formality signal
- 👗 **Matching Outfit** — text-to-look generation and photo-based outfit rating, backed by a multi-model image-generation fallback chain
- ⚡ **Production-ready** — per-IP rate limiting, graceful model fallbacks, cold-start handling, and optional PostgreSQL persistence

---

## Table of Contents

1. [Access & Login](#access--login)
2. [Features](#features)
   - [Live Outfit Scanner](#live-outfit-scanner)
   - [Matching Outfit](#matching-outfit)
3. [Architecture](#architecture)
4. [How Scoring Works](#how-scoring-works)
5. [API Reference](#api-reference)
6. [Running Locally](#running-locally)
7. [Environment Variables](#environment-variables)
8. [Deployment](#deployment)
9. [Tech Stack](#tech-stack)

---

## Access & Login

Fitza supports both **guest** and **logged-in** use.

| Feature | Guest | Logged In |
|---|---|---|
| Live outfit scanner | 3 free scans | Unlimited |
| Matching Outfit | — | ✓ |

### Logging In

Visit `/login` or click **Log in** in the top-right corner.

| Field | Value |
|---|---|
| Username | `fitzaai` |
| Password | `fitzaai` |

A **math challenge** (e.g. `7 × 8 =`) must be solved before submitting — this blocks automated logins. Click **↻ refresh** for a new question.

Prefer to stay a guest? Click **Continue as Guest**. Guest scans are tracked in your browser's `localStorage` and reset when you clear site data.

---

## Features

### Live Outfit Scanner

The main feature. Your webcam feed is analysed every 750 ms. Fitza detects your clothing, scores it, and gives you an AI-generated styling tip — all in the browser.

#### How to use it

1. Open the app and click **Try Fitza Free**
2. Step through the quick walkthrough (or click Skip)
3. Allow camera access when prompted — the consent modal explains exactly how frames are handled
4. Stand 4–6 feet back so your full outfit — **top and bottom** — is visible
5. A silhouette guide appears when you step into frame; it turns **green** when your pose is ready
6. Fitza runs a **20-second scoring window** and locks in your final score
7. Tap the glowing **?** button to read or hear your personalised AI styling tip

#### Score breakdown

| Metric | What it measures |
|---|---|
| **Overall** (0–100) | Weighted combination of the two sub-scores |
| **Colour harmony** | How well your colours work together — complementary, analogous, or tonal relationships |
| **Item compatibility** | How well your pieces go together stylistically — scored by a GNN trained on the Polyvore outfit dataset |

#### Scoring window mechanics

- Scoring begins the moment both a top and a bottom are detected in the same frame
- Scores accumulate across all frames within the 20-second window
- Final score = average of all samples; final verdict = most frequent verdict across frames
- Two independent resilience counters run during an active window:
  - **Zero-score grace (10 frames)** — if the ML returns a score of 0 (e.g., you briefly step out of frame), the window stays alive for up to 10 consecutive zero-score frames before resetting
  - **HTTP failure counter (8 requests)** — network or server errors only kill the window after 8 consecutive failures (~6 s); a single slow request does not end your scan

#### Pose guide

A semi-transparent body silhouette overlays the camera when a person is detected but scoring hasn't started. The silhouette changes colour:
- **Red** — pose quality below 50, adjust your position
- **Yellow** — pose quality 50–74, almost there
- **Green** — ready to scan; hold still

#### Camera controls (in-app)

| Control | Options |
|---|---|
| Camera | Selfie (front) · Back — phone auto-selects back, desktop auto-selects front |
| Crop zone | 9:16 · 3:4 · Full — trims the analysis frame to reduce background noise |
| Debug colours | Toggles raw label colours on detection boxes for debugging |

#### Status messages

| Message | Meaning |
|---|---|
| Connecting to AI… | Backend or ML server is starting up |
| Show top and bottom | Step back until both top and bottom are visible |
| Reading your outfit… | 20-second scoring window in progress |
| Connection slow — retrying… | Analyzer temporarily busy; auto-recovers |
| Analyzer is warming up | Cold-start on Render; wait ~30 s and try again |
| Weather unavailable — key may still be activating | `OPENWEATHER_API_KEY` is set but the call failed (new keys can take up to 2 hours to activate) |
| ⚠ ultralytics not installed — running in fallback mode | `ultralytics` is missing from the Python environment; detection quality is reduced |

#### AI styling recommendations

After every scoring window, Fitza requests a personalised recommendation from **Gemini 2.5 Flash** via `/api/recommend`. The prompt includes:
- The exact score breakdown (overall, harmony, compatibility, verdict)
- Every detected garment — its CLIP-classified type (e.g. "polo shirt", "jeans") when available, and its extracted colour
- Current local weather (temperature, description, rain probability)
- Your city and country

If Gemini is unavailable (no key, rate limited), Fitza falls back to a curated static bank of 20 tips organised by context: `harmony_low`, `compat_low`, `both_low`, `good`, `strong`. Tips never repeat within a session.

After scoring, the recommendation is also read aloud via the **Web Speech API** (`window.speechSynthesis`).

#### Guest scan limit

After 3 scans a modal appears prompting you to log in for unlimited access. Guest scan count is persisted in `localStorage` key `fitza-guest-scans`.

#### Privacy

Camera frames are sent to the backend as JPEG images (compressed to 720 px max dimension at 72% quality), analysed immediately, and deleted from disk. No images are stored or logged.

---

### Matching Outfit

> **Login required**

A chat-style interface at `/generate` with two modes depending on whether you type or upload.

#### Generate mode (text input)

Describe any clothing item in plain text. Fitza:
1. Uses **Gemini 2.5 Flash** (text) to pick one complementary matching piece and write a combined-look image prompt
2. Generates three images in parallel: your described item, the suggested match, and a full-body combined look
3. Returns a 2–3 sentence paragraph explaining why the two pieces work together

Example prompts:
- *A navy blue blazer with gold buttons*
- *Floral summer dress with strappy sandals*
- *Oversized beige hoodie with wide-leg grey joggers*
- *Black leather jacket with white sneakers*

The response shows **Your item** and **Pairs with** side-by-side, then **The look together** as a full combined outfit render, followed by the match explanation.

#### Rate mode (image upload)

Attach up to 5 photos of clothing items. Fitza:
1. Uses **Gemini 2.5 Flash** (vision) or **GPT-4o** to analyse whether the items are clothing and how well they match
2. Returns a rating out of 10, a verdict, 2–3 sentences of specific feedback on colour harmony, style compatibility, and occasion fit
3. Generates images of 2 suggested additions that would complete or improve the look

If any uploaded image is not a clothing item, Fitza asks you to re-upload rather than producing a score.

#### Image generation pipeline

Both modes use the same generation chain with automatic fallback:

1. **Gemini 2.0 Flash Exp** (`gemini-2.0-flash-exp`) — primary
2. **Imagen 3** (`imagen-3.0-generate-002`) — fallback if Gemini Flash fails
3. **OpenAI gpt-image-1** — final fallback if both Gemini models fail

Returns HTTP 503 if neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is set.

---

## Architecture

```
fitza-ui/   Next.js frontend  — camera UI, auth, live scoring overlay, matching page
backend/    Node.js / Express  — API gateway, rate limiting, Gemini calls, Flask process manager
ml/         Python / Flask     — YOLOv8 detection, pose estimation, GNN compatibility scoring
```

### Request flows

**Live outfit scoring:**
```
Browser camera → JPEG frame (720px) → POST /api/analyze
  → Node backend → callFlaskAnalyzer() → POST Flask /analyze
    → YOLOv8 detection + pose estimation + colour extraction
    → CLIP garment-type classification + GNN scoring
  → score JSON → browser renders overlay (boxes labelled with garment type)
  → POST /api/recommend → Gemini 2.5 Flash → styling tip text
```

**Outfit generation (text → images):**
```
POST /api/generate-outfit { description, userId }
  → Gemini 2.5 Flash (text) → plan: matchName, matchPrompt, combinedPrompt, matchParagraph
  → generate 3 images in parallel (main item + match item + combined look)
     using Gemini 2.0 Flash Exp → Imagen 3 → OpenAI gpt-image-1 (fallback chain)
  → { mainItem, matchItem, combinedItem, matchParagraph, id } → browser renders chat card
```

**Outfit rating (images → score + suggestions):**
```
POST /api/rate-outfit { images[], question }
  → Gemini 2.5 Flash (vision) or GPT-4o → JSON: rating, verdict, feedback, suggestions[]
  → generate suggestion images in parallel (same fallback chain)
  → { rating, verdict, feedback, suggestions[] } → browser renders rating card
```

**Weather & location:**
```
Browser geolocation API → GET /api/weather?lat=&lon= → OpenWeatherMap API
                        → GET /api/location?lat=&lon= → Nominatim (OpenStreetMap)
Fallback: GET /api/geoip → ipapi.co (server-side, cached 1 hour)
```

### Matching Outfit architecture

```mermaid
flowchart TD
    Browser["Browser\n(/generate page)"]

    Browser -->|"text description"| GenRoute
    Browser -->|"≤ 5 clothing photos"| RateRoute

    subgraph NextAPI["Next.js API routes  (fitza-ui/app/api/)"]
        GenRoute["POST /api/generate-outfit"]
        RateRoute["POST /api/rate-outfit"]
    end

    subgraph GenFlow["Generate mode"]
        direction TB
        Plan["① Plan  —  Gemini 2.5 Flash (text)\npick one complementary item\n→ matchName · matchPrompt\n   combinedPrompt · matchParagraph"]
        GenImg["② Generate 3 images in parallel\nmain item  ·  match item  ·  combined look"]
        Plan --> GenImg
    end

    subgraph RateFlow["Rate mode"]
        direction TB
        Analyze["① Analyze  —  Gemini 2.5 Flash (vision)\nor GPT-4o (fallback)\n→ rating /10 · verdict\n   feedback · suggestions[ ]"]
        SugImg["② Generate 2 suggestion images in parallel"]
        Analyze --> SugImg
    end

    subgraph ImgChain["Image generation  (each image, in order)"]
        direction LR
        C1["Gemini 2.0\nFlash Exp"] -->|"fails"| C2["Imagen 3"] -->|"fails"| C3["OpenAI\ngpt-image-1"]
    end

    DB[("PostgreSQL\n(optional)")]

    GenRoute --> Plan
    GenImg --> ImgChain
    GenRoute -.->|"save main item"| DB

    RateRoute --> Analyze
    SugImg --> ImgChain
```

### Database schema (PostgreSQL)

```sql
outfit_sessions   — one row per analyze request: user_id, city, country, weather (JSONB)
outfit_scores     — one row per session: overall, harmony, compatibility, verdict
detections        — one row per detected item: label, confidence, clothingColor, bbox (JSONB)
generated_outfits — one row per generation: user_id, description, image_data (base64), mime_type
```

Database writes are fire-and-forget (non-blocking) on every `/api/analyze` and `/api/generate-outfit` call. If `DATABASE_URL` is not set, all DB operations are silently skipped.

---

## How Scoring Works

### 1. Person detection

YOLOv8 runs on the incoming JPEG frame and locates all `person` bounding boxes. If more than one person is detected, scoring is paused with the verdict "One person at a time".

### 2. Pose estimation

Keypoints (shoulders, hips, knees, ankles, wrists) define five crop regions:

| Region | Anchor | Far end |
|---|---|---|
| **Torso** | Shoulder keypoints | Hip keypoints (estimated if not confident) |
| **Left arm** | Left shoulder | Left wrist → left elbow |
| **Right arm** | Right shoulder | Right wrist → right elbow |
| **Left leg** | Left hip | Left ankle → left knee |
| **Right leg** | Right hip | Right ankle → right knee |

Arm and leg regions use **oriented bounding boxes (OBB)** that rotate with the limb angle rather than axis-aligned rectangles. The torso uses asymmetric padding (tight at the top to avoid the face, small hem pad at the bottom) and is never wider than the shoulder span.

When hip keypoints have low confidence (common when only the waistband is in frame), the hip Y position is estimated as `shoulder_y + 40% of person bounding box height` so keypoint-derived boxes are still used instead of the less-accurate fixed fallback bounds.

### 3. Coverage check

Both a torso/top region and a leg/bottom region must be visible before the scoring window opens. This is why the UI says "Show top and bottom" until you step back far enough.

### 4. Colour extraction

Each clothing region is cropped from the original image. Three layers of filtering are applied before colour sampling:
1. **Skin-tone exclusion** — pixels matching common skin-tone hue/saturation ranges are removed
2. **Background exclusion** — the background colour is estimated from the top 8% of the frame; any pixel within colour distance 40 of that background colour is removed
3. **Hair-region skip** — the top 20% of the torso region is excluded to prevent hair from influencing the torso colour

The dominant clothing colour is sampled as a HEX value using k-means clustering on the remaining pixels.

### 5. Garment-type classification (CLIP)

Each clothing crop (top, bottom, torso, and legs) is passed through a zero-shot **OpenAI CLIP** classifier that matches the image against a set of garment labels (e.g. `polo shirt`, `dress shirt`, `hoodie`, `jeans`, `chinos`, `joggers`, `shorts`, `skirt`). The best match is attached to the detection as `clothingType` when its confidence is ≥ 0.3, and is used to:

- Label the on-screen bounding box with a human-readable garment name instead of the generic `top`/`bottom`
- Enrich the Gemini styling prompt (e.g. *"polo shirt (navy)"* rather than *"top"*)
- Feed the garment-formality signal into item compatibility (see below)

CLIP is loaded once at Flask startup and its text-label embeddings are cached, so per-frame classification is cheap. If CLIP is not installed the step is skipped gracefully — detections simply carry no `clothingType` and everything else continues to work.

### 6. Colour harmony (0–100)

The extracted colours across all visible regions are analysed for:
- **Complementary** relationships (opposite hue wheel positions) — high score
- **Analogous** relationships (adjacent hue wheel positions) — high score
- **Tonal** (same hue, varying lightness) — high score
- **Clashing** (random, unrelated hues with high saturation) — low score

The final harmony score is a weighted average of all pairwise relationships.

### 7. Item compatibility (0–100)

A graph neural network (GNN) trained on the [Polyvore outfit dataset](https://github.com/xthan/polyvore-dataset) predicts how well the detected clothing categories go together. The trained weights are stored in `ml/item_compatibility_gnn.pth`. Each detected item is embedded into a graph node; edges represent outfit pairings; the GNN outputs a compatibility probability.

When CLIP has classified at least two pieces, a **garment-formality** signal is blended into the compatibility score (60% colour/GNN-based, 40% formality-based). Each garment type carries a formality weight from `0.0` (e.g. joggers, tank top) to `1.0` (e.g. blazer, dress trousers); the score penalises large formality mismatches — a blazer paired with joggers scores low, a blazer with chinos scores high.

### 8. Final score

```
overall = round(0.5 × colorHarmony + 0.5 × compatibility)
```

Verdicts:
| Range | Verdict |
|---|---|
| 80–100 | Strong match |
| 65–79 | Good coordination |
| 50–64 | Decent pairing |
| 35–49 | Needs work |
| 0–34 | Clashing |

### 9. Grace period and window reset

Two independent counters protect an active scoring window:

- **Zero-score grace counter** — incremented only when the ML returns `overall = 0` during an active window (e.g., occlusion, brief movement). After 10 consecutive zero-score frames the window resets.
- **HTTP failure counter** — incremented on network or server errors. Does not reset the window until 8 consecutive failures (~6 s). Displays "Connection slow — retrying…" for the first 7 failures; "Analyzer is warming up" persists from the 8th failure onward until a successful request resets it.

Outside an active window, 4 consecutive HTTP failures trigger a UI reset (clears score, detections, and progress bar) and displays the warm-up message.

---

## API Reference

All endpoints are prefixed with `/api`. The base URL is `https://neural-ai-api.onrender.com` in production.

### `GET /api/health`

Returns backend + ML server status.

**Response:**
```json
{ "status": "ok", "authRequired": false, "message": "Fitza AI backend is running", "ultralytics": true }
```
- `ultralytics: false` means `ultralytics` is not installed in the Python environment — the ML server runs in fallback mode with degraded detection quality and the frontend shows a persistent warning banner.
- Returns HTTP 503 with `status: "warming_up"` while Flask is still loading.

---

### `POST /api/analyze`

Analyses a camera frame. Also accessible as `POST /api/score`.

**Request:** `multipart/form-data`
- `image` (file) — JPEG frame
- `weather` (string, optional) — JSON-serialized weather object
- `location` (string, optional) — JSON-serialized location object
- Header `x-user-id` (optional) — used to associate the DB record with a user

**Rate limit:** 120 requests per minute per IP (configurable via `RATE_LIMIT_MAX`).

**Response:**
```json
{
  "personDetected": true,
  "personCount": 1,
  "image": { "width": 540, "height": 720 },
  "detections": [
    {
      "label": "top",
      "confidence": 0.91,
      "x": 120, "y": 80, "w": 300, "h": 280,
      "clothingColor": "#2d4a8c",
      "clothingType": "polo shirt",
      "angle": 0.04
    }
  ],
  "score": {
    "overall": 74,
    "colorHarmony": 78,
    "compatibility": 70,
    "verdict": "Good coordination"
  },
  "fitContext": "Full outfit in frame",
  "coverage": "top+bottom",
  "poseGuide": { "quality": 88, "suggestions": ["Hold still"], "ready": true }
}
```

---

### `POST /api/recommend`

Calls Gemini 2.5 Flash for a personalised styling recommendation.

**Request body:**
```json
{
  "overall": 74,
  "colorHarmony": 78,
  "compatibility": 70,
  "verdict": "Good coordination",
  "detections": [ ... ],
  "weather": { "temp": 18, "description": "partly cloudy", "rainPercent": 10 },
  "location": { "city": "Chicago", "country": "United States" }
}
```

**Response:**
```json
{ "recommendation": "Your navy and olive combination..." }
```

Returns HTTP 503 with `{ "error": "Gemini not configured", "configured": false }` if `GEMINI_API_KEY` is not set.

---

### `POST /api/generate-outfit`

Plans and generates a main clothing item, a complementary match item, and a combined full-body look from a text description.

**Request body:**
```json
{ "description": "A navy blazer with grey trousers", "userId": "optional-user-id" }
```

**Response:**
```json
{
  "mainItem":    { "imageData": "base64...", "mimeType": "image/png" },
  "matchItem":   { "description": "Ivory dress shirt", "imageData": "base64...", "mimeType": "image/png" },
  "combinedItem":{ "imageData": "base64...", "mimeType": "image/png" },
  "matchParagraph": "The navy blazer pairs naturally with an ivory shirt...",
  "id": 42
}
```

`matchItem` and `combinedItem` are `null` if the planning step fails. Returns HTTP 503 if neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is configured.

---

### `POST /api/rate-outfit`

Rates uploaded clothing photos for compatibility and generates suggested additions.

**Request:** `multipart/form-data`
- `image` (file, up to 5) — clothing photos (JPEG/PNG)
- `question` (string, optional) — custom question; defaults to "Rate this outfit" / "Do these items match?"

**Response (clothing detected):**
```json
{
  "notClothing": false,
  "rating": 8,
  "verdict": "Great match",
  "feedback": "The navy and cream tones complement each other...",
  "suggestions": [
    { "name": "White leather sneakers", "imageData": "base64...", "mimeType": "image/png" }
  ]
}
```

**Response (non-clothing detected):**
```json
{ "notClothing": true }
```

Returns HTTP 503 if neither API key is configured.

---

### `GET /api/weather?lat=&lon=`

Proxies OpenWeatherMap (3-hour forecast). Requires `OPENWEATHER_API_KEY`.

**Response:** `{ temp, description, rainPercent, icon, city, configured, available }`

---

### `GET /api/location?lat=&lon=`

Reverse geocodes coordinates using Nominatim (OpenStreetMap). No API key required.

**Response:** `{ city, country }`

---

### `GET /api/geoip`

Server-side IP geolocation fallback using ipapi.co. Cached for 1 hour.

**Response:** `{ lat, lon, city, country }`

---

## Running Locally

### Prerequisites

- **Node.js 18+**
- **Python 3.10+**
- **pip** packages (see below)
- A PostgreSQL database (optional — all DB writes are skipped if `DATABASE_URL` is not set)

### 1. Install Python dependencies

```bash
pip install flask pillow torch torchvision ultralytics openai-clip
```

If `ultralytics` is unavailable the Flask server starts in fallback mode (no YOLOv8 — scoring will be limited).

### 2. Start the backend

```bash
cd backend
npm install
npm start
```

Node starts on **http://localhost:3001** and automatically spawns the Flask ML server on **http://localhost:5001**. Watch the console for `Flask ML server ready` before using the scanner.

Flask preloads both the YOLOv8 detection model and the pose model (`yolov8n-pose.pt`) before accepting connections. Startup typically takes 30–90 seconds on the first run; on a fresh install, model weights are downloaded during this window. The backend waits up to 5 minutes for Flask to become ready.

### 3. Start the frontend

```bash
cd fitza-ui
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Environment Variables

### `backend/.env`

| Variable | Default | Required | Description |
|---|---|---|---|
| `PORT` | `3001` | No | Node.js server port |
| `ML_PORT` | `5001` | No | Flask ML server port |
| `PYTHON_BIN` | `python` | No | Python executable (use `python3` on Linux) |
| `RATE_LIMIT_MAX` | `120` | No | Max `/api/analyze` requests per minute per IP |
| `GEMINI_API_KEY` | — | For recommendations | Gemini 2.5 Flash styling tips |
| `OPENWEATHER_API_KEY` | — | For weather widget | OpenWeatherMap free key |
| `DATABASE_URL` | — | No | PostgreSQL connection string — DB features disabled if absent |

> A new OpenWeatherMap key can take up to 2 hours to activate. While it is activating the weather endpoint returns `{ configured: true, available: false }` and the weather widget shows "Weather unavailable — key may still be activating" instead of staying stuck on "Locating…".

### `fitza-ui/.env.local`

| Variable | Required | Description |
|---|---|---|
| `NEXTAUTH_SECRET` | Yes | Random secret for NextAuth JWT signing (any long random string) |
| `NEXTAUTH_URL` | Yes | Full URL of the frontend (e.g. `http://localhost:3000`) |
| `GEMINI_API_KEY` | For generate/rate | Gemini image generation (primary) and vision analysis |
| `OPENAI_API_KEY` | For generate/rate | OpenAI gpt-image-1 (fallback image generation) and GPT-4o (fallback vision) |
| `AUTH_USERNAME` | No | Override login username (default: `fitzaai`) |
| `AUTH_PASSWORD` | No | Override login password (default: `fitzaai`) |
| `NEXT_PUBLIC_API_URL` | No | Backend URL (defaults to `http://localhost:3001` locally, `https://neural-ai-api.onrender.com` in production) |

---

## Deployment

Configured for **Render** via `render.yaml`. Two services are defined:

| Service | Type | Plan | Description |
|---|---|---|---|
| `neural-ai-api` | Docker (Web) | Starter | Node.js + Python ML server, built from `backend/Dockerfile` |
| `neural-ai-web` | Node (Web) | Free | Next.js frontend, root directory `fitza-ui/` |

### Render environment variables to set manually

On the **`neural-ai-api`** service:
- `GEMINI_API_KEY` — your Google AI key for recommendations
- `OPENWEATHER_API_KEY` — optional, for the weather widget
- `DATABASE_URL` — PostgreSQL connection string (use a Render Postgres add-on or Supabase)

On the **`neural-ai-web`** service:
- `NEXTAUTH_SECRET` — a random 32+ character string
- `NEXTAUTH_URL` — `https://neural-ai-web.onrender.com` (or your custom domain)
- `NEXT_PUBLIC_API_URL` — `https://neural-ai-api.onrender.com`
- `GEMINI_API_KEY` — for the generate-outfit and rate-outfit routes
- `OPENAI_API_KEY` — fallback for image generation and vision analysis

### Cold-start behaviour

Render's free/starter plans spin down idle services. On first request:
- The Node backend starts in ~5 s
- Flask preloads both the YOLOv8 detection model and the pose model — this takes an additional 30–90 s (longer if model weights must be downloaded)
- The Node backend waits up to 5 minutes for Flask to become ready; if Flask crashes it retries with exponential back-off (up to 10 retries, capped at 30 s delay)
- The frontend polls `/api/health` every 2.5 s (90-second deadline) and shows "Connecting to AI…" while waiting

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, NextAuth.js |
| Backend | Node.js, Express 5, Multer, node-postgres (pg) |
| ML server | Python, Flask, YOLOv8 (Ultralytics), PyTorch, CLIP, Pillow |
| AI — garment classification | OpenAI CLIP `ViT-B/32` (zero-shot, CPU) |
| AI — recommendations | Google Gemini 2.5 Flash (`gemini-2.5-flash`) |
| AI — image generation | Gemini 2.0 Flash Exp (primary), Imagen 3 (fallback), OpenAI gpt-image-1 (final fallback) |
| AI — vision analysis | Google Gemini 2.5 Flash (primary), OpenAI GPT-4o (fallback) |
| Database | PostgreSQL (optional) |
| GNN model | Custom PyTorch GNN trained on Polyvore dataset (`ml/item_compatibility_gnn.pth`) |
| Deployment | Render (Docker + Node runtimes) |
| Weather | OpenWeatherMap forecast API |
| Geocoding | Nominatim (OpenStreetMap), ipapi.co |
