# TC-003 — Core Outfit Scoring Flow
**As a customer using Fitza to score my outfit**

---

## TC-003-01: Connecting state shown while API warms up
**Steps:** Enter camera view immediately after the backend starts.
**Expected:** Top-left panel shows "Connecting to AI..." in the status chip. Bottom panel does not show a score yet.
**Result:** PASS (`apiStatus === "connecting"` state is handled in both panels)

---

## TC-003-02: No person in frame — neutral waiting state
**Steps:** Point camera at an empty room with no person visible.
**Expected:** Score shows "--/100". Verdict shows "Waiting for full outfit". No bounding boxes on screen.
**Result:** PASS (ML returns `overall: 0` when no person detected; frontend shows `score.overall || "--"`)

---

## TC-003-03: Person detected but outfit not fully in frame
**Steps:** Stand too close to the camera so only your face/torso is visible — bottom is cut off.
**Expected:** Score stays at 0. Verdict shows "Show top and bottom". Fit context shows "Move back to show outfit".
**Result:** PASS (ML checks `has_top_and_bottom` — requires `coverage_ratio >= 0.56` AND both regions have clothing signal)

---

## TC-003-04: Full outfit detected — 10-second scoring window begins
**Steps:** Step back so full outfit (top + bottom) is visible in frame.
**Expected:**
- A progress bar appears: "Reading your outfit…"
- Progress fills from 0% to 100% over ~10 seconds
- Score animates in once the window completes
**Result:** PASS (`SCORING_WINDOW_MS = 10000`, `scoringWindowRef` accumulates frames, finalizes at elapsed >= 10s)

---

## TC-003-05: Score meters display correctly after scoring
**Steps:** Wait for a 10-second scoring window to complete.
**Expected:** Three values appear:
- Large number: overall score (0–100)
- "Color harmony" bar and number
- "Item compatibility" bar and number
- A verdict text (Very cohesive / Strong match / Good base / Needs balance)
**Result:** PASS (all four score fields rendered; `ScoreMeter` component draws a filled bar)

---

## TC-003-06: Text-to-speech reads out the score
**Steps:** Wait for scoring to complete.
**Expected:** Browser speaks "The outfit scores [N] percent" aloud.
**Result:** PASS (`window.speechSynthesis.speak(new SpeechSynthesisUtterance(...))`)
**Notes:** TTS only fires if the score changes from the last spoken value (`lastSpokenScore.current`). Repeated identical scores do not trigger a second announcement.

---

## TC-003-07: Recommendation button and panel
**Steps:** After scoring, click the `?` (HelpCircle) button.
**Expected:** A recommendation panel slides in with contextual styling advice. TTS reads the recommendation aloud.
**Result:** PASS (button toggles `showRecommendation`; recommendation is locked for 20 seconds)

---

## TC-003-08 [BUG]: Recommendations run out after extended use
**Steps:** Keep outfit scored for several 10-second windows in the same category (e.g. always "harmony_low").
**Expected:** Fresh tips continue to be provided.
**Actual:** Each pool has only 4 tips. Once all 4 are seen (added to `seenRecommendations`), `selectRecommendation` returns `null` and no more tips appear. The `?` button is disabled but the user gets no explanation why.
**Severity:** MEDIUM
**Recommendation:** Either add more tips to the bank, or re-cycle tips after all have been shown (reset `seenRecommendations` for a context), or show a message like "You've seen all tips for this outfit type."

---

## TC-003-09 [BUG]: Multiple people in frame — confusing state
**Steps:** Two people stand in front of the camera.
**Expected:** Clear message that only one person should be in frame.
**Actual:** ML returns `personDetected: false`, `verdict: "One person at a time"`, `fitContext: "Position one full outfit in frame"` — but the frontend does NOT specially handle this verdict. The score shows "--" and the status chip shows "Waiting for full outfit" — it does not say "one person at a time".
**Severity:** LOW
**Recommendation:** In `page.tsx`, add a check for `score.verdict === "One person at a time"` in the status chip display logic (similar to the existing `"Show top and bottom"` check on line 957).

---

## TC-003-10: Switching camera mode resets all scoring state
**Steps:** Switch from Selfie to Back camera (or vice versa) mid-session.
**Expected:** All scores reset to 0, scoring window clears, recommendations clear.
**Result:** PASS (the `useEffect` on `[entered, cameraMode]` re-runs and resets all refs + state)
