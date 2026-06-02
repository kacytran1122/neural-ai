# Fitza AI — Real-Time Outfit Scorer

Fitza is a real-time AI outfit analyzer. Point your camera at yourself and Fitza scores your color harmony and item compatibility live in the browser. Generate outfit ideas with AI, visualize your wardrobe, and get smarter shopping suggestions with the companion Chrome extension.

---

## Access & Login

Fitza supports both **guest** and **logged-in** use.

| | Guest | Logged In |
|---|---|---|
| Live outfit scanner | 3 free scans | Unlimited |
| Chrome extension | ✓ | ✓ |
| Outfit Generator | — | ✓ |
| Wardrobe Visualizer | — | ✓ |

### Logging In

Visit `/login` or click **Log in** in the top-right corner of the landing page.

| Field | Value |
|---|---|
| Username | `fitzaai` |
| Password | `fitzaai` |

A **math challenge** (e.g. `7 × 8 =`) must be solved before submitting — this verifies you are human. Click **↻ refresh** to get a new question if needed.

Prefer to stay as a guest? Click **Continue as Guest** below the login form. Guest scans are tracked in your browser (`localStorage`) and reset when you clear site data.

---

## Features

### Live Outfit Check

1. Open the app and click **Try Fitza Free**
2. Step through the quick walkthrough (or skip it)
3. Allow camera access when prompted
4. Stand back so your full outfit — top **and** bottom — is visible
5. Fitza detects your clothing and runs a **20-second scoring window**
6. Your score (0–100) locks in at the end, along with an AI styling tip

**Score breakdown:**
- **Color harmony** — how well your colors work together (complementary, analogous, tonal)
- **Item compatibility** — how well your pieces go together stylistically (GNN model trained on Polyvore)

**Tips for best results:**
- Stand 4–6 feet from the camera in good lighting
- Both your top and bottom must be fully visible before scoring starts
- Step out of frame and back in to reset the scoring window
- A silhouette guide appears when you step in — turn green = ready to score

**Status messages:**
| Message | Meaning |
|---|---|
| Connecting to AI… | Backend or ML server is starting up |
| Show top and bottom | Step back until both top and bottom are in frame |
| Reading your outfit… | 20-second scoring window in progress |
| Connection slow — retrying… | Analyzer is temporarily busy; will recover automatically |
| Analyzer is warming up | Server cold-start; wait ~30 s and try again |

**Guest scan limit:** After 3 scans a modal appears prompting you to log in for unlimited access.

---

### Outfit Generator

> **Login required**

Describe any clothing item or full outfit in plain text — Fitza generates a photo-realistic image using Gemini AI and saves it to your wardrobe.

Example prompts:
- *A navy blue blazer with gold buttons*
- *Floral summer dress with strappy sandals*
- *Oversized beige hoodie with wide-leg grey joggers*

---

### Wardrobe Visualizer

> **Login required**

Upload up to 15 photos of your clothing items. Choose a style (Casual, Formal, Smart Casual…) and occasion (Work, Date Night, Outdoor…). Fitza generates 3 AI outfit combinations with illustrated renders and descriptions.

---

### Chrome Extension (v1.2.2)

The extension shows outfit suggestions directly on product pages while you shop.

**Supported sites:** Amazon · SHEIN · Temu · Walmart

**Installation:**
1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select the `chrome-extension/` folder
4. Visit any clothing product page — the Fitza panel appears automatically near Add to Cart

**Using the panel:**
- Browse a product and click **Fitza: Build Your Look**
- Choose your style preference
- Fitza suggests color-matched pieces to complete the outfit

> The extension is accessible to both guests and logged-in users.

---

## Running Locally

### Prerequisites

- Node.js 18+
- Python 3.10+
- pip packages: `flask pillow torch torchvision ultralytics openai-clip`

### 1. Backend + ML

```bash
pip install flask pillow torch torchvision ultralytics openai-clip

cd backend
npm install
npm start
```

Node starts on **http://localhost:3001** and automatically spawns the Flask ML server on **http://localhost:5001**. Wait for `Flask ready` in the terminal before opening the frontend.

### 2. Frontend

```bash
cd fitza-ui
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.

### Environment Variables

**`backend/.env`**

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Node server port |
| `ML_PORT` | `5001` | Flask ML server port |
| `PYTHON_BIN` | `python` | Python executable path |
| `RATE_LIMIT_MAX` | `120` | Max `/api/analyze` requests per minute per IP |
| `GEMINI_API_KEY` | — | Required for AI outfit generation and recommendations |
| `OPENWEATHERMAP_API_KEY` | — | Weather widget (optional) |

**`fitza-ui/.env.local`**

| Variable | Description |
|---|---|
| `NEXTAUTH_SECRET` | Random secret for NextAuth JWT signing (any long random string) |
| `NEXTAUTH_URL` | Full URL of the frontend (e.g. `http://localhost:3000`) |
| `AUTH_USERNAME` | Override login username (default: `fitzaai`) |
| `AUTH_PASSWORD` | Override login password (default: `fitzaai`) |
| `NEXT_PUBLIC_API_URL` | Backend URL (defaults to `http://localhost:3001` locally) |

> A newly created OpenWeatherMap key can take up to 2 hours to activate. The weather widget will show "Locating…" in the meantime.

---

## Architecture

```
fitza-ui/          Next.js 16 frontend  (camera UI, auth, live scoring overlay)
backend/           Node.js / Express    (API gateway, rate limiting, Flask manager)
ml/                Python / Flask       (YOLOv8 detection, pose estimation, scoring)
chrome-extension/  Chrome MV3           (shopping-site outfit suggestion panel)
```

**Request flow:**
```
Browser camera → fitza-ui → backend (Node) → Flask ML server → score JSON → browser
```

---

## How Scoring Works

1. **Person detection** — YOLOv8 locates you in the frame
2. **Pose estimation** — keypoints define clothing crop regions for the torso, arms, and legs
3. **Coverage check** — both a top and bottom must be visible before scoring starts
4. **Color extraction** — background and skin tones are excluded; the dominant clothing color is sampled per region
5. **Color harmony** — scores complementary and analogous color relationships across all visible items
6. **Item compatibility** — a graph neural network trained on Polyvore outfit data predicts whether the pieces work together
7. **Scoring window** — scores accumulate over 20 seconds; a 4-frame grace period prevents flicker when detection briefly drops
8. **Recommendation** — after the window closes, Gemini AI generates a personalized styling tip based on the exact score, items detected, and local weather

---

## Deployment

Configured for **Render** via `render.yaml`:

| Service | Type | Description |
|---|---|---|
| `neural-ai-api` | Docker | Node.js + Python ML (backend + Flask) |
| `neural-ai-web` | Node | Next.js frontend |

Set `NEXT_PUBLIC_API_URL` in the frontend service environment to point to the deployed backend URL.
