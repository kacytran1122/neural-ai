# Fitza AI — Real-Time Outfit Scorer & Stylist

Fitza is a full-stack AI fashion assistant. Point your camera at your outfit and Fitza scores it live — breaking down color harmony and item compatibility in real time. Describe an outfit in plain text and Fitza generates a photo-realistic image. Upload photos of your clothes and Fitza plans three complete outfit combinations with AI-illustrated renders. A companion Chrome extension overlays personalized outfit suggestions while you shop on Amazon, SHEIN, Temu, and Walmart.

**Live app:** https://neural-ai-web.onrender.com  
**API:** https://neural-ai-api.onrender.com

---

## Table of Contents

1. [Access & Login](#access--login)
2. [Features](#features)
   - [Live Outfit Scanner](#live-outfit-scanner)
   - [Outfit Generator](#outfit-generator)
   - [Wardrobe Visualizer](#wardrobe-visualizer)
   - [Chrome Extension](#chrome-extension-v123)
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
| Chrome extension | ✓ | ✓ |
| Outfit Generator | — | ✓ |
| Wardrobe Visualizer | — | ✓ |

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

The main feature. Your webcam feed is analyzed every 750 ms. Fitza detects your clothing, scores it, and gives you an AI-generated styling tip — all in the browser.

#### How to use it

1. Open the app and click **Try Fitza Free**
2. Step through the quick walkthrough (or click Skip)
3. Allow camera access when prompted — the consent modal explains exactly how frames are handled
4. Stand 4–6 feet back so your full outfit — **top and bottom** — is visible
5. A silhouette guide appears when you step into frame; it turns **green** when your pose is ready
6. Fitza runs a **20-second scoring window** and locks in your final score
7. Tap the glowing **?** button to read or hear your personalized AI styling tip

#### Score breakdown

| Metric | What it measures |
|---|---|
| **Overall** (0–100) | Weighted combination of the two sub-scores |
| **Color harmony** | How well your colors work together — complementary, analogous, or tonal relationships |
| **Item compatibility** | How well your pieces go together stylistically — scored by a GNN trained on the Polyvore outfit dataset |

#### Scoring window mechanics

- Scoring begins the moment both a top and a bottom are detected in the same frame
- Scores accumulate across all frames within the 20-second window
- Final score = average of all samples; final verdict = most frequent verdict across frames
- Two independent resilience counters run during an active window:
  - **Zero-score grace (10 frames)** — if the ML returns a score of 0 (e.g., you briefly step out of frame), the window stays alive for up to 10 consecutive zero-score frames before resetting
  - **HTTP failure counter (8 requests)** — network or server errors only kill the window after 8 consecutive failures (~6 s); a single slow request does not end your scan

#### Pose guide

A semi-transparent body silhouette overlays the camera when a person is detected but scoring hasn't started. The silhouette changes color:
- **Red** — pose quality below 50, adjust your position
- **Yellow** — pose quality 50–74, almost there
- **Green** — ready to scan; hold still

#### Camera controls (in-app)

| Control | Options |
|---|---|
| Camera | Selfie (front) · Back — phone auto-selects back, desktop auto-selects front |
| Crop zone | 9:16 · 3:4 · Full — trims the analysis frame to reduce background noise |
| Debug colours | Toggles raw label colors on detection boxes for debugging |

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

After every scoring window, Fitza requests a personalized recommendation from **Gemini 2.5 Flash** via `/api/recommend`. The prompt includes:
- The exact score breakdown (overall, harmony, compatibility, verdict)
- Every detected clothing item and its extracted color
- Current local weather (temperature, description, rain probability)
- Your city and country

If Gemini is unavailable (no key, rate limited), Fitza falls back to a curated static bank of 20 tips organized by context: `harmony_low`, `compat_low`, `both_low`, `good`, `strong`. Tips never repeat within a session.

After scoring, the recommendation is also read aloud via the **Web Speech API** (`window.speechSynthesis`).

#### Guest scan limit

After 3 scans a modal appears prompting you to log in for unlimited access. Guest scan count is persisted in `localStorage` key `fitza-guest-scans`.

#### Privacy

Camera frames are sent to the backend as JPEG images (compressed to 720 px max dimension at 72% quality), analyzed immediately, and deleted from disk. No images are stored or logged.

---

### Outfit Generator

> **Login required**

A chat-style interface. Describe any clothing item or full outfit in plain text — Fitza sends it to **OpenAI DALL-E 3** (primary) or **Gemini 2.5 Flash image generation** (fallback) and returns a 1024×1024 photo-realistic image. The image is saved to the database and associated with your user ID.

#### How to use it

1. Go to `/generate` or click **Generate an Outfit** on the landing page
2. Type a description or click one of the example prompts:
   - *A navy blue blazer with gold buttons*
   - *Floral summer dress with strappy sandals*
   - *Oversized beige hoodie with wide-leg grey joggers*
   - *Black leather jacket with white sneakers*
3. Press Enter or the send button
4. Fitza generates and displays the image; it's automatically saved to your wardrobe history

#### Under the hood

The frontend sends `POST /api/generate-outfit` with `{ description, userId }`. The backend:
1. Tries `callOpenAIGenerateOutfit` (DALL-E 3, `response_format: b64_json`)
2. Falls back to `callGeminiGenerateOutfit` (Gemini image generation model)
3. Returns `{ imageData: base64, mimeType, id }` — the frontend renders `data:{mimeType};base64,{imageData}` directly

If neither API key is configured the endpoint returns HTTP 503.

---

### Wardrobe Visualizer

> **Login required**

Upload photos of up to 15 clothing items. Fitza analyzes each garment using multimodal Gemini, plans three complete outfit combinations, and generates a full-body AI fashion illustration for each look.

#### How to use it

1. Go to `/wardrobe` or click **Visualize My Wardrobe** on the landing page
2. Drag-and-drop or click to upload clothing photos (JPEG/PNG, up to 15 images)
3. Choose a **style**: Casual · Formal · Smart Casual · Streetwear · Bohemian · Athleisure
4. Choose an **occasion**: Any · Everyday · Work · Date Night · Party · Outdoor · Travel
5. Optionally type a **weather hint** (e.g., "cold and rainy")
6. Click **Generate Outfits**
7. Watch the three-step progress indicator: Analyzing items → Planning combinations → Generating illustrations
8. View, download, or share your three outfit renders

#### Three-step AI pipeline

**Step 1 — Garment analysis** (`gemini-2.5-flash`, multimodal)  
All uploaded images are sent together. Gemini returns a JSON array describing each item: type, color, pattern, style, and a short description.

**Step 2 — Outfit planning** (`gemini-2.5-flash`, text only)  
The garment list plus your style/occasion/weather constraints are sent to Gemini. It returns exactly 3 outfit plans: name, which item numbers to combine, a 2–3 sentence description, and a detailed image generation prompt.

**Step 3 — Illustration generation** (`gemini-2.5-flash-preview-image-generation`)  
Each plan's image prompt is sent individually. Gemini returns an inline base64 image. Images are generated sequentially to stay within rate limits.

---

### Chrome Extension (v1.2.3)

A Chrome Manifest V3 extension that overlays an outfit suggestion panel on supported shopping sites. When you open a clothing product page, Fitza appears near the Add to Cart button and guides you through building a complete formal outfit.

**Supported sites:** Amazon · SHEIN · Temu · Walmart

#### Installation

**Option A — Chrome Web Store:**  
Search "Fitza Outfit Match" or find it at the Chrome Web Store listing.

**Option B — Load unpacked (developer):**
1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode** (toggle, top-right)
3. Click **Load unpacked** and select the `chrome-extension/` folder
4. Visit any supported clothing product page — the Fitza panel appears automatically

**Option C — Install the zip:**  
Download `fitza-extension.zip` from the repo root and drag it onto `chrome://extensions`.

#### Using the panel

1. Visit a clothing product page on Amazon, SHEIN, Temu, or Walmart
2. Click the **Fitza: Build Your Formal Look** button that appears near the Add to Cart area
3. On your first visit a quick setup modal asks:
   - **Who are you shopping for?** Men / Women
   - **Skin tone** (optional) — used to suggest color-matched pieces
   - **Budget per piece** — Under $50 / $50–$100 / $100–$200 / $200+ / No limit
4. Fitza shows one suggested complementary item at a time
5. Click **Add to Cart** to open that suggested item's search results in a new tab so you can add it to your cart there
6. Click **Skip** to move to the next suggestion
7. Once all suggestions for the detected clothing category are reviewed, the panel shows a completion summary with any remaining outfit pieces still needed

#### How suggestions work

Fitza detects the product's category (top, bottom, shoes, dress, outerwear) and color from the page title and breadcrumbs. It then selects complementary formal pieces from a curated catalog:

- **Men** — tuxedo jackets, dress shirts, trousers, oxfords, bow ties, cufflinks, pocket squares
- **Women** — evening gowns, pencil skirts, blouses, court heels, clutches, jewelry

If a skin tone was selected, color suggestions are drawn from per-tone palettes (e.g., fair skin → ivory, navy, lavender, sage). Otherwise color pairings are based on the product's detected color (e.g., black item → white, ivory, grey, navy, burgundy).

The extension tracks your outfit progress across product pages within a browser session using `sessionStorage`, showing a progress bar and a missing-items list.

#### Multi-site adapter system

The extension uses a site adapter pattern. Each adapter defines:
- `match` — detects the hostname
- `isProductPage` — detects whether the current URL is a product detail page
- `getTitle` / `getColor` / `getBreadcrumb` — reads product info from the DOM
- `getButtonAnchor` — locates the Add to Cart button to position the Fitza button
- `watchColorNode` — observes color/variant selector changes to re-run suggestions
- `searchUrl` — builds a search URL with optional price filters

---

## Architecture

```
fitza-ui/          Next.js frontend    — camera UI, auth, live scoring overlay, generate & wardrobe pages
backend/           Node.js / Express   — API gateway, rate limiting, Gemini/OpenAI calls, Flask process manager
ml/                Python / Flask      — YOLOv8 detection, pose estimation, GNN compatibility scoring
chrome-extension/  Chrome MV3          — shopping-site outfit suggestion panel (no backend dependency)
```

### Request flows

**Live outfit scoring:**
```
Browser camera → JPEG frame (720px) → POST /api/analyze
  → Node backend → callFlaskAnalyzer() → POST Flask /analyze
    → YOLOv8 detection + pose estimation + color extraction + GNN scoring
  → score JSON → browser renders overlay
  → POST /api/recommend → Gemini 2.5 Flash → styling tip text
```

**Outfit generation:**
```
POST /api/generate-outfit { description, userId }
  → callOpenAIGenerateOutfit() → DALL-E 3 → base64 image
  (fallback) → callGeminiGenerateOutfit() → Gemini image generation → base64 image
  → save to PostgreSQL generated_outfits table
  → { imageData, mimeType, id } → browser renders <img>
```

**Wardrobe visualization:**
```
POST /api/wardrobe-visualize { images[], style, occasion, weather }
  → Step 1: multimodal Gemini → garment JSON array
  → Step 2: Gemini text → 3 outfit plans + image prompts
  → Step 3: Gemini image generation × 3 → base64 images
  → { outfits[] } → browser renders gallery
```

**Weather & location:**
```
Browser geolocation API → GET /api/weather?lat=&lon= → OpenWeatherMap API
                        → GET /api/location?lat=&lon= → Nominatim (OpenStreetMap)
Fallback: GET /api/geoip → ipapi.co (server-side, cached 1 hour)
```

### Database schema (PostgreSQL)

```sql
outfit_sessions  — one row per analyze request: user_id, city, country, weather (JSONB)
outfit_scores    — one row per session: overall, harmony, compatibility, verdict
detections       — one row per detected item: label, confidence, clothingColor, bbox (JSONB)
generated_outfits — one row per generation: user_id, description, image_data (base64), mime_type
```

Database writes are fire-and-forget (non-blocking) on every `/api/analyze` call. If `DATABASE_URL` is not set, all DB operations are silently skipped.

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

### 4. Color extraction

Each clothing region is cropped from the original image. Three layers of filtering are applied before color sampling:
1. **Skin-tone exclusion** — pixels matching common skin-tone hue/saturation ranges are removed
2. **Background exclusion** — the background color is estimated from the top 8% of the frame; any pixel within color distance 40 of that background color is removed
3. **Hair-region skip** — the top 20% of the torso region is excluded to prevent hair from influencing the torso color

The dominant clothing color is sampled as a HEX value using k-means clustering on the remaining pixels.

### 5. Color harmony (0–100)

The extracted colors across all visible regions are analyzed for:
- **Complementary** relationships (opposite hue wheel positions) — high score
- **Analogous** relationships (adjacent hue wheel positions) — high score
- **Tonal** (same hue, varying lightness) — high score
- **Clashing** (random, unrelated hues with high saturation) — low score

The final harmony score is a weighted average of all pairwise relationships.

### 6. Item compatibility (0–100)

A graph neural network (GNN) trained on the [Polyvore outfit dataset](https://github.com/xthan/polyvore-dataset) predicts how well the detected clothing categories go together. The trained weights are stored in `ml/item_compatibility_gnn.pth`. Each detected item is embedded into a graph node; edges represent outfit pairings; the GNN outputs a compatibility probability.

### 7. Final score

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

### 8. Grace period and window reset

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

Analyzes a camera frame. Also accessible as `POST /api/score`.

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

Calls Gemini 2.5 Flash for a personalized styling recommendation.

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

Generates a photo-realistic outfit image from a text description using DALL-E 3 (primary) or Gemini (fallback). Saves the result to the database.

**Request body:**
```json
{ "description": "A navy blazer with grey trousers and white shirt", "userId": "optional-user-id" }
```

**Response:**
```json
{ "imageData": "base64string...", "mimeType": "image/png", "id": 42 }
```

Returns HTTP 503 if neither `OPENAI_API_KEY` nor `GEMINI_API_KEY` is configured.

---

### `GET /api/generated-outfits?userId=`

Returns the user's outfit generation history (last 20 entries).

**Response:** Array of `{ id, description, image_data, mime_type, created_at }`.

---

### `POST /api/wardrobe-visualize`

Three-step Gemini pipeline: analyze garments → plan outfits → generate illustrations.

**Request:** `multipart/form-data`
- `images[]` — up to 15 clothing photos
- `style` — style preference string
- `occasion` — occasion string
- `weather` — optional weather hint string

**Response:**
```json
{
  "outfits": [
    {
      "name": "Smart Casual Monday",
      "items": [1, 3],
      "description": "A relaxed but polished combination...",
      "imageData": "base64...",
      "mimeType": "image/png"
    }
  ]
}
```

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
| `OPENAI_API_KEY` | — | For generator | DALL-E 3 image generation (primary) |
| `GEMINI_API_KEY` | — | For recommendations | Gemini 2.5 Flash styling tips + image generation fallback |
| `OPENWEATHER_API_KEY` | — | For weather widget | OpenWeatherMap free key |
| `DATABASE_URL` | — | No | PostgreSQL connection string — DB features disabled if absent |

> A new OpenWeatherMap key can take up to 2 hours to activate. While it is activating the weather endpoint returns `{ configured: true, available: false }` and the weather widget shows "Weather unavailable — key may still be activating" instead of staying stuck on "Locating…".

### `fitza-ui/.env.local`

| Variable | Required | Description |
|---|---|---|
| `NEXTAUTH_SECRET` | Yes | Random secret for NextAuth JWT signing (any long random string) |
| `NEXTAUTH_URL` | Yes | Full URL of the frontend (e.g. `http://localhost:3000`) |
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
- `OPENAI_API_KEY` — your OpenAI key for DALL-E 3 outfit generation
- `GEMINI_API_KEY` — your Google AI key for recommendations and wardrobe visualizer
- `OPENWEATHER_API_KEY` — optional, for the weather widget
- `DATABASE_URL` — PostgreSQL connection string (use a Render Postgres add-on or Supabase)

On the **`neural-ai-web`** service:
- `NEXTAUTH_SECRET` — a random 32+ character string
- `NEXTAUTH_URL` — `https://neural-ai-web.onrender.com` (or your custom domain)
- `NEXT_PUBLIC_API_URL` — `https://neural-ai-api.onrender.com`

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
| AI — recommendations | Google Gemini 2.5 Flash (`gemini-2.5-flash`) |
| AI — image generation | OpenAI DALL-E 3 (primary), Gemini image generation (fallback) |
| AI — wardrobe | Google Gemini 2.5 Flash (multimodal + text + image generation) |
| Database | PostgreSQL (optional) |
| GNN model | Custom PyTorch GNN trained on Polyvore dataset (`ml/item_compatibility_gnn.pth`) |
| Deployment | Render (Docker + Node runtimes) |
| Chrome extension | Manifest V3, vanilla JS, no dependencies |
| Weather | OpenWeatherMap forecast API |
| Geocoding | Nominatim (OpenStreetMap), ipapi.co |
