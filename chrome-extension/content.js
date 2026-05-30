(function () {
  "use strict";

  // ── Site adapter ────────────────────────────────────────────────────────────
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

  // ── Preference storage ───────────────────────────────────────────────────────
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

  // ── Color identification ────────────────────────────────────────────────────
  // Compound colors listed BEFORE their components so longer matches win.
  // Array is scanned in order — first match wins.
  const COLOR_LIST = [
    // 3-word compounds
    "dark dusty rose","light dusty rose","deep dusty blue",
    // 2-word compounds
    "dusty rose","dusty pink","dusty blue","dusty lavender","dusty mauve",
    "midnight blue","midnight navy","midnight black",
    "dark navy","dark blue","dark grey","dark gray","dark green","dark red","dark brown","dark purple","dark olive",
    "light blue","light grey","light gray","light pink","light green","light brown","light lavender",
    "forest green","olive green","hunter green","army green","bottle green",
    "mint green","sage green","emerald green","jade green","kelly green",
    "sky blue","powder blue","baby blue","ice blue","royal blue","cobalt blue","slate blue","steel blue","denim blue","electric blue","cornflower blue","peacock blue",
    "rose gold","champagne gold","pale gold","warm gold",
    "dusty rose","blush pink","hot pink","baby pink","pale pink","rose pink","millennial pink",
    "burnt orange","deep orange","rust orange",
    "burnt sienna","terracotta orange",
    "wine red","blood red","brick red","cherry red","fire red",
    "deep purple","soft purple","warm purple","dusty purple",
    "charcoal grey","charcoal gray","ash grey","ash gray","slate grey","slate gray",
    "cognac brown","chocolate brown","coffee brown","warm brown","camel brown","dark brown","medium brown",
    "warm white","off white","pearl white","bright white","antique white","soft white",
    "cool grey","warm grey","cool gray","warm gray",
    "hot pink","blush rose","pale rose",
    // Single-word colors — more comprehensive list
    "black","white","grey","gray","navy","blue","red","green","brown",
    "beige","tan","cream","pink","purple","burgundy","ivory","champagne",
    "gold","silver","charcoal","camel","coral","teal","rose","mauve",
    "maroon","olive","khaki","lavender","lilac","violet","indigo",
    "orange","yellow","turquoise","aqua","cyan","magenta","fuchsia",
    "ecru","nude","blush","sage","mint","rust","terracotta","copper",
    "cognac","mocha","coffee","chocolate","chestnut","walnut","hazel",
    "scarlet","crimson","ruby","cherry","wine","merlot","claret",
    "cobalt","sapphire","denim","slate","steel","periwinkle",
    "emerald","jade","forest","hunter","bottle","khaki",
    "amber","ochre","mustard","saffron","honey","straw",
    "peach","apricot","melon","salmon",
    "plum","mulberry","raspberry","cranberry","eggplant",
    "pewter","bronze","gunmetal","platinum","taupe",
    "caramel","butterscotch","toffee","sand","stone","clay",
  ];

  // Maps detected display name → canonical key used for COLOR_PAIRINGS lookup
  const COLOR_CANONICAL = {
    // greys
    "light grey":"grey","light gray":"grey","dark grey":"charcoal","dark gray":"charcoal",
    "charcoal grey":"charcoal","charcoal gray":"charcoal","ash grey":"grey","ash gray":"grey",
    "cool grey":"grey","warm grey":"grey","cool gray":"grey","warm gray":"grey",
    "slate grey":"grey","slate gray":"grey","slate":"grey",
    "pewter":"grey","gunmetal":"charcoal","platinum":"silver","taupe":"beige","stone":"beige",
    // blues
    "midnight blue":"navy","dark navy":"navy","dark blue":"navy","midnight navy":"navy",
    "cobalt blue":"blue","cobalt":"blue","electric blue":"blue",
    "sky blue":"blue","powder blue":"blue","baby blue":"blue","ice blue":"blue",
    "light blue":"blue","dusty blue":"blue","denim blue":"blue","peacock blue":"teal",
    "royal blue":"blue","steel blue":"blue","steel":"blue","cornflower blue":"blue",
    "denim":"blue","slate blue":"blue","periwinkle":"blue","indigo":"navy",
    "sapphire":"blue","midnight black":"black",
    // greens
    "forest green":"green","hunter green":"green","bottle green":"green","kelly green":"green",
    "army green":"olive","dark olive":"olive","khaki green":"olive","sage green":"sage",
    "mint green":"mint","olive green":"olive","emerald green":"green",
    "jade green":"green","jade":"green","emerald":"green","forest":"green",
    "hunter":"green","bottle":"green","army":"olive","khaki":"olive",
    "dark green":"green",
    // reds / pinks / roses
    "dark red":"burgundy","wine red":"burgundy","blood red":"red","brick red":"burgundy",
    "cherry red":"red","fire red":"red","scarlet":"red","crimson":"red","ruby":"red",
    "cherry":"red","wine":"burgundy","merlot":"burgundy","claret":"burgundy","maroon":"burgundy",
    "dusty rose":"rose","rose pink":"rose","blush rose":"rose","pale rose":"rose",
    "blush pink":"pink","hot pink":"pink","baby pink":"pink","pale pink":"pink",
    "millennial pink":"pink","dusty pink":"pink","dusty mauve":"mauve",
    "light dusty rose":"rose","dark dusty rose":"rose","deep dusty blue":"navy",
    "raspberry":"burgundy","cranberry":"burgundy","mulberry":"burgundy","eggplant":"purple",
    "plum":"purple","blush":"pink","burnt orange":"orange","deep orange":"orange","rust orange":"orange",
    "rust":"brown","terracotta":"brown","terracotta orange":"brown","burnt sienna":"brown",
    "coral":"coral","salmon":"coral","peach":"pink","apricot":"pink","melon":"pink",
    // purples / lavenders
    "deep purple":"purple","soft purple":"purple","warm purple":"purple","dusty purple":"purple",
    "lavender":"purple","lilac":"purple","violet":"purple","dusty lavender":"purple",
    // browns / neutrals
    "cognac brown":"brown","chocolate brown":"brown","coffee brown":"brown",
    "warm brown":"brown","camel brown":"camel","dark brown":"brown","medium brown":"brown",
    "light brown":"brown","chestnut":"brown","walnut":"brown","hazel":"brown",
    "cognac":"brown","mocha":"brown","coffee":"brown","chocolate":"brown",
    "caramel":"brown","butterscotch":"brown","toffee":"brown",
    "copper":"brown","bronze":"gold","amber":"gold","ochre":"gold","mustard":"gold",
    "saffron":"gold","honey":"gold","straw":"gold",
    // whites / ivories
    "warm white":"white","off white":"white","antique white":"ivory","soft white":"white",
    "pearl white":"white","bright white":"white","ecru":"ivory","cream":"ivory","nude":"ivory","sand":"beige",
    "clay":"beige",
    // golds
    "rose gold":"gold","champagne gold":"champagne","pale gold":"gold","warm gold":"gold",
    // misc
    "turquoise":"teal","aqua":"teal","cyan":"teal","fuchsia":"pink","magenta":"pink",
    "midnight blue":"navy","pewter":"grey","gunmetal":"charcoal",
  };

  const COLOR_PAIRINGS = {
    black:     ["white","ivory","grey","camel","burgundy","champagne"],
    white:     ["navy","black","grey","camel","dusty rose","burgundy"],
    grey:      ["white","navy","black","burgundy","camel","ivory"],
    charcoal:  ["white","ivory","light blue","camel","rose"],
    navy:      ["white","ivory","grey","camel","champagne","light blue"],
    blue:      ["white","grey","khaki","tan","beige","camel"],
    ivory:     ["navy","black","camel","champagne","grey","burgundy"],
    champagne: ["navy","black","burgundy","ivory","gold","rose"],
    burgundy:  ["grey","navy","white","ivory","camel","champagne"],
    camel:     ["white","navy","black","grey","burgundy","ivory"],
    brown:     ["beige","ivory","cream","olive","tan","camel"],
    red:       ["white","navy","black","grey","ivory"],
    pink:      ["grey","white","navy","beige","ivory","champagne"],
    rose:      ["grey","ivory","navy","champagne","white"],
    mauve:     ["grey","ivory","champagne","navy","white"],
    green:     ["white","beige","khaki","brown","camel"],
    olive:     ["white","camel","brown","ivory","tan"],
    sage:      ["white","ivory","camel","blush","grey"],
    mint:      ["white","navy","grey","blush","ivory"],
    teal:      ["white","navy","ivory","grey","camel"],
    gold:      ["black","navy","ivory","white","burgundy"],
    silver:    ["black","navy","grey","white","ivory"],
    purple:    ["white","grey","ivory","camel","black"],
    orange:    ["white","navy","black","grey","brown"],
    coral:     ["white","navy","grey","ivory","camel"],
    beige:     ["white","navy","brown","camel","burgundy"],
    tan:       ["white","navy","brown","camel","ivory"],
  };

  function detectCategory(text) {
    const lower = text.toLowerCase();
    for (const [cat, kws] of Object.entries(CATEGORIES))
      if (kws.some((kw) => lower.includes(kw))) return cat;
    return "default";
  }

  // Returns the matched display string, or null. Compound colors matched first.
  function detectColor(text) {
    if (!text) return null;
    const lower = text.toLowerCase().replace(/[^a-z\s]/g, " ");
    for (const c of COLOR_LIST) {
      // Whole-word boundary check so "red" doesn't match "shredded"
      const re = new RegExp(`(?:^|\\s)${c.replace(/\s+/g, "\\s+")}(?:\\s|$)`);
      if (re.test(lower)) return c;
    }
    return null;
  }

  // Map a display color name to the canonical key used in COLOR_PAIRINGS
  function normalizeColor(color) {
    return COLOR_CANONICAL[color] || color;
  }

  // Convert rgb(r,g,b) CSS color → nearest named color string
  function cssColorToName(cssColor) {
    const m = cssColor.match(/rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)/);
    if (!m) return null;
    const r = +m[1] / 255, g = +m[2] / 255, b = +m[3] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const s = max === min ? 0 : l < 0.5 ? (max - min) / (max + min) : (max - min) / (2 - max - min);
    if (l < 0.10) return "black";
    if (l > 0.90 && s < 0.12) return "white";
    if (s < 0.10) {
      if (l < 0.30) return "charcoal";
      if (l < 0.55) return "grey";
      return "light grey";
    }
    let h = 0;
    if (max !== min) {
      const d = max - min;
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    h = Math.round(h * 360);
    if (h < 15  || h >= 345) return l > 0.65 ? "pink"    : "red";
    if (h < 25)               return l > 0.55 ? "peach"   : "brown";
    if (h < 45)               return l > 0.65 ? "peach"   : "orange";
    if (h < 65)               return l > 0.60 ? "gold"    : "mustard";
    if (h < 80)               return "olive";
    if (h < 150)              return l > 0.65 ? "mint"    : "green";
    if (h < 175)              return "teal";
    if (h < 195)              return l > 0.65 ? "light blue" : "blue";
    if (h < 230)              return l > 0.50 ? "sky blue"  : "blue";
    if (h < 255)              return "navy";
    if (h < 280)              return "purple";
    if (h < 310)              return l > 0.65 ? "lavender"  : "purple";
    if (h < 330)              return l > 0.65 ? "pink"      : "mauve";
    return "rose";
  }

  // Try to read color from the active/selected color swatch in the DOM
  function detectColorFromSwatch() {
    const swatchSelectors = [
      "[aria-selected='true']",
      "[class*='selected'][class*='color']",
      "[class*='active'][class*='color']",
      "[class*='swatch'][class*='selected']",
      "[class*='color-swatch'][class*='active']",
      "[class*='ColorSwatch'][class*='selected']",
      "[data-selected='true'][class*='swatch']",
    ];
    for (const sel of swatchSelectors) {
      for (const el of document.querySelectorAll(sel)) {
        // Prefer aria-label / title text first
        const label = el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("data-color") || "";
        if (label) {
          const found = detectColor(label);
          if (found) return found;
        }
        // Fall back to background-color CSS
        const bg = el.style?.backgroundColor || window.getComputedStyle(el).backgroundColor;
        if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
          const named = cssColorToName(bg);
          if (named) return named;
        }
      }
    }
    return null;
  }

  // Try JSON-LD structured data (Product schema) for a color field
  function detectColorFromStructuredData() {
    for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const parsed = JSON.parse(el.textContent);
        const nodes  = Array.isArray(parsed) ? parsed : [parsed];
        for (const node of nodes) {
          const candidates = [
            node.color,
            node.offers?.color,
            node.hasVariant?.color,
          ].filter(Boolean);
          for (const val of candidates) {
            const found = detectColor(String(val));
            if (found) return found;
          }
        }
      } catch { /* skip malformed JSON */ }
    }
    return null;
  }

  function complementaryColors(color) {
    if (!color) return ["black","white","navy"];
    const key = normalizeColor(color);
    return COLOR_PAIRINGS[key] || COLOR_PAIRINGS[COLOR_CANONICAL[key]] || ["black","white","navy"];
  }

  function searchUrl(query, color, budgetId) {
    const q = color ? `${color} ${query}` : query;
    return ADAPTER.searchUrl(q, budgetId);
  }

  function getProductInfo() {
    const title      = ADAPTER.getTitle();
    const breadcrumb = ADAPTER.getBreadcrumb();
    const adapterColor = ADAPTER.getColor();
    const fullText   = `${title} ${breadcrumb}`;

    // Priority chain: adapter DOM selector → structured data → swatch CSS → full text scan
    let color = null;
    if (adapterColor) color = detectColor(adapterColor) || adapterColor.toLowerCase().trim();
    if (!color)       color = detectColorFromStructuredData();
    if (!color)       color = detectColorFromSwatch();
    if (!color)       color = detectColor(fullText);

    return {
      title,
      category: detectCategory(fullText),
      color,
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
    const done = getDoneItems();
    const list = OUTFIT_CHECKLIST[gender] || OUTFIT_CHECKLIST.men;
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

  // ── Toast notification ──────────────────────────────────────────────────────
  function showToast(msg) {
    let toast = document.getElementById("fitza-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "fitza-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.remove("fitza-toast-hide");
    toast.classList.add("fitza-toast-show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.classList.remove("fitza-toast-show");
      toast.classList.add("fitza-toast-hide");
    }, 2800);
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
        background:#050f14; color:#fff;
        font-family:Arial,Helvetica,sans-serif; font-size:14px;
        z-index:2147483647;
        box-shadow:-6px 0 32px rgba(0,0,0,.7);
        border-left:1px solid rgba(34,211,238,.15);
        transform:translateX(100%);
        transition:transform .3s cubic-bezier(.4,0,.2,1);
        overflow-y:auto; display:flex; flex-direction:column;
      }
      #fitza-panel.fitza-open  { transform:translateX(0); }
      #fitza-panel.fitza-close { transform:translateX(100%); }

      .fitza-head {
        display:flex; align-items:center; justify-content:space-between;
        padding:16px 20px; background:#071820;
        border-bottom:1px solid rgba(34,211,238,.12);
        position:sticky; top:0; z-index:1;
      }
      .fitza-head-left { display:flex; flex-direction:column; gap:2px; }
      .fitza-logo { font-size:14px; font-weight:700; letter-spacing:1.5px; color:#22d3ee; }
      .fitza-event-badge {
        font-size:10px; font-weight:600; text-transform:uppercase;
        letter-spacing:.8px; color:#67e8f9;
      }
      .fitza-head-actions { display:flex; align-items:center; gap:8px; }
      .fitza-prefs-btn {
        background:none; border:1px solid rgba(34,211,238,.2);
        color:rgba(255,255,255,.5); font-size:11px; cursor:pointer;
        padding:3px 8px; border-radius:4px; transition:all .15s;
      }
      .fitza-prefs-btn:hover { color:#22d3ee; border-color:rgba(34,211,238,.5); }
      .fitza-x {
        background:none; border:none; color:rgba(255,255,255,.4);
        font-size:18px; cursor:pointer; padding:4px 6px;
        border-radius:4px; transition:color .15s; line-height:1;
      }
      .fitza-x:hover { color:#22d3ee; }

      /* ── Progress bar ── */
      .fitza-progress {
        padding:10px 20px 0;
        display:flex; align-items:center; gap:8px;
      }
      .fitza-progress-track {
        flex:1; height:4px; background:rgba(255,255,255,.1); border-radius:2px; overflow:hidden;
      }
      .fitza-progress-fill { height:100%; background:#22d3ee; border-radius:2px; transition:width .4s; }
      .fitza-progress-label { font-size:10px; color:rgba(34,211,238,.6); white-space:nowrap; }

      /* ── Body ── */
      .fitza-body { padding:18px 20px; flex:1; }
      .fitza-tag {
        display:inline-block; font-size:10px; font-weight:700;
        text-transform:uppercase; letter-spacing:.8px;
        color:#22d3ee; background:rgba(34,211,238,.1);
        border:1px solid rgba(34,211,238,.3);
        border-radius:99px; padding:3px 10px; margin-bottom:12px;
      }
      .fitza-title { font-size:14px; font-weight:600; color:#fff; margin-bottom:3px; }
      .fitza-sub   { font-size:12px; color:rgba(255,255,255,.5); margin-bottom:16px; line-height:1.5; }

      /* ── Item list ── */
      .fitza-items { display:flex; flex-direction:column; gap:10px; }
      .fitza-item {
        padding:12px 13px;
        background:rgba(34,211,238,.04);
        border:1px solid rgba(34,211,238,.1);
        border-radius:12px;
        transition:background .15s, border-color .15s;
      }
      .fitza-item:hover { background:rgba(34,211,238,.09); border-color:rgba(34,211,238,.3); }
      .fitza-item.fitza-item-accepted {
        background:rgba(34,211,238,.08);
        border-color:rgba(34,211,238,.45);
        opacity:.75;
      }
      .fitza-item-top {
        display:flex; align-items:center; gap:11px; margin-bottom:10px;
      }
      .fitza-num {
        font-size:11px; font-weight:700; color:#22d3ee;
        min-width:22px; height:22px;
        display:flex; align-items:center; justify-content:center;
        background:rgba(34,211,238,.12); border-radius:50%; flex-shrink:0;
      }
      .fitza-info  { flex:1; min-width:0; }
      .fitza-name  { font-size:13px; font-weight:600; color:#fff; }
      .fitza-hint  { font-size:11px; color:#67e8f9; margin-top:2px; opacity:.85; }

      /* ── Per-item action row ── */
      .fitza-item-actions {
        display:grid; grid-template-columns:1fr auto; gap:8px;
      }
      .fitza-shop-link {
        display:flex; align-items:center; justify-content:center; gap:5px;
        padding:8px 10px;
        background:rgba(34,211,238,.08);
        border:1px solid rgba(34,211,238,.2);
        border-radius:8px;
        color:#67e8f9; font-size:12px; font-weight:600;
        text-decoration:none;
        transition:background .15s, border-color .15s;
      }
      .fitza-shop-link:hover { background:rgba(34,211,238,.16); border-color:rgba(34,211,238,.45); color:#22d3ee; }
      .fitza-item-accept {
        display:flex; align-items:center; justify-content:center; gap:5px;
        padding:8px 14px;
        background:linear-gradient(135deg,#0891b2,#22d3ee);
        color:#000; font-size:12px; font-weight:700; letter-spacing:.3px;
        border:none; border-radius:8px; cursor:pointer;
        transition:opacity .15s, transform .1s;
        white-space:nowrap;
      }
      .fitza-item-accept:hover { opacity:.88; transform:scale(1.02); }
      .fitza-item-accept:active { transform:scale(.97); }
      .fitza-item-accept.fitza-accepted-state {
        background:rgba(34,211,238,.15);
        color:#22d3ee; cursor:default;
        border:1px solid rgba(34,211,238,.3);
        transform:none !important;
      }

      /* ── Done confirmation ── */
      .fitza-confirmed {
        display:flex; flex-direction:column; align-items:center;
        justify-content:center; padding:32px 20px; text-align:center; gap:12px;
      }
      .fitza-check-icon {
        width:52px; height:52px; border-radius:50%;
        background:rgba(34,211,238,.12); border:2px solid #22d3ee;
        display:flex; align-items:center; justify-content:center;
        font-size:24px;
      }
      .fitza-confirmed h3 { font-size:15px; font-weight:700; margin:0; }
      .fitza-confirmed p  { font-size:12px; color:rgba(255,255,255,.5); margin:0; line-height:1.5; }
      .fitza-missing {
        width:100%; margin-top:4px;
        background:rgba(34,211,238,.05); border:1px solid rgba(34,211,238,.15);
        border-radius:10px; padding:12px 14px;
      }
      .fitza-missing p { font-size:11px; color:rgba(255,255,255,.5); margin:0 0 8px; }
      .fitza-missing-list { display:flex; flex-wrap:wrap; gap:6px; }
      .fitza-missing-chip {
        font-size:11px; font-weight:600; text-transform:capitalize;
        padding:3px 10px; border-radius:99px;
        background:rgba(34,211,238,.1); border:1px solid rgba(34,211,238,.25);
        color:#22d3ee;
      }

      /* ── Footer note ── */
      .fitza-note {
        font-size:10px; color:rgba(255,255,255,.25);
        margin-top:18px; line-height:1.6;
        padding-top:14px; border-top:1px solid rgba(34,211,238,.08);
      }

      /* ── Fitza inject button ── */
      #fitza-btn {
        width:100%; margin-top:10px; padding:11px 16px;
        background:linear-gradient(135deg,#0891b2,#22d3ee);
        color:#000; font-size:13px; font-weight:700; letter-spacing:.3px;
        border:none; border-radius:8px; cursor:pointer;
        display:flex; align-items:center; justify-content:center; gap:8px;
        transition:opacity .15s;
      }
      #fitza-btn:hover { opacity:.88; }

      /* ── Onboarding modal ── */
      #fitza-modal-overlay {
        position:fixed; inset:0; z-index:2147483646;
        background:rgba(0,0,0,.75); backdrop-filter:blur(4px);
        display:flex; align-items:center; justify-content:center;
      }
      #fitza-modal {
        width:340px; background:#071820; border:1px solid rgba(34,211,238,.2);
        border-radius:18px; padding:28px 24px; color:#fff;
        font-family:Arial,Helvetica,sans-serif;
        box-shadow:0 24px 64px rgba(0,0,0,.7);
      }
      #fitza-modal h2 { font-size:17px; font-weight:700; margin:0 0 6px; color:#22d3ee; }
      #fitza-modal .fitza-modal-sub { font-size:13px; color:rgba(255,255,255,.5); margin-bottom:22px; }
      .fitza-modal-section { margin-bottom:20px; }
      .fitza-modal-section label {
        font-size:12px; font-weight:600; color:#22d3ee;
        text-transform:uppercase; letter-spacing:.6px; display:block; margin-bottom:8px;
      }
      .fitza-toggle-group { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      .fitza-toggle {
        padding:10px 8px; border-radius:8px; border:1px solid rgba(34,211,238,.15);
        background:rgba(34,211,238,.04); color:rgba(255,255,255,.7);
        cursor:pointer; text-align:center; font-size:13px; font-weight:600;
        transition:all .15s; user-select:none;
      }
      .fitza-toggle:hover { border-color:rgba(34,211,238,.4); color:#fff; }
      .fitza-toggle.selected {
        background:rgba(34,211,238,.12); border-color:#22d3ee; color:#22d3ee;
      }
      .fitza-budget-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      .fitza-modal-confirm {
        width:100%; margin-top:6px; padding:12px;
        background:linear-gradient(135deg,#0891b2,#22d3ee);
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
      .fitza-skin-option:hover .fitza-skin-swatch { transform:scale(1.12); }
      .fitza-skin-option.selected .fitza-skin-swatch {
        border-color:#22d3ee;
        box-shadow:0 0 0 3px rgba(34,211,238,.3);
      }
      .fitza-skin-lbl {
        font-size:10px; color:rgba(255,255,255,.45);
        transition:color .15s;
      }
      .fitza-skin-option.selected .fitza-skin-lbl { color:#22d3ee; }
      .fitza-skin-optional {
        font-size:10px; color:rgba(255,255,255,.3);
        margin-top:-6px; margin-bottom:2px;
      }

      /* ── Toast ── */
      #fitza-toast {
        position:fixed; bottom:80px; left:50%; transform:translateX(-50%) translateY(20px);
        background:#071820; border:1px solid rgba(34,211,238,.4);
        color:#22d3ee; font-family:Arial,Helvetica,sans-serif;
        font-size:12px; font-weight:600;
        padding:9px 18px; border-radius:99px;
        box-shadow:0 4px 20px rgba(0,0,0,.5);
        z-index:2147483647; pointer-events:none;
        opacity:0; transition:opacity .25s, transform .25s;
      }
      #fitza-toast.fitza-toast-show {
        opacity:1; transform:translateX(-50%) translateY(0);
      }
      #fitza-toast.fitza-toast-hide {
        opacity:0; transform:translateX(-50%) translateY(20px);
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
    const summary     = outfitSummary(gender);
    const catLabel    = category === "default" ? "clothing item" : category;
    const budgetLabel = BUDGETS.find((b) => b.id === budget)?.label || "";
    const isMen       = gender === "men";

    let panel = document.getElementById("fitza-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "fitza-panel";
      document.body.appendChild(panel);
    }

    // Build per-item HTML with individual accept buttons
    const itemsHtml = items.map((s, i) => {
      const matchColor = colors[i] || null;
      const url = searchUrl(s.query, matchColor, budget);
      return `
        <div class="fitza-item" data-item-idx="${i}">
          <div class="fitza-item-top">
            <span class="fitza-num">${i + 1}</span>
            <span class="fitza-info">
              <span class="fitza-name">${s.label}</span>
              ${matchColor ? `<span class="fitza-hint">in ${matchColor}${color ? `, pairs with ${color}` : ""}</span>` : ""}
            </span>
          </div>
          <div class="fitza-item-actions">
            <a href="${url}" target="_blank" rel="noopener" class="fitza-shop-link">
              🛍 Shop on ${ADAPTER.name}
            </a>
            <button class="fitza-item-accept" data-item-idx="${i}" data-url="${url}" data-label="${s.label}">
              ✓ Add to Cart
            </button>
          </div>
        </div>`;
    }).join("");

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
            : "Here are the pieces that complete a formal look — click Add to Cart on any item:"}
        </p>

        <div class="fitza-items">${itemsHtml}</div>

        <p class="fitza-note">
          Suggestions are tailored for formal events. Budget: ${budgetLabel}. "Add to Cart" opens a search tab — pick your item and add it from there.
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

    // Per-item accept buttons
    panel.querySelectorAll(".fitza-item-accept").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const idx  = parseInt(btn.dataset.itemIdx, 10);
        const url  = btn.dataset.url;
        const label = btn.dataset.label;
        const card  = panel.querySelector(`.fitza-item[data-item-idx="${idx}"]`);

        // Open search results in a new tab so user can pick & add to cart
        window.open(url, "_blank", "noopener");

        // Visual confirmation on this card
        btn.textContent = "✓ Opening…";
        btn.classList.add("fitza-accepted-state");
        btn.disabled = true;
        if (card) card.classList.add("fitza-item-accepted");

        showToast(`Opening ${label} — add it to your cart in the new tab`);

        // Mark this category as part of the outfit
        markDone(category, color, title);
      });
    });

    // Watch for colour selector changes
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
        <div class="fitza-missing" style="border-color:rgba(34,211,238,.35)">
          <p style="color:#22d3ee;font-weight:700">Your formal outfit is complete. You are all set!</p>
        </div>`}
      </div>`;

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
    btn.innerHTML = "✦ Fitza: Build Your Formal Look";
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
