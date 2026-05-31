# Changes on the `isaac` branch

This document describes all modifications made to the codebase on the `isaac` branch relative to `main`. Five files were changed across the backend, ML pipeline, and frontend.

---

## `backend/server.js`

### Rate limiter threshold raised
The per-IP rate limit on `/api/analyze` was set to 30 requests per minute. The analysis loop fires every 750 ms, producing roughly 80 requests per minute per user. This caused the rate limiter to trigger mid-session, returning HTTP 429 and killing active scoring windows. The limit is now 120 req/min (≈ one every 500 ms with headroom). It is configurable via `RATE_LIMIT_MAX` in `.env` so the stricter limit can be restored for the deployed server:

```
RATE_LIMIT_MAX=30
```

### Gemini recommendation retry on 429
`callGeminiRecommend` was refactored from a raw Promise to `async/await`. It now makes up to two attempts — if the first call returns HTTP 429 (rate limit exceeded) it waits 30 seconds and retries once before returning `null` and falling back to the static recommendation bank. The retry delay is hardcoded at 30 seconds as this is the minimum useful window for Gemini's per-minute quota.

### Weather endpoint: no longer returns HTTP 502 on failure
When the OpenWeatherMap API returns a non-200 response (e.g. 401 for a key that has not yet activated), the endpoint previously returned HTTP 502, which the frontend silently swallowed — leaving the weather box stuck on "Locating…" forever. It now returns HTTP 200 with `{ configured: true, available: false, description: "<reason>" }`. The frontend WeatherBox renders a "Weather unavailable" message instead. A specific check for 401 surfaces the message "API key not yet active" to help diagnose newly created keys.

### Ultralytics availability flag
`waitForFlask` now reads the response body from Flask's `/health` endpoint (previously it was discarded with `res.resume()`). If Flask reports `ultralytics: false`, a module-level `ultralyticsAvailable` flag is set to `false`. This flag is forwarded to the frontend via the `/api/health` response so the UI can warn the user.

---

## `ml/flask_server.py`

### Pose model preloaded at startup
The pose model (`yolov8n-pose.pt`) was previously loaded lazily on the first `/analyze` request. On a fresh install this download can exceed the 12-second request timeout, causing all initial analysis requests to fail. The model is now loaded at startup alongside the detection model, before Flask begins accepting connections. The backend waits up to 5 minutes for Flask to become ready, so startup time is unaffected.

### Startup logging for model load status
A log line is printed at startup confirming whether the pose model loaded successfully:
```
[OK] Pose model loaded
[WARN] Pose model failed to load — body-part boxes will be unavailable
```

### Health endpoint exposes ultralytics status
`/health` now returns `{ status: "ok", ultralytics: <bool> }`. The flag is `false` if either the detection YOLO model or the pose model failed to load (most commonly because `ultralytics` is not installed in the Python environment).

---

## `ml/analyze_outfit_light.py`

### Background colour exclusion in clothing colour extraction
`dominant_color_no_skin` now accepts an optional `background` parameter (an RGB array). After skin-toned pixels are removed, any pixel within colour distance 40 of the estimated background colour is also excluded. This prevents wall or background colours from dominating the extracted clothing colour. The background colour (estimated from the top 8% of the frame) is now passed through from `analyze()` to both `item_regions()` and `body_part_boxes()`.

### Fallback clothing region bounds corrected
When pose detection cannot derive keypoint-aligned crop bounds, `item_regions` falls back to fixed percentage bounds over the person bounding box. The previous values placed the top clothing region from 15%–52% of the person crop height, which put the top of the box at face/forehead level and missed the shirt hem. The corrected values:

| Region | Old | New |
|---|---|---|
| Top (x) | 28%–72% | 15%–85% |
| Top (y) | 15%–52% | 20%–65% |
| Bottom (x) | 28%–72% | 18%–82% |
| Bottom (y) | 58%–82% | 60%–92% |

### `has_bottom` detection thresholds relaxed
The `coverage_ratio >= 0.40` and `y2 > height * 0.72` checks were sensitive to frame-to-frame YOLO bounding box size fluctuations, causing intermittent score-0 returns during active scoring windows. Thresholds relaxed to `coverage_ratio >= 0.35` and `y2 > height * 0.65`.

### `bounds_from_keypoints` estimates hip position when hips are not visible
Previously `bounds_from_keypoints` returned `(None, None)` when hip keypoints had low confidence (common when only the top of the pants is in frame), triggering the inaccurate fixed fallback bounds. It now estimates the hip Y position as `shoulder_y + 40% of person bounding box height` when hip keypoints are unavailable, allowing keypoint-derived crop bounds to be used.

### `yolo_available()` function added
A small helper function exposed for use by `flask_server.py` to report detection model status in the health endpoint.

### Diagnostic logging retained
`[pose]` prefixed log lines (printed to the backend terminal via Flask stdout) remain in place from the ultralytics diagnosis phase. These print on each frame and can be removed once they are no longer useful.

---

## `ml/pose_regions.py`

### `body_part_boxes` redesigned: one box per limb
The original implementation generated multiple small segment boxes per limb (left_shoulder, right_shoulder, left_forearm, right_forearm, left_thigh, right_thigh, left_shin, right_shin) as axis-aligned bounding boxes (AABB). These were too narrow to cover the clothing and did not accurately represent angled limbs.

The new implementation produces five boxes:

| Label | Anchor | Far end (best available) | Fallback |
|---|---|---|---|
| `torso` | Shoulder keypoints | Hip keypoints | Estimated: shoulder + 1.3× shoulder span |
| `left_arm` | Left shoulder | Left wrist → left elbow | Estimated: shoulder + 1.2× shoulder span |
| `right_arm` | Right shoulder | Right wrist → right elbow | Same |
| `left_leg` | Left hip | Left ankle → left knee | Person bounding box bottom |
| `right_leg` | Right hip | Right ankle → right knee | Same |

### Oriented bounding boxes (OBB) for limbs
Arm and leg boxes are now oriented bounding boxes that rotate with the limb rather than axis-aligned rectangles. The Python side stores the segment's centre point, perpendicular width, segment length, and rotation angle (`atan2(x1−x2, y2−y1)`). The frontend draws these using `ctx.save() / ctx.translate() / ctx.rotate() / ctx.strokeRect() / ctx.restore()`.

This fixes the "too wide when close to the body" issue: an AABB for a vertical arm has full width `2 × arm_w` with no mitigation, whereas an OBB is always exactly `2 × arm_w` perpendicular to the limb regardless of angle.

### Torso box: directional padding
The torso was previously a symmetric `_grp_box` of shoulder and hip keypoints, which applied equal padding in all directions and pushed the top boundary up into the face. The torso is now computed with asymmetric padding:
- Top: `shoulder_y − sh_span × 0.06` (collar coverage only, does not reach the face)
- Bottom: `hip_y + sh_span × 0.10` (small hem pad below hip keypoints)
- Left/right: `shoulder_x ± sh_span × 0.04` (tight to the torso, does not extend into the arms)
- Hair avoidance: the top 20% of the torso region is skipped when sampling the clothing colour

### Lower keypoint confidence threshold for limb endpoints
Arm and leg segment endpoints (elbows, wrists, knees, ankles) use a lenient confidence threshold of 0.15 (versus the standard 0.30) when selecting the far end of each limb box. This allows partially-visible joints to anchor the box even in lower-confidence pose frames.

### `bounds_from_keypoints` hip estimation
Same change as in `analyze_outfit_light.py` — estimates hip position from person bounding box when hip keypoints are not confident.

---

## `fitza-ui/app/page.tsx`

### Scoring window reliability fixes

**Root cause (rate limiter):** Scoring windows were being killed by a cascade of HTTP 429 errors from the `/api/analyze` rate limiter, which counted as HTTP failures and incremented `httpFailRef`. Fixed by raising the rate limit (see `server.js`).

**Separated grace counters:** The original implementation used a single `scoringGraceRef` counter for two unrelated failure modes: score-0 frames during an active scoring window, and HTTP-level request failures. These are now separate:
- `scoringGraceRef` — incremented only when the ML returns score 0 during an active window; kills the window after 10 consecutive zero-score frames
- `httpFailRef` — incremented on HTTP errors; does not kill the scoring window until 8 consecutive failures (~6 s)

**Removed redundant shirt/pants label check:** A frontend check required both shirt-area and pants-area pose labels to be present before accepting the ML's score. This conflicted with the ML's own `has_top` / `has_bottom` validation and could force score 0 when pose detection partially detected keypoints, causing 4 consecutive grace hits and killing the scoring window.

**Cycling between error messages fixed:** After 4 consecutive HTTP failures the grace counter was reset to 0, cycling the display back to "Connection slow — retrying…" on the next failure. The counter now stays at 4+ so "Analyzer is warming up" persists until a successful request resets it.

### OBB drawing in `drawDetections`
- `Detection` type extended with optional `angle?: number`
- `normalizeDetections` skips AABB edge-clamping for OBB boxes (which store `x, y` as the segment centre, not the top-left corner)
- Smooth interpolation lerps the angle alongside position and size
- Drawing branch: when `angle` is defined, uses `ctx.save() / translate / rotate / strokeRect / restore`; label position is derived from the OBB's screen-space AABB

### Bounding box colour saturation boost
`boostSaturation(hex, factor = 2.2)` converts the extracted clothing hex colour to HSV, multiplies saturation by `factor` (clamped to 1.0), and converts back. Applied to both the box stroke and the label colour swatch. Achromatic colours (zero saturation) are returned unchanged.

### Debug colour toggle
A toggle button in the Live Outfit Check panel switches all bounding boxes to a fixed high-contrast palette for easier visual debugging:

| Label | Debug colour |
|---|---|
| person | cyan `#00ffff` |
| torso | red `#ff2222` |
| left_arm | lime `#00ff44` |
| right_arm | yellow `#ffff00` |
| left_leg | magenta `#ff00ff` |
| right_leg | orange `#ff8800` |

### Weather "unavailable" state
`WeatherData` type extended with `available?: boolean`. When `configured: true` but `available: false` (API key configured but call failed), the WeatherBox shows "Weather unavailable — key may still be activating" instead of being permanently stuck on "Locating…".

### Ultralytics missing warning
When the backend reports `ultralytics: false` in the `/api/health` response, a persistent red warning is shown in the bottom-left corner of the camera view:

> ⚠ ultralytics not installed — running in fallback mode

This replaces the previous silent degradation where the system would fall back to background-subtraction-based person detection and fixed-percentage clothing region boxes with no indication to the user.
