# Fitza — AI Outfit Scorer

Fitza is a real-time AI outfit analyzer. Point your camera at yourself and Fitza detects your clothing, scores color harmony and item compatibility, and gives personalized recommendations — all live in the browser.

A companion **Chrome extension** works on Amazon, SHEIN, and Temu to suggest color-matched outfit pieces while you shop.

---

## Architecture

```
fitza-ui/          Next.js frontend  (camera UI, live scoring overlay)
backend/           Node.js/Express   (image upload, Flask process manager)
ml/                Python/Flask      (YOLO detection, outfit scoring ML)
chrome-extension/  Chrome MV3        (shopping-site outfit suggestions)
```

**Request flow:**
```
Browser camera → fitza-ui → backend (Node) → Flask ML server → score JSON back
```

The Node backend spawns and manages the Flask process on startup. Both are deployed together via Docker on Render.

---

## Running Locally

### Prerequisites
- Node.js 18+
- Python 3.10+
- pip packages: `flask pillow torch torchvision ultralytics clip`

### 1. ML + Backend

```bash
# Install Python deps
pip install flask pillow torch torchvision ultralytics openai-clip

# Install Node deps
cd backend
npm install

# Start (Node spawns Flask automatically)
npm start
```

Backend runs on **http://localhost:3001** and the Flask ML server on **http://localhost:5001**.

### 2. Frontend

```bash
cd fitza-ui
npm install
npm run dev
```

Open **http://localhost:3000** — allow camera access when prompted.

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Node server port |
| `ML_PORT` | `5001` | Flask ML server port |
| `PYTHON_BIN` | `python` | Python executable |
| `OPENWEATHERMAP_API_KEY` | — | Weather widget (optional) |

---

## Chrome Extension

1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `chrome-extension/` folder
4. Visit any product page on Amazon, SHEIN, or Temu — the Fitza panel appears automatically

---

## How It Works

### Outfit Scoring
1. **Person detection** — YOLOv8 locates the person in frame; falls back to foreground segmentation for wide/landscape shots
2. **Coverage check** — separates `has_top` and `has_bottom` so partial outfits (top only visible) surface detections instead of returning nothing
3. **Region extraction** — crops top and bottom clothing regions relative to the detected bounding box
4. **Color harmony** — scores complementary and analogous color relationships across items
5. **Item compatibility** — a 3-layer GNN trained on Polyvore outfit data predicts whether the pieces work together
6. **Scoring window** — scores accumulate over ~10 s of frames; a 4-frame grace period prevents flicker when detection briefly drops

### Aspect Ratio Handling
For landscape (wider-than-tall) frames the UI center-crops a portrait sub-region before sending to the ML backend, and renders a crop-guide overlay so you know where to stand.

---

## Project Structure

```
fitzaaaaaaaa/
├── fitza-ui/                  Next.js app
│   └── app/page.tsx           Main camera + scoring UI
├── backend/
│   └── server.js              Express API + Flask process manager
├── ml/
│   ├── flask_server.py        Flask API wrapper
│   ├── analyze_outfit_light.py  Core scoring pipeline
│   ├── colorharmony.py        Color harmony scoring
│   ├── itemcompatibility.py   GNN compatibility scoring
│   ├── pose_regions.py        Keypoint-guided crop regions
│   ├── polyvore_dataset.py    Polyvore dataset + GNN model definition
│   └── train_polyvore.py      GNN training script
├── chrome-extension/
│   ├── manifest.json
│   ├── content.js             In-page outfit suggestion panel
│   └── popup.js / popup.html
├── render.yaml                Render deployment config
└── requirements.txt
```

---

## Deployment

The app is configured for **Render** via `render.yaml`:

- `neural-ai-api` — Docker service (Node + Python ML)
- `neural-ai-web` — Node service (Next.js frontend)

Set `NEXT_PUBLIC_API_URL` in the frontend service to point at the deployed backend URL.
