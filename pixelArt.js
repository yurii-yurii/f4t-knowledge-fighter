// Smooth 60 FPS 2D Canvas Renderer: 4 JPEG Arenas + 4 Animated PNG Sprite-Sheet Heroes + VFX
(function () {
  const ARENA_IDS = ['academy_courtyard', 'enchanted_forest', 'volcanic_citadel', 'joseon_palace'];
  const CROSSFADE_MS = 115;

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(t) {
    const x = clamp01(t);
    return x * x * (3 - 2 * x);
  }

  function easeOutCubic(t) {
    const x = clamp01(t);
    return 1 - Math.pow(1 - x, 3);
  }

  function damp(cur, target, speed, dtMs) {
    const k = 1 - Math.exp(-speed * (dtMs * 0.001));
    return cur + (target - cur) * k;
  }

  const HERO_THEMES = {
    arthur: {
      primary: '#38b6ff',
      secondary: '#bae6fd',
      robe: '#1e3a8a',
      trim: '#fbbf24',
      skin: '#fde68a',
      hair: '#fcd34d'
    },
    michelle: {
      primary: '#ff4d8d',
      secondary: '#fbcfe8',
      robe: '#831843',
      trim: '#f472b6',
      skin: '#fde68a',
      hair: '#1e1b4b'
    },
    magnus: {
      primary: '#ff6a1a',
      secondary: '#fde047',
      robe: '#7c2d12',
      trim: '#f59e0b',
      skin: '#fed7aa',
      hair: '#ea580c'
    },
    morgana: {
      primary: '#c44dff',
      secondary: '#f5d0fe',
      robe: '#3b0764',
      trim: '#a855f7',
      skin: '#e9d5ff',
      hair: '#1e1b4b'
    }
  };

  class ArcaneArena2D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = 760;
      this.h = 340;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.currentArenaId = ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];
      this.left = this._createFighter('arthur', 0);
      this.right = this._createFighter('morgana', Math.PI * 0.85);

      this.heroSprites = {};
      this.heroEndSprites = {};
      this.arenaImages = {};
      Object.keys(HERO_THEMES).forEach((hid) => {
        const img = new Image();
        img.src = `sprites/${hid}.png?v=5`;
        this.heroSprites[hid] = img;

        const endImg = new Image();
        endImg.src = `sprites/${hid}_end.png?v=5`;
        this.heroEndSprites[hid] = endImg;
      });
      this.setArena(this.currentArenaId);

      this.projectiles = [];
      this.portals = [];
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this.motes = Array.from({ length: 26 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 1.2 + Math.random() * 2.2,
        vy: 0.00035 + Math.random() * 0.00075,
        vx: (Math.random() - 0.5) * 0.00035,
        a: 0.3 + Math.random() * 0.5
      }));

      this.shake = 0;
      this.lastTime = performance.now();

      this._resize();
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => this._resize()).observe(canvas.parentElement);
      } else {
        window.addEventListener('resize', () => this._resize());
      }
      requestAnimationFrame((t) => this._loop(t));
    }

    _createFighter(hero, phase) {
      return {
        hero,
        state: 'idle',
        prevState: 'idle',
        _lastSeenState: 'idle',
        timer: 0,
        shieldTimer: 0,
        hot: false,
        stateElapsed: 0,
        stateDuration: 460,
        blend: 1,
        ox: 0,
        bodyY: 0,
        scaleX: 1,
        scaleY: 1,
        lean: 0,
        shieldAlpha: 0,
        hitFlash: 0,
        ambientCd: 250 + Math.random() * 450,
        phase
      };
    }

    getRandomArenaId() {
      return ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];
    }

    setArena(arenaId) {
      if (!ARENA_IDS.includes(arenaId)) return;
      this.currentArenaId = arenaId;
      if (!this.arenaImages[arenaId]) {
        const img = new Image();
        img.src = `arenas/${arenaId}.jpg`;
        this.arenaImages[arenaId] = img;
      }
    }

    setHeroes(leftHero, rightHero) {
      if (HERO_THEMES[leftHero]) this.left.hero = leftHero;
      if (HERO_THEMES[rightHero]) this.right.hero = rightHero;
    }

    setBreakerHot(side, isHot) {
      const target = side === 'left' ? this.left : this.right;
      target.hot = !!isHot;
    }

    triggerState(side, state, durationMs = 450) {
      const target = side === 'left' ? this.left : this.right;
      const dur = state === 'cast' ? Math.max(480, durationMs) : (state === 'hit' ? Math.max(460, durationMs) : durationMs);
      if (target.state !== state) {
        target.prevState = target.state;
        target.blend = 0;
      }
      target.state = state;
      target._lastSeenState = state;
      target.timer = dur;
      target.stateElapsed = 0;
      target.stateDuration = Math.max(220, dur);
      if (state === 'block') target.shieldTimer = dur;
      if (state === 'hit') target.hitFlash = 1;
      if (state === 'ko') this._spawnDustBurst(side);
    }

    _spawnDustBurst(side) {
      const pos = this._anchor(side);
      const s = this._scale();
      for (let i = 0; i < 10; i++) {
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 44 * s,
          y: pos.floorY - 4 * s,
          vx: (Math.random() - 0.5) * 75,
          vy: -18 - Math.random() * 32,
          r: (2.2 + Math.random() * 2.4) * s,
          color: 'rgba(203, 213, 225, 0.75)',
          gravity: 55,
          life: 420 + Math.random() * 220,
          maxLife: 640
        });
      }
    }

    _spawnHeroAmbient(side, fighter) {
      const pos = this._anchor(side);
      const s = this._scale();
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const isHot = fighter.hot;
      const isVictory = fighter.state === 'victory';

      if (isHot || isVictory) {
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 64 * s,
          y: pos.floorY - (8 + Math.random() * 90) * s,
          vx: (Math.random() - 0.5) * 16,
          vy: -28 - Math.random() * 34,
          r: (1.8 + Math.random() * 1.8) * s,
          color: isVictory && Math.random() < 0.45 ? theme.secondary : '#fde047',
          gravity: -10,
          life: 520 + Math.random() * 360,
          maxLife: 880
        });
        return;
      }

      if (fighter.state === 'ko') return;

      if (fighter.hero === 'michelle') {
        // Gentle drifting sakura petal
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 68 * s,
          y: pos.floorY - (85 + Math.random() * 55) * s,
          vx: (side === 'left' ? 1 : -1) * (10 + Math.random() * 14),
          vy: 12 + Math.random() * 12,
          r: 2.6 * s,
          shape: 'petal',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 4,
          color: Math.random() < 0.5 ? '#fbcfe8' : '#f472b6',
          gravity: 4,
          life: 1100 + Math.random() * 500,
          maxLife: 1600
        });
      } else if (fighter.hero === 'magnus') {
        // Rising warm ember
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 56 * s,
          y: pos.floorY - (45 + Math.random() * 65) * s,
          vx: (Math.random() - 0.5) * 18,
          vy: -24 - Math.random() * 24,
          r: (1.4 + Math.random() * 1.4) * s,
          color: Math.random() < 0.5 ? '#fde047' : '#fb923c',
          gravity: -12,
          life: 620 + Math.random() * 380,
          maxLife: 1000
        });
      } else if (fighter.hero === 'arthur') {
        // Subtle frost crystal glint
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 58 * s,
          y: pos.floorY - (35 + Math.random() * 75) * s,
          vx: (Math.random() - 0.5) * 12,
          vy: -14 - Math.random() * 16,
          r: (1.5 + Math.random() * 1.3) * s,
          color: Math.random() < 0.5 ? '#bae6fd' : '#38b6ff',
          gravity: -4,
          life: 680 + Math.random() * 360,
          maxLife: 1040
        });
      } else {
        // Morgana violet arcane wisp
        this.particles.push({
          x: pos.x + (Math.random() - 0.5) * 62 * s,
          y: pos.floorY - (25 + Math.random() * 80) * s,
          vx: (Math.random() - 0.5) * 14,
          vy: -18 - Math.random() * 18,
          r: (1.6 + Math.random() * 1.5) * s,
          color: Math.random() < 0.5 ? '#f5d0fe' : '#c44dff',
          gravity: -8,
          life: 700 + Math.random() * 380,
          maxLife: 1080
        });
      }
    }

    _updateFighter(side, f, dt, now) {
      // Detect direct external assignments to f.state (e.g. resetToLobbyView setting 'idle')
      if (f.state !== f._lastSeenState) {
        f.prevState = f._lastSeenState;
        f._lastSeenState = f.state;
        f.stateElapsed = 0;
        f.stateDuration = Math.max(220, f.timer || 460);
        f.blend = 0;
        if (f.state === 'hit') f.hitFlash = 1;
        if (f.state === 'ko') this._spawnDustBurst(side);
      }

      if (f.timer > 0) {
        f.timer -= dt;
        if (f.timer <= 0 && f.state !== 'ko' && f.state !== 'victory') {
          f.prevState = f.state;
          f.state = 'idle';
          f._lastSeenState = 'idle';
          f.stateElapsed = 0;
          f.stateDuration = 400;
          f.blend = 0;
        }
      }
      if (f.shieldTimer > 0) f.shieldTimer = Math.max(0, f.shieldTimer - dt);

      f.stateElapsed += dt;
      if (f.blend < 1) {
        f.blend = Math.min(1, f.blend + dt / CROSSFADE_MS);
      }
      if (f.hitFlash > 0) {
        f.hitFlash = Math.max(0, f.hitFlash - dt / 260);
      }

      // Ambient hero particles (keeps idle & victory stances feeling alive)
      f.ambientCd -= dt;
      if (f.ambientCd <= 0) {
        this._spawnHeroAmbient(side, f);
        f.ambientCd = (f.hot || f.state === 'victory')
          ? (110 + Math.random() * 140)
          : (420 + Math.random() * 480);
      }

      const s = this._scale();
      const t = now * 0.001;
      const phase = f.phase || 0;
      const breathSpeed = f.hero === 'michelle' ? 3.1 : (f.hero === 'magnus' ? 2.4 : 2.75);
      const breath = Math.sin(t * breathSpeed + phase);
      const sway = Math.sin(t * (breathSpeed * 0.5) + phase * 1.3);

      // Living idle baseline (feet grounded, torso breathes & balances naturally)
      let tOx = sway * 2.2 * s;
      let tBodyY = f.hero === 'morgana'
        ? (-5.5 + Math.sin(t * 2.5 + phase) * 5.0) * s
        : -Math.max(0, breath) * 1.2 * s;
      let tScaleX = 1 - breath * 0.017;
      let tScaleY = 1 + breath * 0.028;
      let tLean = sway * 0.022;
      let smoothSpeed = 12;

      const p = clamp01(f.stateElapsed / Math.max(1, f.stateDuration));

      if (f.state === 'cast') {
        smoothSpeed = 22;
        if (p < 0.28) {
          // Anticipation windup: slight crouch and pull-back
          const k = smoothstep(p / 0.28);
          tOx = -8 * s * k;
          tBodyY += 2 * s * k;
          tScaleX = 1 + 0.055 * k;
          tScaleY = 1 - 0.07 * k;
          tLean = -0.065 * k;
        } else if (p < 0.62) {
          // Energetic forward cast lunge
          const k = easeOutCubic((p - 0.28) / 0.34);
          tOx = (-8 + 30 * k) * s;
          tBodyY += (-3.5 * Math.sin(k * Math.PI)) * s;
          tScaleX = 1 + 0.05 * Math.sin(k * Math.PI);
          tScaleY = 1 - 0.03 * Math.sin(k * Math.PI);
          tLean = -0.065 + 0.15 * k;
        } else {
          // Smooth follow-through recovery back to idle
          const k = 1 - smoothstep((p - 0.62) / 0.38);
          tOx = 22 * s * k;
          tScaleX = 1 + 0.02 * k;
          tScaleY = 1 - 0.015 * k;
          tLean = 0.085 * k;
        }
      } else if (f.state === 'block') {
        smoothSpeed = 18;
        const hold = p < 0.18
          ? easeOutCubic(p / 0.18)
          : (p > 0.84 ? 1 - smoothstep((p - 0.84) / 0.16) : 1);
        tOx = (-10 * hold + sway * 1.2) * s;
        tBodyY += 2.5 * hold * s;
        tScaleX = 1 + 0.06 * hold - breath * 0.01;
        tScaleY = 1 - 0.07 * hold + breath * 0.015;
        tLean = -0.05 * hold;
      } else if (f.state === 'hit') {
        smoothSpeed = 24;
        if (p < 0.24) {
          const k = easeOutCubic(p / 0.24);
          tOx = -22 * s * k;
          tBodyY += -4 * s * Math.sin(k * Math.PI);
          tScaleX = 1 - 0.09 * k;
          tScaleY = 1 + 0.08 * k;
          tLean = -0.15 * k;
        } else {
          const r = (p - 0.24) / 0.76;
          const decay = Math.exp(-3.4 * r) * Math.cos(r * Math.PI * 1.5);
          tOx = -22 * s * decay;
          tScaleX = 1 - 0.05 * decay;
          tScaleY = 1 + 0.04 * decay;
          tLean = -0.13 * decay;
        }
      } else if (f.state === 'victory') {
        smoothSpeed = 14;
        const hopCycle = (t * 2.7 + phase) % (Math.PI * 2);
        const hop = Math.abs(Math.sin(hopCycle));
        const stretch = Math.sin(hopCycle * 2) * 0.045;
        tOx = Math.sin(t * 1.8 + phase) * 2 * s;
        tBodyY = -hop * 10 * s;
        tScaleX = 1 - stretch;
        tScaleY = 1 + stretch;
        tLean = Math.sin(t * 2.7 + phase) * 0.035;
      } else if (f.state === 'ko') {
        smoothSpeed = 11;
        const fall = clamp01(f.stateElapsed / 420);
        const easedFall = easeOutCubic(fall);
        const tiredBreath = Math.sin(t * 1.6 + phase) * 0.01;
        tOx = -6 * s * easedFall;
        tBodyY = 5 * s * easedFall;
        tScaleX = 1 + 0.04 * easedFall - tiredBreath;
        tScaleY = 1 - 0.04 * easedFall + tiredBreath;
        tLean = 0.03 * easedFall;
      }

      f.ox = damp(f.ox, tOx, smoothSpeed, dt);
      f.bodyY = damp(f.bodyY, tBodyY, smoothSpeed, dt);
      f.scaleX = damp(f.scaleX, tScaleX, smoothSpeed, dt);
      f.scaleY = damp(f.scaleY, tScaleY, smoothSpeed, dt);
      f.lean = damp(f.lean, tLean, smoothSpeed, dt);
      f.shieldAlpha = damp(f.shieldAlpha, f.shieldTimer > 0 ? 1 : 0, f.shieldTimer > 0 ? 22 : 10, dt);
    }

    _scale() {
      return Math.max(0.55, Math.min(this.w / 640, this.h / 240));
    }

    _anchor(side) {
      const floorY = this.h * 0.90;
      const x = side === 'left' ? this.w * 0.17 : this.w * 0.83;
      return { x, y: floorY, floorY };
    }

    clearCombatEffects() {
      this.projectiles.length = 0;
      this.portals.length = 0;
    }

    spawnProjectile(fromSide, hero, flightMs, isGuardBreak, onImpact) {
      const start = this._anchor(fromSide);
      const end = this._anchor(fromSide === 'left' ? 'right' : 'left');
      const dir = fromSide === 'left' ? 1 : -1;
      const scale = this._scale();
      const sx = start.x + dir * (52 * scale);
      const sy = start.floorY - 74 * scale;
      const ex = end.x - dir * (28 * scale);
      const ey = end.floorY - 72 * scale;
      const theme = HERO_THEMES[hero] || HERO_THEMES.arthur;

      this.portals.push({
        x: sx,
        y: sy,
        color: isGuardBreak ? '#ffe07d' : theme.primary,
        life: 320,
        maxLife: 320
      });

      this.projectiles.push({
        hero,
        fromSide,
        dir,
        sx,
        sy,
        ex,
        ey,
        x: sx,
        y: sy,
        startTime: performance.now(),
        duration: Math.max(300, flightMs || 1050),
        isGuardBreak: !!isGuardBreak,
        onImpact
      });
    }

    spawnImpact(side, color, isGuardBreak, text, textColor) {
      const pos = this._anchor(side);
      const iy = pos.floorY - 72 * this._scale();
      this.shake = isGuardBreak ? 10 : 5;
      this.rings.push({
        x: pos.x,
        y: iy,
        r: 8,
        maxR: isGuardBreak ? 76 : 48,
        color: isGuardBreak ? '#ffe07d' : color,
        life: 360,
        maxLife: 360
      });

      const count = isGuardBreak ? 26 : 14;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (isGuardBreak ? 140 : 90) + Math.random() * 140;
        this.particles.push({
          x: pos.x,
          y: iy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 30,
          r: isGuardBreak ? 3.5 : 2.5,
          color: isGuardBreak && i % 2 === 0 ? '#ffe07d' : color,
          life: 380 + Math.random() * 240,
          maxLife: 620
        });
      }

      if (text) {
        this.texts.push({
          x: pos.x,
          y: iy - 34,
          text,
          color: textColor || '#ffffff',
          big: !!isGuardBreak,
          life: 950,
          maxLife: 950
        });
      }
    }

    _resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      this.w = Math.max(300, Math.round(rect.width));
      this.h = Math.max(160, Math.round(rect.height));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    // ==================== 3 LIGHTWEIGHT ARENAS ====================
    _drawArena(dt) {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;

      const img = this.arenaImages[this.currentArenaId];
      if (img && img.complete && img.naturalWidth > 0) {
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        const dx = (w - dw) * 0.5;
        const dy = (h - dh) * 0.72;
        ctx.drawImage(img, dx, dy, dw, dh);
      } else {
        const sky = ctx.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#090d22');
        sky.addColorStop(1, '#1a274c');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);
      }

      // Subtle vignette for crisp fighter & VFX contrast
      const vig = ctx.createLinearGradient(0, 0, 0, h);
      vig.addColorStop(0, 'rgba(7,10,20,0.20)');
      vig.addColorStop(0.6, 'rgba(7,10,20,0.08)');
      vig.addColorStop(1, 'rgba(7,10,20,0.58)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Floating motes / drifting sakura petals for Joseon Palace
      const isJoseon = this.currentArenaId === 'joseon_palace';
      const moteColor =
        this.currentArenaId === 'volcanic_citadel'
          ? '255, 140, 60'
          : this.currentArenaId === 'enchanted_forest'
          ? '110, 231, 183'
          : isJoseon
          ? '255, 175, 205'
          : '255, 224, 130';
      for (const m of this.motes) {
        if (isJoseon) {
          m.y += m.vy * (dt * 0.045);
          m.x += (m.vx * 1.4 + 0.00025) * (dt * 0.06);
          if (m.y > 1) m.y = 0;
        } else {
          m.y -= m.vy * (dt * 0.06);
          m.x += m.vx * (dt * 0.06);
          if (m.y < 0) m.y = 1;
        }
        if (m.x < 0) m.x = 1;
        if (m.x > 1) m.x = 0;
        ctx.fillStyle = `rgba(${moteColor}, ${m.a})`;
        ctx.beginPath();
        if (isJoseon) {
          ctx.ellipse(m.x * w, m.y * h, m.r * 1.45, m.r * 0.72, m.y * 6, 0, Math.PI * 2);
        } else {
          ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }

    // ==================== 4 POSED 2D HEROES (SMOOTH 60 FPS ANIMATION) ====================
    _drawSpritePose(fighter, poseState, drawSize, drawTop) {
      const ctx = this.ctx;
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const useEndSheet = poseState === 'victory' || poseState === 'ko';
      const endImg = this.heroEndSprites[fighter.hero];
      const img = this.heroSprites[fighter.hero];

      if (useEndSheet && endImg && endImg.complete && endImg.naturalWidth > 0) {
        const halfW = endImg.naturalWidth / 2;
        const qx = poseState === 'ko' ? halfW : 0;
        ctx.drawImage(
          endImg,
          qx, 0, halfW, endImg.naturalHeight,
          -drawSize * 0.5, drawTop, drawSize, drawSize
        );
      } else if (img && img.complete && img.naturalWidth > 0) {
        const halfW = img.naturalWidth / 2;
        const halfH = img.naturalHeight / 2;
        let qx = 0;
        let qy = 0;
        if (poseState === 'cast') {
          qx = halfW; qy = 0;
        } else if (poseState === 'block') {
          qx = 0; qy = halfH;
        } else if (poseState === 'hit' || poseState === 'ko') {
          qx = halfW; qy = halfH;
        }
        ctx.drawImage(
          img,
          qx, qy, halfW, halfH,
          -drawSize * 0.5, drawTop, drawSize, drawSize
        );
      } else {
        const s = this._scale();
        ctx.fillStyle = theme.robe;
        ctx.beginPath();
        ctx.arc(0, -52 * s, 28 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawHero(side, fighter, now) {
      const ctx = this.ctx;
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const dir = side === 'left' ? 1 : -1;
      const anchor = this._anchor(side);
      const s = this._scale();

      const st = fighter.state;
      const ox = fighter.ox;
      const bodyY = fighter.bodyY;
      const pulse = 1 + Math.sin(now * 0.004 + (fighter.phase || 0)) * 0.06;
      const liftRatio = Math.max(0.76, Math.min(1.12, 1 + bodyY / (70 * s)));

      // Pulsing floor rune aura + breathing contact shadow directly beneath feet
      ctx.save();
      ctx.translate(anchor.x + ox * dir, anchor.floorY);
      ctx.scale(1, 0.28);
      const runeColor = fighter.hot ? '#fbbf24' : theme.primary;
      const auraR = (fighter.hot ? 76 : 58) * s * pulse;
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
      grad.addColorStop(0, runeColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = st === 'ko' ? 0.45 : (fighter.hot ? 0.95 : 0.78);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.arc(0, 0, 42 * s * liftRatio, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(anchor.x + ox * dir, anchor.floorY + bodyY);
      ctx.scale(dir * fighter.scaleX, fighter.scaleY);
      ctx.rotate(fighter.lean);

      const baseAlpha = st === 'ko' ? 0.94 : 1;
      const drawSize = 185 * s;
      const drawTop = -drawSize + drawSize * 0.11;

      if (fighter.hot) {
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 14 + Math.sin(now * 0.01) * 5;
      } else if (st === 'victory') {
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = 16;
      }

      // Smooth cross-fade between previous pose and current pose
      const b = smoothstep(fighter.blend);
      if (b < 0.99 && fighter.prevState !== st) {
        ctx.globalAlpha = baseAlpha * (1 - b);
        this._drawSpritePose(fighter, fighter.prevState, drawSize, drawTop);
        ctx.globalAlpha = baseAlpha * b;
        this._drawSpritePose(fighter, st, drawSize, drawTop);
      } else {
        ctx.globalAlpha = baseAlpha;
        this._drawSpritePose(fighter, st, drawSize, drawTop);
      }
      ctx.shadowBlur = 0;

      // Smoothly decaying impact flash on hit
      if (fighter.hitFlash > 0.02) {
        ctx.save();
        const flashGrad = ctx.createRadialGradient(0, -drawSize * 0.44, 4, 0, -drawSize * 0.44, drawSize * 0.42);
        flashGrad.addColorStop(0, `rgba(255,255,255,${(fighter.hitFlash * 0.65).toFixed(3)})`);
        flashGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = flashGrad;
        ctx.beginPath();
        ctx.arc(0, -drawSize * 0.44, drawSize * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Animated multi-layered Arcane Shield with smooth fade-in / fade-out
      if (fighter.shieldAlpha > 0.02) {
        const sa = fighter.shieldAlpha;
        const shPulse = 1 + Math.sin(now * 0.014) * 0.04;
        ctx.save();
        ctx.globalAlpha = sa;
        ctx.strokeStyle = '#bae6fd';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.ellipse(50 * s, -74 * s, 15 * s * shPulse, 64 * s * shPulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner shimmering energy arc
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.ellipse(53 * s, -74 * s, 9 * s * shPulse, 48 * s * shPulse, 0, -1.1, 1.1);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    _drawProjectiles(dt) {
      const ctx = this.ctx;
      const s = Math.max(0.55, Math.min(this.w / 760, this.h / 340));

      const now = performance.now();
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        const t = Math.min(1, Math.max(0, now - p.startTime) / p.duration);
        const theme = HERO_THEMES[p.hero] || HERO_THEMES.arthur;

        const arc = p.hero === 'michelle' ? 0 : Math.sin(t * Math.PI) * -28 * s;
        const nx = p.sx + (p.ex - p.sx) * t;
        const ny = p.sy + (p.ey - p.sy) * t + arc;
        const ang = Math.atan2(ny - p.y, nx - p.x);
        p.x = nx;
        p.y = ny;

        if (Math.random() < 0.75) {
          this.particles.push({
            x: p.x - p.dir * 8,
            y: p.y + (Math.random() - 0.5) * 8,
            vx: -p.dir * (25 + Math.random() * 35),
            vy: (Math.random() - 0.5) * 30,
            r: p.isGuardBreak ? 3 : 2,
            color: p.isGuardBreak ? '#ffe07d' : theme.primary,
            life: 240,
            maxLife: 240
          });
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        const mul = p.isGuardBreak ? 1.28 : 1;
        ctx.shadowColor = p.isGuardBreak ? '#ffe07d' : theme.primary;
        ctx.shadowBlur = 14;

        if (p.hero === 'michelle') {
          // Cupid Arrow: glowing rose-gold shaft, pink fletching, and golden-rimmed heart arrowhead
          const len = 50 * s * mul;
          ctx.strokeStyle = p.isGuardBreak ? '#ffe07d' : '#fda4af';
          ctx.lineWidth = 3 * s;
          ctx.beginPath();
          ctx.moveTo(-len * 0.6, 0);
          ctx.lineTo(len * 0.36, 0);
          ctx.stroke();

          // Pink feather fletching at tail
          ctx.fillStyle = p.isGuardBreak ? '#ffe07d' : '#fbcfe8';
          ctx.beginPath();
          ctx.moveTo(-len * 0.52, 0);
          ctx.lineTo(-len * 0.78, -6 * s * mul);
          ctx.lineTo(-len * 0.68, 0);
          ctx.lineTo(-len * 0.78, 6 * s * mul);
          ctx.closePath();
          ctx.fill();

          // Heart-shaped Cupid arrowhead pointing along +X
          const tipX = len * 0.6;
          const baseX = len * 0.34;
          const hr = 6.5 * s * mul;
          ctx.fillStyle = p.isGuardBreak ? '#ffffff' : '#ff4d8d';
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1.6 * s;
          ctx.beginPath();
          ctx.moveTo(tipX, 0);
          ctx.bezierCurveTo(baseX + hr * 0.9, -hr * 1.45, baseX - hr * 0.55, -hr * 0.95, baseX, 0);
          ctx.bezierCurveTo(baseX - hr * 0.55, hr * 0.95, baseX + hr * 0.9, hr * 1.45, tipX, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Glowing energy bolt / orb
          ctx.fillStyle = p.isGuardBreak ? '#ffe07d' : theme.primary;
          ctx.beginPath();
          ctx.ellipse(0, 0, 18 * s * mul, 7 * s * mul, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.ellipse(4 * s, 0, 8 * s * mul, 3.5 * s * mul, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        if (t >= 1) {
          this.projectiles.splice(i, 1);
          if (p.onImpact) p.onImpact();
        }
      }
    }

    _drawEffects(dt) {
      const ctx = this.ctx;
      const sec = dt * 0.001;

      for (let i = this.portals.length - 1; i >= 0; i--) {
        const pt = this.portals[i];
        pt.life -= dt;
        const k = Math.max(0, pt.life / pt.maxLife);
        ctx.save();
        ctx.globalAlpha = k;
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, 8, 24 * (1.2 - k * 0.4), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        if (pt.life <= 0) this.portals.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        const prog = 1 - Math.max(0, r.life / r.maxLife);
        ctx.save();
        ctx.globalAlpha = 1 - prog;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r + (r.maxR - r.r) * prog, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        if (r.life <= 0) this.rings.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        const grav = typeof pt.gravity === 'number' ? pt.gravity : 120;
        pt.x += pt.vx * sec;
        pt.y += pt.vy * sec;
        pt.vy += grav * sec;
        if (typeof pt.vrot === 'number') pt.rot = (pt.rot || 0) + pt.vrot * sec;
        const alpha = clamp01(pt.life / pt.maxLife);
        ctx.save();
        ctx.globalAlpha = pt.shape === 'petal' ? Math.min(0.85, alpha * 1.4) : alpha;
        ctx.fillStyle = pt.color;
        if (pt.shape === 'petal') {
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.rot || 0);
          ctx.beginPath();
          ctx.ellipse(0, 0, pt.r * 1.35, pt.r * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      ctx.save();
      ctx.textAlign = 'center';
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.life -= dt;
        const age = t.maxLife - t.life;
        const pop = age < 160 ? (0.6 + 0.56 * easeOutCubic(age / 160)) : (age < 280 ? (1.16 - 0.16 * smoothstep((age - 160) / 120)) : 1);
        t.y -= 26 * sec;
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.scale(pop, pop);
        ctx.globalAlpha = Math.min(1, t.life / 300);
        ctx.font = t.big ? 'bold 18px system-ui, sans-serif' : 'bold 15px system-ui, sans-serif';
        ctx.fillStyle = '#000000';
        ctx.fillText(t.text, 1, 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, 0, 0);
        ctx.restore();
        if (t.life <= 0) this.texts.splice(i, 1);
      }
      ctx.restore();
    }

    _loop(now) {
      const dt = Math.min(50, Math.max(1, now - this.lastTime));
      this.lastTime = now;

      this._updateFighter('left', this.left, dt, now);
      this._updateFighter('right', this.right, dt, now);

      const ctx = this.ctx;
      ctx.save();
      if (this.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
        this.shake *= Math.pow(0.84, dt / 16.67);
      } else {
        this.shake = 0;
      }

      this._drawArena(dt, now);
      this._drawHero('left', this.left, now);
      this._drawHero('right', this.right, now);
      this._drawProjectiles(dt);
      this._drawEffects(dt);
      ctx.restore();

      requestAnimationFrame((t) => this._loop(t));
    }
  }

  window.PixelArena = ArcaneArena2D;
})();
