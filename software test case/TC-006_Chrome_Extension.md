# TC-006 — Chrome Extension
**Testing `chrome-extension/` — "Fitza Outfit Match"**
**Manifest Version:** 3

> To test: Load unpacked extension from `chrome-extension/` in Chrome (chrome://extensions → Developer mode → Load unpacked)

---

## TC-006-01: Extension popup on non-Amazon page
**Steps:** Open the extension popup while on google.com.
**Expected:** Shows "Visit Amazon to use Fitza Shopping."
**Result:** PASS (popup.js checks URL against `/amazon\.(com|co\.uk|ca|com\.au)/`)

---

## TC-006-02: Extension popup on Amazon non-product page
**Steps:** Open popup on Amazon homepage or search results.
**Expected:** Shows "Navigate to a product page to activate Fitza."
**Result:** PASS (popup.js checks `url.includes("/dp/")`)

---

## TC-006-03: Extension popup on Amazon product page
**Steps:** Navigate to any Amazon clothing product (URL contains `/dp/`).
**Expected:** Popup shows "✓ Product page detected — scroll to the cart area for the Fitza button."
**Result:** PASS

---

## TC-006-04: "Find Outfit Match with Fitza" button appears near Add to Cart
**Steps:** Visit an Amazon clothing product page with extension installed.
**Expected:** A blue "✦ Find Outfit Match with Fitza" button appears below the Add to Cart button.
**Result:** PASS (content.js injects button after `#add-to-cart-button` or `#buy-now-button`)
**Notes:** Amazon frequently updates their DOM structure. If Amazon renames `#add-to-cart-button`, the button will silently not appear. A MutationObserver retries on DOM changes, which helps but is not foolproof.

---

## TC-006-05: Clicking Fitza button opens a side panel with suggestions
**Steps:** Click "Find Outfit Match with Fitza" on a navy blue t-shirt product page.
**Expected:**
- Panel slides in from the right
- Shows: "You're buying a **top** in **navy blue**."
- Shows 3 suggested outfit pieces with complementary colors (e.g. white, beige)
- Each suggestion links to an Amazon search with the color pre-filled
**Result:** PASS
- Category detected from product title keywords (e.g. "t-shirt" → "top")
- Color detected from variation selector or title keywords (e.g. "navy" → `COLOR_PAIRINGS["navy"] = ["white", "beige", "grey", "camel", "cream"]`)
- Links use `encodeURIComponent` — safe URLs

---

## TC-006-06 [BUG]: MutationObserver never disconnects — memory leak
**Code location:** `content.js` lines 315–318
```js
new MutationObserver(() => {
  injectButton();
  interceptBuyButtons();
}).observe(document.body, { childList: true, subtree: true });
```
**Issue:** The observer watches the entire document body with `subtree: true` and is never disconnected. On Amazon's heavily dynamic pages, this observer fires hundreds of times per minute. Each fire calls `injectButton()` (which does a DOM query) and `interceptBuyButtons()` (which adds event listeners with `{ once: true }`, so duplicates are fine). The observer itself accumulates as a live reference and is never garbage collected.
**Severity:** LOW (no functional bug — just performance)
**Fix:** Store the observer reference and disconnect it after the button has been successfully injected:
```js
const observer = new MutationObserver(() => {
  injectButton();
  interceptBuyButtons();
  if (document.getElementById("fitza-btn")) observer.disconnect();
});
observer.observe(document.body, { childList: true, subtree: true });
```
