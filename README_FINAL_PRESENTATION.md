# Fitza AI — Final Presentation Summary

**Team:** Isaac (ML), Hien Nguyen (Backend), Kacy (Frontend)
**Product:** AI-powered real-time outfit scoring web app + Chrome extension

---

## 1. Problem & Proposal Evolution

### Original Problem (Midterm)
Getting dressed is a daily decision that affects how people feel and are perceived, yet most people have no objective feedback on whether their outfit works. We proposed an AI tool that could score an outfit in real time using a phone or laptop camera.

### How the Problem Sharpened
Since midterm we tightened the scope in two ways:

**Who we're building for:** The target customer is no longer "anyone who gets dressed" — it's specifically people in the 18–28 range who already care about how they look but lack the vocabulary or confidence to judge their own outfits without asking someone else. They open their front camera multiple times before leaving. That specific behavior is the pain point.

**What we're solving:** We moved away from a generic "style assistant" pitch toward a concrete, measurable problem: *outfit coordination errors you can't see yourself in the mirror*. Color clashing and mismatched silhouettes are hard to self-diagnose. Our tool now specifically addresses those two axes (color harmony + item compatibility) with a 0–100 score and an actionable one-sentence fix — not a vague style suggestion.

**Scope refinement:** At midterm we talked about full wardrobe management as a core feature. We scoped it down to a secondary feature (the Wardrobe tab with AI outfit generation) that does not block the core scoring loop. The live scan is the product. Everything else is additive.

---

## 2. Customer Discovery & Validation (Since Midterm)

### Insight 1: People want a verdict, not a description
Early testers responded positively to the numerical score (e.g. "74/100") but ignored the detailed color breakdown below it. We added a one-word verdict ("Strong match", "Good base", "Needs balance") above the score that communicates pass/fail instantly.

### Insight 2: Friction at camera permission kills conversion
Multiple users hesitated at the camera consent modal. We added a step-by-step visual walkthrough (auto-launched on first visit) explaining exactly what Fitza sees and doesn't store. We also added a "Try Again" / "Go Back" recovery flow when camera permission is denied — previously users were just stuck.

### Insight 3: The 3-scan guest limit is a forcing function, not a paywall
We added a 3-scan limit for unauthenticated users. The intent was not monetization — it was to validate whether people cared enough to log in. Conversion from guest → login is now trackable. Early observations: users who hit the limit mostly sign up rather than leave.

### Insight 4: Chrome extension use case is validated
Real feedback: people shopping on Amazon want to know "does this go with what I own?" before buying. The extension shows a Fitza score overlay directly on Amazon product pages. Extension installs via the Chrome Web Store link on the landing page are a concrete adoption signal.

### Validation signals since midterm
- Landing page redesigned twice based on CTA click rate observations (most recent: "Try Fitza Free" button with fashion video background)
- Login system added after users asked "can I save my scans?" (answer: session-based, not persistent yet, but the auth infrastructure is in place)
- Weather integration added after feedback that outfit advice should be contextual — current city weather shows in the scoring panel

---

## 3. Technical Implementation Progress

### What existed at midterm
- Basic Next.js frontend with a camera view
- Node.js backend proxying to a Python ML script
- Person detection using Faster R-CNN (slow, ~2s per frame)
- Fixed-region clothing extraction (hardcoded % of bounding box)
- Single harmony score (color only)

### What we built after midterm

#### ML (Isaac)
| Component | Midterm | Now |
|---|---|---|
| Person detection | Faster R-CNN (slow) | YOLOv8s primary, Faster R-CNN fallback |
| Clothing detection | Fixed % crop | Pose-keypoint-guided crops (torso, arms, legs) |
| Color analysis | Basic RGB dominant | CIELab perceptual color distance + HSV harmony rules |
| Compatibility scoring | Not present | GNN trained on Polyvore Outfits dataset |
| Score output | Single number | Color harmony (40%) + item compatibility (45%) → weighted overall |
| CLIP fine-tuning | Not present | `clip_finetune.py` + disk-backed feature cache for training |
| OBB pose boxes | Not present | Oriented bounding boxes that rotate with limb angle |

**GNN training pipeline** (`train_polyvore.py`, `polyvore_dataset.py`): Trains an `ItemCompatibilityGNN` on the Polyvore Outfits dataset using CLIP visual features per clothing item and a graph adjacency matrix representing outfit membership. The trained model (`item_compatibility_gnn.pth`) is loaded at inference time and blended 45% with the heuristic color score.

**YOLO person detection** (`analyze_outfit.py`): Primary detector is now YOLOv8s, which runs at ~80ms vs Faster R-CNN's ~1.5s. Fall-through to Faster R-CNN if ultralytics is unavailable (e.g. constrained server environments).

**Pose-guided clothing extraction** (`ml/pose_regions.py`): Uses YOLOv8n-pose keypoints to derive per-limb bounding boxes: torso (shoulder→hip), left/right arm (shoulder→wrist), left/right leg (hip→ankle). Boxes are oriented (OBB) not axis-aligned, so a raised arm doesn't produce a box that covers half the torso.

**Color harmony scoring** (`analyze_outfit.py`): Multi-factor score per color pair — hue harmony rules (analogous/complementary/triadic), perceptual LAB distance, saturation balance, and value balance. Neutrals (low saturation or very dark) are treated as universally compatible.

#### Backend (Hien Nguyen)
| Feature | Midterm | Now |
|---|---|---|
| Runtime | Node + Python subprocess | Node + Flask server (persistent, not per-request) |
| Rate limiting | None | 120 req/min per IP (configurable via env) |
| File size guard | None | 10 MB cap on image uploads |
| Flask crash recovery | Infinite restart loop | Exponential backoff, max 10 retries |
| Auth | None | NextAuth (Google OAuth + username/password) |
| Database | None | Neon PostgreSQL (user accounts, wardrobe saves) |
| Guest limits | None | 3-scan limit tracked server-side |
| Weather | None | OpenWeatherMap integration with graceful 401 handling |
| Gemini integration | None | Outfit generator + contextual Gemini-based recommendations |
| Health endpoint | None | `/api/health` reports Flask status + ultralytics availability |
| Docker deploy | Not working | Dockerfile + `render.yaml` — deployed on Render |

#### Frontend (Kacy)
| Feature | Midterm | Now |
|---|---|---|
| Landing page | Basic | Redesigned with video hero, clear CTA, mobile nav |
| Scoring UI | Score + verdict | Score + verdict + color swatches + contextual tip |
| Camera failure | Silent stuck screen | "Try Again" / "Go Back" recovery buttons |
| Onboarding | None | Auto-launched visual walkthrough on first visit |
| Recommendation bank | None | 20 tips across 5 outfit contexts, cycles without repeating |
| Multi-person handling | Score 0 silently | Explicit "One person at a time" status chip |
| Mobile nav | Hidden on mobile | Visible at all screen sizes (smaller on mobile) |
| Pose guide | None | Huawei-style posture diagram (stand back, show full outfit) |
| Login UI | None | Math-challenge CAPTCHA, optional login with guest mode |
| Wardrobe tab | None | Upload clothing photos → AI generates outfit combos |
| Generate tab | None | Chat with Gemini to generate clothing images, save to wardrobe |
| Chrome extension | Basic overlay | Version 1.2.2 with Add to Cart flow + item name links + centered modal |
| OBB visualization | Fixed boxes | Oriented bounding boxes that rotate with limb angle |
| Debug color toggle | None | Toggle for high-contrast debug palette on pose boxes |

---

## 4. UI/UX & Landing Page Iteration

### Landing Page
**Before (midterm):** Generic hero text, unclear value prop, CTA buried below the fold, no mobile nav.

**After:** Fashion video background loop, two-line split headline ("Fit Your Best / Shine with Zest"), "Try Fitza Free" CTA that launches a guided walkthrough, visible nav on all screen sizes. Features / Impact / About sections all link from one scrollable page.

### Product UI
**Before:** Camera view → score number → static tip. No guidance on how to stand. No recovery if camera failed.

**After:**
- Pose guide panel (show feet, stand back, full outfit in frame)
- Status chip in top-left that shows real state: "One person at a time", "Show top and bottom", "Waiting for full outfit", "Person detected"
- Animated bounding boxes with extracted clothing color in box border
- Score chip with live updating verdict
- Contextual tip carousel (20 tips, never repeats in a session)
- Weather + city shown in scoring panel for context
- Recovery buttons on camera failure
- Visual onboarding walkthrough on first visit

### Chrome Extension
**Before:** Simple score badge on Amazon product images.

**After (v1.2.2):** Centered modal with outfit score, Add to Cart button wired to Amazon's own cart flow, item name as clickable link, no broken em-dash characters.

---

## 5. Response to Midterm Feedback

### Feedback received
1. **"The score appears but I don't know what to do about it"** — Tip output was vague and generic.
2. **"It's slow, by the time the score updates I've already moved"** — Analysis latency was too high.
3. **"I don't understand why it's asking for camera access"** — Consent friction, no context.
4. **"What happens to the photo it takes?"** — Privacy concern, no explanation.
5. **"It just says 0 and I don't know if it's working"** — Silent failure states.
6. **"Needs to work on mobile"** — Nav hidden on small screens, no mobile layout.

### What we did
| Feedback | Response |
|---|---|
| Vague tips | Built 20-tip recommendation bank split by context (harmony low, compat low, both low, good, strong). One tip fires per scored session, never repeats. |
| Latency | Switched to YOLOv8s (80ms vs 1.5s for Faster R-CNN). Analysis loop runs at 750ms. Bounding boxes animate smoothly using lerp. |
| Camera friction | Added guided walkthrough with illustrated steps. Made consent explanation explicit. |
| Privacy concern | Walkthrough explains images are not stored, processing is server-side and discarded. |
| Silent failures | Added explicit status chips for all ML verdict states. Added "Analyzer warming up" messaging during Flask cold start. |
| Mobile layout | Made nav visible on all screen sizes, tighter layout on small screens. Pose guide is responsive. |

---

## 6. Team Collaboration

### Isaac — ML
- Designed and trained the GNN compatibility model on Polyvore Outfits dataset
- Built YOLOv8 person detection pipeline with Faster R-CNN fallback
- Implemented CIELab perceptual color scoring (replacing basic RGB)
- Built pose-keypoint-guided clothing region extraction (`pose_regions.py`)
- Implemented oriented bounding boxes (OBB) for arm/leg/torso
- Added background color exclusion in clothing color sampling
- Fixed fallback crop region bounds (were cutting off shirt hem)
- Added CLIP fine-tuning pipeline + disk-backed feature cache
- Tracked and resolved Flask startup / ultralytics availability issues

### Hien Nguyen — Backend
- Migrated ML execution from per-request subprocess to persistent Flask server
- Added rate limiting (configurable, raised to 120 req/min for live analysis loop)
- Added file size cap + Flask crash recovery with exponential backoff
- Integrated NextAuth for Google OAuth and username/password login
- Set up Neon PostgreSQL for user accounts and wardrobe storage
- Built Gemini API integration for outfit generator and contextual tips
- Added OpenWeatherMap integration with graceful error handling
- Built and deployed Docker container to Render (`render.yaml`)
- Implemented `/api/health` endpoint that reports Flask + ultralytics status
- Fixed 10 bugs identified in software test session (see `BUG_FIX_REPORT.md`)

### Kacy — Frontend
- Redesigned landing page (video background, new copy, mobile-responsive nav)
- Built pose guide panel for camera positioning
- Added status chip system (explicit ML verdict display)
- Implemented recommendation bank with session-cycling
- Built camera failure recovery UI ("Try Again" / "Go Back")
- Added visual onboarding walkthrough (auto-launch on first visit)
- Built Wardrobe tab (upload photos → AI outfit combinations)
- Built Generate tab (chat with Gemini to generate clothing images)
- Wired login UI with optional guest mode + 3-scan limit display
- Animated bounding boxes with OBB drawing support + debug color toggle

---

## 7. Narrative Arc: Midterm → Final

| | Midterm | Final |
|---|---|---|
| **Core loop** | Camera → score (slow, sometimes 0 with no explanation) | Camera → score in 750ms, explicit state for every failure mode |
| **ML** | Faster R-CNN + hardcoded crop boxes | YOLOv8 + pose-guided OBBs + GNN compatibility score |
| **Score meaning** | One number | Color harmony + item compatibility + verdict + contextual tip |
| **Auth** | None | Optional login (Google + username/password), guest scan limit |
| **Data** | None | Neon Postgres, wardrobe saves, user accounts |
| **Deploy** | Local only | Docker on Render (backend + Flask), Vercel-ready frontend |
| **Extension** | Basic badge | v1.2.2 with full purchase flow |
| **Testing** | None | 6 test case files, 10 bugs found and fixed |
| **Team roles** | Informal | Clear: Isaac=ML, Hien=Backend, Kacy=Frontend |

---

## Quick Setup

```bash
# Backend + ML
cd backend && npm install
node server.js          # starts Node on :3001 and Flask on :5001 automatically

# Frontend
cd fitza-ui && npm install
npm run dev             # starts Next.js on :3000

# Python dependencies
pip install torch torchvision pillow numpy flask ultralytics opencv-python
pip install git+https://github.com/openai/CLIP.git
```

**Or run via Docker:**
```bash
docker build -f backend/Dockerfile -t fitza .
docker run -p 10000:10000 fitza
```

**Deployed on Render:**
- Backend: `https://neural-ai-api.onrender.com`
- Frontend: configured via `NEXT_PUBLIC_API_URL` env var
