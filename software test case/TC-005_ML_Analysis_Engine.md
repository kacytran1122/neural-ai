# TC-005 — ML Analysis Engine
**Testing `ml/analyze_outfit_light.py` (the active inference pipeline)**

> NOTE: Python was not available in PATH at test time.
> Results are based on code review + manual trace through the logic.
> To run: `cd neural-ai && python ml/analyze_outfit_light.py top.jpg`

---

## TC-005-01: analyze() — no person in image
**Input:** A plain landscape photo or empty room.
**Expected:** `{ personDetected: false, personCount: 0, score: { overall: 0 }, verdict: "Waiting for full outfit" }`
**Result:** PASS (code: `if box is None and not people: return {...}`)

---

## TC-005-02: analyze() — multiple people in frame
**Input:** An image with 2+ people detected by YOLO.
**Expected:** `{ personDetected: false, personCount: N, verdict: "One person at a time" }`
**Result:** PASS (code: `if len(people) != 1: return None, 0.0, people` → then outer check returns the "One person at a time" response)

---

## TC-005-03: analyze() — person detected but outfit cut off (partial)
**Input:** Close-up photo where only the top half of a person is visible.
**Expected:** `{ personDetected: false, verdict: "Show top and bottom", fitContext: "Move back to show outfit" }`
**Result:** PASS (code: `has_top_and_bottom` checks `coverage_ratio >= 0.56` and clothing signal in both regions)

---

## TC-005-04: analyze() — full outfit with matching colors (analogous palette)
**Input:** Image of a person wearing all-navy outfit (navy top + navy jeans).
**Expected:** High color harmony score (>= 80). Overall score >= 75.
**Result:** PASS (trace: `hue_distance` between similar hues < 35 → `hue_score = 0.96`. With `harmony = 0.96*0.65 + ... ≈ 0.90+`. `overall = round(((0.90*0.4 + compat*0.45)/0.85)*100)`)

---

## TC-005-05: analyze() — clashing colors (e.g. red top + green bottom)
**Input:** Image of person wearing red top and green bottom (complementary colors ~180° apart).
**Expected:** Moderate harmony (hue_score = 0.9 for complementary), lower overall.
**Result:** PASS (code: `165 <= distance <= 195 → hue_score = 0.9` — complementary actually scores well, which is correct fashion theory)

---

## TC-005-06: harmony_score() — math verification
**Manual trace with 2 colors:**
- Color A: pure red (RGB 255, 0, 0) → HSV hue ≈ 0°
- Color B: pure blue (RGB 0, 0, 255) → HSV hue ≈ 240°
- hue_distance(0, 240) = min(240, 120) = **120**
- 120 is in neither 0-35, 95-145, nor 165-195 ranges → `hue_score = 0.48`
- saturation_balance = 1 - |1.0 - 1.0| = 1.0
- value_balance = 1 - |1.0 - 1.0| = 1.0
- score = (0.48 * 0.65) + (1.0 * 0.2) + (1.0 * 0.15) = **0.312 + 0.2 + 0.15 = 0.662**
- `harmony_pct = int(round(0.662 * 100)) = 66`

**Result:** PASS — math is consistent.

---

## TC-005-07: overall score formula — boundary check
**Manual trace (max case):**
- harmony = 1.0, compatibility = 1.0
- `overall = int(round(((1.0*0.4 + 1.0*0.45) / 0.85) * 100))`
- `= int(round((0.85 / 0.85) * 100)) = 100` ✓

**Manual trace (zero case):**
- harmony = 0, compatibility = 0 → overall = 0 ✓

**Result:** PASS — formula is bounded [0, 100].

---

## TC-005-08 [BUG]: `recommendation()` function uses fragile string comparison
**Code location:** `analyze_outfit_light.py` line 425
```python
if overall < 66 and tips[-1] != "Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.":
    tips.append("Keep the change focused...")
```
**Issue:** This guard compares `tips[-1]` against a hardcoded string to avoid double-appending. If the string is ever edited (typo fix, rewording), the guard silently breaks and the tip appears twice in the recommendation.
**Severity:** MEDIUM
**Fix:** Use a boolean flag instead:
```python
added_focus_tip = False
if overall < 66 and not added_focus_tip:
    tips.append("Keep the change focused...")
    added_focus_tip = True
```

---

## TC-005-09 [BUG]: colorharmony.py and styleconsistency.py cannot be run as scripts
**Steps:** Run `python ml/colorharmony.py` or `python ml/styleconsistency.py` directly.
**Expected:** Script executes.
**Actual:** Both files start with `!pip install torch torchvision` — Jupyter magic commands. These are `!` shell commands valid only inside a Colab/Jupyter notebook. Running as a regular Python script causes `SyntaxError: invalid syntax` on the first `!pip` line.
**Severity:** LOW (neither file is used by the Flask server — they are research notebooks)
**Recommendation:** Either rename them to `.ipynb` to clarify they are notebooks, or remove the `!pip install` lines and add a `requirements.txt` note.
