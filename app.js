import { UI_COPY, APPS, BUNDLE_OFFER, MARQUEE_ROWS, CATEGORIES, TESTIMONIALS, FAQS } from './data.js';
import { submitLicenseOrder } from './supabase.js';

const ALL_PRODUCTS = [...APPS, BUNDLE_OFFER];

const SVG_ICONS = {
  bundle: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,
  film: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  shield: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  target: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.2" fill="#FFFFFF"/></svg>`,
  layers: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  timer: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/></svg>`,
  lock: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
  mic: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/></svg>`,
  spark: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3z"/></svg>`,
  code: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#111111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  db: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#18A54B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/></svg>`,
  sheet: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1A4FD6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>`,
  zap: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#E85D2A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  cpu: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#514CE8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>`
};

const STAR_SVG = `<svg class="star-icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;

// Default language is English ('en')
let currentLang = 'en';
let activeTestimonialIndex = 0;
let activeProduct = APPS[0];

function t() {
  return UI_COPY[currentLang];
}

function getLocalizedProduct(product) {
  const loc = product.locales[currentLang];
  return {
    ...product,
    displayName: currentLang === 'id' && product.nameId ? product.nameId : product.name,
    ...loc
  };
}

function getProductById(id) {
  return ALL_PRODUCTS.find((p) => p.id === id) || APPS[0];
}

/* ==========================================================================
   1. HERO CURVED CLOTHESLINE (Smooth Endless Bezier Tracking + Gentle Sway)
   ========================================================================== */

let clotheslineDeck = [];
let clotheslineNodes = [];

function initClothesline() {
  const container = document.getElementById('clothesline-cards');
  const layer = document.getElementById('clothesline-layer');
  if (!container || !layer) return;

  clotheslineDeck = [
    APPS[0], // YouTube AutoFlow
    APPS[1], // MailNest
    APPS[6], // LokaMeter (SME Location Lab)
    APPS[5], // Jakarta AI Traffic (Live AI Lab)
    APPS[3], // Tuntas
    APPS[2], // FocusLife
    APPS[4]  // Monetra
  ];

  clotheslineNodes = clotheslineDeck.map((app, idx) => {
    const anchor = document.createElement('div');
    anchor.className = 'clothesline-card-anchor';

    const sway = document.createElement('div');
    sway.className = 'clothesline-card-sway';
    sway.style.animationDelay = `${(idx * -0.75).toFixed(2)}s`;

    const pin = document.createElement('span');
    pin.className = 'card-pin';
    pin.setAttribute('aria-hidden', 'true');

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'hero-product-card';
    card.addEventListener('click', () => openProductModal(app.id));

    sway.appendChild(pin);
    sway.appendChild(card);
    anchor.appendChild(sway);
    container.appendChild(anchor);

    return { anchor, card, app, baseOffset: idx / clotheslineDeck.length };
  });

  renderClotheslineContent();

  function getCurvePoint(normX, width, height) {
    const x = normX * width;
    const u = (normX - 0.5) * 2;
    const sagBottom = height * 0.31;
    const edgeTop = height * 0.08;
    const y = sagBottom - (sagBottom - edgeTop) * (u * u);
    const dyDu = -2 * (sagBottom - edgeTop) * u;
    const dxDu = width * 0.5;
    const angleRad = Math.atan2(dyDu, dxDu);
    const angleDeg = (angleRad * 180) / Math.PI;
    return { x, y, angleDeg };
  }

  let paused = false;
  layer.addEventListener('mouseenter', () => {
    paused = true;
  });
  layer.addEventListener('mouseleave', () => {
    paused = false;
  });

  let progress = 0;
  let lastTime = performance.now();
  const speed = 0.024;

  function renderFrame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    if (!paused) {
      progress = (progress + dt * speed) % 1;
    }

    const width = layer.clientWidth || window.innerWidth;
    const height = layer.clientHeight || 465;

    for (const item of clotheslineNodes) {
      const p = (item.baseOffset + progress) % 1;
      const normX = -0.18 + p * 1.36;
      const { x, y, angleDeg } = getCurvePoint(normX, width, height);
      item.anchor.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + 10).toFixed(1)}px, 0) rotate(${(angleDeg * 0.72).toFixed(2)}deg)`;
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
}

function renderClotheslineContent() {
  for (const item of clotheslineNodes) {
    const p = getLocalizedProduct(item.app);
    item.card.setAttribute('aria-label', `${p.displayName} — ${p.category}`);
    item.card.innerHTML = `
      <div class="hero-card-well">
        <img src="${p.icon}" alt="${p.displayName} icon" width="72" height="72" />
      </div>
      <div class="hero-card-name">${p.displayName}</div>
      <div class="hero-card-cat">${p.category}</div>
      <div class="hero-card-rating">
        ${p.isResearch ? '<span class="nav-live-dot" aria-hidden="true"></span>' : STAR_SVG}
        <span>${p.rating} · ${p.priceShort}</span>
      </div>
    `;
  }
}

/* ==========================================================================
   2. SECTION 3 — 3-ROW INFINITE MARQUEE
   ========================================================================== */

function initTopMarquee() {
  const stack = document.getElementById('marquee-stack');
  if (!stack) return;

  MARQUEE_ROWS.forEach((items, rowIdx) => {
    const row = document.createElement('div');
    row.className = `marquee-row ${rowIdx === 1 ? 'marquee-row-right' : 'marquee-row-left'}`;

    const track = document.createElement('div');
    track.className = 'marquee-track';

    const repeated = [...items, ...items, ...items, ...items];
    repeated.forEach((entry) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'marquee-chip';
      btn.setAttribute('aria-label', `Open details for ${entry.label}`);

      const iconHtml = entry.icon
        ? `<img src="${entry.icon}" alt="" width="58" height="58" />`
        : SVG_ICONS[entry.svg] || SVG_ICONS.spark;

      btn.innerHTML = `
        <span class="best-chip-icon-box" style="background:${entry.bg}">${iconHtml}</span>
        <span class="marquee-chip-label">${entry.label}</span>
      `;
      btn.addEventListener('click', () => openProductModal(entry.appId));
      track.appendChild(btn);
    });

    row.appendChild(track);
    stack.appendChild(row);
  });
}

/* ==========================================================================
   3. SECTION 4 — POPULAR CATEGORIES + LIVE SEARCH
   ========================================================================== */

let renderSearchResultsFn = null;

function renderCategoryMarquee() {
  const track = document.getElementById('category-marquee-track');
  if (!track) return;
  track.innerHTML = '';

  const doubled = [...CATEGORIES, ...CATEGORIES];
  doubled.forEach((cat) => {
    const title = currentLang === 'id' ? cat.titleId : cat.titleEn;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'category-row-card';
    row.setAttribute('aria-label', title);

    const iconsHtml = cat.icons
      .map((ic) => {
        if (ic.type === 'img') {
          return `<span class="cat-icon-box"><img src="${ic.src}" alt="${ic.alt}" width="40" height="40" /></span>`;
        }
        return `<span class="cat-icon-box" style="background:${ic.bg}">${SVG_ICONS[ic.key] || ''}</span>`;
      })
      .join('');

    row.innerHTML = `
      <span class="category-row-title">${title}</span>
      <span class="category-row-icons">${iconsHtml}</span>
    `;
    row.addEventListener('click', () => openProductModal(cat.appIds[0]));
    track.appendChild(row);
  });
}

function initCategoriesAndSearch() {
  const marqueeWindow = document.getElementById('category-marquee-window');
  const resultsPanel = document.getElementById('search-results-panel');
  const searchInput = document.getElementById('product-search-input');
  const browseBtn = document.getElementById('search-browse-btn');
  const navSearchTrigger = document.getElementById('nav-search-trigger');

  if (!marqueeWindow || !resultsPanel || !searchInput) return;

  renderCategoryMarquee();

  function renderSearchResults(query) {
    const q = query.trim().toLowerCase();
    if (!q) {
      marqueeWindow.hidden = false;
      resultsPanel.hidden = true;
      resultsPanel.innerHTML = '';
      return;
    }

    const matches = ALL_PRODUCTS.filter((p) => {
      const haystack = [
        p.name,
        p.nameId || '',
        p.locales.en.category,
        p.locales.en.tagline,
        p.locales.en.description,
        ...p.locales.en.highlights,
        p.locales.id.category,
        p.locales.id.tagline,
        p.locales.id.description,
        ...p.locales.id.highlights,
        ...p.techTags
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    marqueeWindow.hidden = true;
    resultsPanel.hidden = false;

    if (matches.length === 0) {
      const copy = t().categories;
      resultsPanel.innerHTML = `
        <div class="search-empty-state">
          ${copy.emptyPrefix} "<strong>${escapeHtml(query)}</strong>". ${copy.emptyHint}
        </div>
      `;
      return;
    }

    resultsPanel.innerHTML = '';
    matches.forEach((raw) => {
      const app = getLocalizedProduct(raw);
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'search-result-item';
      const thumbHtml = app.isBundle
        ? `<span class="uf-card-icon" style="background:#111111;width:44px;height:44px;border-radius:10px">${SVG_ICONS.bundle}</span>`
        : `<img src="${app.icon}" alt="${app.displayName} icon" width="44" height="44" style="object-fit:cover" />`;
      item.innerHTML = `
        ${thumbHtml}
        <div class="search-result-meta">
          <div class="search-result-title">${app.displayName}</div>
          <div class="search-result-sub">${app.category} · ${app.tagline}</div>
        </div>
        <div class="search-result-price">${app.priceShort}</div>
      `;
      item.addEventListener('click', () => openProductModal(app.id));
      resultsPanel.appendChild(item);
    });
  }

  renderSearchResultsFn = () => renderSearchResults(searchInput.value);

  searchInput.addEventListener('input', (e) => {
    renderSearchResults(e.target.value);
  });

  browseBtn?.addEventListener('click', () => {
    if (searchInput.value.trim()) {
      searchInput.value = '';
      renderSearchResults('');
    }
    openCatalogModal();
  });

  navSearchTrigger?.addEventListener('click', () => {
    document.getElementById('kategori')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      searchInput.focus();
    }, 450);
  });
}

/* ==========================================================================
   4. SECTION 5 — USER'S FAVORITE & RECENTLY ADDED ASYMMETRIC BENTO
   ========================================================================== */

function createBentoCard(rawProduct, useAddedLabel = false) {
  const product = getLocalizedProduct(rawProduct);
  const footerText = useAddedLabel ? product.addedLabel : product.reviewsLabel;

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'uf-card';
  card.setAttribute('aria-label', `${product.displayName} — ${product.price}`);

  const iconContent = product.isBundle
    ? SVG_ICONS.bundle
    : `<img src="${product.icon}" alt="${product.displayName} icon" width="48" height="48" />`;

  card.innerHTML = `
    <div class="uf-card-top">
      <span class="uf-card-icon" style="background:${product.isBundle ? '#111111' : 'transparent'}">${iconContent}</span>
      <span class="uf-card-badge ${product.isBundle ? 'badge-bundle' : (product.isResearch ? 'badge-lab' : '')}">${product.badge}</span>
    </div>
    <h3 class="uf-card-name">${product.displayName}</h3>
    <div class="uf-card-cat">${product.category}</div>
    <p class="uf-card-desc">${product.tagline}</p>
    <div class="uf-card-footer">
      <span class="uf-rating-pair">${product.isResearch ? '<span class="nav-live-dot" aria-hidden="true"></span>' : STAR_SVG} <span>${product.rating} · ${footerText}</span></span>
      <span class="uf-price-tag">${product.priceShort}</span>
    </div>
  `;

  card.addEventListener('click', () => openProductModal(product.id));
  return card;
}

function renderBentoShowcase() {
  const favWrap = document.getElementById('uf-favorite-cards');
  const recentWrap = document.getElementById('uf-recent-cards');
  if (!favWrap || !recentWrap) return;

  favWrap.innerHTML = '';
  recentWrap.innerHTML = '';

  [APPS[0], APPS[1], APPS[2]].forEach((app) => {
    favWrap.appendChild(createBentoCard(app, false));
  });

  [APPS[6], APPS[5], BUNDLE_OFFER].forEach((item) => {
    recentWrap.appendChild(createBentoCard(item, true));
  });
}

/* ==========================================================================
   5. SECTION 6 — 3D SPHERICAL ICON GLOBE + INTERACTIVE TESTIMONIALS
   ========================================================================== */

function initGlobe3D() {
  const sphere = document.getElementById('globe-sphere');
  if (!sphere) return;

  const globeItems = [
    { type: 'img', src: './assets/farme-digital-logo.png', alt: 'Farme Digital' },
    { type: 'img', src: './assets/youtube-auto-flow.png', alt: 'YouTube AutoFlow' },
    { type: 'img', src: './assets/lokameter.png', alt: 'LokaMeter' },
    { type: 'img', src: './assets/jakarta-ai-traffic.png', alt: 'Jakarta AI Traffic' },
    { type: 'img', src: './assets/focuslife.png', alt: 'FocusLife' },
    { type: 'img', src: './assets/adhd-planner.png', alt: 'Tuntas' },
    { type: 'img', src: './assets/monetra.png', alt: 'Monetra' },
    { type: 'svg', key: 'code' },
    { type: 'svg', key: 'db' },
    { type: 'svg', key: 'sheet' },
    { type: 'svg', key: 'zap' },
    { type: 'img', src: './assets/farme-digital-logo.png', alt: 'Farme Digital' },
    { type: 'img', src: './assets/youtube-auto-flow.png', alt: 'YouTube AutoFlow' },
    { type: 'img', src: './assets/lokameter.png', alt: 'LokaMeter' },
    { type: 'img', src: './assets/jakarta-ai-traffic.png', alt: 'Jakarta AI Traffic' },
    { type: 'img', src: './assets/focuslife.png', alt: 'FocusLife' },
    { type: 'img', src: './assets/adhd-planner.png', alt: 'Tuntas' },
    { type: 'img', src: './assets/monetra.png', alt: 'Monetra' },
    { type: 'svg', key: 'code' },
    { type: 'svg', key: 'db' }
  ];

  const total = globeItems.length;
  const radius = window.innerWidth <= 1120 ? 128 : 162;
  const goldenRatio = (1 + Math.sqrt(5)) / 2;

  globeItems.forEach((item, i) => {
    const theta = (2 * Math.PI * i) / goldenRatio;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / total);

    const rotY = (theta * 180) / Math.PI;
    const rotX = 90 - (phi * 180) / Math.PI;

    const node = document.createElement('div');
    node.className = 'globe-node';
    node.style.transform = `rotateY(${rotY.toFixed(1)}deg) rotateX(${rotX.toFixed(1)}deg) translateZ(${radius}px)`;

    if (item.type === 'img') {
      node.innerHTML = `<img src="${item.src}" alt="${item.alt}" width="34" height="34" />`;
    } else {
      node.innerHTML = SVG_ICONS[item.key] || '';
    }

    sphere.appendChild(node);
  });
}

function renderActiveTestimonial() {
  const quoteText = document.getElementById('active-quote-text');
  const quoteName = document.getElementById('active-quote-name');
  const quoteRole = document.getElementById('active-quote-role');
  const pillsBox = document.getElementById('test-pills-box');
  if (!quoteText || !quoteName || !quoteRole || !pillsBox) return;

  const item = TESTIMONIALS[activeTestimonialIndex];
  quoteText.textContent = currentLang === 'id' ? item.quoteId : item.quoteEn;
  quoteName.textContent = item.name;
  quoteRole.textContent = currentLang === 'id' ? item.roleId : item.roleEn;

  pillsBox.querySelectorAll('.reviewer-pill').forEach((btn) => {
    const idx = Number(btn.dataset.index);
    btn.classList.toggle('is-active', idx === activeTestimonialIndex);
    btn.setAttribute('aria-pressed', idx === activeTestimonialIndex ? 'true' : 'false');
  });
}

function initTestimonials() {
  const pillsBox = document.getElementById('test-pills-box');
  if (!pillsBox) return;

  for (let r = 0; r < 4; r++) {
    const row = document.createElement('div');
    row.className = 'pill-marquee-row';
    const track = document.createElement('div');
    track.className = 'pill-marquee-track';

    const slice = TESTIMONIALS.slice(r * 3, r * 3 + 3);
    const repeated = [...slice, ...slice, ...slice, ...slice];

    repeated.forEach((person) => {
      const personIndex = TESTIMONIALS.indexOf(person);
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'reviewer-pill';
      pill.dataset.index = String(personIndex);
      pill.textContent = person.name;
      pill.addEventListener('click', () => {
        activeTestimonialIndex = personIndex;
        renderActiveTestimonial();
      });
      track.appendChild(pill);
    });

    row.appendChild(track);
    pillsBox.appendChild(row);
  }

  renderActiveTestimonial();
}

/* ==========================================================================
   6. SECTION 7 — ACCESSIBLE FAQ ACCORDION
   ========================================================================== */

function renderFaq() {
  const faqList = document.getElementById('faq-list');
  if (!faqList) return;
  faqList.innerHTML = '';

  FAQS[currentLang].forEach((faq, idx) => {
    const item = document.createElement('div');
    item.className = 'faq-item';
    const answerId = `faq-answer-${idx}`;

    item.innerHTML = `
      <button type="button" class="faq-trigger" aria-expanded="false" aria-controls="${answerId}">
        <span class="faq-question">${faq.q}</span>
        <span class="faq-plus" aria-hidden="true"></span>
      </button>
      <div class="faq-answer-wrap" id="${answerId}">
        <div class="faq-answer-inner">
          <p class="faq-answer">${faq.a}</p>
        </div>
      </div>
    `;

    const trigger = item.querySelector('.faq-trigger');
    trigger.addEventListener('click', () => {
      const isOpen = item.classList.toggle('open');
      trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    faqList.appendChild(item);
  });
}

/* ==========================================================================
   7. NATIVE <dialog> MODALS + FALLBACK LIGHT-DISMISS (Modern Web Guidance)
   ========================================================================== */

const productDialog = document.getElementById('product-dialog');
const catalogDialog = document.getElementById('catalog-dialog');

function setupDialogFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close();
        }
      });
    });
  }

  [productDialog, catalogDialog].forEach((dialog) => {
    dialog?.addEventListener('close', () => {
      dialog.returnValue = '';
      if (dialog === productDialog) {
        stopProductVideo();
      }
    });
  });
}

function stopProductVideo() {
  const videoWrap = document.getElementById('product-dialog-video-wrap');
  const videoEl = document.getElementById('product-dialog-video');
  if (videoEl) {
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.removeAttribute('poster');
    videoEl.load();
  }
  if (videoWrap) {
    videoWrap.hidden = true;
  }
  productDialog?.classList.remove('has-video');
}

function startProductVideo(product) {
  const videoWrap = document.getElementById('product-dialog-video-wrap');
  const videoEl = document.getElementById('product-dialog-video');
  if (!videoWrap || !videoEl || !product.video) {
    stopProductVideo();
    return;
  }

  productDialog?.classList.add('has-video');
  videoWrap.hidden = false;

  const isSameSource = videoEl.getAttribute('src') === product.video;
  if (!isSameSource) {
    if (product.videoPoster) {
      videoEl.poster = product.videoPoster;
    }
    videoEl.src = product.video;
    videoEl.currentTime = 0;
  }

  // Try unmuted playback since triggered by user click; fall back to muted if browser policy blocks audio
  videoEl.muted = false;
  const playPromise = videoEl.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {
      videoEl.muted = true;
      videoEl.play().catch(() => {});
    });
  }
}

function setModalStep(isCheckout) {
  const overview = document.getElementById('product-overview-view');
  const orderBox = document.getElementById('product-order-box');
  if (!overview || !orderBox) return;
  overview.hidden = isCheckout;
  orderBox.hidden = !isCheckout;
  if (isCheckout) {
    productDialog?.classList.remove('has-video');
    const videoEl = document.getElementById('product-dialog-video');
    videoEl?.pause();
    orderBox.querySelector('input')?.focus();
  } else if (activeProduct) {
    const localized = getLocalizedProduct(activeProduct);
    if (localized.video) {
      startProductVideo(localized);
    }
  }
}

function populateProductModal(rawProduct, openOrderDirectly = false) {
  const product = getLocalizedProduct(rawProduct);
  activeProduct = rawProduct;

  const iconWrap = document.getElementById('product-dialog-icon-wrap');
  if (product.isBundle) {
    iconWrap.style.background = '#111111';
    iconWrap.innerHTML = SVG_ICONS.bundle;
  } else {
    iconWrap.style.background = '#fafafa';
    iconWrap.innerHTML = `<img id="product-dialog-icon" src="${product.icon}" alt="${product.displayName} icon" width="56" height="56" />`;
  }

  document.getElementById('product-dialog-title').textContent = product.displayName;
  document.getElementById('product-dialog-category').textContent = `${product.category} · ${product.version}`;
  document.getElementById('product-dialog-rating').textContent = product.isResearch ? `● ${product.rating}` : `★ ${product.rating}`;
  document.getElementById('product-dialog-desc').textContent = product.tagline;
  document.getElementById('product-dialog-license').textContent = `${product.license}`;
  document.getElementById('product-dialog-price').textContent = product.price;
  document.getElementById('product-dialog-original').textContent = product.originalPrice || '';
  document.getElementById('checkout-summary-price').textContent = `${product.price} · ${product.badge}`;
  const buyBtn = document.getElementById('product-dialog-buy-btn');
  if (buyBtn) {
    buyBtn.textContent = product.demoUrl ? t().modal.openLiveDemo : t().modal.buyNow;
  }

  // Show top 3 concise highlights for a clean, scroll-free modal
  const featuresEl = document.getElementById('product-dialog-features');
  featuresEl.innerHTML = product.highlights
    .slice(0, 3)
    .map((h) => `<li>${escapeHtml(h)}</li>`)
    .join('');

  document.getElementById('order-feedback').textContent = '';
  setModalStep(openOrderDirectly);
  if (!openOrderDirectly && product.video) {
    startProductVideo(product);
  } else {
    stopProductVideo();
  }
}

function openProductModal(productId, openOrderDirectly = false) {
  if (!productDialog) return;
  const raw = getProductById(productId);
  populateProductModal(raw, openOrderDirectly);

  if (catalogDialog?.open) {
    catalogDialog.close();
  }
  if (!productDialog.open) {
    productDialog.showModal();
  }
}

function renderCatalogModalGrid() {
  const grid = document.getElementById('catalog-modal-grid');
  if (!grid) return;
  grid.innerHTML = '';

  ALL_PRODUCTS.forEach((raw) => {
    const product = getLocalizedProduct(raw);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `catalog-modal-card ${product.isBundle ? 'is-bundle' : ''}`;

    const thumb = product.isBundle
      ? `<span class="uf-card-icon" style="background:#111111;width:44px;height:44px">${SVG_ICONS.bundle}</span>`
      : `<img src="${product.icon}" alt="${product.displayName} icon" width="44" height="44" />`;

    card.innerHTML = `
      ${thumb}
      <div class="catalog-modal-info">
        <div class="catalog-modal-head">
          <span class="catalog-modal-name">${product.displayName}</span>
          <span class="catalog-modal-price">${product.price}</span>
        </div>
        <div class="catalog-modal-cat">${product.category}</div>
      </div>
    `;
    card.addEventListener('click', () => openProductModal(product.id));
    grid.appendChild(card);
  });
}

function openCatalogModal() {
  if (!catalogDialog) return;
  renderCatalogModalGrid();
  if (!catalogDialog.open) {
    catalogDialog.showModal();
  }
}

function initModalEvents() {
  document.getElementById('product-dialog-close')?.addEventListener('click', () => productDialog?.close());
  document.getElementById('catalog-dialog-close')?.addEventListener('click', () => catalogDialog?.close());

  document.getElementById('product-dialog-buy-btn')?.addEventListener('click', () => {
    if (activeProduct?.demoUrl) {
      const targetUrl =
        activeProduct.id === 'lokameter'
          ? `${activeProduct.demoUrl}?lang=${currentLang}`
          : activeProduct.demoUrl;
      window.location.href = targetUrl;
      return;
    }
    setModalStep(true);
  });

  document.getElementById('order-back-btn')?.addEventListener('click', () => {
    setModalStep(false);
  });

  document.getElementById('copy-order-btn')?.addEventListener('click', async () => {
    const p = getLocalizedProduct(activeProduct);
    const modalCopy = t().modal;
    const summary = modalCopy.orderMessageTemplate(p.displayName, p.price, p.license);
    const feedback = document.getElementById('order-feedback');
    feedback.dataset.state = 'success';
    try {
      await navigator.clipboard.writeText(summary);
      feedback.textContent = modalCopy.copySuccess;
    } catch {
      feedback.textContent = `${modalCopy.copyFallbackPrefix}${summary}`;
    }
  });

  document.getElementById('quick-order-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const p = getLocalizedProduct(activeProduct);
    const modalCopy = t().modal;
    const data = new FormData(form);
    const buyerName = String(data.get('buyerName') || '').trim();
    const buyerContact = String(data.get('buyerContact') || '').trim();
    const feedback = document.getElementById('order-feedback');
    const submitBtn = form.querySelector('.dialog-submit-btn');

    if (buyerName.length < 1 || buyerName.length > 120 || buyerContact.length < 3 || buyerContact.length > 160) {
      feedback.dataset.state = 'error';
      feedback.textContent = modalCopy.submitInvalid;
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = modalCopy.submittingBtn;
    }
    feedback.textContent = '';

    try {
      await submitLicenseOrder({
        productId: p.id,
        productName: p.displayName,
        priceLabel: p.price,
        currency: currentLang === 'id' ? 'IDR' : 'USD',
        buyerName,
        buyerContact,
        lang: currentLang
      });
      feedback.dataset.state = 'success';
      feedback.textContent = modalCopy.submitSuccess(buyerName, p.displayName, p.price, buyerContact);
      form.reset();
    } catch (err) {
      console.error('Order submit failed:', err);
      feedback.dataset.state = 'error';
      feedback.textContent = modalCopy.submitError;
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = modalCopy.submitBtn;
      }
    }
  });

  document.querySelectorAll('[data-open-app]').forEach((el) => {
    el.addEventListener('click', () => openProductModal(el.dataset.openApp));
  });

  document.querySelectorAll('[data-open-bundle]').forEach((el) => {
    el.addEventListener('click', () => openProductModal('farme-full-suite'));
  });

  document.querySelectorAll('[data-open-order]').forEach((el) => {
    el.addEventListener('click', () => openProductModal('farme-full-suite', true));
  });

  document.querySelectorAll('[data-open-catalog]').forEach((el) => {
    el.addEventListener('click', () => openCatalogModal());
  });
}

/* ==========================================================================
   8. LANGUAGE SWITCHER (EN Default / Optional ID Toggle)
   ========================================================================== */

function resolvePath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc ? acc[key] : undefined), obj);
}

function applyLanguage(lang) {
  currentLang = lang === 'id' ? 'id' : 'en';
  const copy = t();

  document.documentElement.lang = currentLang;
  document.title = copy.pageTitle;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', copy.pageDesc);

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key.startsWith('about.chip')) {
      const chipIdx = Number(key.replace('about.chip', ''));
      el.textContent = copy.about.chips[chipIdx];
      return;
    }
    const val = resolvePath(copy, key);
    if (typeof val === 'string') {
      el.textContent = val;
    }
  });

  const searchInput = document.getElementById('product-search-input');
  if (searchInput) searchInput.placeholder = copy.categories.searchPlaceholder;
  const buyerName = document.getElementById('buyer-name-input');
  if (buyerName) buyerName.placeholder = copy.modal.namePlaceholder;
  const buyerContact = document.getElementById('buyer-contact-input');
  if (buyerContact) buyerContact.placeholder = copy.modal.contactPlaceholder;

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    const active = btn.dataset.lang === currentLang;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  renderClotheslineContent();
  renderCategoryMarquee();
  renderBentoShowcase();
  renderActiveTestimonial();
  renderFaq();
  if (renderSearchResultsFn) renderSearchResultsFn();
  if (productDialog?.open) populateProductModal(activeProduct, !document.getElementById('product-order-box').hidden);
  if (catalogDialog?.open) renderCatalogModalGrid();
}

function initLanguageSwitcher() {
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLanguage(btn.dataset.lang);
    });
  });
}

function initMobileMenu() {
  const toggle = document.getElementById('mobile-menu-toggle');
  const panel = document.getElementById('mobile-nav-panel');
  if (!toggle || !panel) return;

  toggle.addEventListener('click', () => {
    const isHidden = panel.hidden;
    panel.hidden = !isHidden;
    toggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
  });

  panel.querySelectorAll('a, button:not([data-lang])').forEach((item) => {
    item.addEventListener('click', () => {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ==========================================================================
   BOOT (Defaults to English)
   ========================================================================== */

APPS.forEach((app) => {
  const preload = new Image();
  preload.src = app.icon;
});

initClothesline();
initTopMarquee();
initCategoriesAndSearch();
initGlobe3D();
initTestimonials();
setupDialogFallbacks();
initModalEvents();
initMobileMenu();
window.farmeOpenProduct = openProductModal;
const initialAppParam = new URLSearchParams(window.location.search).get('app');
if (initialAppParam && getProductById(initialAppParam)) {
  window.setTimeout(() => openProductModal(initialAppParam), 250);
}
initLanguageSwitcher();
applyLanguage('en');
