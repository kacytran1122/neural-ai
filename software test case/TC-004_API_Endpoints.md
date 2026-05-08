# TC-004 — Backend API Endpoints
**Testing the Node.js Express server (`backend/server.js`)**
**Base URL (local):** http://localhost:3001

> NOTE: Server was NOT running at test time. All results are based on code review.
> To start: `cd backend && node server.js`

---

## TC-004-01: GET /api/health — server warming up
**Steps:** Call `/api/health` before Flask has finished loading.
**Expected:** HTTP 503 `{ "status": "warming_up", "message": "ML server is loading" }`
**Result:** PASS (code: `if (!flaskReady) return res.status(503).json(...)`)

---

## TC-004-02: GET /api/health — server ready
**Steps:** Call `/api/health` after Flask has passed its health check.
**Expected:** HTTP 200 `{ "status": "ok", "authRequired": false, "message": "Fitza AI backend is running" }`
**Result:** PASS (code: `flaskReady = true` is set once `waitForFlask` resolves)

---

## TC-004-03: POST /api/analyze — valid image uploaded
**Steps:** POST a JPEG image as multipart form-data with field name `image`.
**Expected:** HTTP 200 with JSON containing `personDetected`, `score`, `detections`, `fitContext`, `recommendation`.
**Result:** PASS (code path confirmed — multer saves file, `callFlaskAnalyzer` sends to Flask, result forwarded to client)
**Notes:** Uploaded file is always deleted in the `finally` block regardless of success/failure.

---

## TC-004-04: POST /api/analyze — no image in request
**Steps:** POST to `/api/analyze` with no `image` field.
**Expected:** HTTP 400 `{ "error": "No image uploaded" }`
**Result:** PASS (code: `if (!req.file) return res.status(400).json(...)`)

---

## TC-004-05: POST /api/analyze — ML server not ready
**Steps:** POST an image while `flaskReady` is false (server still warming up).
**Expected:** HTTP 503 `{ "error": "ML server is still warming up" }`. Uploaded file is immediately deleted.
**Result:** PASS (code: `if (!flaskReady) { fs.unlink(req.file.path, () => {}); return res.status(503)... }`)

---

## TC-004-06: POST /api/upload — standalone upload endpoint
**Steps:** POST a file to `/api/upload`.
**Expected:** HTTP 200 `{ "message": "Image uploaded successfully", "filename": "...", "path": "..." }`.
**Result:** PASS (separate simple upload route exists)
**Notes:** Files uploaded here are NOT automatically deleted. If this endpoint is called without a follow-up delete, files accumulate in `backend/uploads/`. This could fill disk over time.

---

## TC-004-07 [BUG]: No file size limit on upload
**Steps:** POST a 500MB image to `/api/analyze`.
**Expected:** HTTP 413 or a clear error.
**Actual:** Multer has no `limits` configured — it will accept files of any size. A malicious user (or network error causing oversized payload) can exhaust disk space or memory.
**Severity:** HIGH
**Fix:** Add `limits: { fileSize: 10 * 1024 * 1024 }` (10MB) to the multer config:
```js
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });
```

---

## TC-004-08 [BUG]: Flask crash loop — no max retry limit
**Steps:** Introduce a fatal error in Flask (e.g. bad import). Start the backend.
**Expected:** Backend logs the failure, stops retrying after N attempts, and returns 503 permanently.
**Actual:** `flask.on("exit", ...)` calls `setTimeout(startFlaskProcess, 2000)` unconditionally. Flask restarts forever, filling logs and consuming CPU indefinitely.
**Severity:** HIGH
**Fix:** Add a retry counter with an exponential backoff cap (e.g. max 10 retries, then permanently mark `flaskReady = false` and log a fatal error).

---

## TC-004-09 [BUG]: No rate limiting on /api/analyze
**Steps:** Send 100 requests per second to `/api/analyze`.
**Expected:** Rate limiter returns HTTP 429 after threshold.
**Actual:** No rate limiting — every request is processed. Could saturate the ML server and crash it under load.
**Severity:** MEDIUM
**Fix:** Add `express-rate-limit` middleware (e.g. 30 requests per minute per IP).
