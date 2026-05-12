(function () {
  "use strict";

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

  // Preferred pairing colors per skin tone — leads the suggestion hints.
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
        { label: "Slim Dress Trousers",    query: "men slim fit formal dress trousers"        },
        { label: "Suit Blazer",            query: "men formal suit blazer"                     },
        { label: "Silk Necktie",           query: "men silk formal necktie"                    },
        { label: "Oxford Dress Shoes",     query: "men leather oxford dress shoes formal"      },
        { label: "Dress Shirt Cufflinks",  query: "men formal cufflinks silver gold"           },
        { label: "Silk Pocket Square",     query: "men formal pocket square silk"              },
      ],
      bottom: [
        { label: "White Formal Dress Shirt", query: "men formal white dress shirt"            },
        { label: "Suit Blazer / Jacket",     query: "men blazer formal suit jacket"           },
        { label: "Silk Necktie",             query: "men silk necktie formal"                 },
        { label: "Leather Dress Belt",       query: "men formal leather dress belt"           },
        { label: "Oxford Dress Shoes",       query: "men leather oxford shoes formal"         },
        { label: "Thin Dress Socks",         query: "men formal thin dress socks"             },
      ],
      shoes: [
        { label: "Formal Dress Shirt",       query: "men white formal dress shirt"            },
        { label: "Slim Dress Trousers",      query: "men slim dress trousers formal"          },
        { label: "Suit Blazer",              query: "men suit blazer formal"                  },
        { label: "Silk Necktie",             query: "men formal silk necktie"                 },
        { label: "Thin Dress Socks",         query: "men formal thin dress socks"             },
      ],
      dress: [
        { label: "Formal Dress Shirt",       query: "men formal dress shirt white"            },
        { label: "Black Bow Tie",            query: "men formal black bow tie"                },
        { label: "Suit Trousers",            query: "men formal dress trousers black"         },
        { label: "Patent Leather Shoes",     query: "men patent leather oxford formal shoes"  },
        { label: "Cufflinks",               query: "men silver cufflinks formal"             },
      ],
      outerwear: [
        { label: "White Dress Shirt",        query: "men white formal dress shirt"            },
        { label: "Silk Necktie",             query: "men silk formal necktie"                 },
        { label: "Slim Dress Trousers",      query: "men slim formal dress trousers"          },
        { label: "Oxford Dress Shoes",       query: "men leather oxford formal shoes"         },
        { label: "Silk Pocket Square",       query: "men formal silk pocket square"           },
      ],
      default: [
        { label: "Formal Suit Blazer",       query: "men formal suit blazer"                  },
        { label: "White Dress Shirt",        query: "men white formal dress shirt"            },
        { label: "Slim Dress Trousers",      query: "men slim formal dress trousers"          },
        { label: "Oxford Dress Shoes",       query: "men leather oxford dress shoes"          },
        { label: "Silk Necktie",             query: "men silk formal necktie"                 },
        { label: "Cufflinks",               query: "men silver cufflinks formal"             },
      ],
    },
    women: {
      top: [
        { label: "Formal Pencil Skirt",      query: "women formal pencil skirt"               },
        { label: "Tailored Blazer",          query: "women tailored blazer formal"            },
        { label: "Pointed-Toe Heels",        query: "women pointed toe heels formal"          },
        { label: "Structured Clutch",        query: "women formal structured clutch bag"      },
        { label: "Pearl Necklace",           query: "women pearl necklace formal"             },
        { label: "Drop Earrings",            query: "women formal drop earrings"              },
      ],
      bottom: [
        { label: "Formal Silk Blouse",       query: "women formal silk blouse"               },
        { label: "Tailored Blazer",          query: "women tailored formal blazer"            },
        { label: "Court Heels",              query: "women court heels formal"                },
        { label: "Evening Clutch",           query: "women evening clutch bag formal"         },
        { label: "Pearl Earrings",           query: "women pearl drop earrings formal"        },
        { label: "Silk Scarf or Belt",       query: "women formal silk belt scarf"            },
      ],
      shoes: [
        { label: "Cocktail Evening Dress",   query: "women formal cocktail dress"             },
        { label: "Evening Clutch",           query: "women evening clutch bag formal"         },
        { label: "Pearl Drop Earrings",      query: "women pearl earrings drop formal"        },
        { label: "Silk Evening Shawl",       query: "women formal silk shawl wrap evening"    },
        { label: "Statement Necklace",       query: "women statement necklace formal"         },
      ],
      dress: [
        { label: "Strappy Evening Heels",    query: "women strappy heels formal evening"      },
        { label: "Evening Clutch",           query: "women evening clutch bag"                },
        { label: "Pearl Drop Earrings",      query: "women pearl earrings formal"             },
        { label: "Silk Evening Shawl",       query: "women silk shawl wrap evening formal"    },
        { label: "Statement Necklace",       query: "women statement necklace formal"         },
        { label: "Delicate Bracelet",        query: "women delicate bracelet formal gold"     },
      ],
      outerwear: [
        { label: "Formal Silk Blouse",       query: "women formal silk blouse"               },
        { label: "Tailored Trousers",        query: "women formal tailored trousers"          },
        { label: "Court Heels",              query: "women court heels formal"                },
        { label: "Structured Leather Bag",   query: "women formal leather handbag structured" },
        { label: "Pearl Jewelry Set",        query: "women pearl jewelry set formal"          },
      ],
      default: [
        { label: "Evening Gown",             query: "women formal evening gown"               },
        { label: "Strappy Heels",            query: "women formal strappy heels"              },
        { label: "Evening Clutch",           query: "women evening clutch bag"                },
        { label: "Pearl Necklace",           query: "women pearl necklace formal"             },
        { label: "Silk Evening Shawl",       query: "women silk shawl formal evening"         },
        { label: "Drop Earrings",            query: "women formal drop earrings"              },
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
      .fitza-name  { font-size:13px; font-weight:600; color:#fff; }
      .fitza-hint  { font-size:11px; color:#fbbf24; margin-top:2px; opacity:.85; }
      .fitza-arr   { color:rgba(255,255,255,.2); font-size:14px; flex-shrink:0; }

      /* ── Accept / Decline buttons ── */
      .fitza-action-row {
        display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:16px;
      }
      .fitza-accept-btn {
        padding:12px 16px;
        background:linear-gradient(135deg,#16a34a,#22c55e);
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
        background:linear-gradient(135deg,#b45309,#f59e0b);
        color:#000; font-size:13px; font-weight:700; letter-spacing:.3px;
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
        background:linear-gradient(135deg,#b45309,#f59e0b);
        color:#000; font-size:14px; font-weight:700;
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
    const catalog  = FORMAL[gender] || FORMAL.men;
    const items    = catalog[category] || catalog.default;
    // If a skin tone is set, lead with its curated palette; otherwise use colour pairings.
    const colors   = (skin && SKIN_TONE_PALETTES[skin]) || complementaryColors(color);
    const done     = getDoneItems();
    const missing  = getMissing(gender);
    const checklist= OUTFIT_CHECKLIST[gender] || OUTFIT_CHECKLIST.men;
    const doneCount= checklist.filter((c) => done[c]).length;
    const pct      = Math.round((doneCount / checklist.length) * 100);
    const summary  = outfitSummary(gender);
    const catLabel = category === "default" ? "clothing item" : category;
    const budgetLabel = BUDGETS.find((b) => b.id === budget)?.label || "";
    const isMen    = gender === "men";

    let panel = document.getElementById("fitza-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "fitza-panel";
      document.body.appendChild(panel);
    }

    panel.innerHTML = `
      <div class="fitza-head">
        <div class="fitza-head-left">
          <span class="fitza-logo">✦ FITZA AI</span>
          <span class="fitza-event-badge">★ Formal Event Edition</span>
        </div>
        <div class="fitza-head-actions">
          <button class="fitza-prefs-btn" id="fitza-reset-prefs" title="Change preferences">
            ${skin ? `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${SKIN_TONES.find(s=>s.id===skin)?.hex || '#888'};vertical-align:middle;margin-right:4px"></span>` : ""}${isMen ? "👔" : "👗"} ${budgetLabel}
          </button>
          <button class="fitza-x" id="fitza-close-btn">✕</button>
        </div>
      </div>

      ${doneCount > 0 ? `
      <div class="fitza-progress">
        <div class="fitza-progress-track">
          <div class="fitza-progress-fill" style="width:${pct}%"></div>
        </div>
        <span class="fitza-progress-label">${doneCount} of ${checklist.length} done</span>
      </div>` : ""}

      <div class="fitza-body">
        <span class="fitza-tag">Formal Outfit Match</span>

        <p class="fitza-title">
          ${summary
            ? `You already have <strong>${summary}</strong>. Here is what to add next:`
            : `You are looking at a <strong>${catLabel}</strong>${color ? ` in <strong>${color}</strong>` : ""}.`}
        </p>
        <p class="fitza-sub">
          ${summary
            ? "These pieces will complete your formal look."
            : "Here are the pieces that go well with it for a complete formal look:"}
        </p>

        <div class="fitza-items">
          ${items.map((s, i) => {
            const matchColor = colors[i] || null;
            const url = searchUrl(s.query, matchColor, budget);
            return `
              <a href="${url}" target="_blank" rel="noopener" class="fitza-item">
                <span class="fitza-num">${i + 1}</span>
                <span class="fitza-info">
                  <span class="fitza-name">${s.label}</span>
                  ${matchColor ? `<span class="fitza-hint">in ${matchColor}, goes well with ${color || "this item"}</span>` : ""}
                </span>
              </a>`;
          }).join("")}
        </div>

        <div class="fitza-action-row">
          <button class="fitza-accept-btn" id="fitza-accept-btn">
            ✓ Accept
          </button>
          <button class="fitza-decline-btn" id="fitza-decline-btn">
            ✕ Decline
          </button>
        </div>

        <p class="fitza-note">
          Suggestions are tailored for formal events. Budget: ${budgetLabel}. Click any item to search on Amazon.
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
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
      setTimeout(showPanel, 320);
    });

    document.getElementById("fitza-accept-btn").addEventListener("click", () => {
      markDone(category, color, title);
      showConfirmed(panel, gender, category, color);
    });

    document.getElementById("fitza-decline-btn").addEventListener("click", () => {
      panel.classList.remove("fitza-open");
      panel.classList.add("fitza-close");
    });

    // ── Watch for colour selector changes (works on all supported sites) ──
    const colorNode = ADAPTER.watchColorNode?.();
    if (colorNode) {
      new MutationObserver(() => {
        const prefs2 = getPrefs();
        if (prefs2.gender && prefs2.budget) renderPanel(prefs2.gender, prefs2.budget, prefs2.skin);
      }).observe(colorNode, { childList: true, subtree: true, characterData: true });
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
