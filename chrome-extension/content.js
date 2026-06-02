(function () {
  "use strict";

  // Module-level state - resets on each product page load
  let currentSuggestionIndex = 0;
  let acceptedSuggestions    = []; // { label, url }

  // ── Site adapter ────────────────────────────────────────────────────────────
  // Each entry describes how to read product info and build search URLs for one
  // shopping site. Fitza picks the first adapter whose hostname matches.

  const ADAPTERS = [
    {
      name: "Amazon",
      match: (h) => h.includes("amazon."),
      isProductPage: () => window.location.pathname.includes("/dp/"),
      getTitle: () =>
        document.getElementById("productTitle")?.textContent?.trim() || document.title,
      getColor: () =>
        document.querySelector("#variation_color_name .selection")?.textContent?.trim() || null,
      getBreadcrumb: () =>
        document.querySelector("#wayfinding-breadcrumbs_feature_div")?.textContent || "",
      getButtonAnchor: () =>
        document.getElementById("add-to-cart-button") ||
        document.getElementById("buy-now-button")      ||
        document.querySelector("#submit\\.add-to-cart"),
      watchColorNode: () => document.querySelector("#variation_color_name"),
      searchUrl: (q, budgetId) => {
        const filters = {
          "under-50": "&rh=p_36%3A100-5000",
          "50-100":   "&rh=p_36%3A5000-10000",
          "100-200":  "&rh=p_36%3A10000-20000",
          "200-plus": "&rh=p_36%3A20000-",
          "no-limit": "",
        };
        return `https://www.amazon.com/s?k=${encodeURIComponent(q)}${filters[budgetId] || ""}`;
      },
    },
    {
      name: "SHEIN",
      match: (h) => h.includes("shein."),
      isProductPage: () =>
        /-p-\d+/.test(window.location.href) ||
        window.location.pathname.includes("/product-detail/"),
      getTitle: () =>
        document.querySelector(".product-intro__head-name")?.textContent?.trim() ||
        document.querySelector("h1[class*='product']")?.textContent?.trim()       ||
        document.querySelector(".goods-detail-intro__head h1")?.textContent?.trim()||
        document.title,
      getColor: () =>
        document.querySelector("[class*='color'][class*='title'] span")?.textContent?.trim() ||
        document.querySelector(".product-intro__color-title")?.textContent?.trim()           ||
        null,
      getBreadcrumb: () =>
        document.querySelector("[class*='bread-crumb']")?.textContent ||
        document.querySelector("nav[aria-label]")?.textContent        || "",
      getButtonAnchor: () =>
        document.querySelector(".product-intro__add-btn")       ||
        document.querySelector("[class*='add-to-bag']")          ||
        document.querySelector("[class*='addtocart']")           ||
        document.querySelector(".j-add-cart-btn"),
      watchColorNode: () =>
        document.querySelector("[class*='color-list']") ||
        document.querySelector("[class*='colorSwiper']"),
      searchUrl: (q, budgetId) => {
        const filters = {
          "under-50": "&price_from=0&price_to=50",
          "50-100":   "&price_from=50&price_to=100",
          "100-200":  "&price_from=100&price_to=200",
          "200-plus": "&price_from=200",
          "no-limit": "",
        };
        return `https://www.shein.com/search?q=${encodeURIComponent(q)}${filters[budgetId] || ""}`;
      },
    },
    {
      name: "Temu",
      match: (h) => h.includes("temu."),
      isProductPage: () =>
        /-g-\d+/.test(window.location.href)           ||
        window.location.pathname.includes("/goods")   ||
        /goods_id=/.test(window.location.search),
      getTitle: () =>
        document.querySelector("[class*='goods-name']")?.textContent?.trim()  ||
        document.querySelector("h1[class*='title']")?.textContent?.trim()      ||
        document.querySelector("[data-type='goods-name']")?.textContent?.trim()||
        document.title,
      getColor: () =>
        document.querySelector("[class*='selected'][class*='sku'] [class*='name']")?.textContent?.trim() ||
        document.querySelector("[class*='color-name']")?.textContent?.trim()                             ||
        null,
      getBreadcrumb: () =>
        document.querySelector("[class*='breadcrumb']")?.textContent || "",
      getButtonAnchor: () =>
        document.querySelector("[class*='add-to-cart']") ||
        document.querySelector("[class*='addCart']")      ||
        document.querySelector("[class*='buy-now']"),
      watchColorNode: () =>
        document.querySelector("[class*='color'][class*='list']") ||
        document.querySelector("[class*='sku-list']"),
      searchUrl: (q, budgetId) => {
        const filters = {
          "under-50": "&price_min=0&price_max=50",
          "50-100":   "&price_min=50&price_max=100",
          "100-200":  "&price_min=100&price_max=200",
          "200-plus": "&price_min=200",
          "no-limit": "",
        };
        return `https://www.temu.com/search_result.html?search_key=${encodeURIComponent(q)}${filters[budgetId] || ""}`;
      },
    },
    {
      name: "Walmart",
      match: (h) => h.includes("walmart.com"),
      isProductPage: () =>
        window.location.pathname.includes("/ip/") ||
        /\/\d{5,}/.test(window.location.pathname),
      getTitle: () =>
        document.querySelector("[itemprop='name']")?.textContent?.trim()           ||
        document.querySelector("h1[class*='prod-title']")?.textContent?.trim()     ||
        document.querySelector("[class*='ProductTitle']")?.textContent?.trim()     ||
        document.title,
      getColor: () =>
        document.querySelector("[class*='VariantSelector'] [aria-selected='true']")?.textContent?.trim() ||
        document.querySelector("[class*='selected'][class*='variant'] span")?.textContent?.trim()        ||
        null,
      getBreadcrumb: () =>
        document.querySelector("[class*='breadcrumb']")?.textContent || "",
      getButtonAnchor: () =>
        document.querySelector("[data-automation-id='add-to-cart']") ||
        document.querySelector("[class*='add-to-cart-btn']")          ||
        document.querySelector("[class*='AddToCartButton']"),
      watchColorNode: () =>
        document.querySelector("[class*='VariantSelector']") ||
        document.querySelector("[class*='variant-list']"),
      searchUrl: (q, budgetId) => {
        const filters = {
          "under-50": "&min_price=0&max_price=50",
          "50-100":   "&min_price=50&max_price=100",
          "100-200":  "&min_price=100&max_price=200",
          "200-plus": "&min_price=200",
          "no-limit": "",
        };
        return `https://www.walmart.com/search?q=${encodeURIComponent(q)}${filters[budgetId] || ""}`;
      },
    },
  ];

  const ADAPTER = ADAPTERS.find((a) => a.match(window.location.hostname));
  if (!ADAPTER || !ADAPTER.isProductPage()) return;

  // ── Preference storage (prefixed to avoid collision with page localStorage) ─
  const K_GENDER  = "fitza_v1_gender";
  const K_BUDGET  = "fitza_v1_budget";
  const K_SKIN    = "fitza_v1_skin";
  const K_SESSION = "fitza_v1_session";

  function getPrefs() {
    return {
      gender: localStorage.getItem(K_GENDER),
      budget: localStorage.getItem(K_BUDGET),
      skin:   localStorage.getItem(K_SKIN),
    };
  }
  function savePrefs(gender, budget, skin) {
    localStorage.setItem(K_GENDER, gender);
    localStorage.setItem(K_BUDGET, budget);
    if (skin) localStorage.setItem(K_SKIN, skin);
  }

  // ── Skin tone catalogue ──────────────────────────────────────────────────────
  const SKIN_TONES = [
    { id: "fair",   label: "Fair",   hex: "#F6D5B2" },
    { id: "light",  label: "Light",  hex: "#ECC89A" },
    { id: "medium", label: "Medium", hex: "#C49367" },
    { id: "tan",    label: "Tan",    hex: "#8E5B2F" },
    { id: "deep",   label: "Deep",   hex: "#4B2716" },
  ];

  // Preferred pairing colors per skin tone - leads the suggestion hints.
  const SKIN_TONE_PALETTES = {
    fair:   ["ivory", "navy", "lavender", "sage", "champagne", "dusty rose"],
    light:  ["camel", "navy", "blush", "olive", "warm white", "coral"],
    medium: ["gold", "olive", "cognac", "terracotta", "warm white", "navy"],
    tan:    ["gold", "burgundy", "emerald", "deep teal", "ivory", "navy"],
    deep:   ["white", "cobalt", "gold", "bright coral", "fuchsia", "ivory"],
  };
  function getSession() {
    try { return JSON.parse(sessionStorage.getItem(K_SESSION) || "null") || {}; }
    catch { return {}; }
  }
  function saveSession(data) {
    sessionStorage.setItem(K_SESSION, JSON.stringify(data));
  }

  // ── Budget catalogue ────────────────────────────────────────────────────────
  const BUDGETS = [
    { id: "under-50",  label: "Under $50"   },
    { id: "50-100",    label: "$50 to $100" },
    { id: "100-200",   label: "$100 to $200"},
    { id: "200-plus",  label: "$200 and up" },
    { id: "no-limit",  label: "No limit"    },
  ];

  // ── Category detection ──────────────────────────────────────────────────────
  const CATEGORIES = {
    top:      ["shirt", "blouse", "top", "sweater", "polo", "cardigan",
               "turtleneck", "tee", "tunic", "camisole"],
    bottom:   ["trouser", "pant", "skirt", "slacks", "culottes"],
    shoes:    ["shoe", "heel", "loafer", "oxford", "pump", "sandal",
               "stiletto", "kitten heel", "mule", "slingback", "boot"],
    dress:    ["dress", "gown", "jumpsuit", "romper", "maxi", "midi", "mini"],
    outerwear:["blazer", "jacket", "suit", "tuxedo", "sport coat",
               "coat", "trench", "waistcoat", "vest"],
  };
  const COLORS = [
    "black","white","grey","gray","navy","blue","red","green","brown",
    "beige","tan","cream","pink","purple","burgundy","ivory","champagne",
    "gold","silver","charcoal","camel","coral","teal","rose","mauve",
  ];
  // Keywords that signal a casual (non-formal) item
  const INFORMAL_KEYWORDS = [
    "shorts", "short pant", "bermuda", "cargo short", "swim short", "board short",
    "jeans", "denim", "ripped", "distressed",
    "hoodie", "sweatshirt", "sweatpant", "jogger",
    "tracksuit", "track pant",
    "tank top", "crop top", "graphic tee", "t-shirt", "tee shirt",
    "flip flop", "crocs", "slipper",
    "sneaker", "trainers", "running shoe",
    "yoga pant", "legging",
    "baseball cap", "trucker hat", "beanie",
  ];

  const COLOR_PAIRINGS = {
    black:    ["white","ivory","grey","navy","burgundy"],
    white:    ["navy","black","grey","camel","dusty rose"],
    grey:     ["white","navy","black","burgundy","camel"],
    gray:     ["white","navy","black","burgundy","camel"],
    navy:     ["white","ivory","grey","camel","champagne"],
    blue:     ["white","grey","khaki","tan","beige"],
    ivory:    ["navy","black","camel","champagne","grey"],
    champagne:["navy","black","burgundy","ivory","gold"],
    burgundy: ["grey","navy","white","ivory","camel"],
    camel:    ["white","navy","black","grey","burgundy"],
    brown:    ["beige","ivory","cream","olive","tan"],
    red:      ["white","navy","black","grey"],
    pink:     ["grey","white","navy","beige","ivory"],
    rose:     ["grey","ivory","navy","champagne"],
    mauve:    ["grey","ivory","champagne","navy"],
    green:    ["white","beige","khaki","brown"],
    teal:     ["white","navy","ivory","grey"],
    gold:     ["black","navy","ivory","white"],
    silver:   ["black","navy","grey","white","ivory"],
  };

  function detectCategory(text) {
    const lower = text.toLowerCase();
    for (const [cat, kws] of Object.entries(CATEGORIES))
      if (kws.some((kw) => lower.includes(kw))) return cat;
    return "default";
  }
  function detectColor(text) {
    const lower = text.toLowerCase();
    return COLORS.find((c) => lower.includes(c)) || null;
  }
  function detectInformal(text) {
    const lower = text.toLowerCase();
    return INFORMAL_KEYWORDS.some((kw) => lower.includes(kw));
  }
  function complementaryColors(color) {
    return COLOR_PAIRINGS[color] || ["black","white","navy"];
  }
  function searchUrl(query, color, budgetId) {
    const q = color ? `${color} ${query}` : query;
    return ADAPTER.searchUrl(q, budgetId);
  }
  function getProductInfo() {
    const title      = ADAPTER.getTitle();
    const breadcrumb = ADAPTER.getBreadcrumb();
    const selColor   = ADAPTER.getColor();
    const fullText   = title + " " + breadcrumb;
    return {
      title,
      category: detectCategory(fullText),
      color: selColor?.toLowerCase() || detectColor(title),
    };
  }

  // ── Formal suggestion catalogue ─────────────────────────────────────────────
  const FORMAL = {
    men: {
      top: [
        { label: "Black Tuxedo Trousers",       query: "men black tuxedo dress trousers formal event"    },
        { label: "Tuxedo Dinner Jacket",        query: "men tuxedo dinner jacket formal black tie event"  },
        { label: "Black Silk Bow Tie",          query: "men black silk bow tie formal black tie event"    },
        { label: "Patent Leather Oxford Shoes", query: "men patent leather oxford dress shoes formal"     },
        { label: "Gold Cufflinks",              query: "men gold cufflinks formal black tie event"        },
        { label: "White Silk Pocket Square",    query: "men white silk pocket square formal event"        },
      ],
      bottom: [
        { label: "White Tuxedo Dress Shirt",    query: "men white tuxedo formal dress shirt pleated"      },
        { label: "Tuxedo Dinner Jacket",        query: "men tuxedo dinner jacket formal black tie event"  },
        { label: "Black Silk Bow Tie",          query: "men black silk bow tie formal event"              },
        { label: "Patent Leather Dress Belt",   query: "men formal black patent leather dress belt"       },
        { label: "Patent Leather Dress Shoes",  query: "men patent leather oxford dress shoes formal"     },
        { label: "Formal Black Dress Socks",    query: "men formal black thin dress socks event"          },
      ],
      shoes: [
        { label: "White Tuxedo Dress Shirt",    query: "men white formal tuxedo dress shirt event"        },
        { label: "Black Tuxedo Trousers",       query: "men black formal tuxedo dress trousers event"     },
        { label: "Tuxedo Dinner Jacket",        query: "men tuxedo dinner jacket formal event"            },
        { label: "Black Silk Bow Tie",          query: "men black silk bow tie formal event"              },
        { label: "Formal Black Dress Socks",    query: "men formal black dress socks event"               },
      ],
      dress: [
        { label: "White Tuxedo Dress Shirt",    query: "men white formal tuxedo dress shirt event"        },
        { label: "Black Silk Bow Tie",          query: "men black formal silk bow tie event"              },
        { label: "Black Tuxedo Trousers",       query: "men black formal tuxedo dress trousers"           },
        { label: "Patent Leather Oxford Shoes", query: "men patent leather oxford formal event shoes"     },
        { label: "Gold or Silver Cufflinks",    query: "men formal gold silver cufflinks black tie event" },
      ],
      outerwear: [
        { label: "White Tuxedo Dress Shirt",    query: "men white formal tuxedo dress shirt event"        },
        { label: "Black Silk Bow Tie",          query: "men black silk formal bow tie event"              },
        { label: "Black Tuxedo Trousers",       query: "men formal black tuxedo dress trousers event"     },
        { label: "Patent Leather Dress Shoes",  query: "men patent leather formal dress shoes event"      },
        { label: "White Silk Pocket Square",    query: "men formal white silk pocket square event"        },
      ],
      default: [
        { label: "Black Tuxedo Dinner Jacket",  query: "men black tuxedo dinner jacket formal event"      },
        { label: "White Tuxedo Dress Shirt",    query: "men white formal tuxedo dress shirt event"        },
        { label: "Black Tuxedo Trousers",       query: "men formal black tuxedo dress trousers event"     },
        { label: "Patent Leather Oxford Shoes", query: "men patent leather oxford shoes formal event"     },
        { label: "Black Silk Bow Tie",          query: "men black silk bow tie formal event"              },
        { label: "Gold Cufflinks",              query: "men formal gold cufflinks black tie event"        },
      ],
    },
    women: {
      top: [
        { label: "Satin Formal Pencil Skirt",   query: "women satin formal pencil skirt evening event"    },
        { label: "Tailored Evening Blazer",     query: "women tailored blazer formal evening event"       },
        { label: "Crystal Embellished Heels",   query: "women crystal heels formal evening event"         },
        { label: "Satin Evening Clutch",        query: "women satin formal evening clutch bag event"      },
        { label: "Pearl and Diamond Necklace",  query: "women pearl diamond necklace formal event"        },
        { label: "Crystal Drop Earrings",       query: "women crystal drop earrings formal event"         },
      ],
      bottom: [
        { label: "Silk Evening Blouse",         query: "women formal silk blouse evening event"           },
        { label: "Tailored Evening Blazer",     query: "women tailored blazer formal evening event"       },
        { label: "Pointed Toe Court Heels",      query: "women pointed toe court heels formal event"       },
        { label: "Satin Evening Clutch",        query: "women satin evening clutch bag formal event"      },
        { label: "Pearl Drop Earrings",         query: "women pearl drop earrings formal event"           },
        { label: "Silk Evening Sash",           query: "women formal silk sash belt evening event"        },
      ],
      shoes: [
        { label: "Formal Cocktail Evening Dress", query: "women formal cocktail dress evening event"      },
        { label: "Satin Evening Clutch",        query: "women formal satin evening clutch bag event"      },
        { label: "Crystal Drop Earrings",       query: "women crystal drop earrings formal event"         },
        { label: "Silk Evening Wrap Shawl",     query: "women formal silk shawl wrap evening event"       },
        { label: "Diamond Statement Necklace",  query: "women diamond statement necklace formal event"    },
      ],
      dress: [
        { label: "Crystal Strappy Evening Heels", query: "women crystal strappy heels formal evening event" },
        { label: "Satin Evening Clutch",        query: "women satin evening clutch bag formal event"      },
        { label: "Pearl or Crystal Drop Earrings", query: "women pearl crystal earrings formal event"     },
        { label: "Silk Evening Wrap Shawl",     query: "women silk shawl wrap evening formal event"       },
        { label: "Diamond Statement Necklace",  query: "women diamond statement necklace evening event"   },
        { label: "Delicate Gold Bracelet",      query: "women delicate gold bracelet formal event"        },
      ],
      outerwear: [
        { label: "Silk Evening Blouse",         query: "women formal silk blouse evening event"           },
        { label: "Tailored Formal Trousers",    query: "women formal tailored trousers evening event"     },
        { label: "Crystal Court Heels",         query: "women crystal court heels formal event"           },
        { label: "Structured Evening Bag",      query: "women formal structured leather evening bag event" },
        { label: "Pearl and Crystal Jewelry Set", query: "women pearl crystal jewelry set formal event"   },
      ],
      default: [
        { label: "Floor Length Evening Gown",    query: "women formal floor length evening gown event"     },
        { label: "Crystal Embellished Heels",   query: "women crystal embellished heels formal evening event" },
        { label: "Satin Evening Clutch",        query: "women satin evening clutch bag formal event"      },
        { label: "Pearl Necklace",              query: "women pearl necklace formal event"                },
        { label: "Silk Evening Wrap Shawl",     query: "women silk shawl formal evening event"            },
        { label: "Crystal Drop Earrings",       query: "women crystal drop earrings formal event"         },
      ],
    },
  };

  // ── Outfit completion tracker ───────────────────────────────────────────────
  // Men need: top, bottom, outerwear, shoes
  // Women need: dress (or top+bottom), shoes
  const OUTFIT_CHECKLIST = {
    men:   ["top", "bottom", "outerwear", "shoes"],
    women: ["dress", "shoes"],
  };

  function getDoneItems() { return getSession().done || {}; }

  function markDone(category, color, title) {
    const s = getSession();
    s.done = s.done || {};
    s.done[category] = { color, title };
    saveSession(s);
  }

  function getMissing(gender) {
    const done   = getDoneItems();
    const list   = OUTFIT_CHECKLIST[gender] || OUTFIT_CHECKLIST.men;
    // Women: dress OR (top+bottom) counts as base
    if (gender === "women" && (done.top && done.bottom)) {
      return list.filter((c) => c !== "dress" && !done[c]);
    }
    return list.filter((c) => !done[c]);
  }

  function outfitSummary(gender) {
    const done = getDoneItems();
    const entries = Object.entries(done);
    if (!entries.length) return null;
    return entries.map(([cat, d]) => `${d.color ? d.color + " " : ""}${cat}`).join(", ");
  }

  // ── CSS ─────────────────────────────────────────────────────────────────────
  function injectStyles() {
    if (document.getElementById("fitza-styles")) return;
    const el = document.createElement("style");
    el.id = "fitza-styles";
    el.textContent = `
      /* ── Panel ── */
      #fitza-panel {
        position:fixed; top:0; right:0; width:340px; height:100vh;
        background:#0a0a0a; color:#fff;
        font-family:Arial,Helvetica,sans-serif; font-size:14px;
        z-index:2147483647;
        box-shadow:-6px 0 32px rgba(0,0,0,.65);
        border-left:1px solid rgba(255,255,255,.1);
        transform:translateX(100%);
        transition:transform .3s cubic-bezier(.4,0,.2,1);
        overflow-y:auto; display:flex; flex-direction:column;
      }
      #fitza-panel.fitza-open  { transform:translateX(0); }
      #fitza-panel.fitza-close { transform:translateX(100%); }

      .fitza-head {
        display:flex; align-items:center; justify-content:space-between;
        padding:16px 20px; background:#111;
        border-bottom:1px solid rgba(255,255,255,.08);
        position:sticky; top:0; z-index:1;
      }
      .fitza-head-left { display:flex; flex-direction:column; gap:2px; }
      .fitza-logo { font-size:14px; font-weight:700; letter-spacing:1.5px; color:#38bdf8; }
      .fitza-event-badge {
        font-size:10px; font-weight:600; text-transform:uppercase;
        letter-spacing:.8px; color:#fbbf24;
      }
      .fitza-head-actions { display:flex; align-items:center; gap:8px; }
      .fitza-prefs-btn {
        background:none; border:1px solid rgba(255,255,255,.15);
        color:rgba(255,255,255,.5); font-size:11px; cursor:pointer;
        padding:3px 8px; border-radius:4px; transition:all .15s;
      }
      .fitza-prefs-btn:hover { color:#fff; border-color:rgba(255,255,255,.4); }
      .fitza-x {
        background:none; border:none; color:rgba(255,255,255,.4);
        font-size:18px; cursor:pointer; padding:4px 6px;
        border-radius:4px; transition:color .15s; line-height:1;
      }
      .fitza-x:hover { color:#fff; }

      /* ── Progress bar ── */
      .fitza-progress {
        padding:10px 20px 0;
        display:flex; align-items:center; gap:8px;
      }
      .fitza-progress-track {
        flex:1; height:4px; background:rgba(255,255,255,.1); border-radius:2px; overflow:hidden;
      }
      .fitza-progress-fill { height:100%; background:#38bdf8; border-radius:2px; transition:width .4s; }
      .fitza-progress-label { font-size:10px; color:rgba(255,255,255,.4); white-space:nowrap; }

      /* ── Body ── */
      .fitza-body { padding:18px 20px; flex:1; }
      .fitza-tag {
        display:inline-block; font-size:10px; font-weight:700;
        text-transform:uppercase; letter-spacing:.8px;
        color:#fbbf24; background:rgba(251,191,36,.1);
        border:1px solid rgba(251,191,36,.25);
        border-radius:99px; padding:3px 10px; margin-bottom:12px;
      }
      .fitza-title { font-size:14px; font-weight:600; color:#fff; margin-bottom:3px; }
      .fitza-sub   { font-size:12px; color:rgba(255,255,255,.5); margin-bottom:16px; line-height:1.5; }

      /* ── Item list ── */
      .fitza-items { display:flex; flex-direction:column; gap:9px; }
      .fitza-item {
        display:flex; align-items:center; gap:11px;
        padding:11px 13px;
        background:rgba(255,255,255,.04);
        border:1px solid rgba(255,255,255,.07);
        border-radius:10px;
        text-decoration:none; color:inherit;
        transition:background .15s, border-color .15s;
      }
      .fitza-item:hover { background:rgba(251,191,36,.08); border-color:rgba(251,191,36,.35); }
      .fitza-num {
        font-size:11px; font-weight:700; color:#fbbf24;
        min-width:22px; height:22px;
        display:flex; align-items:center; justify-content:center;
        background:rgba(251,191,36,.12); border-radius:50%; flex-shrink:0;
      }
      .fitza-info  { flex:1; min-width:0; }
      .fitza-name  { font-size:13px; font-weight:600; color:#fff; text-decoration:none; cursor:pointer; }
      .fitza-name:hover { text-decoration:underline; color:#38bdf8; }
      .fitza-hint  { font-size:11px; color:#fbbf24; margin-top:2px; opacity:.85; }
      .fitza-arr   { color:rgba(255,255,255,.2); font-size:14px; flex-shrink:0; }

      /* ── Accept / Decline buttons ── */
      .fitza-action-row {
        display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:16px;
      }
      .fitza-accept-btn {
        padding:12px 16px;
        background:linear-gradient(135deg,#1d4ed8,#3b82f6);
        color:#fff; font-size:13px; font-weight:700; letter-spacing:.4px;
        border:none; border-radius:10px; cursor:pointer;
        display:flex; align-items:center; justify-content:center; gap:6px;
        transition:opacity .15s;
      }
      .fitza-accept-btn:hover { opacity:.88; }
      .fitza-decline-btn {
        padding:12px 16px;
        background:transparent;
        color:rgba(255,255,255,.55); font-size:13px; font-weight:600;
        border:1px solid rgba(255,255,255,.15); border-radius:10px; cursor:pointer;
        display:flex; align-items:center; justify-content:center; gap:6px;
        transition:all .15s;
      }
      .fitza-decline-btn:hover {
        color:#fff; border-color:rgba(255,255,255,.4);
        background:rgba(255,255,255,.06);
      }

      /* ── Done confirmation ── */
      .fitza-confirmed {
        display:flex; flex-direction:column; align-items:center;
        justify-content:center; padding:32px 20px; text-align:center; gap:12px;
      }
      .fitza-check-icon {
        width:52px; height:52px; border-radius:50%;
        background:rgba(34,197,94,.15); border:2px solid #22c55e;
        display:flex; align-items:center; justify-content:center;
        font-size:24px;
      }
      .fitza-confirmed h3 { font-size:15px; font-weight:700; margin:0; }
      .fitza-confirmed p  { font-size:12px; color:rgba(255,255,255,.5); margin:0; line-height:1.5; }
      .fitza-missing {
        width:100%; margin-top:4px;
        background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.08);
        border-radius:10px; padding:12px 14px;
      }
      .fitza-missing p { font-size:11px; color:rgba(255,255,255,.5); margin:0 0 8px; }
      .fitza-missing-list { display:flex; flex-wrap:wrap; gap:6px; }
      .fitza-missing-chip {
        font-size:11px; font-weight:600; text-transform:capitalize;
        padding:3px 10px; border-radius:99px;
        background:rgba(251,191,36,.1); border:1px solid rgba(251,191,36,.25);
        color:#fbbf24;
      }

      /* ── Footer note ── */
      .fitza-note {
        font-size:10px; color:rgba(255,255,255,.25);
        margin-top:18px; line-height:1.6;
        padding-top:14px; border-top:1px solid rgba(255,255,255,.05);
      }

      /* ── Fitza inject button ── */
      #fitza-btn {
        width:100%; margin-top:10px; padding:11px 16px;
        background:linear-gradient(135deg,#1d4ed8,#3b82f6);
        color:#fff; font-size:13px; font-weight:700; letter-spacing:.3px;
        border:none; border-radius:8px; cursor:pointer;
        display:flex; align-items:center; justify-content:center; gap:8px;
        transition:opacity .15s;
      }
      #fitza-btn:hover { opacity:.88; }

      /* ── Onboarding modal ── */
      #fitza-modal-overlay {
        position:fixed; inset:0; z-index:2147483646;
        background:rgba(0,0,0,.72); backdrop-filter:blur(4px);
        display:flex; align-items:center; justify-content:center;
      }
      #fitza-modal {
        width:340px; background:#111; border:1px solid rgba(255,255,255,.12);
        border-radius:18px; padding:28px 24px; color:#fff;
        font-family:Arial,Helvetica,sans-serif;
        box-shadow:0 24px 64px rgba(0,0,0,.7);
      }
      #fitza-modal h2 { font-size:17px; font-weight:700; margin:0 0 6px; }
      #fitza-modal .fitza-modal-sub { font-size:13px; color:rgba(255,255,255,.5); margin-bottom:22px; }
      .fitza-modal-section { margin-bottom:20px; }
      .fitza-modal-section label { font-size:12px; font-weight:600; color:#fbbf24; text-transform:uppercase; letter-spacing:.6px; display:block; margin-bottom:8px; }
      .fitza-toggle-group { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      .fitza-toggle {
        padding:10px 8px; border-radius:8px; border:1px solid rgba(255,255,255,.12);
        background:rgba(255,255,255,.04); color:rgba(255,255,255,.7);
        cursor:pointer; text-align:center; font-size:13px; font-weight:600;
        transition:all .15s; user-select:none;
      }
      .fitza-toggle:hover { border-color:rgba(251,191,36,.4); color:#fff; }
      .fitza-toggle.selected {
        background:rgba(251,191,36,.12); border-color:#fbbf24; color:#fbbf24;
      }
      .fitza-budget-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      .fitza-modal-confirm {
        width:100%; margin-top:6px; padding:12px;
        background:linear-gradient(135deg,#1d4ed8,#3b82f6);
        color:#fff; font-size:14px; font-weight:700;
        border:none; border-radius:10px; cursor:pointer; transition:opacity .15s;
      }
      .fitza-modal-confirm:hover { opacity:.88; }
      .fitza-modal-confirm:disabled { opacity:.4; cursor:not-allowed; }

      /* ── Skin tone swatches ── */
      .fitza-skin-row {
        display:flex; justify-content:space-between; gap:6px;
      }
      .fitza-skin-option {
        display:flex; flex-direction:column; align-items:center; gap:5px;
        cursor:pointer; flex:1;
      }
      .fitza-skin-swatch {
        width:38px; height:38px; border-radius:50%;
        border:3px solid transparent;
        transition:transform .15s, border-color .15s, box-shadow .15s;
      }
      .fitza-skin-option:hover .fitza-skin-swatch {
        transform:scale(1.12);
      }
      .fitza-skin-option.selected .fitza-skin-swatch {
        border-color:#fbbf24;
        box-shadow:0 0 0 3px rgba(251,191,36,.3);
      }
      .fitza-skin-lbl {
        font-size:10px; color:rgba(255,255,255,.45);
        transition:color .15s;
      }
      .fitza-skin-option.selected .fitza-skin-lbl { color:#fbbf24; }
      .fitza-skin-optional {
        font-size:10px; color:rgba(255,255,255,.3);
        margin-top:-6px; margin-bottom:2px;
      }

      /* ── Informal warning ── */
      .fitza-informal-warn {
        background:rgba(239,68,68,.1);
        border-bottom:1px solid rgba(239,68,68,.25);
        color:#fca5a5; font-size:12px; line-height:1.5;
        padding:10px 20px;
      }

      /* ── Single-item card ── */
      .fitza-single-item {
        background:rgba(255,255,255,.04);
        border:1px solid rgba(255,255,255,.07);
        border-radius:12px; padding:16px 14px; margin-bottom:4px;
        display:flex; align-items:flex-start; gap:12px;
      }
      .fitza-single-item .fitza-num {
        width:28px; height:28px; font-size:12px; font-weight:700;
        color:#fbbf24; background:rgba(251,191,36,.12);
        border-radius:50%; display:flex; align-items:center;
        justify-content:center; flex-shrink:0; margin-top:1px;
      }
      .fitza-single-item .fitza-name { font-size:15px; font-weight:700; text-decoration:none; color:#fff; }
      .fitza-single-item .fitza-name:hover { text-decoration:underline; color:#38bdf8; }
      .fitza-single-item .fitza-hint { font-size:12px; margin-top:4px; }

      /* ── Fitza Cart (accepted items) ── */
      .fitza-cart {
        margin-top:14px;
        background:rgba(56,189,248,.05);
        border:1px solid rgba(56,189,248,.15);
        border-radius:10px; padding:12px 14px;
      }
      .fitza-cart-title {
        font-size:11px; font-weight:700; text-transform:uppercase;
        letter-spacing:.6px; color:#38bdf8; margin:0 0 8px;
      }
      .fitza-cart-item {
        display:flex; align-items:center; gap:7px;
        font-size:12px; color:rgba(255,255,255,.6);
        text-decoration:none; padding:5px 0;
        border-bottom:1px solid rgba(255,255,255,.05);
        transition:color .15s;
      }
      .fitza-cart-item:last-child { border-bottom:none; }
      .fitza-cart-item:hover { color:#38bdf8; }
      .fitza-cart-dot {
        width:6px; height:6px; border-radius:50%;
        background:#38bdf8; flex-shrink:0;
      }
    `;
    document.head.appendChild(el);
  }

  // ── Onboarding modal ────────────────────────────────────────────────────────
  function showOnboarding(onComplete) {
    const overlay = document.createElement("div");
    overlay.id = "fitza-modal-overlay";

    overlay.innerHTML = `
      <div id="fitza-modal">
        <h2>Welcome to Fitza</h2>
        <p class="fitza-modal-sub">Quick setup so we can find the right formal pieces for you.</p>

        <div class="fitza-modal-section">
          <label>Who are you shopping for?</label>
          <div class="fitza-toggle-group">
            <div class="fitza-toggle" data-group="gender" data-val="men">👔 Men</div>
            <div class="fitza-toggle" data-group="gender" data-val="women">👗 Women</div>
          </div>
        </div>

        <div class="fitza-modal-section">
          <label>Your skin tone <span style="font-weight:400;text-transform:none;letter-spacing:0;color:rgba(255,255,255,.35)">(optional)</span></label>
          <p class="fitza-skin-optional">Helps us suggest colors that suit you better.</p>
          <div class="fitza-skin-row">
            ${SKIN_TONES.map((s) => `
              <div class="fitza-skin-option" data-group="skin" data-val="${s.id}">
                <div class="fitza-skin-swatch" style="background:${s.hex}"></div>
                <span class="fitza-skin-lbl">${s.label}</span>
              </div>`).join("")}
          </div>
        </div>

        <div class="fitza-modal-section">
          <label>Budget per piece</label>
          <div class="fitza-budget-grid">
            ${BUDGETS.map((b) =>
              `<div class="fitza-toggle" data-group="budget" data-val="${b.id}">${b.label}</div>`
            ).join("")}
          </div>
        </div>

        <button class="fitza-modal-confirm" id="fitza-modal-ok" disabled>
          Start Building My Look
        </button>
      </div>`;

    document.body.appendChild(overlay);

    let gender = null, budget = null, skin = null;

    overlay.addEventListener("click", (e) => {
      const t = e.target.closest(".fitza-toggle, .fitza-skin-option");
      if (!t) return;
      const group = t.dataset.group;

      if (group === "skin") {
        overlay.querySelectorAll(".fitza-skin-option").forEach((el) => el.classList.remove("selected"));
        t.classList.add("selected");
        skin = t.dataset.val;
        return;
      }

      overlay.querySelectorAll(`[data-group="${group}"]`).forEach((el) => el.classList.remove("selected"));
      t.classList.add("selected");
      if (group === "gender") gender = t.dataset.val;
      if (group === "budget") budget = t.dataset.val;
      document.getElementById("fitza-modal-ok").disabled = !(gender && budget);
    });

    document.getElementById("fitza-modal-ok").addEventListener("click", () => {
      if (!gender || !budget) return;
      overlay.remove();
      onComplete(gender, budget, skin);
    });
  }

  // ── Panel rendering ─────────────────────────────────────────────────────────
  function showPanel() {
    const prefs = getPrefs();
    if (!prefs.gender || !prefs.budget) {
      showOnboarding((gender, budget, skin) => {
        savePrefs(gender, budget, skin);
        renderPanel(gender, budget, skin);
      });
    } else {
      renderPanel(prefs.gender, prefs.budget, prefs.skin);
    }
  }

  function renderPanel(gender, budget, skin) {
    const { title, category, color } = getProductInfo();
    const catalog     = FORMAL[gender] || FORMAL.men;
    const items       = catalog[category] || catalog.default;
    const colors      = (skin && SKIN_TONE_PALETTES[skin]) || complementaryColors(color);
    const done        = getDoneItems();
    const checklist   = OUTFIT_CHECKLIST[gender] || OUTFIT_CHECKLIST.men;
    const doneCount   = checklist.filter((c) => done[c]).length;
    const pct         = Math.round((doneCount / checklist.length) * 100);
    const budgetLabel = BUDGETS.find((b) => b.id === budget)?.label || "";
    const isMen       = gender === "men";
    const isInformal  = detectInformal(title);

    // Clamp index to valid range for this item set
    if (!items || items.length === 0) return;
    const idx        = Math.min(currentSuggestionIndex, items.length - 1);
    const item       = items[idx];
    const matchColor = colors[idx] || null;
    const url        = searchUrl(item.query, matchColor, budget);

    let panel = document.getElementById("fitza-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "fitza-panel";
      document.body.appendChild(panel);
    }

    panel.innerHTML = `
      <div class="fitza-head">
        <div class="fitza-head-left">
          <span class="fitza-logo">🎩 FITZA</span>
          <span class="fitza-event-badge">★ Formal Event Edition</span>
        </div>
        <div class="fitza-head-actions">
          <button class="fitza-prefs-btn" id="fitza-reset-prefs" title="Change preferences">
            ${skin ? `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${SKIN_TONES.find(s=>s.id===skin)?.hex || '#888'};vertical-align:middle;margin-right:4px"></span>` : ""}${isMen ? "👔" : "👗"} ${budgetLabel}
          </button>
          <button class="fitza-x" id="fitza-close-btn">✕</button>
        </div>
      </div>

      ${isInformal ? `
      <div class="fitza-informal-warn">
        ⚠️ <strong>Heads up:</strong> This item looks like casual wear. It may not suit a formal event.
      </div>` : ""}

      ${doneCount > 0 ? `
      <div class="fitza-progress">
        <div class="fitza-progress-track">
          <div class="fitza-progress-fill" style="width:${pct}%"></div>
        </div>
        <span class="fitza-progress-label">${doneCount} of ${checklist.length} done</span>
      </div>` : ""}

      <div class="fitza-body">
        <span class="fitza-tag">Formal Outfit Match</span>

        <p class="fitza-title">Complete your formal look${color ? `: <strong>${color}</strong> item detected` : ""}</p>
        <p class="fitza-sub">Suggestion ${idx + 1} of ${items.length} &nbsp;·&nbsp; Accept to search on ${ADAPTER.name}</p>

        <div class="fitza-single-item">
          <span class="fitza-num">${idx + 1}</span>
          <div class="fitza-info">
            <a class="fitza-name" href="${url}" target="_blank" rel="noopener noreferrer">${item.label}</a>
            ${matchColor ? `<span class="fitza-hint">Try in ${matchColor}, pairs well with ${color || "this item"}</span>` : ""}
          </div>
        </div>

        <div class="fitza-action-row">
          <button class="fitza-accept-btn" id="fitza-accept-btn">
            🛒 Add to Cart
          </button>
          <button class="fitza-decline-btn" id="fitza-skip-btn">
            Skip
          </button>
        </div>

        <p class="fitza-note">
          Tailored for formal events · Budget: ${budgetLabel} · "Add to Cart" opens a search for the suggested item on ${ADAPTER.name} in a new tab so you can add it to your cart.
        </p>
      </div>`;

    // ── Event listeners ──
    document.getElementById("fitza-close-btn").addEventListener("click", () => {
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
    });

    document.getElementById("fitza-reset-prefs").addEventListener("click", () => {
      localStorage.removeItem(K_GENDER);
      localStorage.removeItem(K_BUDGET);
      localStorage.removeItem(K_SKIN);
      currentSuggestionIndex = 0;
      acceptedSuggestions    = [];
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
      setTimeout(showPanel, 320);
    });

    document.getElementById("fitza-accept-btn").addEventListener("click", () => {
      // Open the suggested item search in a new tab so the user can add it to their cart
      window.open(url, "_blank", "noopener,noreferrer");
      acceptedSuggestions.push({ label: item.label, url });
      currentSuggestionIndex++;
      if (currentSuggestionIndex >= items.length) {
        markDone(category, color, title);
        showConfirmed(panel, gender, category, color);
      } else {
        renderPanel(gender, budget, skin);
      }
    });

    document.getElementById("fitza-skip-btn").addEventListener("click", () => {
      currentSuggestionIndex++;
      if (currentSuggestionIndex >= items.length) {
        // All suggestions reviewed - close or show confirmed if any were accepted
        if (acceptedSuggestions.length > 0) {
          markDone(category, color, title);
          showConfirmed(panel, gender, category, color);
        } else {
          panel.classList.remove("fitza-open");
          panel.classList.add("fitza-close");
        }
      } else {
        renderPanel(gender, budget, skin);
      }
    });

    // ── Watch for colour selector changes (set up once per panel instance) ──
    if (!panel._colorObserverReady) {
      panel._colorObserverReady = true;
      const colorNode = ADAPTER.watchColorNode?.();
      if (colorNode) {
        panel._colorObserver?.disconnect();
        panel._colorObserver = new MutationObserver(() => {
          const prefs2 = getPrefs();
          if (prefs2.gender && prefs2.budget) {
            currentSuggestionIndex = 0;
            renderPanel(prefs2.gender, prefs2.budget, prefs2.skin);
          }
        });
        panel._colorObserver.observe(colorNode, { childList: true, subtree: true, characterData: true });
      }
    }

    requestAnimationFrame(() => {
      panel.classList.remove("fitza-close");
      panel.classList.add("fitza-open");
    });
  }

  // ── Done confirmation view ──────────────────────────────────────────────────
  function showConfirmed(panel, gender, category, color) {
    const missing  = getMissing(gender);
    const catLabel = category === "default" ? "item" : category;
    const colorStr = color ? `${color} ` : "";

    const body = panel.querySelector(".fitza-body");
    if (!body) return;

    body.innerHTML = `
      <div class="fitza-confirmed">
        <div class="fitza-check-icon">✓</div>
        <h3>Great choice! Your ${colorStr}${catLabel} is saved.</h3>
        <p>Go to another product and Fitza will show you what still fits.</p>

        ${missing.length > 0 ? `
        <div class="fitza-missing">
          <p>You still need these to finish the look:</p>
          <div class="fitza-missing-list">
            ${missing.map((c) => `<span class="fitza-missing-chip">${c}</span>`).join("")}
          </div>
        </div>` : `
        <div class="fitza-missing" style="border-color:rgba(34,197,94,.3)">
          <p style="color:#22c55e;font-weight:700">Your formal outfit is complete. You are all set!</p>
        </div>`}
      </div>`;

    // Auto-close after 3 s
    setTimeout(() => {
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
    }, 3000);
  }

  // ── Inject Fitza button ─────────────────────────────────────────────────────
  function injectButton() {
    if (document.getElementById("fitza-btn")) return;
    const anchor = ADAPTER.getButtonAnchor();
    if (!anchor) return;

    const btn = document.createElement("button");
    btn.id = "fitza-btn";
    btn.textContent = "Fitza: Build Your Formal Look";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      showPanel();
    });
    anchor.closest("form")?.appendChild(btn) || anchor.parentElement?.appendChild(btn);
  }

  function interceptBuyButtons() {
    const anchor = ADAPTER.getButtonAnchor();
    if (!anchor) return;
    anchor.addEventListener("click", () => {
      setTimeout(showPanel, 600);
    }, { once: true });
  }

  // ── Init ────────────────────────────────────────────────────────────────────
  function init() {
    injectStyles();
    injectButton();
    interceptBuyButtons();

    // Auto-show onboarding on first visit to a product page (no saved prefs yet)
    const prefs = getPrefs();
    if (!prefs.gender || !prefs.budget) {
      showOnboarding((gender, budget, skin) => {
        savePrefs(gender, budget, skin);
        renderPanel(gender, budget, skin);
      });
    }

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
