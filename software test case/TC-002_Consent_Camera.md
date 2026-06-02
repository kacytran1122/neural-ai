# TC-002 — Consent Modal & Camera Access
**As a customer about to try Fitza for the first time**

---

## TC-002-01: Consent modal shows correct information
**Steps:** Click "Try Fitza" on the landing page.
**Expected:** Modal appears explaining:
- Camera will be accessed
- Frames will be processed on servers
- No data is retained — images deleted immediately after scoring
**Result:** PASS (modal content confirmed in source — camera icon, privacy note, blue highlight box)

---

## TC-002-02: Declining consent keeps user on landing page
**Steps:** Click "Try Fitza" → click "Decline" in the modal.
**Expected:** Modal closes. User stays on landing page. Camera is never accessed.
**Result:** PASS (`setShowConsentModal(false)` — `setEntered` is never called)

---

## TC-002-03: Accepting consent transitions to camera view
**Steps:** Click "Try Fitza" → click "Accept".
**Expected:** Landing page disappears. Camera view opens fullscreen. A top-left panel shows "Live Outfit Check". A bottom-right panel shows the score area.
**Result:** PASS (`setShowConsentModal(false); setEntered(true)` triggers the camera UI)

---

## TC-002-04: Camera mode auto-selects based on device
**Steps:** Accept consent on a phone vs. on a desktop.
**Expected:**
- Phone → back camera (`environment`) selected by default, selfie camera button disabled
- Desktop → selfie camera (`user`) selected by default, back camera button disabled
**Result:** PASS (`isPhoneDevice()` checks userAgent + touchPoints + screen width, then sets initial mode)
**Notes:** The `isPhone` detection relies on `navigator.userAgent` which can be spoofed. Not a security issue — just means device detection could be wrong in edge cases (e.g. iPad in desktop mode).

---

## TC-002-05: Camera permission denied shows helpful error
**Steps:** Accept consent → deny camera in browser permission prompt.
**Expected:** Clear message explaining how to re-enable camera in Chrome, Firefox, and Safari settings.
**Result:** PASS (`NotAllowedError` branch provides per-browser instructions with menu paths)

---

## TC-002-06 [BUG]: No camera found — error is shown but app is stuck
**Steps:** Accept consent on a device with no camera (e.g. older desktop PC).
**Expected:** Clear message with option to go back to landing page.
**Actual:** `NotFoundError` shows "No camera device found. Make sure your device has a camera and it's not being used by another app." — but there is no "Go Back" button. The user is stuck on the camera screen with no way to return to the landing page without refreshing.
**Severity:** MEDIUM
**Recommendation:** Add a "Go Back" button to the camera error state that resets `entered` to `false`.

---

## TC-002-07 [BUG]: Camera already in use — app does not retry
**Steps:** Accept consent while another app (e.g. Zoom, Teams) is using the camera.
**Expected:** Either wait and retry, or show a clear "try again" button.
**Actual:** `NotReadableError` shows "Camera is already in use. Close other apps using the camera and try again." — but there is no retry button. The user must refresh the whole page.
**Severity:** LOW
**Recommendation:** Add a "Try Again" button that re-runs the `getUserMedia` call.
