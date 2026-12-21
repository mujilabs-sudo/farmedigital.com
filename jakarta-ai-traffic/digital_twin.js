/**
 * Jakarta AI Traffic Light — High-Craft Head-to-Head Digital Twin Microsimulation
 * ===============================================================================
 * Runs TWO identical 4-arm Jakarta intersections side-by-side receiving the EXACT
 * same deterministic vehicle stream calibrated from empirical Jakarta CSV logs:
 *   - Left  Canvas: Fixed-Time Static Signal (120s cycle, 25s equal green/arm)
 *   - Right Canvas: Delft Predictive AI MPC (Upstream CCTV -> PKJI 2023 SMP
 *                   + Gap-Out Early Cut-Off + Bounded Bus Priority + Anti-Starvation)
 *
 * Rendering & Motion Architecture:
 *   - Fixed 40 Hz physics (dt = 0.025s) + sub-frame interpolation (alpha) -> locked 60/120 FPS
 *   - HiDPI (devicePixelRatio) scaling + Offscreen Static City/Road Layer Caching
 *   - Throttled DOM telemetry (5 Hz) + IntersectionObserver / visibilitychange auto-pause
 *   - Reduced-motion aware decorative pulses (`prefers-reduced-motion: reduce`)
 */

(function () {
  const LOGICAL_W = 560;
  const LOGICAL_H = 460;
  const CX = LOGICAL_W / 2;
  const CY = LOGICAL_H / 2;
  const ROAD_HALF = 48; // 96px total road width (2 incoming + 2 outgoing lanes)
  const STOP_OFFSET = ROAD_HALF + 14; // Stop line sits cleanly before the zebra crossing

  const ARM_SHORT = ['A (Utara)', 'B (Timur)', 'C (Selatan)', 'D (Barat)'];

  const VEH_SPEC = {
    motor: {
      label: 'Motor',
      emp: 0.3,
      pax: 1.2,
      len: 14,
      wid: 7,
      speed: 66,
      color: '#38bdf8',
      palette: ['#38bdf8', '#0ea5e9', '#7dd3fc', '#22d3ee'],
      fuelLph: 0.25,
    },
    mobil: {
      label: 'Mobil',
      emp: 1.0,
      pax: 1.5,
      len: 24,
      wid: 13,
      speed: 55,
      color: '#10b981',
      palette: ['#10b981', '#14b8a6', '#34d399', '#059669'],
      fuelLph: 0.90,
    },
    bus: {
      label: 'Bus TJ',
      emp: 1.6,
      pax: 45.0,
      len: 42,
      wid: 15,
      speed: 42,
      color: '#f59e0b',
      palette: ['#f59e0b', '#fbbf24'],
      fuelLph: 2.80,
    },
    truk: {
      label: 'Truk',
      emp: 1.6,
      pax: 1.2,
      len: 36,
      wid: 15,
      speed: 40,
      color: '#f43f5e',
      palette: ['#f43f5e', '#e11d48', '#fb7185'],
      fuelLph: 2.60,
    },
  };

  const SCENARIOS = {
    empirical_slipi: {
      name: 'Replay Empiris Slipi / S. Parman (Data Nyata CSV)',
      desc: 'Menggunakan komposisi kendaraan aktual & gelombang fluktuasi dari 3.600+ baris rekaman CCTV Slipi / Flyover Ladokgi.',
      armRates: [44, 14, 24, 11],
      useEmpiricalWaves: true,
    },
    user_case_40_10_15_8: {
      name: 'Kasus Asimetris Anda (Jalan A=40, B=10, C=15, D=8)',
      desc: 'Skenario rasio 40 : 10 : 15 : 8 kendaraan per siklus — membuktikan betapa besarnya wasted green pada lampu merah statis.',
      armRates: [40, 10, 15, 8],
      useEmpiricalWaves: false,
    },
    rush_hour_jakarta: {
      name: 'Jam Sibuk Pagi/Sore Jakarta (Beban Tinggi + Bus TJ)',
      desc: 'Volume tinggi di koridor utama dengan gelombang bus TransJakarta dan risiko antrean panjang.',
      armRates: [54, 18, 36, 16],
      useEmpiricalWaves: true,
    },
    bursty_platoon: {
      name: 'Gelombang Platoon Tidak Merata (Uji Prediksi Hulu + Gap-Out)',
      desc: 'Arus datang bergelombang (padat 25 detik lalu lengang 25 detik) — menguji keunggulan Prediksi Hulu & Early Cut-Off.',
      armRates: [38, 16, 30, 12],
      useEmpiricalWaves: false,
      bursty: true,
    },
  };

  const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let prefersReducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;
  if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
    reducedMotionQuery.addEventListener('change', (e) => {
      prefersReducedMotion = e.matches;
    });
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class IntersectionWorld {
    constructor(mode, opts) {
      this.mode = mode; // 'static' | 'ai'
      this.opts = opts;
      this.reset();
    }

    reset() {
      this.simTime = 0;
      this.activeArm = 0;
      this.phase = 'GREEN'; // 'GREEN' | 'YELLOW' | 'ALL_RED'
      this.phaseTimer = 0;
      this.targetGreen = this.mode === 'static' ? 25 : 22;
      this.nextArm = 1;
      this.armLastServed = [0, 0, 0, 0];
      this.lastBusPrioTime = -999;
      this.busExtendedThisPhase = false;
      this.lastAiEvent = 'SIAP — ANALISIS KORIDOR AKTIF';
      this.lastAiEventColor = '#38bdf8';

      // Visual effect pulses (e.g. gap-out ripple, TSP burst)
      this.ripples = [];

      // Vehicles per arm: pos goes from -250 (spawn) -> 0 (stop line) -> +295 (exit)
      this.vehicles = [[], [], [], []];
      this.nextVehId = 1;

      // Metrics
      this.completedCount = 0;
      this.completedPax = 0;
      this.totalDelayVehSec = 0;
      this.totalDelayPaxSec = 0;
      this.wastedGreenSec = 0;
      this.wastedGreenNow = false;
      this.gapOutCount = 0;
      this.busPrioCount = 0;
      this.maxQueue = 0;
      this.idleFuelLiters = 0;
      this.delayHistory = [];
      this._lastHistSec = 0;
    }

    pushRipple(color, arm) {
      if (prefersReducedMotion) return;
      this.ripples.push({ color, arm, age: 0, maxAge: 1.1 });
      if (this.ripples.length > 6) this.ripples.shift();
    }

    spawnVehicle(arm, vtype, lane) {
      const sp = VEH_SPEC[vtype];
      const list = this.vehicles[arm];
      const lastSameLane = [...list].reverse().find(v => v.lane === lane);
      let startPos = -248;
      if (lastSameLane && lastSameLane.pos < startPos + sp.len + 14) {
        startPos = lastSameLane.pos - sp.len - 14;
      }
      const id = this.nextVehId++;
      const color = sp.palette[id % sp.palette.length];
      // Slight organic lateral jitter for motorcycles & cars
      const latJitter = vtype === 'motor' ? ((id % 5) - 2) * 1.4 : ((id % 3) - 1) * 0.6;
      list.push({
        id,
        arm,
        type: vtype,
        color,
        lane,
        latJitter,
        pos: startPos,
        prevPos: startPos,
        speed: sp.speed * 0.78,
        braking: false,
        waitSec: 0,
        crossed: false,
      });
    }

    getArmMetrics(arm) {
      const list = this.vehicles[arm];
      let queueCount = 0;
      let queueSmp = 0;
      let nearStopCount = 0;
      let upstreamSmp = 0;
      let hasBusNear = false;

      for (const v of list) {
        const sp = VEH_SPEC[v.type];
        if (v.pos <= 4) {
          if (v.pos > -130) {
            nearStopCount++;
            if (v.speed < 10 || v.pos > -92) {
              queueCount++;
              queueSmp += sp.emp;
            }
          }
          if (v.pos <= -88 && v.pos >= -210) {
            upstreamSmp += sp.emp;
          }
          if (v.type === 'bus' && v.pos > -175 && v.pos <= 2) {
            hasBusNear = true;
          }
        }
      }
      return { queueCount, queueSmp, nearStopCount, upstreamSmp, hasBusNear };
    }

    chooseNextAiArm() {
      let bestArm = (this.activeArm + 1) % 4;
      let bestScore = -1;
      for (let a = 0; a < 4; a++) {
        if (a === this.activeArm) continue;
        const m = this.getArmMetrics(a);
        const waitAge = this.simTime - this.armLastServed[a];
        const predAdd = this.opts.predictive ? m.upstreamSmp * 0.85 : 0;
        const busBonus = (this.opts.busPriority && m.hasBusNear && (this.simTime - this.lastBusPrioTime >= 45)) ? 7.5 : 0;
        const starvBonus = waitAge > 65 ? (waitAge - 65) * 0.6 : 0;
        const score = m.queueSmp + predAdd + busBonus + starvBonus;
        if (score > bestScore) {
          bestScore = score;
          bestArm = a;
        }
      }
      return bestArm;
    }

    step(dt) {
      this.simTime += dt;
      this.phaseTimer += dt;

      // Advance ripple effects
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        this.ripples[i].age += dt;
        if (this.ripples[i].age >= this.ripples[i].maxAge) {
          this.ripples.splice(i, 1);
        }
      }

      // 1. Signal Controller Logic
      const actM = this.getArmMetrics(this.activeArm);
      const otherWaiting = [0, 1, 2, 3].some(a => a !== this.activeArm && this.getArmMetrics(a).queueCount > 0);

      if (this.phase === 'GREEN') {
        const armEmptyNearStop = actM.nearStopCount === 0;
        this.wastedGreenNow = armEmptyNearStop && otherWaiting;
        if (this.wastedGreenNow) {
          this.wastedGreenSec += dt;
        }

        if (this.mode === 'static') {
          if (this.phaseTimer >= 25.0) {
            this.phase = 'YELLOW';
            this.phaseTimer = 0;
            this.nextArm = (this.activeArm + 1) % 4;
          }
        } else {
          const minGreen = 7.0;
          const maxGreen = 46.0;

          if (
            this.opts.busPriority &&
            !this.busExtendedThisPhase &&
            actM.hasBusNear &&
            this.phaseTimer >= this.targetGreen - 4.0 &&
            this.phaseTimer < maxGreen - 6.0 &&
            this.simTime - this.lastBusPrioTime >= 45.0
          ) {
            this.targetGreen = Math.min(maxGreen, this.targetGreen + 6.0);
            this.busExtendedThisPhase = true;
            this.lastBusPrioTime = this.simTime;
            this.busPrioCount++;
            this.lastAiEvent = `BUS PRIORITY TSP (+6 dtk di ${ARM_SHORT[this.activeArm]})`;
            this.lastAiEventColor = '#f59e0b';
            this.pushRipple('#f59e0b', this.activeArm);
          }

          const platoonImminent = this.opts.predictive && actM.upstreamSmp >= 2.2;
          if (this.opts.gapOut && this.phaseTimer >= minGreen && armEmptyNearStop && otherWaiting && !platoonImminent) {
            this.phase = 'YELLOW';
            this.phaseTimer = 0;
            this.nextArm = this.chooseNextAiArm();
            this.gapOutCount++;
            this.lastAiEvent = `GAP-OUT CUT-OFF! Hemat ${Math.max(1, Math.round(this.targetGreen - this.phaseTimer))}d hijau kosong`;
            this.lastAiEventColor = '#10b981';
            this.pushRipple('#10b981', this.activeArm);
          } else if (this.opts.predictive && armEmptyNearStop && platoonImminent && this.phaseTimer < this.targetGreen) {
            this.lastAiEvent = `TAHAN HIJAU: Platoon Hulu (+${actM.upstreamSmp.toFixed(1)} SMP) segera tiba`;
            this.lastAiEventColor = '#a78bfa';
          } else if (this.phaseTimer >= this.targetGreen || this.phaseTimer >= maxGreen) {
            if (!otherWaiting && this.phaseTimer < maxGreen) {
              this.targetGreen = Math.min(maxGreen, this.phaseTimer + 4.0);
            } else {
              this.phase = 'YELLOW';
              this.phaseTimer = 0;
              this.nextArm = this.chooseNextAiArm();
            }
          }
        }
      } else if (this.phase === 'YELLOW') {
        this.wastedGreenNow = false;
        if (this.phaseTimer >= 2.5) {
          this.phase = 'ALL_RED';
          this.phaseTimer = 0;
        }
      } else if (this.phase === 'ALL_RED') {
        this.wastedGreenNow = false;
        if (this.phaseTimer >= 1.5) {
          this.activeArm = this.nextArm;
          this.phase = 'GREEN';
          this.phaseTimer = 0;
          this.armLastServed[this.activeArm] = this.simTime;
          this.busExtendedThisPhase = false;
          if (this.mode === 'static') {
            this.targetGreen = 25.0;
          } else {
            const nm = this.getArmMetrics(this.activeArm);
            const projSmp = nm.queueSmp + (this.opts.predictive ? nm.upstreamSmp * 0.80 : 0);
            this.targetGreen = Math.max(9.0, Math.min(44.0, Math.round(6.0 + projSmp * 2.1)));
            this.lastAiEvent = `FASE ${ARM_SHORT[this.activeArm]} -> Hijau Prediktif ${this.targetGreen}d (${projSmp.toFixed(1)} SMP)`;
            this.lastAiEventColor = '#38bdf8';
            this.pushRipple('#38bdf8', this.activeArm);
          }
        }
      }

      // 2. Smooth Car-Following & Discharge Physics (with front-bumper stop alignment)
      let curTotalQueue = 0;
      for (let arm = 0; arm < 4; arm++) {
        const list = this.vehicles[arm];
        const isGreen = arm === this.activeArm && this.phase === 'GREEN';

        for (let lane = 0; lane < 2; lane++) {
          const laneVehs = list.filter(v => v.lane === lane).sort((a, b) => b.pos - a.pos);
          for (let i = 0; i < laneVehs.length; i++) {
            const v = laneVehs[i];
            const sp = VEH_SPEC[v.type];
            v.prevPos = v.pos;

            let targetSpeed = sp.speed;
            const frontPos = v.pos + sp.len * 0.5;

            // Stop line constraint (front bumper aligns cleanly before white stop line at pos = 0)
            if (!isGreen && frontPos <= 2) {
              const distToStop = -3 - frontPos;
              if (distToStop < 48) {
                targetSpeed = Math.min(targetSpeed, Math.max(0, distToStop * 1.45));
              }
              if (distToStop <= 1.5) targetSpeed = 0;
            }

            // Car-following constraint against leader vehicle
            if (i > 0) {
              const lead = laneVehs[i - 1];
              const leadSp = VEH_SPEC[lead.type];
              const minGap = leadSp.len * 0.5 + sp.len * 0.5 + (v.type === 'motor' ? 6 : 10);
              const gap = lead.pos - v.pos - minGap;
              if (gap < 36) {
                targetSpeed = Math.min(targetSpeed, Math.max(0, gap * 1.65));
              }
              if (gap <= 1) targetSpeed = 0;
            }

            // Smooth acceleration / braking curve
            if (targetSpeed > v.speed) {
              const accel = v.type === 'motor' ? 58 : (v.type === 'mobil' ? 40 : 24);
              v.speed = Math.min(targetSpeed, v.speed + accel * dt);
              v.braking = false;
            } else {
              const decel = v.speed - targetSpeed;
              v.speed = Math.max(targetSpeed, v.speed - 98 * dt);
              v.braking = decel > 3.5 || (v.pos <= 0 && v.speed < 6);
            }

            v.pos += v.speed * dt;

            if (v.pos <= 0 && v.speed < 10) {
              v.waitSec += dt;
              curTotalQueue++;
              this.idleFuelLiters += (sp.fuelLph / 3600.0) * dt;
            }

            if (!v.crossed && v.pos > 16) {
              v.crossed = true;
              this.completedCount++;
              this.completedPax += sp.pax;
              this.totalDelayVehSec += v.waitSec;
              this.totalDelayPaxSec += v.waitSec * sp.pax;
            }
          }
        }

        this.vehicles[arm] = list.filter(v => v.pos < 295);
      }

      if (curTotalQueue > this.maxQueue) this.maxQueue = curTotalQueue;

      if (this.simTime - this._lastHistSec >= 4.0) {
        this._lastHistSec = this.simTime;
        this.delayHistory.push({
          t: Math.round(this.simTime),
          avgDelay: this.completedCount > 0 ? this.totalDelayVehSec / this.completedCount : 0,
          queue: curTotalQueue,
        });
        if (this.delayHistory.length > 60) this.delayHistory.shift();
      }
    }

    getSummary() {
      const flat = this.vehicles.flat();
      let activeWaitVeh = 0;
      let activeCount = 0;
      let activeWaitPax = 0;
      let activePax = 0;
      let curQueue = 0;

      for (const v of flat) {
        if (!v.crossed) {
          const pax = VEH_SPEC[v.type].pax;
          activeWaitVeh += v.waitSec;
          activeCount++;
          activeWaitPax += v.waitSec * pax;
          activePax += pax;
        }
        if (v.pos <= 0 && v.speed < 10) curQueue++;
      }

      const denomVeh = Math.max(1, this.completedCount + activeCount);
      const avgVehDelay = (this.totalDelayVehSec + activeWaitVeh) / denomVeh;
      const denomPax = Math.max(1, this.completedPax + activePax);
      const avgPaxDelay = (this.totalDelayPaxSec + activeWaitPax) / denomPax;

      return {
        avgVehDelay,
        avgPaxDelay,
        wastedGreenSec: this.wastedGreenSec,
        completedCount: this.completedCount,
        curQueue,
        maxQueue: this.maxQueue,
        gapOutCount: this.gapOutCount,
        busPrioCount: this.busPrioCount,
        idleFuelLiters: this.idleFuelLiters,
      };
    }
  }

  // ===========================================================================
  // OFFSCREEN STATIC URBAN LAYER CACHE (Crisp HiDPI, Zero Per-Frame Overhead)
  // ===========================================================================
  let cachedBgCanvas = null;
  let cachedBgDpr = 0;

  function ensureCanvasHiDPI(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(LOGICAL_W * dpr);
    const targetH = Math.round(LOGICAL_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return dpr;
  }

  function getStaticUrbanLayer(dpr) {
    if (cachedBgCanvas && cachedBgDpr === dpr) return cachedBgCanvas;

    const bg = document.createElement('canvas');
    bg.width = Math.round(LOGICAL_W * dpr);
    bg.height = Math.round(LOGICAL_H * dpr);
    const ctx = bg.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = LOGICAL_W;
    const H = LOGICAL_H;
    const R = ROAD_HALF;
    const curbR = 16;

    // 1. Deep Smart-City Command Backdrop with subtle architectural blueprint grid
    const bgGrad = ctx.createRadialGradient(CX, CY, 40, CX, CY, 340);
    bgGrad.addColorStop(0, '#0d1526');
    bgGrad.addColorStop(1, '#070c17');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 20; x < W; x += 28) {
      ctx.moveTo(x, 0); ctx.lineTo(x, H);
    }
    for (let y = 20; y < H; y += 28) {
      ctx.moveTo(0, y); ctx.lineTo(W, y);
    }
    ctx.stroke();

    // 2. Sidewalk Aprons & Architectural Urban City Blocks in the 4 Quadrants
    const quads = [
      { x: 0, y: 0, w: CX - R - 10, h: CY - R - 10, corner: 'br' },
      { x: CX + R + 10, y: 0, w: W - (CX + R + 10), h: CY - R - 10, corner: 'bl' },
      { x: CX + R + 10, y: CY + R + 10, w: W - (CX + R + 10), h: H - (CY + R + 10), corner: 'tl' },
      { x: 0, y: CY + R + 10, w: CX - R - 10, h: H - (CY + R + 10), corner: 'tr' },
    ];

    // Raised sidewalk base
    ctx.fillStyle = '#121c2e';
    ctx.fillRect(0, 0, CX - R, CY - R);
    ctx.fillRect(CX + R, 0, W - (CX + R), CY - R);
    ctx.fillRect(CX + R, CY + R, W - (CX + R), H - (CY + R));
    ctx.fillRect(0, CY + R, CX - R, H - (CY + R));

    // Stylized urban building footprints + green median strips inside each quadrant
    quads.forEach((q, idx) => {
      // Inner landscaped urban block
      const pad = 16;
      const bx = q.x + (idx === 0 || idx === 3 ? 12 : pad);
      const by = q.y + (idx === 0 || idx === 1 ? 14 : pad);
      const bw = q.w - (pad + 12);
      const bh = q.h - (pad + 14);
      if (bw > 40 && bh > 40) {
        // Subtle plaza turf
        ctx.fillStyle = 'rgba(16, 185, 129, 0.055)';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Building footprint with soft architectural shadow
        const bldgW = bw * 0.62;
        const bldgH = bh * 0.56;
        const bldgX = idx === 0 || idx === 3 ? bx + 8 : bx + bw - bldgW - 8;
        const bldgY = idx === 0 || idx === 1 ? by + 8 : by + bh - bldgH - 8;

        ctx.fillStyle = 'rgba(2, 6, 15, 0.45)';
        ctx.beginPath();
        ctx.roundRect(bldgX + 4, bldgY + 5, bldgW, bldgH, 6);
        ctx.fill();

        const roofGrad = ctx.createLinearGradient(bldgX, bldgY, bldgX + bldgW, bldgY + bldgH);
        roofGrad.addColorStop(0, '#19263d');
        roofGrad.addColorStop(1, '#111b2d');
        ctx.fillStyle = roofGrad;
        ctx.beginPath();
        ctx.roundRect(bldgX, bldgY, bldgW, bldgH, 6);
        ctx.fill();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Subtle architectural rooftop detail (inner skylight / HVAC trim)
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.strokeRect(bldgX + 9, bldgY + 9, bldgW - 18, bldgH - 18);
      }
    });

    // 3. Road Asphalt Cross with Smooth Curved Corner Aprons
    const asphaltGradV = ctx.createLinearGradient(CX - R, 0, CX + R, 0);
    asphaltGradV.addColorStop(0, '#172031');
    asphaltGradV.addColorStop(0.5, '#1f2b40');
    asphaltGradV.addColorStop(1, '#172031');
    ctx.fillStyle = asphaltGradV;
    ctx.fillRect(CX - R, 0, R * 2, H);

    const asphaltGradH = ctx.createLinearGradient(0, CY - R, 0, CY + R);
    asphaltGradH.addColorStop(0, '#172031');
    asphaltGradH.addColorStop(0.5, '#1f2b40');
    asphaltGradH.addColorStop(1, '#172031');
    ctx.fillStyle = asphaltGradH;
    ctx.fillRect(0, CY - R, W, R * 2);

    // Curved intersection corner flares (realistic urban geometry)
    ctx.fillStyle = '#1e293d';
    const corners = [
      [CX - R, CY - R, -1, -1],
      [CX + R, CY - R, 1, -1],
      [CX + R, CY + R, 1, 1],
      [CX - R, CY + R, -1, 1],
    ];
    for (const [kx, ky, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(kx + sx * curbR, ky);
      ctx.quadraticCurveTo(kx, ky, kx, ky + sy * curbR);
      ctx.closePath();
      ctx.fill();
    }

    // Center intersection asphalt square
    ctx.fillStyle = '#222f46';
    ctx.fillRect(CX - R, CY - R, R * 2, R * 2);

    // Road curb borders (crisp concrete edge)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = 1.5;
    for (const [kx, ky, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(kx + sx * (sx > 0 ? W : W), ky);
      ctx.lineTo(kx + sx * curbR, ky);
      ctx.quadraticCurveTo(kx, ky, kx, ky + sy * curbR);
      ctx.lineTo(kx, ky + sy * H);
      ctx.stroke();
    }

    // 4. Iconic Jakarta Yellow Box Junction (diagonal cross-hatch inside intersection)
    ctx.save();
    const ybPad = 9;
    const ybX = CX - R + ybPad;
    const ybY = CY - R + ybPad;
    const ybSize = (R - ybPad) * 2;
    ctx.beginPath();
    ctx.rect(ybX, ybY, ybSize, ybSize);
    ctx.clip();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.lineWidth = 1.25;
    for (let d = -ybSize; d <= ybSize * 2; d += 14) {
      ctx.beginPath();
      ctx.moveTo(ybX + d, ybY);
      ctx.lineTo(ybX + d - ybSize, ybY + ybSize);
      ctx.moveTo(ybX + d, ybY);
      ctx.lineTo(ybX + d + ybSize, ybY + ybSize);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.36)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ybX, ybY, ybSize, ybSize);

    // 5. Double Yellow Center Medians
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.4;
    for (const offset of [-1.5, 1.5]) {
      ctx.beginPath();
      ctx.moveTo(CX + offset, 0); ctx.lineTo(CX + offset, CY - STOP_OFFSET);
      ctx.moveTo(CX + offset, CY + STOP_OFFSET); ctx.lineTo(CX + offset, H);
      ctx.moveTo(0, CY + offset); ctx.lineTo(CX - STOP_OFFSET, CY + offset);
      ctx.moveTo(CX + STOP_OFFSET, CY + offset); ctx.lineTo(W, CY + offset);
      ctx.stroke();
    }

    // 6. Dashed Lane Dividers
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    for (const off of [-R / 2, R / 2]) {
      ctx.moveTo(CX + off, 0); ctx.lineTo(CX + off, CY - STOP_OFFSET - 4);
      ctx.moveTo(CX + off, CY + STOP_OFFSET + 4); ctx.lineTo(CX + off, H);
      ctx.moveTo(0, CY + off); ctx.lineTo(CX - STOP_OFFSET - 4, CY + off);
      ctx.moveTo(CX + STOP_OFFSET + 4, CY + off); ctx.lineTo(W, CY + off);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 7. Jakarta RHK (Ruang Henti Khusus Motor — subtle red box right behind stop line)
    ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
    const rhkD = 16;
    ctx.fillRect(CX - R + 3, CY - STOP_OFFSET - rhkD, R - 6, rhkD); // North
    ctx.fillRect(CX + STOP_OFFSET, CY - R + 3, rhkD, R - 6);        // East
    ctx.fillRect(CX + 3, CY + STOP_OFFSET, R - 6, rhkD);            // South
    ctx.fillRect(CX - STOP_OFFSET - rhkD, CY + 3, rhkD, R - 6);     // West

    // 8. Zebra Crosswalks (4 arms)
    ctx.fillStyle = 'rgba(226, 232, 240, 0.30)';
    for (let s = -R + 5; s <= R - 9; s += 9) {
      ctx.fillRect(CX + s, CY - R - 11, 5, 9); // North
      ctx.fillRect(CX + s, CY + R + 2, 5, 9);  // South
      ctx.fillRect(CX - R - 11, CY + s, 9, 5); // West
      ctx.fillRect(CX + R + 2, CY + s, 9, 5);  // East
    }

    // 9. Thick White Stop Lines
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(CX - R + 2, CY - STOP_OFFSET); ctx.lineTo(CX - 3, CY - STOP_OFFSET);
    ctx.moveTo(CX + STOP_OFFSET, CY - R + 2); ctx.lineTo(CX + STOP_OFFSET, CY - 3);
    ctx.moveTo(CX + 3, CY + STOP_OFFSET); ctx.lineTo(CX + R - 2, CY + STOP_OFFSET);
    ctx.moveTo(CX - STOP_OFFSET, CY + 3); ctx.lineTo(CX - STOP_OFFSET, CY + R - 2);
    ctx.stroke();

    // 10. Subtle Painted Directional Lane Arrows on Asphalt
    function drawRoadArrow(ax, ay, rot) {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.18)';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(1, -4.5);
      ctx.lineTo(1, -1.7);
      ctx.lineTo(-8, -1.7);
      ctx.lineTo(-8, 1.7);
      ctx.lineTo(1, 1.7);
      ctx.lineTo(1, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    for (const laneOff of [12, 36]) {
      drawRoadArrow(CX - R + laneOff, CY - STOP_OFFSET - 36, Math.PI / 2);  // North
      drawRoadArrow(CX + STOP_OFFSET + 36, CY - R + laneOff, Math.PI);      // East
      drawRoadArrow(CX + R - laneOff, CY + STOP_OFFSET + 36, -Math.PI / 2); // South
      drawRoadArrow(CX - STOP_OFFSET - 36, CY + R - laneOff, 0);            // West
    }

    // 11. Stylized Jakarta Boulevard Trees along Sidewalks
    const trees = [
      [CX - R - 24, 54], [CX - R - 24, 118],
      [CX + R + 24, 54], [CX + R + 24, 118],
      [CX - R - 24, H - 54], [CX - R - 24, H - 118],
      [CX + R + 24, H - 54], [CX + R + 24, H - 118],
      [62, CY - R - 24], [134, CY - R - 24],
      [W - 62, CY - R - 24], [W - 134, CY - R - 24],
      [62, CY + R + 24], [134, CY + R + 24],
      [W - 62, CY + R + 24], [W - 134, CY + R + 24],
    ];
    for (const [tx, ty] of trees) {
      // Soft ground shadow
      ctx.fillStyle = 'rgba(2, 6, 15, 0.42)';
      ctx.beginPath();
      ctx.arc(tx + 2, ty + 3, 8.5, 0, Math.PI * 2);
      ctx.fill();
      // Outer dark canopy
      ctx.fillStyle = '#0f3d32';
      ctx.beginPath();
      ctx.arc(tx, ty, 8, 0, Math.PI * 2);
      ctx.fill();
      // Inner sunlit leaf highlight
      ctx.fillStyle = '#155e49';
      ctx.beginPath();
      ctx.arc(tx - 1.5, ty - 1.5, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }

    cachedBgCanvas = bg;
    cachedBgDpr = dpr;
    return bg;
  }

  // ===========================================================================
  // HIGH-CRAFT TOP-DOWN VEHICLE RENDERER (Headlights, Windshields, Brake Glow)
  // ===========================================================================
  function drawVehicle(ctx, x, y, angle, v, sp, nowMs, showBusBeacon) {
    const L = sp.len;
    const W = sp.wid;
    const hL = L * 0.5;
    const hW = W * 0.5;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // 1. Subtle forward headlight cone (visible night/control-room atmosphere)
    if (v.speed > 4 || v.pos > -220) {
      const beamLen = v.type === 'motor' ? 14 : (v.type === 'bus' ? 24 : 18);
      const beamSpread = hW + (v.type === 'motor' ? 3 : 5);
      const beamGrad = ctx.createLinearGradient(hL, 0, hL + beamLen, 0);
      beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
      beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(hL - 1, -hW * 0.6);
      ctx.lineTo(hL + beamLen, -beamSpread);
      ctx.lineTo(hL + beamLen, beamSpread);
      ctx.lineTo(hL - 1, hW * 0.6);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Soft ground drop shadow
    ctx.fillStyle = 'rgba(2, 6, 15, 0.52)';
    ctx.beginPath();
    ctx.roundRect(-hL + 1.5, -hW + 2, L, W, v.type === 'motor' ? 3 : 4);
    ctx.fill();

    // 3. Vehicle Body Geometry
    if (v.type === 'motor') {
      // Sleek motorcycle chassis
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(-hL, -hW * 0.72, L, W * 0.72, 3);
      ctx.fill();
      // Handlebars
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(hL - 4, -hW - 0.5);
      ctx.lineTo(hL - 4, hW + 0.5);
      ctx.stroke();
      // Rider shoulders & helmet
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(-1.5, 0, 3.2, hW * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(-0.5, 0, 2.3, 0, Math.PI * 2);
      ctx.fill();
      // Front LED headlight
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(hL - 1.5, -1.2, 1.8, 2.4);
    } else if (v.type === 'mobil') {
      // Sedan / MPV body with subtle metallic top gradient
      const bodyGrad = ctx.createLinearGradient(-hL, -hW, hL, hW);
      bodyGrad.addColorStop(0, v.color);
      bodyGrad.addColorStop(1, '#047857');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(-hL, -hW, L, W, 4);
      ctx.fill();

      // Side mirrors
      ctx.fillStyle = v.color;
      ctx.fillRect(hL - 8, -hW - 1.5, 2.5, 1.8);
      ctx.fillRect(hL - 8, hW - 0.3, 2.5, 1.8);

      // Front & rear dark tinted windshields
      ctx.fillStyle = 'rgba(10, 18, 32, 0.85)';
      ctx.beginPath();
      ctx.roundRect(1.5, -hW + 2, 5.2, W - 4, 1.5);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(-hL + 3, -hW + 2.2, 3.6, W - 4.4, 1.2);
      ctx.fill();

      // Roof cabin highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.roundRect(-hL + 7.5, -hW + 2.5, 8.2, W - 5, 2);
      ctx.fill();

      // Twin front headlights
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(hL - 1.6, -hW + 1.5, 1.8, 2.6);
      ctx.fillRect(hL - 1.6, hW - 4.1, 1.8, 2.6);
    } else if (v.type === 'bus') {
      // TransJakarta BRT Coach
      const busGrad = ctx.createLinearGradient(-hL, -hW, hL, hW);
      busGrad.addColorStop(0, '#f59e0b');
      busGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = busGrad;
      ctx.beginPath();
      ctx.roundRect(-hL, -hW, L, W, 3.5);
      ctx.fill();

      // Panoramic front windshield
      ctx.fillStyle = 'rgba(10, 18, 32, 0.88)';
      ctx.beginPath();
      ctx.roundRect(hL - 5.5, -hW + 1.5, 4.2, W - 3, 1.5);
      ctx.fill();

      // Signature roof AC pods (2 crisp light units)
      ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
      ctx.beginPath();
      ctx.roundRect(-10, -hW + 3.2, 9, W - 6.4, 2);
      ctx.roundRect(2, -hW + 3.2, 8, W - 6.4, 2);
      ctx.fill();

      // Subtle BRT stripe
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-hL + 2, -hW + 0.6, L - 8, 1.4);
      ctx.fillRect(-hL + 2, hW - 2.0, L - 8, 1.4);

      // Twin headlights
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(hL - 1.5, -hW + 1.8, 1.8, 2.8);
      ctx.fillRect(hL - 1.5, hW - 4.6, 1.8, 2.8);

      // Pulsing TSP Priority beacon ring when active in AI approach zone
      if (showBusBeacon && v.pos > -175 && v.pos <= 8) {
        const pulse = prefersReducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(nowMs * 0.01));
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.35 + pulse * 0.55).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-hL - 3 - pulse * 2, -hW - 3 - pulse * 2, L + 6 + pulse * 4, W + 6 + pulse * 4, 6);
        ctx.stroke();
      }
    } else {
      // Truk: distinct cargo bed + front cab
      const cabLen = 10;
      const bedLen = L - cabLen - 2;
      // Cargo container bed
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.roundRect(-hL, -hW, bedLen, W, 2);
      ctx.fill();
      // Ribbed container roof lines
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 1;
      for (let rx = -hL + 4; rx < -hL + bedLen - 2; rx += 5) {
        ctx.beginPath();
        ctx.moveTo(rx, -hW + 1.5);
        ctx.lineTo(rx, hW - 1.5);
        ctx.stroke();
      }
      // Red/rose cab
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(hL - cabLen, -hW + 0.6, cabLen, W - 1.2, 2.5);
      ctx.fill();
      // Cab windshield
      ctx.fillStyle = 'rgba(10, 18, 32, 0.88)';
      ctx.fillRect(hL - 4.2, -hW + 2, 2.8, W - 4);
      // Headlights
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(hL - 1.4, -hW + 2, 1.6, 2.6);
      ctx.fillRect(hL - 1.4, hW - 4.6, 1.6, 2.6);
    }

    // 4. Dynamic Red Brake Lights when braking or queued at stop line
    if (v.braking || (v.pos <= 2 && v.speed < 8)) {
      ctx.fillStyle = '#ff3b3b';
      if (v.type === 'motor') {
        ctx.beginPath();
        ctx.arc(-hL + 0.5, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-hL - 0.6, -hW + 1.6, 2.0, 2.8);
        ctx.fillRect(-hL - 0.6, hW - 4.4, 2.0, 2.8);
      }
      // Soft red brake glow halo behind vehicle
      const glow = ctx.createRadialGradient(-hL - 1, 0, 1, -hL - 2, 0, hW + 5);
      glow.addColorStop(0, 'rgba(239, 68, 68, 0.48)');
      glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(-hL - 1, 0, hW + 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // ===========================================================================
  // 3-LAMP APILL SIGNAL GANTRY + RADIAL COUNTDOWN + AI RADAR TELEMETRY
  // ===========================================================================
  function drawSignalHousing(ctx, x, y, horizontal, state) {
    ctx.save();
    ctx.translate(x, y);
    const w = horizontal ? 32 : 12;
    const h = horizontal ? 12 : 32;

    // Housing shadow & casing
    ctx.fillStyle = 'rgba(2, 6, 15, 0.65)';
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 1.5, -h / 2 + 1.5, w, h, 4);
    ctx.fill();

    ctx.fillStyle = '#0c1322';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 4);
    ctx.fill();
    ctx.stroke();

    const lamps = [
      { key: 'RED', on: '#ef4444', off: '#3a1418', pos: -9.5 },
      { key: 'YELLOW', on: '#f59e0b', off: '#3a2b10', pos: 0 },
      { key: 'GREEN', on: '#10b981', off: '#0d3126', pos: 9.5 },
    ];

    for (const lamp of lamps) {
      const lx = horizontal ? lamp.pos : 0;
      const ly = horizontal ? 0 : lamp.pos;
      const active = lamp.key === state;

      if (active) {
        const bloom = ctx.createRadialGradient(lx, ly, 1, lx, ly, 14);
        bloom.addColorStop(0, lamp.on + 'cc');
        bloom.addColorStop(0.5, lamp.on + '38');
        bloom.addColorStop(1, lamp.on + '00');
        ctx.fillStyle = bloom;
        ctx.beginPath();
        ctx.arc(lx, ly, 14, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = active ? lamp.on : lamp.off;
      ctx.beginPath();
      ctx.arc(lx, ly, active ? 3.5 : 3.0, 0, Math.PI * 2);
      ctx.fill();

      if (active) {
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(lx - 1, ly - 1, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawIntersectionCanvas(canvas, world, showUpstreamZones, alpha, nowMs) {
    const dpr = ensureCanvasHiDPI(canvas);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = LOGICAL_W;
    const H = LOGICAL_H;
    const R = ROAD_HALF;

    // 1. Blit Cached Static Urban & Road Layer (< 0.2ms)
    const bgLayer = getStaticUrbanLayer(dpr);
    ctx.drawImage(bgLayer, 0, 0, W, H);

    const metrics = [0, 1, 2, 3].map(a => world.getArmMetrics(a));

    // 2. Active Green Approach Glow / Wasted Green Hazard Overlay on Asphalt
    const actArm = world.activeArm;
    if (world.phase === 'GREEN') {
      const pulse = prefersReducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(nowMs * 0.008));
      const stripFill = world.wastedGreenNow
        ? `rgba(239, 68, 68, ${(0.14 + pulse * 0.14).toFixed(2)})`
        : 'rgba(16, 185, 129, 0.09)';

      ctx.fillStyle = stripFill;
      if (actArm === 0) ctx.fillRect(CX - R + 2, 36, R - 4, CY - STOP_OFFSET - 36);
      else if (actArm === 1) ctx.fillRect(CX + STOP_OFFSET, CY - R + 2, W - (CX + STOP_OFFSET) - 6, R - 4);
      else if (actArm === 2) ctx.fillRect(CX + 2, CY + STOP_OFFSET, R - 4, H - (CY + STOP_OFFSET) - 6);
      else ctx.fillRect(6, CY + 2, CX - STOP_OFFSET - 6, R - 4);
    }

    // 3. Upstream CCTV Radar Detection Zones + Data Telemetry Beams (AI Canvas)
    if (showUpstreamZones) {
      const zones = [
        { x: CX - R + 4, y: 40, w: R - 8, h: 58, bx: CX - R / 2, by: 98, vertical: true },
        { x: W - 102, y: CY - R + 4, w: 58, h: R - 8, bx: W - 102, by: CY - R / 2, vertical: false },
        { x: CX + 4, y: H - 98, w: R - 8, h: 58, bx: CX + R / 2, by: H - 98, vertical: true },
        { x: 44, y: CY + 4, w: 58, h: R - 8, bx: 102, by: CY + R / 2, vertical: false },
      ];

      const scanPhase = prefersReducedMotion ? 0.5 : ((nowMs * 0.00075) % 1);

      zones.forEach((z, arm) => {
        const hasPlatoon = metrics[arm].upstreamSmp >= 1.5;
        const zoneColor = hasPlatoon ? 'rgba(56, 189, 248, 0.92)' : 'rgba(56, 189, 248, 0.42)';
        const fillCol = hasPlatoon ? 'rgba(56, 189, 248, 0.16)' : 'rgba(56, 189, 248, 0.06)';

        ctx.fillStyle = fillCol;
        ctx.fillRect(z.x, z.y, z.w, z.h);

        ctx.strokeStyle = zoneColor;
        ctx.lineWidth = hasPlatoon ? 1.6 : 1.1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(z.x, z.y, z.w, z.h);
        ctx.setLineDash([]);

        // Animated radar sweep line inside CCTV zone
        if (!prefersReducedMotion) {
          ctx.strokeStyle = hasPlatoon ? 'rgba(125, 211, 252, 0.72)' : 'rgba(56, 189, 248, 0.25)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (z.vertical) {
            const sy = z.y + scanPhase * z.h;
            ctx.moveTo(z.x + 2, sy);
            ctx.lineTo(z.x + z.w - 2, sy);
          } else {
            const sx = z.x + scanPhase * z.w;
            ctx.moveTo(sx, z.y + 2);
            ctx.lineTo(sx, z.y + z.h - 2);
          }
          ctx.stroke();
        }

        // Flowing data-link beam from upstream CCTV to center AI controller when platoon detected
        if (hasPlatoon) {
          ctx.save();
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.58)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 5]);
          ctx.lineDashOffset = prefersReducedMotion ? 0 : -(nowMs * 0.035);
          ctx.beginPath();
          ctx.moveTo(z.bx, z.by);
          ctx.lineTo(CX, CY);
          ctx.stroke();
          ctx.restore();
        }
      });

      // Center AI Coordinator Node Reticle
      const nodePulse = prefersReducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(nowMs * 0.005));
      ctx.fillStyle = 'rgba(15, 23, 38, 0.82)';
      ctx.beginPath();
      ctx.arc(CX, CY, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.45 + nodePulse * 0.4).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 8.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('AI', CX, CY + 0.5);
      ctx.textBaseline = 'alphabetic';
    }

    // 4. Expanding Decision Ripples (Gap-Out / Bus Priority / Phase Switch)
    for (const rp of world.ripples) {
      const p = rp.age / rp.maxAge;
      const easeOut = 1 - Math.pow(1 - p, 3);
      const radius = 14 + easeOut * 66;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.72;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2.4 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(CX, CY, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Draw Vehicles (Sub-Frame Interpolated at 60/120 FPS!)
    const laneOffset = (lane) => (lane === 0 ? 12 : 35);
    const showBusBeacon = world.mode === 'ai' && world.opts.busPriority;

    for (let arm = 0; arm < 4; arm++) {
      for (const v of world.vehicles[arm]) {
        const sp = VEH_SPEC[v.type];
        const off = laneOffset(v.lane) + v.latJitter;
        const interpPos = v.prevPos + (v.pos - v.prevPos) * alpha;

        let vx, vy, angle;
        if (arm === 0) {
          vx = CX - R + off;
          vy = (CY - STOP_OFFSET) + interpPos;
          angle = Math.PI / 2;
        } else if (arm === 1) {
          vx = (CX + STOP_OFFSET) - interpPos;
          vy = CY - R + off;
          angle = Math.PI;
        } else if (arm === 2) {
          vx = CX + R - off;
          vy = (CY + STOP_OFFSET) - interpPos;
          angle = -Math.PI / 2;
        } else {
          vx = (CX - STOP_OFFSET) + interpPos;
          vy = CY + R - off;
          angle = 0;
        }

        if (vx < -55 || vx > W + 55 || vy < -55 || vy > H + 55) continue;
        drawVehicle(ctx, vx, vy, angle, v, sp, nowMs, showBusBeacon);
      }
    }

    // 6. 3-Aspect APILL Signal Housings + Corner Telemetry HUD Chips
    const armHud = [
      // Arm 0 (North)
      { sx: CX - R - 13, sy: CY - STOP_OFFSET + 2, horiz: false, hx: 12, hy: 44, align: 'left' },
      // Arm 1 (East)
      { sx: CX + STOP_OFFSET - 2, sy: CY - R - 13, horiz: true, hx: W - 12, hy: 44, align: 'right' },
      // Arm 2 (South)
      { sx: CX + R + 13, sy: CY + STOP_OFFSET - 2, horiz: false, hx: W - 12, hy: H - 50, align: 'right' },
      // Arm 3 (West)
      { sx: CX - STOP_OFFSET + 2, sy: CY + R + 13, horiz: true, hx: 12, hy: H - 50, align: 'left' },
    ];

    for (let a = 0; a < 4; a++) {
      const isAct = a === world.activeArm;
      const sigState = isAct
        ? (world.phase === 'GREEN' ? 'GREEN' : (world.phase === 'YELLOW' ? 'YELLOW' : 'RED'))
        : 'RED';
      const h = armHud[a];
      const m = metrics[a];

      drawSignalHousing(ctx, h.sx, h.sy, h.horiz, sigState);

      // Clean Telemetry Pill on the corner sidewalk (never overlaps asphalt!)
      const pillW = 148;
      const pillH = 38;
      const px = h.align === 'left' ? h.hx : h.hx - pillW;
      const py = h.hy;

      ctx.fillStyle = 'rgba(10, 16, 29, 0.86)';
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 7);
      ctx.fill();

      const borderCol = sigState === 'GREEN'
        ? 'rgba(16, 185, 129, 0.65)'
        : (sigState === 'YELLOW' ? 'rgba(245, 158, 11, 0.65)' : (m.queueCount >= 8 ? 'rgba(239, 68, 68, 0.55)' : 'rgba(51, 65, 85, 0.7)'));
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Active radial countdown ring on right/left side of pill
      const ringX = px + pillW - 18;
      const ringY = py + pillH / 2;
      ctx.beginPath();
      ctx.arc(ringX, ringY, 11, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      if (isAct && (world.phase === 'GREEN' || world.phase === 'YELLOW')) {
        const dur = world.phase === 'GREEN' ? Math.max(1, world.targetGreen) : 2.5;
        const rem = Math.max(0, dur - world.phaseTimer);
        const frac = Math.max(0, Math.min(1, rem / dur));
        ctx.beginPath();
        ctx.arc(ringX, ringY, 11, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.strokeStyle = world.phase === 'GREEN' ? '#10b981' : '#f59e0b';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 9.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.ceil(rem)}`, ringX, ringY + 0.5);
        ctx.textBaseline = 'alphabetic';
      } else {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(ringX, ringY, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Text inside pill
      ctx.textAlign = 'left';
      ctx.font = '700 10.5px Inter, sans-serif';
      ctx.fillStyle = isAct ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(ARM_SHORT[a], px + 9, py + 15);

      ctx.font = '600 9.5px Inter, sans-serif';
      ctx.fillStyle = m.queueCount >= 8 ? '#fca5a5' : '#7dd3fc';
      ctx.fillText(`Antre ${m.queueCount} • ${m.queueSmp.toFixed(1)} SMP`, px + 9, py + 29);
    }

    // 7. Top Event / Warning Banner (Crisp Frosted Pill)
    if (world.wastedGreenNow) {
      const blink = prefersReducedMotion ? 0.92 : (0.82 + 0.14 * Math.sin(nowMs * 0.01));
      ctx.fillStyle = `rgba(220, 38, 38, ${blink.toFixed(2)})`;
      ctx.beginPath();
      ctx.roundRect(CX - 142, 8, 284, 24, 999);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`HIJAU TERBUANG • Jalan Kosong (${world.wastedGreenSec.toFixed(0)}d)`, CX, 24);
    } else if (world.mode === 'ai') {
      ctx.fillStyle = 'rgba(10, 16, 29, 0.90)';
      ctx.beginPath();
      ctx.roundRect(14, 8, W - 28, 24, 999);
      ctx.fill();
      ctx.strokeStyle = world.lastAiEventColor + 'aa';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = world.lastAiEventColor;
      ctx.font = '700 10.8px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(world.lastAiEvent, CX, 24);
    } else {
      ctx.fillStyle = 'rgba(10, 16, 29, 0.86)';
      ctx.beginPath();
      ctx.roundRect(CX - 135, 8, 270, 24, 999);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 10.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`FIXED TIMER • Fase ${ARM_SHORT[world.activeArm]} (25d tetap)`, CX, 24);
    }
  }

  // ===========================================================================
  // CONTROLLER STATE & 60 FPS INTERPOLATED LOOP
  // ===========================================================================
  let empProfile = {
    timeseries_rows: 0,
    corridor_rows: 0,
    composition: { motor: 0.32, mobil: 0.51, bus: 0.06, truk: 0.11 },
    empirical_waves: [1.0, 1.3, 0.8, 1.5, 0.6, 1.2],
  };

  let worldStatic = null;
  let worldAI = null;
  let rng = mulberry32(20261211);
  let simRunning = false;
  let simSpeed = 2;
  let animHandle = null;
  let lastFrameMs = 0;
  let accumDt = 0;
  let lastDomUpdateMs = 0;
  let lastChartLen = -1;
  let canvasesVisible = true;
  let impactBoxMounted = false;

  const FIXED_STEP = 0.025; // 40 Hz physics -> silk-smooth interpolation at 60/120 Hz

  function getAiOpts() {
    return {
      predictive: document.getElementById('dt-opt-pred')?.checked ?? true,
      gapOut: document.getElementById('dt-opt-gap')?.checked ?? true,
      busPriority: document.getElementById('dt-opt-bus')?.checked ?? true,
    };
  }

  function pickVehicleType() {
    const c = empProfile.composition;
    const r = rng();
    if (r < c.motor) return 'motor';
    if (r < c.motor + c.mobil) return 'mobil';
    if (r < c.motor + c.mobil + c.bus) return 'bus';
    return 'truk';
  }

  function resetDigitalTwin() {
    rng = mulberry32(20261211);
    const opts = getAiOpts();
    worldStatic = new IntersectionWorld('static', opts);
    worldAI = new IntersectionWorld('ai', opts);
    accumDt = 0;
    lastChartLen = -1;

    const sc = SCENARIOS[document.getElementById('dt-scenario').value] || SCENARIOS.empirical_slipi;
    for (let arm = 0; arm < 4; arm++) {
      const initN = Math.max(1, Math.round(sc.armRates[arm] / 5));
      for (let i = 0; i < initN; i++) {
        const vt = pickVehicleType();
        const lane = rng() < 0.5 ? 0 : 1;
        worldStatic.spawnVehicle(arm, vt, lane);
        worldAI.spawnVehicle(arm, vt, lane);
      }
    }
    renderCanvases(1, performance.now());
    updateTwinDomMetrics(true);
  }

  function stepBothWorlds(dt) {
    const sc = SCENARIOS[document.getElementById('dt-scenario').value] || SCENARIOS.empirical_slipi;
    const opts = getAiOpts();
    worldAI.opts = opts;

    const waves = empProfile.empirical_waves || [1.0];
    const waveIdx = Math.floor(worldStatic.simTime / 12) % waves.length;
    const waveMult = sc.useEmpiricalWaves
      ? waves[waveIdx]
      : (sc.bursty ? (Math.sin(worldStatic.simTime / 10) > 0 ? 1.65 : 0.25) : 1.0);

    for (let arm = 0; arm < 4; arm++) {
      const armWave = sc.bursty ? (Math.sin(worldStatic.simTime / 11 + arm * 1.6) > -0.1 ? 1.7 : 0.15) : waveMult;
      const ratePerSec = (sc.armRates[arm] / 60.0) * armWave;
      if (rng() < ratePerSec * dt) {
        const vt = pickVehicleType();
        const lane = rng() < 0.5 ? 0 : 1;
        worldStatic.spawnVehicle(arm, vt, lane);
        worldAI.spawnVehicle(arm, vt, lane);
      }
    }

    worldStatic.step(dt);
    worldAI.step(dt);
  }

  function buildSmoothPath(points) {
    if (points.length < 2) return '';
    let d = `M ${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      const mx = ((x0 + x1) * 0.5).toFixed(1);
      d += ` C ${mx},${y0.toFixed(1)} ${mx},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
    return d;
  }

  function renderDelayChart(force) {
    const svg = document.getElementById('dt-chart');
    if (!svg || !worldStatic) return;
    const hs = worldStatic.delayHistory;
    const ha = worldAI.delayHistory;
    if (!force && hs.length === lastChartLen) return;
    lastChartLen = hs.length;

    if (hs.length < 2) {
      svg.innerHTML = `<text x="450" y="64" text-anchor="middle" fill="#64748b" font-size="12.5" font-family="Inter, sans-serif">Tekan "Mulai Simulasi" untuk melihat kurva perbandingan waktu tunggu real-time...</text>`;
      return;
    }

    const W = 900;
    const H = 128;
    const padL = 42;
    const padR = 20;
    const padT = 26;
    const padB = 18;
    const maxD = Math.max(20, ...hs.map(x => x.avgDelay), ...ha.map(x => x.avgDelay)) * 1.08;
    const step = (W - padL - padR) / Math.max(1, hs.length - 1);

    const toPts = (arr) => arr.map((p, i) => [
      padL + i * step,
      H - padB - (p.avgDelay / maxD) * (H - padT - padB),
    ]);

    const ptsS = toPts(hs);
    const ptsA = toPts(ha);
    const pathS = buildSmoothPath(ptsS);
    const pathA = buildSmoothPath(ptsA);
    const areaS = `${pathS} L ${ptsS[ptsS.length - 1][0].toFixed(1)},${H - padB} L ${ptsS[0][0].toFixed(1)},${H - padB} Z`;
    const areaA = `${pathA} L ${ptsA[ptsA.length - 1][0].toFixed(1)},${H - padB} L ${ptsA[0][0].toFixed(1)},${H - padB} Z`;

    const lastS = ptsS[ptsS.length - 1];
    const lastA = ptsA[ptsA.length - 1];

    const gridLines = [0, 0.5, 1].map(frac => {
      const gy = H - padB - frac * (H - padT - padB);
      const val = Math.round(frac * maxD);
      return `
        <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="3,4" />
        <text x="${padL - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10">${val}d</text>
      `;
    }).join('');

    svg.innerHTML = `
      <defs>
        <linearGradient id="dtGradRed" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#ef4444" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="dtGradGreen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.30" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaS}" fill="url(#dtGradRed)" />
      <path d="${areaA}" fill="url(#dtGradGreen)" />
      <path d="${pathS}" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" />
      <path d="${pathA}" fill="none" stroke="#10b981" stroke-width="2.6" stroke-linecap="round" />
      <circle cx="${lastS[0].toFixed(1)}" cy="${lastS[1].toFixed(1)}" r="4" fill="#ef4444" stroke="#0a101d" stroke-width="1.5" />
      <circle cx="${lastA[0].toFixed(1)}" cy="${lastA[1].toFixed(1)}" r="4.5" fill="#10b981" stroke="#0a101d" stroke-width="1.5" />
      <text x="${padL}" y="16" fill="#f87171" font-size="11" font-weight="700">Lampu Statis: ${hs[hs.length - 1].avgDelay.toFixed(1)} dtk</text>
      <text x="${padL + 190}" y="16" fill="#34d399" font-size="11" font-weight="700">AI Prediktif Delft: ${ha[ha.length - 1].avgDelay.toFixed(1)} dtk</text>
      <text x="${W - padR}" y="16" text-anchor="end" fill="#94a3b8" font-size="10.5">Waktu Simulasi: ${Math.round(worldStatic.simTime)} dtk</text>
    `;
  }

  function ensureImpactBoxDom() {
    if (impactBoxMounted) return;
    const box = document.getElementById('dt-impact-box');
    if (!box) return;
    impactBoxMounted = true;
    box.innerHTML = `
      <div style="background:#0a101d;border:1px solid var(--border);border-radius:8px;padding:10px 12px;">
        <div style="font-size:11px;color:var(--muted);">Penghematan BBM Idle (1 Simpang)</div>
        <div style="font-size:18px;font-weight:800;color:#34d399;font-variant-numeric:tabular-nums;" id="dt-imp-fuel1">0 Liter / hari</div>
        <div style="font-size:11px;color:var(--muted);">Asumsi 14 jam aktif/hari</div>
      </div>
      <div style="background:#0a101d;border:1px solid rgba(16,185,129,0.4);border-radius:8px;padding:10px 12px;">
        <div style="font-size:11px;color:#6ee7b7;">Proyeksi Konservatif 236 APILL DKI (×0,35)</div>
        <div style="font-size:18px;font-weight:800;color:#34d399;font-variant-numeric:tabular-nums;" id="dt-imp-fuel222">0 Liter / hari</div>
        <div style="font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;" id="dt-imp-rp">≈ Rp 0.0 Juta / hari (@ Rp 10rb/L)</div>
      </div>
      <div style="background:#0a101d;border:1px solid rgba(56,189,248,0.4);border-radius:8px;padding:10px 12px;">
        <div style="font-size:11px;color:#7dd3fc;">Reduksi Emisi CO₂ (236 APILL, ×0,35)</div>
        <div style="font-size:18px;font-weight:800;color:#38bdf8;font-variant-numeric:tabular-nums;" id="dt-imp-co2">0.0 Ton CO₂ / hari</div>
        <div style="font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;" id="dt-imp-co2y">≈ 0 Ton CO₂ / tahun tanpa beli 1 m aspal baru</div>
      </div>
    `;
  }

  function renderCanvases(alpha, nowMs) {
    if (!worldStatic || !worldAI) return;
    const cS = document.getElementById('canvas-static');
    const cA = document.getElementById('canvas-ai');
    if (cS && cA) {
      drawIntersectionCanvas(cS, worldStatic, false, alpha, nowMs);
      drawIntersectionCanvas(cA, worldAI, getAiOpts().predictive, alpha, nowMs);
    }
  }

  function updateTwinDomMetrics(forceChart = false) {
    if (!worldStatic || !worldAI) return;
    ensureImpactBoxDom();

    const s = worldStatic.getSummary();
    const a = worldAI.getSummary();
    const pct = (oldV, newV) => (oldV > 0.1 ? Math.round(((oldV - newV) / oldV) * 100) : 0);
    const delaySave = pct(s.avgVehDelay, a.avgVehDelay);
    const paxSave = pct(s.avgPaxDelay, a.avgPaxDelay);
    const wasteSave = pct(s.wastedGreenSec, a.wastedGreenSec);

    document.getElementById('dt-sim-clock').textContent = `${Math.floor(worldStatic.simTime / 60)}m ${Math.floor(worldStatic.simTime % 60)}d`;
    document.getElementById('dt-kpi-delay').innerHTML = `<span style="color:#f87171">${s.avgVehDelay.toFixed(1)}d</span> &rarr; <strong style="color:#34d399">${a.avgVehDelay.toFixed(1)}d</strong>`;
    document.getElementById('dt-kpi-delay-sub').textContent = delaySave >= 0 ? `Hemat ${delaySave}% waktu tunggu kendaraan` : `Selisih ${delaySave}%`;

    document.getElementById('dt-kpi-pax').innerHTML = `<span style="color:#f87171">${s.avgPaxDelay.toFixed(1)}d</span> &rarr; <strong style="color:#34d399">${a.avgPaxDelay.toFixed(1)}d</strong>`;
    document.getElementById('dt-kpi-pax-sub').textContent = paxSave >= 0 ? `Hemat ${paxSave}% person-delay (termasuk Bus TJ 45 org)` : `Selisih ${paxSave}%`;

    document.getElementById('dt-kpi-waste').innerHTML = `<span style="color:#f87171">${s.wastedGreenSec.toFixed(0)}d</span> &rarr; <strong style="color:#34d399">${a.wastedGreenSec.toFixed(0)}d</strong>`;
    document.getElementById('dt-kpi-waste-sub').textContent = `Hijau kosong terpangkas ${wasteSave}% (${a.gapOutCount}× Gap-Out)`;

    document.getElementById('dt-kpi-thru').innerHTML = `<span style="color:var(--muted)">${s.completedCount}</span> &rarr; <strong style="color:var(--accent)">${a.completedCount}</strong>`;
    document.getElementById('dt-kpi-thru-sub').textContent = `Antrean maks: Statis ${s.maxQueue} vs AI ${a.maxQueue} • Bus TSP: ${a.busPrioCount}×`;

    const simHours = Math.max(1 / 120, worldStatic.simTime / 3600.0);
    const fuelSavedPerHour = Math.max(0, (s.idleFuelLiters - a.idleFuelLiters) / simHours);
    const fuelPerDay1 = fuelSavedPerHour * 14.0;
    const fuelPerDay222 = fuelPerDay1 * 236.0 * 0.35;
    const rupiah222 = fuelPerDay222 * 10000;
    const co2Ton222 = (fuelPerDay222 * 2.31) / 1000.0;

    document.getElementById('dt-imp-fuel1').textContent = `${fuelPerDay1.toFixed(0)} Liter / hari`;
    document.getElementById('dt-imp-fuel222').textContent = `${Math.round(fuelPerDay222).toLocaleString('id-ID')} Liter / hari`;
    document.getElementById('dt-imp-rp').textContent = `≈ Rp ${(rupiah222 / 1e6).toFixed(1)} Juta / hari (@ Rp 10rb/L)`;
    document.getElementById('dt-imp-co2').textContent = `${co2Ton222.toFixed(1)} Ton CO₂ / hari`;
    document.getElementById('dt-imp-co2y').textContent = `≈ ${(co2Ton222 * 365).toFixed(0)} Ton CO₂ / tahun tanpa beli 1 m aspal baru`;

    renderDelayChart(forceChart);
  }

  function scheduleNextFrame() {
    if (!simRunning || animHandle) return;
    const panel = document.getElementById('panel-twin');
    if (document.hidden || (panel && panel.hidden) || !canvasesVisible) return;
    lastFrameMs = 0;
    animHandle = requestAnimationFrame(loop);
  }

  function pauseFrameLoop() {
    if (animHandle) {
      cancelAnimationFrame(animHandle);
      animHandle = null;
    }
    lastFrameMs = 0;
  }

  function loop(nowMs) {
    animHandle = null;
    if (!simRunning) return;
    const panel = document.getElementById('panel-twin');
    if (document.hidden || (panel && panel.hidden) || !canvasesVisible) {
      lastFrameMs = 0;
      return;
    }

    if (!lastFrameMs) lastFrameMs = nowMs;
    const realDt = Math.min(0.08, Math.max(0, (nowMs - lastFrameMs) / 1000.0));
    lastFrameMs = nowMs;

    accumDt += realDt * simSpeed;
    let subSteps = 0;
    while (accumDt >= FIXED_STEP && subSteps < 12) {
      stepBothWorlds(FIXED_STEP);
      accumDt -= FIXED_STEP;
      subSteps++;
    }
    if (subSteps >= 12) accumDt = 0;

    // Exact sub-frame interpolation factor [0..1] for butter-smooth 60/120 FPS motion
    const alpha = Math.max(0, Math.min(1, accumDt / FIXED_STEP));
    renderCanvases(alpha, nowMs);

    // Throttle DOM KPI & chart updates to ~5 Hz (eliminates 60 Hz layout/paint thrashing)
    if (nowMs - lastDomUpdateMs >= 200) {
      lastDomUpdateMs = nowMs;
      updateTwinDomMetrics(false);
    }

    animHandle = requestAnimationFrame(loop);
  }

  async function initDigitalTwin() {
    const sel = document.getElementById('dt-scenario');
    if (!sel) return;

    try {
      if (window.__EMPIRICAL_PROFILE) {
        empProfile = window.__EMPIRICAL_PROFILE;
      } else {
        const res = await fetch('./data/app_data.json');
        if (res.ok) {
          const d = await res.json();
          if (d && d.empirical_profile) empProfile = d.empirical_profile;
        }
      }
    } catch {}

    const comp = empProfile.composition;
    const badgeEl = document.getElementById('dt-empirical-badge');
    if (badgeEl) {
      badgeEl.textContent = `Dikalibrasi dari ${(empProfile.timeseries_rows || 0).toLocaleString('id-ID')} baris CSV CCTV Jakarta (${(comp.motor * 100).toFixed(1)}% Motor • ${(comp.mobil * 100).toFixed(1)}% Mobil • ${(comp.bus * 100).toFixed(1)}% Bus • ${(comp.truk * 100).toFixed(1)}% Truk)`;
    }

    sel.innerHTML = Object.entries(SCENARIOS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    const updateDesc = () => {
      const sc = SCENARIOS[sel.value];
      document.getElementById('dt-scenario-desc').textContent = sc ? sc.desc : '';
    };
    sel.addEventListener('change', () => { updateDesc(); resetDigitalTwin(); });
    updateDesc();

    // Pause rendering automatically when canvas grid is off-screen or tab hidden
    const gridEl = document.getElementById('twin-canvas-grid');
    if (gridEl) {
      if ('contentVisibility' in document.documentElement.style) {
        gridEl.addEventListener('contentvisibilityautostatechange', (e) => {
          canvasesVisible = !e.skipped;
          if (canvasesVisible) scheduleNextFrame();
          else pauseFrameLoop();
        });
      } else if ('IntersectionObserver' in window) {
        const obs = new IntersectionObserver((entries) => {
          canvasesVisible = entries.some(e => e.isIntersecting);
          if (canvasesVisible) scheduleNextFrame();
          else pauseFrameLoop();
        }, { rootMargin: '180px' });
        obs.observe(gridEl);
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pauseFrameLoop();
      else scheduleNextFrame();
    });

    const tabTwin = document.getElementById('tab-twin');
    if (tabTwin) {
      tabTwin.addEventListener('click', () => {
        setTimeout(() => {
          renderCanvases(1, performance.now());
          scheduleNextFrame();
        }, 30);
      });
    }

    document.getElementById('dt-btn-play').onclick = () => {
      simRunning = !simRunning;
      document.getElementById('dt-btn-play').textContent = simRunning ? 'Jeda Simulasi' : 'Mulai Simulasi';
      if (simRunning) {
        scheduleNextFrame();
      } else {
        pauseFrameLoop();
      }
    };

    document.getElementById('dt-btn-reset').onclick = () => {
      resetDigitalTwin();
    };

    document.getElementById('dt-speed').addEventListener('change', (e) => {
      simSpeed = Number(e.target.value) || 2;
    });

    document.getElementById('dt-btn-fast').onclick = () => {
      for (let i = 0; i < 180 / 0.05; i++) {
        stepBothWorlds(0.05);
      }
      renderCanvases(1, performance.now());
      updateTwinDomMetrics(true);
    };

    ['dt-opt-pred', 'dt-opt-gap', 'dt-opt-bus'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => renderCanvases(1, performance.now()));
    });

    resetDigitalTwin();
  }

  window.initDigitalTwin = initDigitalTwin;
})();
