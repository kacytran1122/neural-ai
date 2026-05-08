(function () {
  "use strict";

  // Only run on product pages
  if (!window.location.pathname.includes("/dp/")) return;

  // ── Category detection ──────────────────────────────────────────────────────

  const CATEGORIES = {
    top: ["t-shirt", "tshirt", "shirt", "blouse", "top", "sweater", "hoodie",
          "sweatshirt", "pullover", "polo", "cardigan", "camisole", "tank", "tee"],
    bottom: ["jeans", "pants", "trouser", "shorts", "skirt", "leggings",
             "chino", "jogger", "sweatpant", "cargo", "culottes", "slacks"],
    shoes: ["shoe", "sneaker", "boot", "heel", "loafer", "sandal", "flat",
            "moccasin", "oxford", "pump", "slipper", "clog"],
    dress: ["dress", "jumpsuit", "romper", "gown", "maxi", "midi"],
    outerwear: ["jacket", "coat", "parka", "blazer", "windbreaker", "trench",
                "bomber", "puffer", "anorak"],
  };

  const COLORS = [
    "black", "white", "grey", "gray", "navy", "blue", "red", "green",
    "brown", "beige", "tan", "khaki", "cream", "pink", "purple", "yellow",
    "orange", "burgundy", "olive", "charcoal", "camel", "coral", "teal",
  ];

  const COLOR_PAIRINGS = {
    black:    ["white", "grey", "navy", "beige", "camel"],
    white:    ["navy", "black", "grey", "khaki", "olive"],
    grey:     ["white", "navy", "black", "burgundy", "camel"],
    gray:     ["white", "navy", "black", "burgundy", "camel"],
    navy:     ["white", "beige", "grey", "camel", "cream"],
    blue:     ["white", "grey", "khaki", "tan", "beige"],
    beige:    ["navy", "white", "brown", "olive", "burgundy"],
    tan:      ["white", "navy", "olive", "brown"],
    khaki:    ["white", "navy", "olive", "brown"],
    brown:    ["beige", "white", "cream", "olive", "tan"],
    olive:    ["white", "beige", "navy", "brown", "tan"],
    burgundy: ["grey", "navy", "white", "beige", "camel"],
    camel:    ["white", "navy", "black", "grey", "burgundy"],
    red:      ["white", "navy", "black", "grey"],
    pink:     ["grey", "white", "navy", "beige"],
    green:    ["white", "beige", "khaki", "brown"],
    teal:     ["white", "navy", "beige", "grey"],
    coral:    ["white", "navy", "beige", "grey"],
  };

  // ── Outfit suggestion rules ─────────────────────────────────────────────────

  const SUGGESTIONS = {
    top: [
      { label: "Slim Fit Jeans",       query: "slim fit jeans" },
      { label: "Chino Trousers",        query: "chino trousers" },
      { label: "Tailored Shorts",       query: "tailored shorts" },
    ],
    bottom: [
      { label: "Plain T-Shirt",         query: "plain cotton t-shirt" },
      { label: "Button-Up Shirt",       query: "casual button up shirt" },
      { label: "Ribbed Knit Sweater",   query: "ribbed knit sweater" },
    ],
    shoes: [
      { label: "Slim Fit Jeans",        query: "slim fit jeans" },
      { label: "Oxford Shirt",          query: "oxford button-down shirt" },
      { label: "Chino Trousers",        query: "chino trousers" },
    ],
    dress: [
      { label: "Strappy Sandals",       query: "strappy heeled sandals women" },
      { label: "Ankle Boots",           query: "ankle boots women" },
      { label: "Crossbody Bag",         query: "leather crossbody bag" },
    ],
    outerwear: [
      { label: "Plain White Tee",       query: "plain white t-shirt" },
      { label: "Slim Fit Jeans",        query: "slim fit jeans" },
      { label: "Chelsea Boots",         query: "chelsea boots" },
    ],
    default: [
      { label: "Classic White Tee",     query: "classic white t-shirt" },
      { label: "Slim Fit Jeans",        query: "slim fit jeans" },
      { label: "Casual Sneakers",       query: "casual white sneakers" },
    ],
  };

  // ── Helpers ─────────────────────────────────────────────────────────────────

  function detectCategory(text) {
    const lower = text.toLowerCase();
    for (const [cat, keywords] of Object.entries(CATEGORIES)) {
      if (keywords.some((kw) => lower.includes(kw))) return cat;
    }
    return "default";
  }

  function detectColor(text) {
    const lower = text.toLowerCase();
    return COLORS.find((c) => lower.includes(c)) || null;
  }

  function complementaryColors(color) {
    return (color && COLOR_PAIRINGS[color]) ? COLOR_PAIRINGS[color] : ["black", "white", "navy"];
  }

  function amazonSearchUrl(query, color) {
    const q = color ? `${color} ${query}` : query;
    return `https://www.amazon.com/s?k=${encodeURIComponent(q)}`;
  }

  function getProductInfo() {
    const titleEl = document.getElementById("productTitle");
    const title = titleEl ? titleEl.textContent.trim() : document.title;
    const breadcrumb =
      document.querySelector("#wayfinding-breadcrumbs_feature_div")?.textContent || "";
    const selectedColor =
      document.querySelector("#variation_color_name .selection")?.textContent?.trim() || null;

    const fullText = title + " " + breadcrumb;
    const category = detectCategory(fullText);
    const color = selectedColor?.toLowerCase() || detectColor(title);

    return { title, category, color };
  }

  // ── Styles ──────────────────────────────────────────────────────────────────

  function injectStyles() {
    if (document.getElementById("fitza-styles")) return;
    const style = document.createElement("style");
    style.id = "fitza-styles";
    style.textContent = `
      #fitza-panel {
        position: fixed; top: 0; right: 0;
        width: 320px; height: 100vh;
        background: #0a0a0a; color: #fff;
        font-family: Arial, Helvetica, sans-serif;
        z-index: 2147483647;
        box-shadow: -6px 0 32px rgba(0,0,0,0.6);
        border-left: 1px solid rgba(255,255,255,0.1);
        transform: translateX(100%);
        transition: transform 0.3s cubic-bezier(.4,0,.2,1);
        overflow-y: auto;
        display: flex; flex-direction: column;
      }
      #fitza-panel.fitza-open  { transform: translateX(0); }
      #fitza-panel.fitza-close { transform: translateX(100%); }

      .fitza-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 18px 20px;
        background: #111;
        border-bottom: 1px solid rgba(255,255,255,0.08);
        position: sticky; top: 0;
      }
      .fitza-logo { font-size: 15px; font-weight: 700; letter-spacing: 1.5px; color: #38bdf8; }
      .fitza-x {
        background: none; border: none; color: rgba(255,255,255,0.4);
        font-size: 18px; cursor: pointer; line-height: 1; padding: 4px 6px;
        border-radius: 4px; transition: color .15s;
      }
      .fitza-x:hover { color: #fff; }

      .fitza-body { padding: 20px; flex: 1; }
      .fitza-tag {
        display: inline-block;
        font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .8px;
        color: #38bdf8; background: rgba(56,189,248,.12);
        border: 1px solid rgba(56,189,248,.25);
        border-radius: 99px; padding: 3px 10px; margin-bottom: 14px;
      }
      .fitza-title { font-size: 14px; font-weight: 600; color: #fff; margin-bottom: 4px; }
      .fitza-sub   { font-size: 12px; color: rgba(255,255,255,.5); margin-bottom: 20px; line-height: 1.5; }

      .fitza-items { display: flex; flex-direction: column; gap: 10px; }
      .fitza-item {
        display: flex; align-items: center; gap: 12px;
        padding: 13px 14px;
        background: rgba(255,255,255,.05);
        border: 1px solid rgba(255,255,255,.08);
        border-radius: 10px;
        text-decoration: none; color: inherit;
        transition: background .15s, border-color .15s;
      }
      .fitza-item:hover { background: rgba(56,189,248,.1); border-color: rgba(56,189,248,.4); }
      .fitza-num {
        font-size: 11px; font-weight: 700; color: #38bdf8;
        min-width: 22px; height: 22px;
        display: flex; align-items: center; justify-content: center;
        background: rgba(56,189,248,.12); border-radius: 50%;
      }
      .fitza-info  { flex: 1; }
      .fitza-name  { font-size: 13px; font-weight: 600; color: #fff; }
      .fitza-hint  { font-size: 11px; color: #38bdf8; margin-top: 2px; }
      .fitza-arr   { color: rgba(255,255,255,.25); font-size: 14px; }

      .fitza-note {
        font-size: 11px; color: rgba(255,255,255,.3);
        margin-top: 20px; line-height: 1.6;
        padding-top: 16px; border-top: 1px solid rgba(255,255,255,.06);
      }

      #fitza-btn {
        width: 100%; margin-top: 10px; padding: 11px 16px;
        background: linear-gradient(135deg, #0ea5e9, #38bdf8);
        color: #000; font-size: 13px; font-weight: 700; letter-spacing: .3px;
        border: none; border-radius: 8px; cursor: pointer;
        display: flex; align-items: center; justify-content: center; gap: 8px;
        transition: opacity .15s;
      }
      #fitza-btn:hover { opacity: .88; }
    `;
    document.head.appendChild(style);
  }

  // ── Panel ───────────────────────────────────────────────────────────────────

  function showPanel() {
    const { category, color } = getProductInfo();
    const suggestions = SUGGESTIONS[category] || SUGGESTIONS.default;
    const colors = complementaryColors(color);

    let panel = document.getElementById("fitza-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "fitza-panel";
      document.body.appendChild(panel);
    }

    const categoryLabel = category === "default" ? "clothing item" : category;
    const colorLabel = color ? ` in <strong>${color}</strong>` : "";

    panel.innerHTML = `
      <div class="fitza-head">
        <span class="fitza-logo">✦ FITZA AI</span>
        <button class="fitza-x" id="fitza-close-btn">✕</button>
      </div>
      <div class="fitza-body">
        <span class="fitza-tag">Outfit Match</span>
        <p class="fitza-title">You're buying a <strong>${categoryLabel}</strong>${colorLabel}.</p>
        <p class="fitza-sub">Here are pieces that complement it for a complete, cohesive look:</p>
        <div class="fitza-items">
          ${suggestions
            .map((s, i) => {
              const matchColor = i === 0 ? colors[0] : i === 1 ? colors[1] : null;
              const url = amazonSearchUrl(s.query, matchColor);
              return `
                <a href="${url}" target="_blank" rel="noopener" class="fitza-item">
                  <span class="fitza-num">${i + 1}</span>
                  <span class="fitza-info">
                    <span class="fitza-name">${s.label}</span>
                    ${matchColor ? `<span class="fitza-hint">in ${matchColor} — harmonises with ${color || "your item"}</span>` : ""}
                  </span>
                  <span class="fitza-arr">→</span>
                </a>`;
            })
            .join("")}
        </div>
        <p class="fitza-note">
          Suggestions are based on colour harmony and outfit compatibility rules from Fitza AI.
          Click any item to search Amazon.
        </p>
      </div>`;

    document.getElementById("fitza-close-btn").addEventListener("click", () => {
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
    });

    // Trigger open animation
    requestAnimationFrame(() => {
      panel.classList.remove("fitza-close");
      panel.classList.add("fitza-open");
    });
  }

  // ── Inject Fitza button near Add to Cart ────────────────────────────────────

  function injectButton() {
    if (document.getElementById("fitza-btn")) return;

    const anchor =
      document.getElementById("add-to-cart-button") ||
      document.getElementById("buy-now-button") ||
      document.querySelector("#submit\\.add-to-cart");

    if (!anchor) return;

    const btn = document.createElement("button");
    btn.id = "fitza-btn";
    btn.textContent = "✦  Find Outfit Match with Fitza";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      showPanel();
    });

    anchor.closest("form")?.appendChild(btn) || anchor.parentElement?.appendChild(btn);
  }

  // ── Also open panel when Add to Cart / Buy Now is clicked ──────────────────

  function interceptBuyButtons() {
    ["#add-to-cart-button", "#buy-now-button"].forEach((sel) => {
      document.querySelector(sel)?.addEventListener("click", () => {
        setTimeout(showPanel, 600);
      }, { once: true });
    });
  }

  // ── Init ────────────────────────────────────────────────────────────────────

  function init() {
    injectStyles();
    injectButton();
    interceptBuyButtons();

    // Re-run on dynamic page updates (Amazon loads content lazily).
    // Disconnect once the button is successfully injected to avoid a leak.
    const observer = new MutationObserver(() => {
      injectButton();
      interceptBuyButtons();
      if (document.getElementById("fitza-btn")) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
