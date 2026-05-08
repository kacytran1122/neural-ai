# Fitza AI — Software Test Summary
**Tester:** Acting as a real end-user customer
**Date:** 2026-05-07
**Project:** Fitza AI (neural-ai)

---

## Environment Status at Test Time

| Component | Status | Notes |
|-----------|--------|-------|
| Frontend (Next.js, port 3000) | NOT RUNNING | Must be started with `npm run dev` inside `fitza-ui/` |
| Backend (Node.js, port 3001) | NOT RUNNING | Must be started with `node server.js` inside `backend/` |
| ML Flask server (port 5001) | NOT RUNNING | Spawned automatically by the backend |
| Python runtime | NOT IN PATH | Windows Store alias only — real Python install needed |

**Impact:** Live API and camera tests could not be executed. All ML and backend tests are based on code review + static analysis. Frontend and extension tests are based on source inspection.

---

## Test Areas

| ID | Area | File | Tests | Pass | Fail | Bug Found |
|----|------|------|-------|------|------|-----------|
| TC-001 | Landing Page & Navigation | TC-001_Landing_Page.md | 8 | 6 | 2 | 1 |
| TC-002 | Consent Modal & Camera Access | TC-002_Consent_Camera.md | 7 | 5 | 2 | 2 |
| TC-003 | Core Outfit Scoring Flow | TC-003_Outfit_Scoring_Core.md | 10 | 7 | 3 | 2 |
| TC-004 | Backend API Endpoints | TC-004_API_Endpoints.md | 8 | 5 | 3 | 3 |
| TC-005 | ML Analysis Engine | TC-005_ML_Analysis_Engine.md | 9 | 7 | 2 | 2 |
| TC-006 | Chrome Extension | TC-006_Chrome_Extension.md | 6 | 5 | 1 | 1 |

---

## Critical Bugs Found (code review)

| # | Severity | Area | Description |
|---|----------|------|-------------|
| BUG-001 | HIGH | Backend | No file size limit on multer — anyone can upload a multi-GB image to `/api/analyze` |
| BUG-002 | HIGH | Backend | Flask crash loop has no max-retry cap — fatal Flask error causes infinite restarts |
| BUG-003 | MEDIUM | Frontend | Recommendation pool exhausts silently — after 4 tips in one category, no more show forever |
| BUG-004 | MEDIUM | ML | `recommendation()` uses brittle string equality check (`tips[-1] != "Keep the change…"`) to avoid duplicate tip — breaks if the string ever changes |
| BUG-005 | LOW | Chrome Ext | MutationObserver in `content.js` never disconnects — memory leak on long Amazon sessions |
| BUG-006 | LOW | ML | `colorharmony.py` and `styleconsistency.py` have Jupyter `!pip install` at the top — crash if run as plain Python scripts |

---

## Overall Verdict

The **core user experience** (landing → consent → camera → scoring) is well-designed. The ML pipeline is solid for a student project. However the app **cannot be tested end-to-end right now** because the servers are not running and Python is not in the system PATH.

**Before shipping:**
1. Fix BUG-001 (file size limit — security risk)
2. Fix BUG-002 (Flask retry cap — stability risk)
3. Fix BUG-003 (recommendation exhaustion — UX dead end)
4. Set up a startup script so testers can launch everything in one command
