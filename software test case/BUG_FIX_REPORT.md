# Fitza AI — Bug Fix Report
**Date:** 2026-05-07
**Fixed by:** Claude Code (post software testing session)
**Test cases referenced:** TC-001 through TC-006, TEST_SUMMARY.md

---

## Summary

After completing the software test session, **10 bugs** were identified across 5 files. All 10 were fixed in the same session. No new files were created — all fixes were applied directly to existing source files.

---

## Fix 1 — BUG-001: No file size limit on image uploads
**Test case:** TC-004-07
**Severity:** HIGH
**File changed:** `backend/server.js`

**Problem:** The multer upload middleware had no file size limit. A user (or attacker) could upload a multi-gigabyte image to `/api/analyze`, exhausting disk space or server memory.

**Fix:** Added a 10 MB file size cap to the multer configuration.

```js
// Before
const upload = multer({ storage });

// After
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });
```

---

## Fix 2 — BUG-002: Flask crash loop with no retry limit
**Test case:** TC-004-08
**Severity:** HIGH
**File changed:** `backend/server.js`

**Problem:** If Flask exited with a fatal error (bad import, missing dependency, etc.), the backend would restart it every 2 seconds indefinitely — filling logs and burning CPU with no way to stop short of killing the whole process.

**Fix:** Added a retry counter (`flaskRetryCount`) with a maximum of 10 attempts and exponential backoff (2 s → 4 s → 8 s … capped at 30 s). The counter resets to 0 when Flask starts successfully.

```js
// Added before startFlaskProcess():
const FLASK_MAX_RETRIES = 10;
let flaskRetryCount = 0;

// In the exit handler:
if (flaskRetryCount >= FLASK_MAX_RETRIES) {
  console.error(`Flask failed ${FLASK_MAX_RETRIES} times — giving up.`);
  return;
}
const delay = Math.min(2000 * Math.pow(2, flaskRetryCount), 30000);
flaskRetryCount++;
setTimeout(startFlaskProcess, delay);

// On successful start:
flaskRetryCount = 0;
```

---

## Fix 3 — No rate limiting on /api/analyze
**Test case:** TC-004-09
**Severity:** MEDIUM
**File changed:** `backend/server.js`

**Problem:** The analyze endpoint had no rate limiting. A single client could flood the server with hundreds of image requests per second, saturating the ML server and denying service to other users.

**Fix:** Added a lightweight in-memory rate limiter (no extra npm package needed) — 30 requests per minute per IP. Returns HTTP 429 with a clear message when exceeded.

```js
const analyzeRateLimit = (() => {
  const hits = new Map();
  const WINDOW_MS = 60_000;
  const MAX_REQ = 30;
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_REQ) {
      return res.status(429).json({ error: "Too many requests. Please wait before scanning again." });
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
})();

// Applied to the route:
app.post(["/api/analyze", "/api/score"], analyzeRateLimit, upload.single("image"), ...);
```

---

## Fix 4 — BUG-004: Fragile string comparison in ML recommendation()
**Test case:** TC-005-08
**Severity:** MEDIUM
**File changed:** `ml/analyze_outfit_light.py`

**Problem:** The `recommendation()` function guarded against a duplicate tip by comparing `tips[-1]` against an exact hardcoded string. If the tip text was ever edited (typo fix, rewording), the guard would silently break and the tip would appear twice in the output.

**Fix:** Replaced the brittle `tips[-1] !=` check with a `not in` membership test on the whole list — correct and immune to future text changes.

```python
# Before
if overall < 66 and tips[-1] != "Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.":
    tips.append("Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.")

# After
focus_tip = "Keep the change focused: swap one anchor piece first, then rescan before changing the whole look."
if overall < 66 and focus_tip not in tips:
    tips.append(focus_tip)
```

---

## Fix 5 — BUG-006: Jupyter magic commands in Python script files
**Test case:** TC-005-09
**Severity:** LOW
**Files changed:** `ml/colorharmony.py`, `ml/styleconsistency.py`

**Problem:** Both files were exported from Google Colab and still had `!pip install` lines at the top. These are Jupyter magic commands — running either file as a regular Python script caused an immediate `SyntaxError: invalid syntax`.

**Fix:** Removed the `!pip install` lines and replaced them with a plain comment showing the correct install command.

```python
# Before
!pip install torch torchvision
!pip install git+https://github.com/openai/CLIP.git
!pip install pillow opencv-python numpy

# After
# Dependencies: torch torchvision openai-clip pillow opencv-python numpy
# Install with: pip install torch torchvision pillow opencv-python numpy git+https://github.com/openai/CLIP.git
```

---

## Fix 6 — BUG-005: Chrome extension MutationObserver memory leak
**Test case:** TC-006-06
**Severity:** LOW
**File changed:** `chrome-extension/content.js`

**Problem:** The MutationObserver in `content.js` watched the entire Amazon page body with `subtree: true` and was never disconnected. On Amazon's heavily dynamic pages it fires hundreds of times per minute, and the observer itself is never garbage collected — a slow memory leak over long shopping sessions.

**Fix:** Stored the observer in a variable and called `observer.disconnect()` immediately after the Fitza button is confirmed to exist in the DOM.

```js
// Before
new MutationObserver(() => {
  injectButton();
  interceptBuyButtons();
}).observe(document.body, { childList: true, subtree: true });

// After
const observer = new MutationObserver(() => {
  injectButton();
  interceptBuyButtons();
  if (document.getElementById("fitza-btn")) observer.disconnect();
});
observer.observe(document.body, { childList: true, subtree: true });
```

---

## Fix 7 — BUG-003: Recommendation tips go silent after 4 sessions
**Test case:** TC-003-08
**Severity:** MEDIUM
**File changed:** `fitza-ui/app/page.tsx`

**Problem:** Each recommendation category (harmony_low, compat_low, both_low, good, strong) has 4 tips. Once all 4 were shown, `selectRecommendation` returned `null` and the `?` help button became permanently disabled with no explanation to the user. Long sessions would silently stop giving advice.

**Fix:** When a pool is exhausted, clear only that pool's entries from the `seenRecommendations` set and start cycling through them again.

```ts
// Before
const available = pool.filter((r) => !seen.has(r))
if (!available.length) return null
return available[Math.floor(Math.random() * available.length)]

// After
let available = pool.filter((r) => !seen.has(r))
if (!available.length) {
  pool.forEach((r) => seen.delete(r))
  available = [...pool]
}
return available[Math.floor(Math.random() * available.length)]
```

---

## Fix 8 — TC-002-06 / TC-002-07: No recovery buttons on camera failure
**Test cases:** TC-002-06, TC-002-07
**Severity:** MEDIUM
**File changed:** `fitza-ui/app/page.tsx`

**Problem:** When the camera failed (permission denied, device not found, or already in use), the app showed an error message but provided no way to recover. The user was stuck on the camera screen and had to refresh the whole page.

**Fix:** Added a `cameraFailed` state and a `cameraKey` counter. When a camera error occurs, two buttons appear:
- **Go Back** — resets `entered` to `false`, returning to the landing page
- **Try Again** — increments `cameraKey`, which re-triggers the camera `useEffect` to retry `getUserMedia` without a page reload

```tsx
{cameraFailed && (
  <div className="mt-3 flex gap-2">
    <button onClick={() => { setEntered(false); setCameraFailed(false) }}
      className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white ...">
      Go Back
    </button>
    <button onClick={() => { setCameraFailed(false); setCameraKey((k) => k + 1) }}
      className="rounded-full bg-sky-400 px-3 py-1.5 text-xs font-semibold text-black ...">
      Try Again
    </button>
  </div>
)}
```

---

## Fix 9 — TC-003-09: "One person at a time" not shown in status chip
**Test case:** TC-003-09
**Severity:** LOW
**File changed:** `fitza-ui/app/page.tsx`

**Problem:** When 2+ people were in frame, the ML returned `verdict: "One person at a time"` — but the status chip in the top-left panel had no case for this verdict and fell through to the generic "Waiting for full outfit" message, which is misleading.

**Fix:** Added an explicit check for this verdict before the existing "Show top and bottom" check.

```tsx
// Before
: score.verdict === "Show top and bottom"
  ? "Show top and bottom"
  : "Waiting for full outfit"

// After
: score.verdict === "One person at a time"
  ? "One person at a time"
  : score.verdict === "Show top and bottom"
    ? "Show top and bottom"
    : "Waiting for full outfit"
```

---

## Fix 10 — TC-001-08: No navigation visible on mobile
**Test case:** TC-001-08
**Severity:** MEDIUM
**File changed:** `fitza-ui/app/page.tsx`

**Problem:** The landing page nav tabs (Home, Features, Impact, About) were hidden on screens below 768px (`hidden md:flex`). Mobile users had no visible way to navigate between sections and had to scroll blindly.

**Fix:** Made the nav visible on all screen sizes with a smaller font and tighter gap on mobile.

```tsx
// Before
className="hidden gap-10 text-sm md:flex"

// After
className="flex gap-4 text-[11px] md:gap-10 md:text-sm"
```

---

## Files Changed

| File | Bugs Fixed |
|------|-----------|
| `backend/server.js` | BUG-001, BUG-002, TC-004-09 |
| `ml/analyze_outfit_light.py` | BUG-004 |
| `ml/colorharmony.py` | BUG-006 |
| `ml/styleconsistency.py` | BUG-006 |
| `chrome-extension/content.js` | BUG-005 |
| `fitza-ui/app/page.tsx` | BUG-003, TC-002-06, TC-002-07, TC-003-09, TC-001-08 |

**Total: 6 files modified, 10 bugs resolved, 0 new files created.**
