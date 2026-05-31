# Fitza — AI Outfit Scorer

Fitza is a real-time AI outfit analyzer. Point your camera at yourself and Fitza scores your color harmony, item compatibility, and fit — live in the browser. A companion **Chrome extension** suggests matching pieces while you shop on Amazon, SHEIN, and Walmart.

---

## Using the App

### Live Outfit Check

1. **Open the app** and click **Try Fitza**
2. **Allow camera access** when the browser prompts you
3. **Stand back** so your full outfit (head to toe) is visible in the frame
4. Fitza will automatically detect your clothing and begin a **10-second scoring window**
5. Your score appears once the window completes — along with a color-matched recommendation

**Tips for best results:**
- Stand 4–6 feet from the camera in good lighting
- Make sure both your top and bottom are fully visible before scoring starts
- If the score seems stuck, step out of frame and back in to reset

**Bounding boxes:**
- Colored boxes outline each detected clothing region (torso, arms, legs)
- The box color is sampled from the clothing itself
- Toggle **Debug colors** to switch to a fixed high-contrast palette if the colors are hard to see

**Scoring window behavior:**
- Fitza needs a continuous ~10 s window of full-outfit detection to commit a score
- Stepping out of frame or partial coverage resets the window — step back in to try again
- "Connection slow — retrying…" means the analyzer is temporarily busy; it will recover automatically
- "Analyzer is warming up" means the server is cold-starting; wait ~30 seconds and try again

**Weather context:**
- Fitza uses your location to factor in weather when generating recommendations
- If the weather box shows "Weather unavailable", the recommendation still works — just without weather context

**Ultralytics warning:**
- If a red ⚠ banner appears saying *ultralytics not installed*, detection is running in fallback mode with reduced accuracy. Ask your server admin to install `ultralytics` in the Python environment.

---

### Chrome Extension

The extension shows an outfit panel on product pages so you can check if a new item matches what you already own.

**Installation:**
1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode** (toggle in the top right)
3. Click **Load unpacked** and select the `chrome-extension/` folder from this repo
4. Visit a product page on **Amazon**, **SHEIN**, or **Walmart** — the Fitza panel appears automatically

**Using the panel:**
- The panel lists clothing items detected on the page with a color swatch
- Click **Accept** next to any item to add it to your outfit context
- Fitza compares the item's color to your accepted pieces and shows a compatibility note

---

## Running Locally

### Prerequisites

- Node.js 18+
- Python 3.10+
- pip: `flask pillow torch torchvision ultralytics openai-clip`

### 1. Backend + ML

```bash
pip install flask pillow torch torchvision ultralytics openai-clip

cd backend
npm install
npm start
```

Node starts on **http://localhost:3001** and automatically spawns the Flask ML server on **http://localhost:5001**. Wait for the terminal to print `Flask ready` before opening the frontend.

### 2. Frontend

```bash
cd fitza-ui
npm install
npm run dev
```

Open **http://localhost:3000** and allow camera access.

### Environment Variables

Create a `.env` file in the `backend/` folder:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Node server port |
| `ML_PORT` | `5001` | Flask ML server port |
| `PYTHON_BIN` | `python` | Python executable path |
| `RATE_LIMIT_MAX` | `120` | Max `/api/analyze` requests per minute per IP |
| `GEMINI_API_KEY` | — | Gemini AI recommendations (required for AI suggestions) |
| `OPENWEATHERMAP_API_KEY` | — | Weather widget (optional) |

> **Note:** A newly created OpenWeatherMap key can take up to 2 hours to activate. The app will show "Weather unavailable — key may still be activating" in the meantime.

---

## Architecture

```
fitza-ui/          Next.js frontend  (camera UI, live scoring overlay)
backend/           Node.js/Express   (API, rate limiting, Flask process manager)
ml/                Python/Flask      (YOLOv8 detection, pose estimation, outfit scoring)
chrome-extension/  Chrome MV3        (shopping-site outfit suggestion panel)
```

**Request flow:**
```
Browser camera → fitza-ui → backend (Node) → Flask ML server → score JSON back
```

---

## How Scoring Works

1. **Person detection** — YOLOv8 locates you in the frame
2. **Pose estimation** — keypoints guide clothing crop regions for the torso, arms, and legs
3. **Coverage check** — both a top and bottom must be visible before scoring starts
4. **Color extraction** — background and skin tones are excluded; the dominant clothing color is sampled per region
5. **Color harmony** — scores complementary and analogous color relationships across your items
6. **Item compatibility** — a GNN trained on Polyvore outfit data predicts whether the pieces work together
7. **Scoring window** — scores accumulate over ~10 s; a grace period prevents flicker when detection briefly drops

---

## Deployment

Configured for **Render** via `render.yaml`:

- `neural-ai-api` — Docker service (Node + Python ML)
- `neural-ai-web` — Node service (Next.js frontend)

Set `NEXT_PUBLIC_API_URL` in the frontend service environment to the deployed backend URL.
