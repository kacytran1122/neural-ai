# Fitza AI: Real-Time Outfit Scorer and AI Stylist

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black) ![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white) ![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white) ![React](https://img.shields.io/badge/React-61DAFB?logo=react&logoColor=black) ![Node.js](https://img.shields.io/badge/Node.js-5FA04E?logo=nodedotjs&logoColor=white) ![Flask](https://img.shields.io/badge/Flask-000000?logo=flask&logoColor=white) ![PyTorch](https://img.shields.io/badge/PyTorch-EE4C2C?logo=pytorch&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

Fitza is a full-stack AI fashion assistant. Point your camera at your outfit and Fitza scores it live. It names each piece of clothing, rates how well your colours and items go together, and gives you a personal styling tip in real time. You can also open the Matching page to describe an item and get a matching look, or upload photos of clothes to have an outfit rated.

[Try Fitza AI](https://fitzaai.azurewebsites.net/) · [Start live scoring](https://fitzaai.azurewebsites.net/live-scoring)

## What Fitza Does

- **Live outfit scanner.** Your webcam is checked about once a second. Fitza finds the person in frame, lines up boxes with your body, and follows each arm and leg as you move.
- **Smart scoring.** Fitza uses CLIP to name each garment, checks how well your colours work together, and uses a graph neural network (trained on the Polyvore dataset) to judge how well the items match. It also compares how formal each piece is.
- **Matching Outfit.** Describe an item to get a matching look, or upload photos to have an outfit rated. Several image models are tried in order, so if one fails the next takes over.
- **Built for production.** Per-user rate limiting, safe fallbacks when a model is missing, cold-start handling, and optional PostgreSQL storage.

---

## Table of Contents

1. [Access and Login](#access-and-login)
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

## Access and Login

Fitza works for both guests and logged-in users.

| Feature | Guest | Logged in |
|---|---|---|
| Live outfit scanner | 3 free scans | Unlimited |
| Matching Outfit | No | Yes |

### Logging in

Visit `/login` or click **Log in** in the top-right corner.

| Field | Value |
|---|---|
| Username | `fitzaai` |
| Password | `fitzaai` |

Before you can submit, you solve a short math question (for example, `7 x 8 =`). This keeps bots out. Click **refresh** for a new question.

Prefer to stay a guest? Click **Continue as Guest**. Guest scans are saved in your browser's `localStorage` and reset when you clear site data.

---

## Features

### Live Outfit Scanner

This is the main feature. Your webcam feed is checked every 750 ms. Fitza detects your clothing, scores it, and gives you an AI styling tip, all in the browser.

#### How to use it

1. Open the app and click **Try Fitza Free**.
2. Step through the quick walkthrough, or click Skip.
3. Allow camera access when asked. The consent pop-up explains how your frames are handled.
4. Stand 4 to 6 feet back so your full outfit (top and bottom) is visible.
5. A body outline appears when you step into frame. It turns green when your pose is ready.
6. Fitza runs a 20-second scoring window and locks in your final score.
7. Tap the glowing **?** button to read or hear your styling tip.

#### Score breakdown

| Metric | What it measures |
|---|---|
| **Overall** (0 to 100) | A weighted mix of the two scores below |
| **Colour harmony** | How well your colours work together, such as complementary, analogous, or tonal combinations |
| **Item compatibility** | How well your pieces go together in style, scored by a GNN trained on the Polyvore outfit dataset |

#### Scoring window mechanics

- Scoring starts the moment both a top and a bottom are seen in the same frame.
- Scores add up across all frames in the 20-second window.
- The final score is the average of all samples. The final verdict is the most common verdict across frames.
- Two separate safety counters run during a window:
  - **Zero-score grace (10 frames).** If the model returns a score of 0 (for example, you briefly step out of frame), the window stays alive for up to 10 zero-score frames in a row before resetting.
  - **HTTP failure counter (8 requests).** Network or server errors only end the window after 8 failures in a row (about 6 seconds). One slow request does not end your scan.

#### Pose guide

When a person is detected but scoring has not started, a see-through body outline appears over the camera. Its colour changes:
- **Red:** pose quality below 50. Adjust your position.
- **Yellow:** pose quality 50 to 74. Almost there.
- **Green:** ready to scan. Hold still.

#### Camera controls (in the app)

| Control | Options |
|---|---|
| Camera | Selfie (front) or Back. Phones default to the back camera, desktops to the front. |
| Crop zone | 9:16, 3:4, or Full. Trims the analysis frame to cut background noise. |
| Debug colours | Shows the raw label colours on the boxes, for debugging. |

#### Status messages

| Message | Meaning |
|---|---|
| Connecting to AI… | The backend or ML server is starting up |
| Show top and bottom | Step back until both your top and bottom are visible |
| Reading your outfit… | The 20-second scoring window is running |
| Connection slow, retrying… | The analyzer is busy for a moment and will recover on its own |
| Analyzer is warming up | Cold start on Render. Wait about 30 seconds and try again. |
| Weather unavailable, key may still be activating | `OPENWEATHER_API_KEY` is set but the call failed (new keys can take up to 2 hours to activate) |
| ultralytics not installed, running in fallback mode | `ultralytics` is missing from the Python environment, so detection quality is reduced |

#### AI styling recommendations

After each scoring window, Fitza asks **Gemini 2.5 Flash** for a personal tip through `/api/recommend`. The prompt includes:
- The score breakdown (overall, harmony, compatibility, verdict)
- Every detected garment, with its CLIP garment type (such as "polo shirt" or "jeans") when available, plus its colour
- Local weather (temperature, description, chance of rain)
- Your city and country

If Gemini is not available (no key, or rate limited), Fitza uses a built-in set of 20 tips grouped by situation: `harmony_low`, `compat_low`, `both_low`, `good`, `strong`. Tips do not repeat within a session.

After scoring, the tip is also read aloud with the **Web Speech API** (`window.speechSynthesis`).

#### Guest scan limit

After 3 scans, a pop-up asks you to log in for unlimited access. The guest scan count is saved in the `localStorage` key `fitza-guest-scans`.

#### Privacy

Camera frames are sent to the backend as JPEG images (shrunk to 720 px on the longest side at 72% quality), analysed right away, and deleted from disk. No images are stored or logged.

---

### Matching Outfit

> Login required

A chat-style page at `/generate` with two modes, depending on whether you type or upload.

#### Generate mode (typing)

Describe any clothing item in plain words. Fitza then:
1. Uses **Gemini 2.5 Flash** (text) to pick one matching piece and write an image prompt for the combined look.
2. Creates three images at once: your described item, the suggested match, and a full-body combined look.
3. Returns a short paragraph (2 to 3 sentences) explaining why the two pieces work together.

Example prompts:
- *A navy blue blazer with gold buttons*
- *Floral summer dress with strappy sandals*
- *Oversized beige hoodie with wide-leg grey joggers*
- *Black leather jacket with white sneakers*

The reply shows **Your item** and **Pairs with** side by side, then **The look together** as a full combined outfit, followed by the explanation.

#### Rate mode (uploading photos)

Attach up to 5 photos of clothing items. Fitza then:
1. Uses **Gemini 2.5 Flash** (vision) or **GPT-4o** to check whether the items are clothing and how well they match.
2. Returns a rating out of 10, a verdict, and 2 to 3 sentences of feedback on colour harmony, style match, and occasion fit.
3. Creates images of 2 suggested additions that would complete or improve the look.

If an uploaded image is not a clothing item, Fitza asks you to upload again instead of giving a score.

#### Image generation pipeline

Both modes use the same chain, with automatic fallback:

1. **Gemini 2.0 Flash Exp** (`gemini-2.0-flash-exp`), used first
2. **Imagen 3** (`imagen-3.0-generate-002`), used if Gemini Flash fails
3. **OpenAI gpt-image-1**, used if both Gemini models fail

Returns HTTP 503 if neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is set.

---

## Architecture

```
fitza-ui/   Next.js frontend    camera UI, login, live scoring overlay, matching page
backend/    Node.js / Express    API gateway, rate limiting, Gemini calls, Flask process manager
ml/         Python / Flask       YOLOv8 detection, pose estimation, GNN compatibility scoring
```

### Request flows

**Live outfit scoring:**
```
Browser camera -> JPEG frame (720px) -> POST /api/analyze
  -> Node backend -> callFlaskAnalyzer() -> POST Flask /analyze
    -> YOLOv8 detection + pose estimation + colour extraction
    -> CLIP garment-type classification + GNN scoring
  -> score JSON -> browser renders overlay (boxes labelled with garment type)
  -> POST /api/recommend -> Gemini 2.5 Flash -> styling tip text
```

**Outfit generation (text to images):**
```
POST /api/generate-outfit { description, userId }
  -> Gemini 2.5 Flash (text) -> plan: matchName, matchPrompt, combinedPrompt, matchParagraph
  -> generate 3 images in parallel (main item + match item + combined look)
     using Gemini 2.0 Flash Exp -> Imagen 3 -> OpenAI gpt-image-1 (fallback chain)
  -> { mainItem, matchItem, combinedItem, matchParagraph, id } -> browser renders chat card
```

**Outfit rating (images to score and suggestions):**
```
POST /api/rate-outfit { images[], question }
  -> Gemini 2.5 Flash (vision) or GPT-4o -> JSON: rating, verdict, feedback, suggestions[]
  -> generate suggestion images in parallel (same fallback chain)
  -> { rating, verdict, feedback, suggestions[] } -> browser renders rating card
```

**Weather and location:**
```
Browser geolocation API -> GET /api/weather?lat=&lon= -> OpenWeatherMap API
                        -> GET /api/location?lat=&lon= -> Nominatim (OpenStreetMap)
Fallback: GET /api/geoip -> ipapi.co (server-side, cached 1 hour)
```

### Matching Outfit architecture

```mermaid
flowchart TD
    Browser["Browser\n(/generate page)"]

    Browser -->|"text description"| GenRoute
    Browser -->|"up to 5 clothing photos"| RateRoute

    subgraph NextAPI["Next.js API routes (fitza-ui/app/api/)"]
        GenRoute["POST /api/generate-outfit"]
        RateRoute["POST /api/rate-outfit"]
    end

    subgraph GenFlow["Generate mode"]
        direction TB
        Plan["1. Plan: Gemini 2.5 Flash (text)\npick one matching item\nmatchName, matchPrompt,\ncombinedPrompt, matchParagraph"]
        GenImg["2. Generate 3 images in parallel\nmain item, match item, combined look"]
        Plan --> GenImg
    end

    subgraph RateFlow["Rate mode"]
        direction TB
        Analyse["1. Analyse: Gemini 2.5 Flash (vision)\nor GPT-4o (fallback)\nrating out of 10, verdict,\nfeedback, suggestions[]"]
        SugImg["2. Generate 2 suggestion images in parallel"]
        Analyse --> SugImg
    end

    subgraph ImgChain["Image generation (each image, in order)"]
        direction LR
        C1["Gemini 2.0\nFlash Exp"] -->|"fails"| C2["Imagen 3"] -->|"fails"| C3["OpenAI\ngpt-image-1"]
    end

    DB[("PostgreSQL\n(optional)")]

    GenRoute --> Plan
    GenImg --> ImgChain
    GenRoute -.->|"save main item"| DB

    RateRoute --> Analyse
    SugImg --> ImgChain
```

### Database schema (PostgreSQL)

```
outfit_sessions     one row per analyze request: user_id, city, country, weather (JSONB)
outfit_scores       one row per session: overall, harmony, compatibility, verdict
detections          one row per detected item: label, confidence, clothingColor, bbox (JSONB)
generated_outfits   one row per generation: user_id, description, image_data (base64), mime_type
```

Database writes are non-blocking (fire and forget) on every `/api/analyze` and `/api/generate-outfit` call. If `DATABASE_URL` is not set, all database work is skipped.

---

## How Scoring Works

### 1. Person detection

YOLOv8 runs on the incoming JPEG frame and finds all `person` boxes. If more than one person is found, scoring pauses with the verdict "One person at a time".

### 2. Pose estimation

Body points (shoulders, hips, knees, ankles, wrists) define five crop regions:

| Region | Anchor | Far end |
|---|---|---|
| **Torso** | Shoulder points | Hip points (estimated if not clear) |
| **Left arm** | Left shoulder | Left wrist, or left elbow |
| **Right arm** | Right shoulder | Right wrist, or right elbow |
| **Left leg** | Left hip | Left ankle, or left knee |
| **Right leg** | Right hip | Right ankle, or right knee |

Arm and leg regions use **oriented bounding boxes (OBB)** that turn with the limb, instead of upright rectangles. The torso box uses uneven padding (tight at the top to avoid the face, a small pad at the bottom) and is never wider than the shoulders.

When hip points are unclear (common when only the waistband is in frame), the hip height is estimated as `shoulder_y + 40% of the person box height`. This lets Fitza keep using body-point boxes instead of the less accurate fixed fallback.

### 3. Coverage check

Both a torso/top region and a leg/bottom region must be visible before the scoring window opens. That is why the app says "Show top and bottom" until you step back far enough.

### 4. Colour extraction

Each clothing region is cropped from the original image. Three filters run before the colour is sampled:
1. **Skin removal.** Pixels that match common skin tones are removed.
2. **Background removal.** The background colour is estimated from the top 8% of the frame. Any pixel within colour distance 40 of that background colour is removed.
3. **Hair skip.** The top 20% of the torso region is skipped so hair does not affect the torso colour.

The main clothing colour is then found as a HEX value using k-means clustering on the pixels that remain.

### 5. Garment-type classification (CLIP)

Each clothing crop (top, bottom, torso, and legs) goes through a zero-shot **OpenAI CLIP** classifier. It matches the image against a set of garment labels (for example, `polo shirt`, `dress shirt`, `hoodie`, `jeans`, `chinos`, `joggers`, `shorts`, `skirt`). The best match is saved on the detection as `clothingType` when its confidence is 0.3 or higher. Fitza uses it to:

- Label the on-screen box with a real garment name instead of a generic `top` or `bottom`.
- Improve the Gemini styling prompt (for example, *"polo shirt (navy)"* instead of *"top"*).
- Feed a garment-formality signal into item compatibility (see below).

CLIP is loaded once when Flask starts, and its text-label results are cached, so classifying each frame is cheap. If CLIP is not installed, this step is skipped safely. Detections simply have no `clothingType`, and everything else keeps working.

### 6. Colour harmony (0 to 100)

The colours across all visible regions are checked for:
- **Complementary** colours (opposite sides of the colour wheel): high score
- **Analogous** colours (next to each other on the wheel): high score
- **Tonal** colours (same hue, different lightness): high score
- **Clashing** colours (random, unrelated, and highly saturated): low score

The final harmony score is a weighted average of all the pairwise relationships.

### 7. Item compatibility (0 to 100)

A graph neural network (GNN) trained on the [Polyvore outfit dataset](https://github.com/xthan/polyvore-dataset) predicts how well the detected clothing types go together. The trained weights live in `ml/item_compatibility_gnn.pth`. Each item becomes a node in a graph, edges stand for outfit pairings, and the GNN returns a compatibility score.

When CLIP has named at least two pieces, a **garment-formality** signal is mixed into the compatibility score (60% from colour and the GNN, 40% from formality). Each garment type has a formality weight from `0.0` (for example, joggers or a tank top) to `1.0` (for example, a blazer or dress trousers). Big formality gaps lower the score, so a blazer with joggers scores low, while a blazer with chinos scores high.

### 8. Final score

```
overall = round(0.5 * colorHarmony + 0.5 * compatibility)
```

Verdicts:
| Range | Verdict |
|---|---|
| 80 to 100 | Strong match |
| 65 to 79 | Good coordination |
| 50 to 64 | Decent pairing |
| 35 to 49 | Needs work |
| 0 to 34 | Clashing |

### 9. Grace period and window reset

Two separate counters protect an active scoring window:

- **Zero-score grace counter.** Goes up only when the model returns `overall = 0` during an active window (for example, something blocks the view or you move). After 10 zero-score frames in a row, the window resets.
- **HTTP failure counter.** Goes up on network or server errors. It does not reset the window until 8 failures in a row (about 6 seconds). It shows "Connection slow, retrying…" for the first 7 failures. From the 8th failure on, it shows "Analyzer is warming up" until a request succeeds.

Outside an active window, 4 HTTP failures in a row reset the UI (clearing the score, detections, and progress bar) and show the warm-up message.

---

## API Reference

The backend uses the `/api` prefix. The Azure demo exposes selected scoring routes under `/scoring/api`, including the [health check](https://fitzaai.azurewebsites.net/scoring/api/health).

### `GET /api/health`

Returns the status of the backend and ML server.

**Response:**
```json
{ "status": "ok", "authRequired": false, "message": "Fitza AI backend is running", "ultralytics": true }
```
- `ultralytics: false` means `ultralytics` is not installed in the Python environment. The ML server then runs in fallback mode with lower detection quality, and the frontend shows a warning banner.
- Returns HTTP 503 with `status: "warming_up"` while Flask is still loading.

---

### `POST /api/analyze`

Analyses a camera frame. Also available as `POST /api/score`.

**Request:** `multipart/form-data`
- `image` (file): JPEG frame
- `weather` (string, optional): weather object as JSON
- `location` (string, optional): location object as JSON
- Header `x-user-id` (optional): links the database record to a user

**Rate limit:** 120 requests per minute per IP (set with `RATE_LIMIT_MAX`).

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

Asks Gemini 2.5 Flash for a personal styling tip.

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

Plans and creates a main clothing item, a matching item, and a combined full-body look from a text description.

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

`matchItem` and `combinedItem` are `null` if the planning step fails. Returns HTTP 503 if neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is set.

---

### `POST /api/rate-outfit`

Rates uploaded clothing photos and creates suggested additions.

**Request:** `multipart/form-data`
- `image` (file, up to 5): clothing photos (JPEG or PNG)
- `question` (string, optional): a custom question. Defaults to "Rate this outfit" or "Do these items match?".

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

Returns HTTP 503 if neither API key is set.

---

### `GET /api/weather?lat=&lon=`

Proxies OpenWeatherMap (3-hour forecast). Needs `OPENWEATHER_API_KEY`.

**Response:** `{ temp, description, rainPercent, icon, city, configured, available }`

---

### `GET /api/location?lat=&lon=`

Turns coordinates into a place name using Nominatim (OpenStreetMap). No API key needed.

**Response:** `{ city, country }`

---

### `GET /api/geoip`

Server-side IP location fallback using ipapi.co. Cached for 1 hour.

**Response:** `{ lat, lon, city, country }`

---

## Running Locally

### Requirements

- **Node.js 18+**
- **Python 3.10+**
- **pip** packages (listed below)
- A PostgreSQL database (optional. All database writes are skipped if `DATABASE_URL` is not set.)

### 1. Install Python dependencies

```bash
pip install flask pillow torch torchvision ultralytics openai-clip
```

If `ultralytics` is missing, the Flask server starts in fallback mode (no YOLOv8, so scoring is limited).

### 2. Start the backend

```bash
cd backend
npm install
npm start
```

Node starts on **http://localhost:3001** and starts the Flask ML server on **http://localhost:5001** for you. Wait for `Flask ML server ready` in the console before using the scanner.

Flask loads both the YOLOv8 detection model and the pose model (`yolov8n-pose.pt`) before it accepts connections. The first run usually takes 30 to 90 seconds, since model weights are downloaded during this time. The backend waits up to 5 minutes for Flask to be ready.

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
| `GEMINI_API_KEY` | (none) | For recommendations | Gemini 2.5 Flash styling tips |
| `OPENWEATHER_API_KEY` | (none) | For the weather widget | OpenWeatherMap free key |
| `DATABASE_URL` | (none) | No | PostgreSQL connection string. Database features are off if not set. |

> A new OpenWeatherMap key can take up to 2 hours to activate. While it activates, the weather endpoint returns `{ configured: true, available: false }` and the weather widget shows "Weather unavailable, key may still be activating" instead of staying stuck on "Locating…".

### `fitza-ui/.env.local`

| Variable | Required | Description |
|---|---|---|
| `NEXTAUTH_SECRET` | Yes | Random secret for NextAuth JWT signing (any long random string) |
| `NEXTAUTH_URL` | Yes | Full URL of the frontend (for example, `http://localhost:3000`) |
| `GEMINI_API_KEY` | For generate/rate | Gemini image generation (first) and vision analysis |
| `OPENAI_API_KEY` | For generate/rate | OpenAI gpt-image-1 (fallback image generation) and GPT-4o (fallback vision) |
| `AUTH_USERNAME` | No | Override login username (default: `fitzaai`) |
| `AUTH_PASSWORD` | No | Override login password (default: `fitzaai`) |
| `NEXT_PUBLIC_API_URL` | No | Backend URL (defaults to `http://localhost:3001` locally, `https://neural-ai-api.onrender.com` in production) |

---

## Deployment

Set up for **Render** through `render.yaml`. Two services are defined:

| Service | Type | Plan | Description |
|---|---|---|---|
| `neural-ai-api` | Docker (Web) | Starter | Node.js + Python ML server, built from `backend/Dockerfile` |
| `neural-ai-web` | Node (Web) | Free | Next.js frontend, root directory `fitza-ui/` |

### Render environment variables to set by hand

On the **`neural-ai-api`** service:
- `GEMINI_API_KEY`: your Google AI key for recommendations
- `OPENWEATHER_API_KEY`: optional, for the weather widget
- `DATABASE_URL`: PostgreSQL connection string (use a Render Postgres add-on or Supabase)

On the **`neural-ai-web`** service:
- `NEXTAUTH_SECRET`: a random string of 32 or more characters
- `NEXTAUTH_URL`: `https://your-app.example.com` (or your custom domain)
- `NEXT_PUBLIC_API_URL`: `https://your-api.example.com`
- `GEMINI_API_KEY`: for the generate-outfit and rate-outfit routes
- `OPENAI_API_KEY`: fallback for image generation and vision analysis

### Cold-start behaviour

Render's free and starter plans spin down idle services. On the first request:
- The Node backend starts in about 5 seconds.
- Flask loads both the YOLOv8 detection model and the pose model. This adds 30 to 90 seconds (longer if model weights must be downloaded).
- The Node backend waits up to 5 minutes for Flask. If Flask crashes, it retries with exponential back-off (up to 10 retries, capped at a 30-second delay).
- The frontend checks `/api/health` every 2.5 seconds (for up to 90 seconds) and shows "Connecting to AI…" while it waits.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, NextAuth.js |
| Backend | Node.js, Express 5, Multer, node-postgres (pg) |
| ML server | Python, Flask, YOLOv8 (Ultralytics), PyTorch, CLIP, Pillow |
| AI, garment classification | OpenAI CLIP `ViT-B/32` (zero-shot, CPU) |
| AI, recommendations | Google Gemini 2.5 Flash (`gemini-2.5-flash`) |
| AI, image generation | Gemini 2.0 Flash Exp (first), Imagen 3 (fallback), OpenAI gpt-image-1 (final fallback) |
| AI, vision analysis | Google Gemini 2.5 Flash (first), OpenAI GPT-4o (fallback) |
| Database | PostgreSQL (optional) |
| GNN model | Custom PyTorch GNN trained on the Polyvore dataset (`ml/item_compatibility_gnn.pth`) |
| Deployment | Render (Docker + Node runtimes) |
| Weather | OpenWeatherMap forecast API |
| Geocoding | Nominatim (OpenStreetMap), ipapi.co |
