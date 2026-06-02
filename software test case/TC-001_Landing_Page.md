# TC-001 — Landing Page & Navigation
**As a customer visiting fitza.ai for the first time**

---

## TC-001-01: Page loads and video background plays
**Steps:** Open the website URL in a browser.
**Expected:** A full-screen fashion video plays in a loop behind a dark overlay. "FITZA AI" appears top-left. Hero text "Know Your Best Look Before You Walk Out" is visible.
**Result:** PASS (confirmed from source — `<video autoPlay loop muted playsInline>` with `/fashion.mp4`)
**Notes:** Video is muted (required by browsers for autoplay). If `fashion.mp4` fails to load, there is no fallback image — the section would show a plain black background.

---

## TC-001-02: Navigation tabs appear and highlight on scroll
**Steps:** Scroll through the landing page sections.
**Expected:** The nav tabs (Home, Features, Impact, About) update the active highlight as each section scrolls into view.
**Result:** PASS (scroll sync is implemented via `syncActiveTab` + `MutationObserver` on the scroll container)
**Notes:** Only visible on desktop (`hidden gap-10 text-sm md:flex`). On mobile the nav tabs are hidden — there is no hamburger menu or alternative navigation for mobile users.

---

## TC-001-03: "Try Fitza" button is clickable
**Steps:** Click the "Try Fitza" button on the hero section.
**Expected:** Consent modal opens.
**Result:** PASS (button calls `setShowConsentModal(true)`)

---

## TC-001-04: "Shopping with Fitza" button shows Coming Soon
**Steps:** Click the "Shopping with Fitza" button.
**Expected:** A "Coming Soon. Stay tuned!" tooltip appears and auto-hides after 3 seconds.
**Result:** PASS (implemented with `showComingSoon` state + `setTimeout 3000`)
**Notes:** This is intentional — the Chrome extension shopping feature is not yet linked from the landing page.

---

## TC-001-05: Features section loads and steps are numbered
**Steps:** Scroll to the "How Fitza Helps You Choose" section.
**Expected:** 5 numbered steps displayed in a vertical timeline.
**Result:** PASS (confirmed from static content in source)

---

## TC-001-06: Impact section shows 3 cards
**Steps:** Scroll to the "Feel Confident in Every Look" section.
**Expected:** 3 feature cards: "Dress With Clarity", "Save Time Choosing", "Shop More Intentionally".
**Result:** PASS

---

## TC-001-07: About section timeline renders
**Steps:** Scroll to the "About Fitza" section.
**Expected:** 3 timeline entries with dots visible on the left rail.
**Result:** PASS

---

## TC-001-08 [BUG]: No mobile navigation menu
**Steps:** Open the page on a phone (or resize browser below 768px wide).
**Expected:** Some way to navigate between sections.
**Actual:** The `md:flex` nav tabs are hidden on small screens with no replacement. Mobile users have no visible navigation — they must manually scroll to find sections.
**Severity:** MEDIUM
**Recommendation:** Add a mobile hamburger menu or bottom tab bar.
