(() => {
  if (typeof window === 'undefined' || document.getElementById('farme-digital-bot-root')) return;

  const WA_NUMBER = '6285133355599';
  const WA_DISPLAY = '0851 333 555 99';
  const POS_STORAGE_KEY = 'farme_bot_pos_v1';
  const BOT_W = 86;
  const BOT_H = 96;
  const SAFE_MARGIN = 12;

  const SPARK_VECTORS = [
    { dx: '-28px', dy: '-22px', color: '#10E8A8' },
    { dx: '0px', dy: '-34px', color: '#1992F5' },
    { dx: '28px', dy: '-22px', color: '#7C3FF7' },
    { dx: '34px', dy: '4px', color: '#10E8A8' },
    { dx: '24px', dy: '26px', color: '#1992F5' },
    { dx: '0px', dy: '32px', color: '#7C3FF7' },
    { dx: '-24px', dy: '26px', color: '#10E8A8' },
    { dx: '-34px', dy: '4px', color: '#7C3FF7' },
  ];

  const PRODUCTS = [
    {
      id: 'lokameter',
      name: 'LokaMeter',
      emoji: '📍',
      icon: './assets/lokameter.png',
      accent: '#0F4C3A',
      href: './lokameter/',
      badge: { id: 'Gratis (Lab)', en: 'Free Live Lab' },
      tagline: {
        id: 'Ukur risiko kanibal pasar UMKM, 6 parameter radar, 12 sektor & simulasi BEP.',
        en: 'SME location intelligence: 6-parameter radar, 12-sector census & BEP simulator.',
      },
      cta: { id: 'Buka LokaMeter →', en: 'Launch LokaMeter →' },
    },
    {
      id: 'youtube-autoflow',
      name: 'YouTube AutoFlow',
      emoji: '🎬',
      icon: './assets/youtube-auto-flow.png',
      accent: '#E11D48',
      modalId: 'youtube-autoflow',
      badge: { id: 'Rp 299rb · Lifetime', en: '$19 · Lifetime' },
      tagline: {
        id: 'Studio render FFmpeg lokal, AutoCut, lirik Whisper & workflow otomatis YouTube.',
        en: 'Local FFmpeg render studio, AutoCut, Whisper karaoke lyrics & YouTube workflows.',
      },
      cta: { id: 'Lihat Detail →', en: 'View Product →' },
    },
    {
      id: 'mailnest',
      name: 'MailNest',
      emoji: '📬',
      icon: './assets/mailnest.png',
      accent: '#4F46E5',
      modalId: 'mailnest',
      badge: { id: 'Rp 249rb · Lifetime', en: '$16 · Lifetime' },
      tagline: {
        id: 'Kelola puluhan akun Gmail dengan 1 profil browser terisolasi & brankas 2FA.',
        en: 'Manage dozens of Gmail accounts with isolated browser profiles & 2FA vault.',
      },
      cta: { id: 'Lihat Detail →', en: 'View Product →' },
    },
    {
      id: 'monetra',
      name: 'Monetra',
      emoji: '📊',
      icon: './assets/monetra.png',
      accent: '#0F766E',
      modalId: 'monetra',
      badge: { id: 'Rp 229rb · Lifetime', en: '$15 · Lifetime' },
      tagline: {
        id: 'Command Center laporan medsos & multi-agent AI auto-sync Google Sheets.',
        en: 'Social media reporting & AI Agent command center with 2-way Google Sheets sync.',
      },
      cta: { id: 'Lihat Detail →', en: 'View Product →' },
    },
    {
      id: 'focuslife',
      name: 'FocusLife',
      emoji: '🌿',
      icon: './assets/focuslife.png',
      accent: '#16A34A',
      modalId: 'focuslife',
      badge: { id: 'Rp 179rb · Lifetime', en: '$12 · Lifetime' },
      tagline: {
        id: 'Hubungkan impian, OKR, kebiasaan 28 hari & timer fokus dalam satu ruang offline.',
        en: 'Connect dreams, OKRs, 28-day habits & deep-focus timer in one offline workspace.',
      },
      cta: { id: 'Lihat Detail →', en: 'View Product →' },
    },
    {
      id: 'adhd-planner',
      name: 'Tuntas',
      emoji: '🎯',
      icon: './assets/adhd-planner.png',
      accent: '#EA580C',
      modalId: 'adhd-planner',
      badge: { id: 'Rp 149rb · Lifetime', en: '$9 · Lifetime' },
      tagline: {
        id: 'Planner harian ramah ADHD berbasis Metode SATU — satu hal aktif sampai selesai.',
        en: 'ADHD-friendly daily planner built on the SATU Method — one active project to done.',
      },
      cta: { id: 'Lihat Detail →', en: 'View Product →' },
    },
    {
      id: 'jakarta-ai-traffic',
      name: 'Jakarta AI Traffic',
      emoji: '🚦',
      icon: './assets/jakarta-ai-traffic.png',
      accent: '#0284C7',
      href: './jakarta-ai-traffic/',
      badge: { id: 'Gratis (AI Lab)', en: 'Free Live Lab' },
      tagline: {
        id: 'Riset lampu merah AI Jakarta: 105 CCTV live, peta 236 APILL & Digital Twin.',
        en: 'AI traffic-light research: 105 live Jakarta CCTV streams & 236 APILL map.',
      },
      cta: { id: 'Buka Demo Live →', en: 'Open Live Lab →' },
    },
    {
      id: 'custom-studio',
      name: 'Custom App / Web / Extension',
      emoji: '🧩',
      icon: './assets/farme-digital-logo.png',
      accent: '#7438F5',
      href: `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(
        'Halo Farme Digital! Saya baru memecahkan bubble Farme Bot dan tertarik membuat Aplikasi / Website / Chrome Extension custom.'
      )}`,
      external: true,
      badge: { id: 'Konsultasi Gratis', en: 'Free Consultation' },
      tagline: {
        id: 'Wujudkan Aplikasi, Website bisnis, atau Chrome Extension impianmu bareng Farme Digital!',
        en: 'Build your custom App, fast Website, or Chrome Extension with Farme Digital!',
      },
      cta: { id: 'Chat WhatsApp →', en: 'Chat on WhatsApp →' },
    },
  ];

  const COPY = {
    id: {
      brandTag: 'Farme Digital',
      headerTitle: 'Farme Bot · Farme Digital',
      headerStatus: 'Online · Aplikasi, Web & Extension',
      clickCta: 'Klik untuk mulai ngobrol →',
      movedLeft: 'Farme Bot dipindah ke sisi kiri layar',
      movedRight: 'Farme Bot dipindah ke sisi kanan layar',
      movedUp: 'Farme Bot digeser ke atas',
      movedDown: 'Farme Bot digeser ke bawah',
      triggerTitle: 'Klik utk ngobrol · Tarik utk pindah · Klik Akrobat/Bubble untuk animasi!',
      welcome:
        'Halo! Saya Farme Bot 🤖 dari Farme Digital. Mau bikin Aplikasi custom, Website bisnis, atau Chrome Extension biar kerjaan makin otomatis? Pilih salah satu di bawah ya!',
      placeholder: 'Ceritakan ide singkatmu (opsional)...',
      waBtn: `Chat WhatsApp · ${WA_DISPLAY}`,
      defaultWa:
        'Halo Farme Digital! Saya tertarik konsultasi pembuatan Aplikasi / Website / Chrome Extension custom. Bisa dibantu?',
      notePrefix: '\n\nCatatan ide saya: ',
      prompts: [
        'Hai! 👋 Mau bikin Aplikasi Web atau Desktop keren? Yuk ngobrol bareng Farme Digital!',
        'Pecahkan gelembung warna-warni di atasku untuk melihat produk Farme Digital!',
        'Butuh Website bisnis cepat, modern & siap jualan? Farme Digital siap bantu!',
        'Pengen bikin Chrome Extension otomatis biar kerjaan ngebut? Tanya aku ya!',
      ],
      services: [
        {
          id: 'app',
          emoji: '📱',
          label: 'Aplikasi Web / Desktop',
          shortDesc: 'Tools bisnis, kasir, analitik custom',
          reply:
            'Keren! Tim Farme Digital berpengalaman bikin aplikasi Web & Desktop kencang (seperti LokaMeter, ERP/POS UMKM, hingga otomasi AI). Ceritakan sedikit kebutuhanmu atau langsung chat tim kami di WhatsApp ya!',
          wa: 'Halo Farme Digital! Saya tertarik membuat Aplikasi Web/Desktop custom. Boleh diskusi kebutuhan & estimasinya?',
        },
        {
          id: 'web',
          emoji: '🌐',
          label: 'Website Bisnis & Toko',
          shortDesc: 'Cepat, modern, SEO & siap jualan',
          reply:
            'Siap! Kami bangun website modern super cepat di Cloudflare Edge — dari company profile, katalog toko, sampai landing page konversi tinggi. Mau langsung ngobrol konsepnya?',
          wa: 'Halo Farme Digital! Saya ingin membuat Website bisnis / Landing Page profesional. Bisa konsultasi paketnya?',
        },
        {
          id: 'extension',
          emoji: '🧩',
          label: 'Chrome Extension Custom',
          shortDesc: 'Otomatisasi kerja, scraper & workflow',
          reply:
            'Pilihan cerdas! Chrome Extension custom bisa memangkas kerja manual berjam-jam — mulai dari scraper data, auto-fill CRM, sampai asisten AI langsung di browser. Yuk diskusikan alur kerjamu!',
          wa: 'Halo Farme Digital! Saya tertarik membuat Chrome Extension custom untuk otomatisasi workflow. Boleh diskusi detailnya?',
        },
        {
          id: 'custom',
          emoji: '💡',
          label: 'Konsultasi Ide Lainnya',
          shortDesc: 'Diskusi gratis bareng tim studio',
          reply:
            'Santai aja, belum punya gambaran teknis juga tidak masalah! Ceritakan masalah bisnis yang ingin kamu selesaikan, nanti tim Farme Digital bantu petakan solusi paling tepat.',
          wa: 'Halo Farme Digital! Saya punya ide proyek digital (aplikasi/website/extension) dan ingin konsultasi gratis dulu.',
        },
      ],
    },
    en: {
      brandTag: 'Farme Digital',
      headerTitle: 'Farme Bot · Farme Digital',
      headerStatus: 'Online · Apps, Websites & Extensions',
      clickCta: 'Click to start chatting →',
      movedLeft: 'Farme Bot moved to left side',
      movedRight: 'Farme Bot moved to right side',
      movedUp: 'Farme Bot moved up',
      movedDown: 'Farme Bot moved down',
      triggerTitle: 'Click to chat · Drag to move · Try Trick or Bubble!',
      welcome:
        'Hi! I am Farme Bot 🤖 from Farme Digital. Looking to build a custom App, high-speed Website, or Chrome Extension? Pick a service below to start!',
      placeholder: 'Tell us your quick idea (optional)...',
      waBtn: `Chat on WhatsApp · ${WA_DISPLAY}`,
      defaultWa:
        'Hi Farme Digital! I would like to discuss building a custom App / Website / Chrome Extension.',
      notePrefix: '\n\nMy project note: ',
      prompts: [
        'Hi! 👋 Want to build a custom Web or Desktop App with Farme Digital? Let’s chat!',
        'Pop the colorful bubbles floating above me to discover clickable Farme Digital apps!',
        'Need a fast, high-converting Business Website? Farme Digital can build it for you!',
        'Want a custom Chrome Extension to automate your workflow? Ask me anytime!',
      ],
      services: [
        {
          id: 'app',
          emoji: '📱',
          label: 'Web / Desktop App',
          shortDesc: 'Custom tools, dashboards & AI apps',
          reply:
            'Awesome! Farme Digital crafts fast Web & Desktop apps (like LokaMeter, automation tools, and custom business suites). Add a quick note or jump straight into WhatsApp!',
          wa: 'Hi Farme Digital! I want to build a custom Web/Desktop Application. Can we discuss scope & timeline?',
        },
        {
          id: 'web',
          emoji: '🌐',
          label: 'Business Website',
          shortDesc: 'Blazing-fast, modern & SEO-ready',
          reply:
            'Great choice! We ship blazing-fast websites on Cloudflare Edge — from studio sites and storefronts to high-converting landing pages. Ready to chat?',
          wa: 'Hi Farme Digital! I am interested in building a modern Business Website / Landing Page.',
        },
        {
          id: 'extension',
          emoji: '🧩',
          label: 'Chrome Extension',
          shortDesc: 'Workflow automation & browser tools',
          reply:
            'Smart move! Custom Chrome Extensions can save hours every week — from data helpers and CRM autofill to browser AI copilots. Let’s map out your workflow!',
          wa: 'Hi Farme Digital! I want to build a custom Chrome Extension to automate my browser workflow.',
        },
        {
          id: 'custom',
          emoji: '💡',
          label: 'Free Consultation',
          shortDesc: 'Brainstorm your idea with our team',
          reply:
            'No technical spec needed! Tell us the problem you want to solve and our team will recommend the leanest, most effective build.',
          wa: 'Hi Farme Digital! I have a digital product idea (app/website/extension) and would love a quick free consultation.',
        },
      ],
    },
  };

  const getLang = () => (document.documentElement.lang === 'id' ? 'id' : 'en');

  const clampPos = (x, y) => {
    const maxX = Math.max(SAFE_MARGIN, window.innerWidth - BOT_W - SAFE_MARGIN);
    const maxY = Math.max(SAFE_MARGIN, window.innerHeight - BOT_H - SAFE_MARGIN);
    return {
      x: Math.round(Math.max(SAFE_MARGIN, Math.min(x, maxX))),
      y: Math.round(Math.max(SAFE_MARGIN, Math.min(y, maxY))),
    };
  };

  const getDefaultPos = () => {
    const gap = window.innerWidth < 640 ? 14 : 20;
    return clampPos(window.innerWidth - BOT_W - gap, window.innerHeight - BOT_H - gap);
  };

  const loadPos = () => {
    try {
      const raw = localStorage.getItem(POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          return clampPos(parsed.x, parsed.y);
        }
      }
    } catch {
      // Ignore
    }
    return getDefaultPos();
  };

  const savePos = (p) => {
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Ignore
    }
  };

  const host = document.createElement('div');
  host.id = 'farme-digital-bot-root';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    * { box-sizing: border-box; }
    .fb-sr {
      position: absolute; width: 1px; height: 1px; overflow: hidden;
      clip-path: inset(50%); white-space: nowrap; border: 0;
    }
    .fb-stage { pointer-events: none; position: fixed; inset: 0; z-index: 9995; }
    @media print { .fb-wrap, .fb-stage { display: none !important; } }

    /* Iridescent Floating Soap Bubbles */
    .fb-soap {
      pointer-events: auto;
      position: fixed;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      background: radial-gradient(circle at 30% 26%, rgba(255,255,255,0.92) 0%, rgba(16,232,168,0.28) 38%, rgba(25,146,245,0.26) 68%, rgba(124,63,247,0.34) 100%);
      border: 1.5px solid rgba(255,255,255,0.88);
      box-shadow: inset 0 4px 10px rgba(255,255,255,0.85), inset 0 -4px 10px rgba(124,63,247,0.28), 0 10px 24px -6px rgba(25,146,245,0.35);
      backdrop-filter: blur(3px);
      transition: transform 0.18s ease;
    }
    .fb-soap:hover { animation-play-state: paused; transform: scale(1.16); }
    .fb-soap:active { transform: scale(0.9); }
    .fb-soap-glare {
      pointer-events: none;
      position: absolute;
      top: 6px;
      left: 10px;
      width: 16px;
      height: 10px;
      border-radius: 999px;
      background: rgba(255,255,255,0.82);
      transform: rotate(-28deg);
    }
    .fb-soap img {
      pointer-events: none;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      object-fit: cover;
    }

    /* Pop Burst Sparks */
    .fb-burst { position: fixed; pointer-events: none; z-index: 9989; }
    .fb-spark {
      position: absolute;
      width: 8px;
      height: 8px;
      margin: -4px 0 0 -4px;
      border-radius: 50%;
    }

    /* Clickable Popped Farme Digital Product Card */
    .fb-card {
      pointer-events: auto;
      position: fixed;
      z-index: 9992;
      width: 248px;
      max-width: calc(100vw - 24px);
      border-radius: 16px;
      border: 1px solid #D8E5DF;
      background: rgba(255,255,255,0.98);
      padding: 12px;
      box-shadow: 0 20px 50px -12px rgba(12, 32, 26, 0.34);
      backdrop-filter: blur(10px);
    }
    .fb-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    .fb-card-id { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .fb-card-icon { width: 36px; height: 36px; border-radius: 10px; object-fit: cover; border: 1px solid #E5E8E3; flex-shrink: 0; }
    .fb-card-emoji {
      width: 36px; height: 36px; border-radius: 10px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center; font-size: 18px;
      background: linear-gradient(135deg, #10E8A8 0%, #7C3FF7 100%);
    }
    .fb-card-name { margin: 0; font-size: 12.8px; font-weight: 800; color: #141A17; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .fb-card-badge {
      display: inline-block; margin-top: 2px; border-radius: 999px;
      background: #E8F4EE; color: #0F4C3A; padding: 2px 7px; font-size: 9.5px; font-weight: 700;
    }
    .fb-card-desc { margin: 0; font-size: 11px; line-height: 1.4; color: #4B5852; }
    .fb-card-cta {
      margin-top: 10px;
      display: flex; align-items: center; justify-content: center; gap: 6px;
      width: 100%; border: none; border-radius: 11px; padding: 7px 12px;
      font-family: inherit; font-size: 11.5px; font-weight: 700; color: #FFFFFF;
      text-decoration: none; cursor: pointer;
      transition: transform 0.15s ease;
    }
    .fb-card-cta:hover { transform: scale(1.02); }

    .fb-wrap {
      position: fixed;
      width: ${BOT_W}px;
      height: ${BOT_H}px;
      z-index: 9990;
      opacity: 0;
      transform: translateY(22px) scale(0.9);
      transition: opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1), transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .fb-wrap.visible { opacity: 1; transform: translateY(0) scale(1); }

    .fb-bubble {
      position: absolute;
      width: 266px;
      max-width: calc(100vw - 24px);
      cursor: pointer;
      border-radius: 16px;
      border: 1px solid #DCE5DF;
      background: rgba(255,255,255,0.97);
      padding: 10px 14px;
      text-align: left;
      box-shadow: 0 14px 34px -10px rgba(15, 38, 32, 0.24);
      backdrop-filter: blur(10px);
      transition: transform 0.2s ease, opacity 0.25s ease;
    }
    .fb-bubble:hover { transform: translateY(-2px); }
    .fb-bubble[hidden] { display: none; }
    .fb-bubble-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
    .fb-brand {
      display: inline-flex; align-items: center; gap: 6px;
      font-size: 10.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #0F4C3A;
    }
    .fb-dot { width: 6px; height: 6px; border-radius: 50%; background: #10D49B; display: inline-block; }
    .fb-x {
      width: 20px; height: 20px; border: none; background: transparent; border-radius: 50%;
      color: #7C8781; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; line-height: 1; padding: 0;
    }
    .fb-x:hover { background: #EFECE4; color: #141A17; }
    .fb-bubble-text { margin: 0; font-size: 12px; line-height: 1.42; font-weight: 500; color: #1C2621; }
    .fb-bubble-foot {
      margin-top: 6px;
      display: flex;
      align-items: center;
    }
    .fb-bubble-cta { font-size: 11px; font-weight: 700; color: #0F6E4A; }

    .fb-bubble-tail {
      position: absolute; width: 12px; height: 12px; background: #FFFFFF; transform: rotate(45deg);
    }
    .fb-bubble-tail.tail-bottom { bottom: -6px; border-right: 1px solid #DCE5DF; border-bottom: 1px solid #DCE5DF; }
    .fb-bubble-tail.tail-top { top: -6px; border-top: 1px solid #DCE5DF; border-left: 1px solid #DCE5DF; }

    .fb-typing { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 4px; }
    .fb-typing span { width: 6px; height: 6px; border-radius: 50%; display: inline-block; }

    .fb-chat {
      position: absolute; width: 340px; max-width: calc(100vw - 24px);
      border-radius: 18px; border: 1px solid #DCE5DF; background: #FFFFFF;
      overflow: hidden; box-shadow: 0 24px 60px -14px rgba(12, 32, 26, 0.30);
    }
    .fb-chat[hidden] { display: none; }
    .fb-chat-header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 14px; color: #FFFFFF; cursor: grab; touch-action: none;
      -webkit-user-select: none; user-select: none;
      background: linear-gradient(125deg, #0B3E31 0%, #105F4B 52%, #392B85 100%);
    }
    .fb-chat-header.dragging { cursor: grabbing; }
    .fb-chat-h-left { display: flex; align-items: center; gap: 10px; }
    .fb-chat-badge {
      width: 34px; height: 34px; border-radius: 11px;
      background: rgba(255,255,255,0.96); border: 1px solid rgba(255,255,255,0.35);
      display: flex; align-items: center; justify-content: center; padding: 5px;
      box-shadow: 0 4px 10px rgba(0,0,0,0.16);
    }
    .fb-chat-badge img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .fb-brand-icon { width: 14px; height: 14px; object-fit: contain; display: block; flex-shrink: 0; }
    .fb-chat-title { margin: 0; font-size: 13.5px; font-weight: 700; }
    .fb-chat-sub { margin: 2px 0 0; font-size: 11px; color: rgba(209, 250, 229, 0.92); display: flex; align-items: center; gap: 5px; }
    .fb-chat-actions { display: flex; align-items: center; gap: 4px; }
    .fb-chat-iconbtn {
      width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent;
      color: rgba(255,255,255,0.85); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 16px; line-height: 1;
    }
    .fb-chat-iconbtn:hover { background: rgba(255,255,255,0.16); color: #fff; }
    .fb-chat-body {
      max-height: 256px; overflow-y: auto; background: #F7F8F5; padding: 12px 14px;
      display: flex; flex-direction: column; gap: 9px;
    }
    .fb-msg-row { display: flex; }
    .fb-msg-row.user { justify-content: flex-end; }
    .fb-msg { max-width: 88%; border-radius: 15px; padding: 8px 12px; font-size: 12.5px; line-height: 1.48; }
    .fb-msg.bot { border-bottom-left-radius: 4px; background: #FFFFFF; color: #1B2420; border: 1px solid #E5E8E3; }
    .fb-msg.user { border-bottom-right-radius: 4px; background: #0F4C3A; color: #FFFFFF; font-weight: 600; }
    .fb-services { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding-top: 4px; }
    .fb-srv {
      border: 1px solid #E2E4DC; background: #FFFFFF; border-radius: 11px; padding: 8px 9px;
      text-align: left; cursor: pointer; font-family: inherit; transition: border-color 0.15s ease, background 0.15s ease;
    }
    .fb-srv:hover { border-color: rgba(15, 76, 58, 0.55); background: #F3F8F5; }
    .fb-srv.active { border-color: #0F4C3A; background: #E8F4EE; }
    .fb-srv-t { display: block; font-size: 11.5px; font-weight: 700; color: #141A17; }
    .fb-srv-d { display: block; margin-top: 2px; font-size: 10px; line-height: 1.3; color: #606C66; }
    .fb-chat-foot { border-top: 1px solid #E6E8E2; background: #FFFFFF; padding: 11px 12px; }
    .fb-input-row { display: flex; gap: 6px; margin-bottom: 8px; }
    .fb-input {
      flex: 1; min-width: 0; height: 36px; border-radius: 9px; border: 1px solid #D4D8D2;
      background: #FAFBF9; padding: 0 10px; font-size: 12px; font-family: inherit; color: #141A17; outline: none;
    }
    .fb-input:focus { border-color: #0F4C3A; background: #FFFFFF; }
    .fb-send {
      width: 36px; height: 36px; border-radius: 9px; border: none; background: #E8F3EE;
      color: #0F4C3A; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 15px;
    }
    .fb-send:hover { background: #0F4C3A; color: #FFFFFF; }
    .fb-wa-cta {
      display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%;
      padding: 10px 14px; border-radius: 12px; text-decoration: none; color: #FFFFFF;
      font-size: 12.5px; font-weight: 700;
      background: linear-gradient(95deg, #0F6E4A 0%, #10946E 55%, #1679C8 100%);
      box-shadow: 0 8px 20px -6px rgba(15, 118, 86, 0.55); transition: transform 0.15s ease;
    }
    .fb-wa-cta:hover { transform: scale(1.015); }

    .fb-trigger {
      position: relative; width: 100%; height: 100%; border: none; background: transparent;
      padding: 4px; cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none;
      border-radius: 50%; display: flex; align-items: center; justify-content: center; transition: transform 160ms ease-out;
    }
    .fb-trigger.dragging { cursor: grabbing; }
    .fb-trigger:focus-visible { outline: 2px solid #0F4C3A; outline-offset: 4px; }
    .fb-aura {
      position: absolute; inset: 4px; border-radius: 50%;
      background: radial-gradient(circle, rgba(16, 212, 155, 0.34) 0%, rgba(116, 56, 245, 0.22) 65%, rgba(255,255,255,0) 100%);
      filter: blur(8px); opacity: 0.6; pointer-events: none;
    }
    .fb-trigger:hover .fb-aura, .fb-trigger.dragging .fb-aura { opacity: 0.92; }

    .fb-arm-r { transform-origin: 106px 96px; }
    .fb-arm-l { transform-origin: 34px 96px; }
    .fb-eyes { transform-origin: 70px 63px; transition: transform 140ms ease-out; }

    /* Automatic 3D robot life, acrobatic tricks & falling product bubbles */
    .fb-float { animation: fbBob 3.2s ease-in-out infinite; }
    .fb-shadow { animation: fbShadow 3.2s ease-in-out infinite; transform-origin: 70px 148px; }
    .fb-arm-r { animation: fbWave 2.6s ease-in-out infinite; }
    .fb-trigger:hover .fb-arm-r, .fb-trigger.dragging .fb-arm-r { animation: fbWaveFast 0.85s ease-in-out infinite; }
    .fb-arm-l { animation: fbSway 3.2s ease-in-out infinite; }
    .fb-eyes { animation: fbBlink 4.2s ease-in-out infinite; }
    .fb-orb { animation: fbOrb 2.2s ease-in-out infinite; transform-origin: 70px 11px; }
    .fb-t1 { animation: fbDot 1s ease-in-out infinite; }
    .fb-t2 { animation: fbDot 1s ease-in-out 0.16s infinite; }
    .fb-t3 { animation: fbDot 1s ease-in-out 0.32s infinite; }
    .fb-soap { animation: fbSoapDrop var(--drop-dur, 7.6s) linear forwards; }
    .fb-spark { animation: fbPopBurst 0.44s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    .fb-card { animation: fbCardSpring 0.42s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; }
    .fb-trick-scatter .fb-p-antenna { animation: fbScAnt 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 70px 18px; }
    .fb-trick-scatter .fb-p-head { animation: fbScHead 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 70px 58px; }
    .fb-trick-scatter .fb-p-ear-l { animation: fbScEarL 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 28px 60px; }
    .fb-trick-scatter .fb-p-ear-r { animation: fbScEarR 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 112px 60px; }
    .fb-trick-scatter .fb-p-arm-l { animation: fbScArmL 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 32px 108px; }
    .fb-trick-scatter .fb-p-arm-r { animation: fbScArmR 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 112px 84px; }
    .fb-trick-scatter .fb-p-torso { animation: fbScTorso 2.1s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 70px 112px; }
    .fb-trick-scatter .fb-mag-ring { animation: fbMagBurst 2.1s ease-out forwards; transform-origin: 70px 82px; }
    .fb-trick-flip .fb-float { animation: fbAcroFlip 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards; transform-origin: 70px 84px; }
    @keyframes fbBob { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-7px)} }
    @keyframes fbShadow { 0%,100%{transform:scale(1);opacity:.26} 50%{transform:scale(.78,.82);opacity:.14} }
    @keyframes fbWave { 0%,55%,100%{transform:rotate(0)} 65%{transform:rotate(-20deg)} 75%{transform:rotate(12deg)} 85%{transform:rotate(-16deg)} 94%{transform:rotate(6deg)} }
    @keyframes fbWaveFast { 0%,100%{transform:rotate(-10deg)} 50%{transform:rotate(22deg)} }
    @keyframes fbSway { 0%,100%{transform:rotate(0)} 50%{transform:rotate(6deg)} }
    @keyframes fbBlink { 0%,91%,96%,100%{transform:scaleY(1)} 93.5%{transform:scaleY(.1)} }
    @keyframes fbOrb { 0%,100%{opacity:.82;transform:scale(1)} 50%{opacity:1;transform:scale(1.12)} }
    @keyframes fbDot { 0%,60%,100%{transform:translateY(0);opacity:.45} 30%{transform:translateY(-3.5px);opacity:1} }
    @keyframes fbSoapDrop {
      0% { opacity: 0; transform: translate(0px, 0px) scale(0.5); }
      8% { opacity: 1; transform: translate(var(--sway, 14px), calc(var(--fall-y, 480px) * 0.09)) scale(1.04); }
      32% { opacity: 1; transform: translate(calc(var(--sway, 14px) * -1), calc(var(--fall-y, 480px) * 0.35)) scale(0.98); }
      60% { opacity: 1; transform: translate(var(--sway, 14px), calc(var(--fall-y, 480px) * 0.65)) scale(1.02); }
      84% { opacity: 0.92; transform: translate(calc(var(--sway, 14px) * -0.7), calc(var(--fall-y, 480px) * 0.88)) scale(0.95); }
      100% { opacity: 0; transform: translate(0px, var(--fall-y, 480px)) scale(0.62); }
    }
    @keyframes fbPopBurst { 0%{opacity:1;transform:translate(0,0) scale(1)} 100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.25)} }
    @keyframes fbCardSpring { 0%{opacity:0;transform:scale(.62) translateY(10px)} 100%{opacity:1;transform:scale(1) translateY(0)} }
    @keyframes fbScAnt { 0%,100%{transform:translate(0,0) rotate(0) scale(1)} 12%{transform:translate(0,4px) scale(.92)} 40%{transform:translate(8px,-42px) rotate(195deg) scale(1.16)} 64%{transform:translate(-6px,-32px) rotate(320deg) scale(1.08)} 88%{transform:translate(0,3px) rotate(360deg)} }
    @keyframes fbScHead { 0%,100%{transform:translate(0,0) rotate(0) scale(1)} 12%{transform:translate(0,5px) scale(.94)} 42%{transform:translate(-8px,-28px) rotate(-16deg) scale(1.05)} 64%{transform:translate(6px,-22px) rotate(11deg) scale(1.03)} }
    @keyframes fbScEarL { 0%,100%{transform:translate(0,0) rotate(0)} 42%{transform:translate(-36px,-16px) rotate(-46deg)} 64%{transform:translate(-28px,8px) rotate(-24deg)} }
    @keyframes fbScEarR { 0%,100%{transform:translate(0,0) rotate(0)} 42%{transform:translate(36px,-16px) rotate(46deg)} 64%{transform:translate(28px,8px) rotate(24deg)} }
    @keyframes fbScArmL { 0%,100%{transform:translate(0,0) rotate(0)} 42%{transform:translate(-40px,18px) rotate(-62deg)} 64%{transform:translate(-28px,24px) rotate(-36deg)} }
    @keyframes fbScArmR { 0%,100%{transform:translate(0,0) rotate(0)} 42%{transform:translate(40px,-18px) rotate(64deg)} 64%{transform:translate(30px,10px) rotate(32deg)} }
    @keyframes fbScTorso { 0%,100%{transform:translate(0,0) rotate(0) scale(1)} 12%{transform:translate(0,4px) scale(1.04,.92)} 42%{transform:translate(5px,20px) rotate(16deg) scale(.96)} 64%{transform:translate(-4px,14px) rotate(-10deg)} }
    @keyframes fbMagBurst { 0%{opacity:0;transform:scale(.35)} 18%{opacity:.72;transform:scale(1.15)} 58%{opacity:.42;transform:scale(1.38)} 85%{opacity:.85;transform:scale(.5)} 100%{opacity:0;transform:scale(.2)} }
    @keyframes fbAcroFlip { 0%{transform:translateY(0) rotate(0) scale(1)} 14%{transform:translateY(6px) rotate(-8deg) scale(1.08,.88)} 48%{transform:translateY(-34px) rotate(195deg) scale(1.06)} 82%{transform:translateY(4px) rotate(360deg) scale(1.1,.89)} 100%{transform:translateY(0) rotate(360deg) scale(1)} }
  `;

  shadow.appendChild(style);

  // Interactive Bubble & Product Reveal Stage
  const stage = document.createElement('div');
  stage.className = 'fb-stage';
  shadow.appendChild(stage);

  const wrap = document.createElement('div');
  wrap.className = 'fb-wrap';
  wrap.innerHTML = `
    <div class="fb-sr" id="fb-live" aria-live="polite"></div>

    <section class="fb-chat" id="fb-chat" role="dialog" aria-label="Farme Digital Consultation" hidden>
      <div class="fb-chat-header" id="fb-chat-header">
        <div class="fb-chat-h-left">
          <div class="fb-chat-badge"><img src="./assets/farme-digital-logo.png" alt="Farme Digital" /></div>
          <div>
            <p class="fb-chat-title" id="fb-h-title"></p>
            <p class="fb-chat-sub"><span class="fb-dot"></span><span id="fb-h-sub"></span></p>
          </div>
        </div>
        <button type="button" class="fb-chat-iconbtn" id="fb-close" aria-label="Close">×</button>
      </div>
      <div class="fb-chat-body" id="fb-body">
        <div id="fb-msgs"></div>
        <div class="fb-services" id="fb-services"></div>
      </div>
      <div class="fb-chat-foot">
        <div class="fb-input-row">
          <input type="text" class="fb-input" id="fb-input" />
          <button type="button" class="fb-send" id="fb-send" aria-label="Send to WhatsApp">➤</button>
        </div>
        <a class="fb-wa-cta" id="fb-wa" target="_blank" rel="noopener noreferrer">
          <span>💬</span><span id="fb-wa-label"></span>
        </a>
      </div>
    </section>

    <div class="fb-bubble" id="fb-bubble" role="button" tabindex="0">
      <div class="fb-bubble-head">
        <span class="fb-brand"><img class="fb-brand-icon" src="./assets/farme-digital-logo.png" alt="" /><span id="fb-b-brand"></span></span>
        <button type="button" class="fb-x" id="fb-b-x" aria-label="Dismiss greeting">×</button>
      </div>
      <div id="fb-b-content"></div>
      <div class="fb-bubble-foot">
        <span class="fb-bubble-cta" id="fb-b-cta"></span>
      </div>
      <span class="fb-bubble-tail tail-bottom" id="fb-b-tail" aria-hidden="true"></span>
    </div>

    <button type="button" draggable="false" class="fb-trigger" id="fb-trigger" aria-expanded="false" aria-label="Chat with Farme Bot. Press and drag robot directly to move.">
      <span class="fb-aura" aria-hidden="true"></span>
      <svg id="fb-robot-svg" width="80" height="89" viewBox="0 0 140 156" fill="none" xmlns="http://www.w3.org/2000/svg" style="pointer-events:none;position:relative;display:block;overflow:visible;filter:drop-shadow(0 10px 18px rgba(15,40,36,0.22));">
        <defs>
          <radialGradient id="fdHull" cx="32%" cy="24%" r="74%">
            <stop offset="0%" stop-color="#FFFFFF"/><stop offset="56%" stop-color="#F1F5F8"/><stop offset="86%" stop-color="#D3DFE7"/><stop offset="100%" stop-color="#B8C8D4"/>
          </radialGradient>
          <radialGradient id="fdTorso" cx="35%" cy="22%" r="78%">
            <stop offset="0%" stop-color="#FFFFFF"/><stop offset="58%" stop-color="#EDF3F6"/><stop offset="88%" stop-color="#C8D7E2"/><stop offset="100%" stop-color="#9EDCD2"/>
          </radialGradient>
          <linearGradient id="fdVisor" x1="30" y1="38" x2="108" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#163042"/><stop offset="48%" stop-color="#091620"/><stop offset="100%" stop-color="#13223A"/>
          </linearGradient>
          <linearGradient id="fdBrand" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#10E8A8"/><stop offset="52%" stop-color="#1992F5"/><stop offset="100%" stop-color="#7C3FF7"/>
          </linearGradient>
          <linearGradient id="fdGlare" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.62"/><stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.12"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
          </linearGradient>
          <radialGradient id="fdThruster" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stop-color="#16F7BC" stop-opacity="0.95"/><stop offset="55%" stop-color="#198CF0" stop-opacity="0.45"/><stop offset="100%" stop-color="#7438F5" stop-opacity="0"/>
          </radialGradient>
          <filter id="fdGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.1" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <ellipse cx="70" cy="148" rx="30" ry="5.5" fill="#0F2A24" class="fb-shadow"/>
        <g class="fb-float">
          <circle cx="70" cy="82" r="34" stroke="url(#fdBrand)" stroke-width="3" stroke-dasharray="8 6" fill="none" opacity="0" class="fb-mag-ring"/>
          <g class="fb-p-torso">
            <ellipse cx="70" cy="134" rx="22" ry="10" fill="url(#fdThruster)"/>
            <path d="M42 92 C42 86 98 86 98 92 L95 119 C94 129 84 135 70 135 C56 135 46 129 45 119 Z" fill="url(#fdTorso)" stroke="#C5D3DD" stroke-width="1.2"/>
            <rect x="52" y="84" width="36" height="8" rx="4" fill="#2A3E4C"/>
            <rect x="56" y="99" width="28" height="20" rx="9" fill="#0C1B26" stroke="#DCE6EC" stroke-width="1.5"/>
            <path d="M64 106.5 C66 103.8 70.5 103.5 76.5 103.2 C75.2 106 73 107.2 69.5 107.2 C66.8 107.2 65.2 107.8 64 109.2 Z" fill="#10E8A8"/>
            <path d="M63 114.8 C64.8 110.5 67.5 109.2 74.5 109 C73.2 111.5 71.2 112.5 67.8 112.5 C66.4 112.5 65.5 114.2 63 114.8 Z" fill="#8548FF"/>
          </g>
          <g class="fb-p-arm-l">
            <g class="fb-arm-l">
              <path d="M36 96 C23 100 18 112 22 122 C25 129 33 128 36 121 C39 114 40 105 40 99 Z" fill="url(#fdHull)" stroke="#C2D0DA" stroke-width="1.2"/>
              <circle cx="34" cy="98" r="5" fill="#9EB0BE"/>
            </g>
          </g>
          <g class="fb-p-arm-r">
            <g class="fb-arm-r">
              <path d="M103 96 C115 92 124 81 124 68 C124 60 116 58 112 64 C108 71 107 82 100 90 Z" fill="url(#fdHull)" stroke="#C2D0DA" stroke-width="1.2"/>
              <circle cx="118.5" cy="64.5" r="4.5" fill="url(#fdBrand)"/>
              <circle cx="105" cy="96" r="5" fill="#9EB0BE"/>
            </g>
          </g>
          <g class="fb-p-antenna">
            <line x1="70" y1="27" x2="70" y2="15" stroke="#8CA0AE" stroke-width="3.5" stroke-linecap="round"/>
            <g class="fb-orb">
              <circle cx="70" cy="11" r="8.5" fill="url(#fdBrand)" opacity="0.28"/>
              <circle cx="70" cy="11" r="5.2" fill="url(#fdBrand)"/>
              <circle cx="68.3" cy="9.4" r="1.6" fill="#FFFFFF" opacity="0.85"/>
            </g>
          </g>
          <g class="fb-p-ear-l">
            <rect x="23" y="48" width="11" height="24" rx="5.5" fill="#DCE6EC" stroke="#B6C6D2" stroke-width="1.1"/>
            <rect x="25.5" y="54" width="3.5" height="12" rx="1.75" fill="url(#fdBrand)"/>
          </g>
          <g class="fb-p-ear-r">
            <rect x="106" y="48" width="11" height="24" rx="5.5" fill="#DCE6EC" stroke="#B6C6D2" stroke-width="1.1"/>
            <rect x="111" y="54" width="3.5" height="12" rx="1.75" fill="url(#fdBrand)"/>
          </g>
          <g class="fb-p-head">
            <rect x="30" y="26" width="80" height="63" rx="31" fill="url(#fdHull)" stroke="#C6D4DE" stroke-width="1.3"/>
            <path d="M44 35 C52 29 67 28 80 31 C68 32 54 34 45 41 C43 42.5 41.5 37 44 35 Z" fill="#FFFFFF" opacity="0.85"/>
            <rect x="38" y="39" width="64" height="42" rx="20" fill="url(#fdVisor)" stroke="#254257" stroke-width="1.5"/>
            <path d="M46 43 C58 40 77 40 90 44 C82 48 59 51 44 55 C42 50 43 45 46 43 Z" fill="url(#fdGlare)"/>
            <g class="fb-eyes" id="fb-eyes-normal" filter="url(#fdGlow)">
              <rect x="51" y="54.5" width="11" height="14" rx="5.5" fill="#18F7BC"/>
              <circle cx="54.2" cy="58" r="2.2" fill="#FFFFFF" opacity="0.9"/>
              <rect x="78" y="54.5" width="11" height="14" rx="5.5" fill="#18F7BC"/>
              <circle cx="81.2" cy="58" r="2.2" fill="#FFFFFF" opacity="0.9"/>
              <path d="M65 71.5 Q70 74.8 75 71.5" stroke="#18F7BC" stroke-width="2.3" stroke-linecap="round" fill="none" opacity="0.9"/>
            </g>
            <g class="fb-eyes" id="fb-eyes-happy" filter="url(#fdGlow)" style="display:none;">
              <path d="M50.5 62 C53 56.5 59.5 56.5 62 62" stroke="#18F7BC" stroke-width="3.6" stroke-linecap="round" fill="none"/>
              <path d="M78 62 C80.5 56.5 87 56.5 89.5 62" stroke="#18F7BC" stroke-width="3.6" stroke-linecap="round" fill="none"/>
              <ellipse cx="48.5" cy="68" rx="4" ry="2" fill="#7C3FF7" opacity="0.55"/>
              <ellipse cx="91.5" cy="68" rx="4" ry="2" fill="#7C3FF7" opacity="0.55"/>
              <path d="M63.5 71 Q70 76.5 76.5 71" stroke="#18F7BC" stroke-width="2.3" stroke-linecap="round" fill="none"/>
            </g>
          </g>
        </g>
      </svg>
    </button>
  `;
  shadow.appendChild(wrap);
  document.body.appendChild(host);

  const chatEl = shadow.getElementById('fb-chat');
  const chatHeaderEl = shadow.getElementById('fb-chat-header');
  const bubbleEl = shadow.getElementById('fb-bubble');
  const bubbleTailEl = shadow.getElementById('fb-b-tail');
  const triggerEl = shadow.getElementById('fb-trigger');
  const robotSvgEl = shadow.getElementById('fb-robot-svg');
  const liveEl = shadow.getElementById('fb-live');
  const msgsEl = shadow.getElementById('fb-msgs');
  const servicesEl = shadow.getElementById('fb-services');
  const bodyEl = shadow.getElementById('fb-body');
  const inputEl = shadow.getElementById('fb-input');
  const waLinkEl = shadow.getElementById('fb-wa');
  const eyesNormal = shadow.getElementById('fb-eyes-normal');
  const eyesHappy = shadow.getElementById('fb-eyes-happy');

  let pos = loadPos();
  let chatOpen = false;
  let bubbleDismissed = false;
  let hovered = false;
  let isDragging = false;
  let suppressClick = false;
  let activeTrick = null;
  let nextTrick = 'scatter';
  let trickTimer = null;
  let prodIdx = 0;
  let activeCardEl = null;
  let cardAutoHideTimer = null;
  let promptIdx = 0;
  let selectedServiceId = null;
  let lang = getLang();

  const drag = { active: false, moved: false, id: -1, sx: 0, sy: 0, ox: 0, oy: 0 };

  const announce = (msg) => {
    liveEl.textContent = msg;
    window.setTimeout(() => { liveEl.textContent = ''; }, 1200);
  };

  const updateEyes = () => {
    const isHappy = hovered || chatOpen || isDragging || Boolean(activeTrick);
    eyesNormal.style.display = isHappy ? 'none' : '';
    eyesHappy.style.display = isHappy ? '' : 'none';
  };

  // Trigger Acrobatic Tricks: 7-Part Magnetic Scatter & Reassemble OR 360 Flip!
  const playTrick = (forced) => {
    const kind = forced || nextTrick;
    nextTrick = kind === 'scatter' ? 'flip' : 'scatter';
    activeTrick = kind;
    robotSvgEl.classList.remove('fb-trick-scatter', 'fb-trick-flip');
    void robotSvgEl.getBoundingClientRect();
    robotSvgEl.classList.add(kind === 'scatter' ? 'fb-trick-scatter' : 'fb-trick-flip');
    updateEyes();
    if (trickTimer) window.clearTimeout(trickTimer);
    trickTimer = window.setTimeout(() => {
      robotSvgEl.classList.remove('fb-trick-scatter', 'fb-trick-flip');
      activeTrick = null;
      updateEyes();
    }, kind === 'scatter' ? 2180 : 1320);
  };

  const showRevealedCard = (bx, by, product) => {
    if (activeCardEl) activeCardEl.remove();
    if (cardAutoHideTimer) window.clearTimeout(cardAutoHideTimer);

    const card = document.createElement('div');
    card.className = 'fb-card';
    const cx = Math.max(14, Math.min(window.innerWidth - 262, bx - 88));
    const cy = Math.max(68, Math.min(window.innerHeight - 172, by - 36));
    card.style.left = `${Math.round(cx)}px`;
    card.style.top = `${Math.round(cy)}px`;

    const iconHtml = product.icon
      ? `<img class="fb-card-icon" src="${product.icon}" alt="${product.name}" />`
      : `<div class="fb-card-emoji">${product.emoji}</div>`;

    card.innerHTML = `
      <div class="fb-card-head">
        <div class="fb-card-id">
          ${iconHtml}
          <div style="min-width:0">
            <p class="fb-card-name">${product.name}</p>
            <span class="fb-card-badge">${product.badge[lang]}</span>
          </div>
        </div>
        <button type="button" class="fb-x" aria-label="Close">×</button>
      </div>
      <p class="fb-card-desc">${product.tagline[lang]}</p>
      <button type="button" class="fb-card-cta" style="background:linear-gradient(95deg,#0F4C3A 0%,${product.accent} 100%)">${product.cta[lang]}</button>
    `;

    card.querySelector('.fb-x').addEventListener('click', () => {
      card.remove();
      activeCardEl = null;
    });

    card.querySelector('.fb-card-cta').addEventListener('click', () => {
      card.remove();
      activeCardEl = null;
      if (product.modalId && typeof window.farmeOpenProduct === 'function') {
        window.farmeOpenProduct(product.modalId);
      } else if (product.href) {
        if (product.external) window.open(product.href, '_blank', 'noopener,noreferrer');
        else window.location.href = product.href;
      }
    });

    card.addEventListener('mouseenter', () => {
      if (cardAutoHideTimer) window.clearTimeout(cardAutoHideTimer);
    });
    card.addEventListener('mouseleave', () => {
      cardAutoHideTimer = window.setTimeout(() => {
        card.remove();
        if (activeCardEl === card) activeCardEl = null;
      }, 5000);
    });

    stage.appendChild(card);
    activeCardEl = card;
    cardAutoHideTimer = window.setTimeout(() => {
      card.remove();
      if (activeCardEl === card) activeCardEl = null;
    }, 9500);
  };

  const spawnProductBubbles = (count = 2) => {
    const existing = stage.querySelectorAll('.fb-soap');
    if (existing.length >= 3) existing[0].remove();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const onLeft = pos.x + BOT_W / 2 < vw / 2;
    for (let i = 0; i < count; i++) {
      const product = PRODUCTS[prodIdx % PRODUCTS.length];
      prodIdx += 1;
      const offsetX = onLeft ? 28 + i * 94 : -(38 + i * 94);
      const bx = Math.round(Math.max(20, Math.min(vw - 84, pos.x + offsetX)));
      const startY = Math.round(Math.max(64, Math.min(vh * 0.36, pos.y - 260) - i * 44));
      const fallY = Math.round(Math.max(260, vh - startY - 36));
      const sway = (i % 2 === 0 ? 1 : -1) * (14 + (i % 3) * 4);
      const durSec = 7.2 + i * 0.9;

      const bub = document.createElement('button');
      bub.type = 'button';
      bub.className = 'fb-soap';
      bub.style.left = `${bx}px`;
      bub.style.top = `${startY}px`;
      bub.style.setProperty('--fall-y', `${fallY}px`);
      bub.style.setProperty('--sway', `${sway}px`);
      bub.style.setProperty('--drop-dur', `${durSec}s`);
      bub.title = `Pop bubble: ${product.name}`;
      bub.setAttribute('aria-label', `Pop bubble to reveal ${product.name}`);
      bub.innerHTML = `<span class="fb-soap-glare"></span>${
        product.icon ? `<img src="${product.icon}" alt="" />` : `<span style="font-size:22px;line-height:1">${product.emoji}</span>`
      }`;

      const autoRemove = window.setTimeout(() => bub.remove(), Math.round(durSec * 1000) + 250);
      bub.addEventListener('animationend', () => {
        window.clearTimeout(autoRemove);
        bub.remove();
      });

      bub.addEventListener('click', () => {
        const liveRect = bub.getBoundingClientRect();
        const liveX = Math.round(liveRect.left);
        const liveY = Math.round(liveRect.top);
        window.clearTimeout(autoRemove);
        bub.remove();
        // Radial droplet spark pop burst right where the falling bubble was clicked!
        const burst = document.createElement('div');
        burst.className = 'fb-burst';
        burst.style.left = `${liveX + 28}px`;
        burst.style.top = `${liveY + 28}px`;
        SPARK_VECTORS.forEach((v) => {
          const sp = document.createElement('span');
          sp.className = 'fb-spark';
          sp.style.backgroundColor = v.color;
          sp.style.boxShadow = `0 0 8px ${v.color}`;
          sp.style.setProperty('--dx', v.dx);
          sp.style.setProperty('--dy', v.dy);
          burst.appendChild(sp);
        });
        stage.appendChild(burst);
        window.setTimeout(() => burst.remove(), 500);
        showRevealedCard(liveX, liveY, product);
      });

      stage.appendChild(bub);
    }
  };

  const applyPosition = (p) => {
    pos = clampPos(p.x, p.y);
    wrap.style.left = `${pos.x}px`;
    wrap.style.top = `${pos.y}px`;

    const alignLeft = pos.x + BOT_W / 2 < window.innerWidth / 2;
    const bubbleBelow = pos.y < 185;
    const chatBelow = pos.y < 420 && window.innerHeight - (pos.y + BOT_H) > pos.y;

    bubbleEl.style.left = alignLeft ? '0px' : 'auto';
    bubbleEl.style.right = alignLeft ? 'auto' : '0px';
    bubbleEl.style.top = bubbleBelow ? `${BOT_H + 10}px` : 'auto';
    bubbleEl.style.bottom = bubbleBelow ? 'auto' : `${BOT_H + 10}px`;

    bubbleTailEl.className = `fb-bubble-tail ${bubbleBelow ? 'tail-top' : 'tail-bottom'}`;
    bubbleTailEl.style.left = alignLeft ? '32px' : 'auto';
    bubbleTailEl.style.right = alignLeft ? 'auto' : '32px';

    chatEl.style.left = alignLeft ? '0px' : 'auto';
    chatEl.style.right = alignLeft ? 'auto' : '0px';
    chatEl.style.top = chatBelow ? `${BOT_H + 10}px` : 'auto';
    chatEl.style.bottom = chatBelow ? 'auto' : `${BOT_H + 10}px`;
  };

  const updateWaHref = () => {
    const c = COPY[lang];
    const srv = c.services.find((s) => s.id === selectedServiceId);
    const base = srv ? srv.wa : c.defaultWa;
    const note = inputEl.value.trim();
    const msg = note ? `${base}${c.notePrefix}${note}` : base;
    waLinkEl.href = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(msg)}`;
  };

  const renderBubbleText = (typing) => {
    const el = shadow.getElementById('fb-b-content');
    if (typing) {
      el.innerHTML =
        '<div class="fb-typing"><span class="fb-t1" style="background:#10D49B"></span><span class="fb-t2" style="background:#198CF0"></span><span class="fb-t3" style="background:#7438F5"></span></div>';
    } else {
      el.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'fb-bubble-text';
      p.textContent = COPY[lang].prompts[promptIdx % COPY[lang].prompts.length];
      el.appendChild(p);
    }
  };

  const appendMsg = (sender, text) => {
    const row = document.createElement('div');
    row.className = `fb-msg-row ${sender}`;
    const div = document.createElement('div');
    div.className = `fb-msg ${sender}`;
    div.textContent = text;
    row.appendChild(div);
    msgsEl.appendChild(row);
    bodyEl.scrollTop = bodyEl.scrollHeight;
  };

  const renderCopy = (resetMsgs) => {
    const c = COPY[lang];
    shadow.getElementById('fb-b-brand').textContent = c.brandTag;
    shadow.getElementById('fb-b-cta').textContent = c.clickCta;
    shadow.getElementById('fb-h-title').textContent = c.headerTitle;
    shadow.getElementById('fb-h-sub').textContent = c.headerStatus;
    shadow.getElementById('fb-wa-label').textContent = c.waBtn;
    triggerEl.title = c.triggerTitle;
    inputEl.placeholder = c.placeholder;
    renderBubbleText(false);

    if (resetMsgs) {
      msgsEl.innerHTML = '';
      appendMsg('bot', c.welcome);
    }

    servicesEl.innerHTML = '';
    c.services.forEach((srv) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fb-srv${selectedServiceId === srv.id ? ' active' : ''}`;
      const t = document.createElement('span');
      t.className = 'fb-srv-t';
      t.textContent = `${srv.emoji} ${srv.label}`;
      const d = document.createElement('span');
      d.className = 'fb-srv-d';
      d.textContent = srv.shortDesc;
      btn.appendChild(t);
      btn.appendChild(d);
      btn.addEventListener('click', () => {
        selectedServiceId = srv.id;
        servicesEl.querySelectorAll('.fb-srv').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        appendMsg('user', `${srv.emoji} ${srv.label}`);
        updateWaHref();
        window.setTimeout(() => appendMsg('bot', srv.reply), 280);
      });
      servicesEl.appendChild(btn);
    });

    applyPosition(pos);
    updateWaHref();
  };

  const setOpen = (open) => {
    chatOpen = open;
    chatEl.hidden = !open;
    bubbleEl.hidden = open || bubbleDismissed || isDragging;
    triggerEl.setAttribute('aria-expanded', String(open));
    applyPosition(pos);
    updateEyes();
  };

  // Bulletproof window-level drag directly from pressing & holding the robot (or chat header)
  const attachDragHandle = (handleEl, ignoreChildButtons) => {
    handleEl.addEventListener('dragstart', (e) => e.preventDefault());

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (ignoreChildButtons && e.target.closest('button')) return;
      e.preventDefault();
      drag.active = true;
      drag.moved = false;
      drag.id = e.pointerId;
      drag.sx = e.clientX;
      drag.sy = e.clientY;
      drag.ox = e.clientX - pos.x;
      drag.oy = e.clientY - pos.y;

      const onWinMove = (ev) => {
        if (!drag.active || drag.id !== ev.pointerId) return;
        const dist = Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy);
        if (!drag.moved && dist >= 5) {
          drag.moved = true;
          isDragging = true;
          triggerEl.classList.add('dragging');
          chatHeaderEl.classList.add('dragging');
          bubbleEl.hidden = true;
          triggerEl.style.transform = 'scale(1.09)';
          updateEyes();
        }
        if (drag.moved) {
          applyPosition({ x: ev.clientX - drag.ox, y: ev.clientY - drag.oy });
        }
      };

      const onWinUp = (ev) => {
        if (!drag.active || drag.id !== ev.pointerId) return;
        const didMove = drag.moved;
        drag.active = false;
        drag.moved = false;
        window.removeEventListener('pointermove', onWinMove);
        window.removeEventListener('pointerup', onWinUp);
        window.removeEventListener('pointercancel', onWinUp);

        if (didMove) {
          suppressClick = true;
          window.setTimeout(() => { suppressClick = false; }, 80);
          isDragging = false;
          triggerEl.classList.remove('dragging');
          chatHeaderEl.classList.remove('dragging');
          triggerEl.style.transform = '';
          applyPosition({ x: ev.clientX - drag.ox, y: ev.clientY - drag.oy });
          savePos(pos);
          bubbleEl.hidden = chatOpen || bubbleDismissed;
          updateEyes();
          announce(pos.x + BOT_W / 2 < window.innerWidth / 2 ? COPY[lang].movedLeft : COPY[lang].movedRight);
        }
      };

      window.addEventListener('pointermove', onWinMove, { passive: true });
      window.addEventListener('pointerup', onWinUp);
      window.addEventListener('pointercancel', onWinUp);
    });
  };

  attachDragHandle(triggerEl, false);
  attachDragHandle(chatHeaderEl, true);

  triggerEl.addEventListener('click', () => {
    if (suppressClick) return;
    bubbleDismissed = false;
    setOpen(!chatOpen);
  });

  triggerEl.addEventListener('keydown', (e) => {
    const step = 24;
    let dx = 0; let dy = 0; let msg = '';
    if (e.key === 'ArrowLeft') { dx = -step; msg = COPY[lang].movedLeft; }
    else if (e.key === 'ArrowRight') { dx = step; msg = COPY[lang].movedRight; }
    else if (e.key === 'ArrowUp') { dy = -step; msg = COPY[lang].movedUp; }
    else if (e.key === 'ArrowDown') { dy = step; msg = COPY[lang].movedDown; }
    else return;
    e.preventDefault();
    applyPosition({ x: pos.x + dx, y: pos.y + dy });
    savePos(pos);
    announce(msg);
  });

  bubbleEl.addEventListener('click', () => setOpen(true));
  bubbleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); }
  });
  shadow.getElementById('fb-b-x').addEventListener('click', (e) => {
    e.stopPropagation();
    bubbleDismissed = true;
    bubbleEl.hidden = true;
  });
  shadow.getElementById('fb-close').addEventListener('click', () => setOpen(false));
  inputEl.addEventListener('input', updateWaHref);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); window.open(waLinkEl.href, '_blank', 'noopener,noreferrer'); }
  });
  shadow.getElementById('fb-send').addEventListener('click', () => {
    window.open(waLinkEl.href, '_blank', 'noopener,noreferrer');
  });

  [triggerEl, bubbleEl].forEach((el) => {
    el.addEventListener('mouseenter', () => { hovered = true; updateEyes(); });
    el.addEventListener('mouseleave', () => { hovered = false; updateEyes(); });
  });

  window.addEventListener('resize', () => applyPosition(pos));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chatOpen) setOpen(false); });

  let raf = 0;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (drag.active || activeTrick || raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const r = triggerEl.getBoundingClientRect();
        const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 360));
        const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 360));
        triggerEl.style.transform = `perspective(650px) rotateX(${(-dy * 10).toFixed(1)}deg) rotateY(${(dx * 13).toFixed(1)}deg) scale(${hovered ? 1.06 : 1})`;
        const eyeTransform = `translate(${(dx * 3.6).toFixed(1)}px, ${(dy * 2.6).toFixed(1)}px)`;
        eyesNormal.style.transform = eyeTransform;
        eyesHappy.style.transform = eyeTransform;
      });
    },
    { passive: true }
  );

  // 100% Automatic acrobatic tricks & falling product bubbles (zero buttons required!)
  window.setTimeout(() => {
    if (!chatOpen && !isDragging) playTrick('scatter');
  }, 1900);
  window.setTimeout(() => {
    if (!chatOpen && !isDragging) spawnProductBubbles(2);
  }, 4400);

  let showStep = 0;
  window.setInterval(() => {
    if (chatOpen || isDragging || document.hidden) return;
    showStep += 1;
    const mod = showStep % 4;
    if (mod === 1) playTrick('flip');
    else if (mod === 2) spawnProductBubbles(2);
    else if (mod === 3) playTrick('scatter');
    else spawnProductBubbles(2);
  }, 6500);

  window.setInterval(() => {
    if (chatOpen || bubbleDismissed || hovered || isDragging) return;
    renderBubbleText(true);
    window.setTimeout(() => {
      promptIdx = (promptIdx + 1) % COPY[lang].prompts.length;
      renderBubbleText(false);
    }, 520);
  }, 6800);

  new MutationObserver(() => {
    const next = getLang();
    if (next !== lang) {
      lang = next;
      renderCopy(true);
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  renderCopy(true);
  window.setTimeout(() => wrap.classList.add('visible'), 1100);
})();
