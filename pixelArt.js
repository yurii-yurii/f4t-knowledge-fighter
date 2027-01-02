// Lightweight 2D Canvas Renderer: 3 JPEG Arenas + 4 PNG Sprite-Sheet Heroes + VFX
(function () {
  const ARENA_IDS = ['academy_courtyard', 'enchanted_forest', 'volcanic_citadel'];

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
      this.left = { hero: 'arthur', state: 'idle', timer: 0, shieldTimer: 0, hot: false };
      this.right = { hero: 'morgana', state: 'idle', timer: 0, shieldTimer: 0, hot: false };

      this.heroSprites = {};
      this.heroEndSprites = {};
      this.arenaImages = {};
      Object.keys(HERO_THEMES).forEach((hid) => {
        const img = new Image();
        img.src = `sprites/${hid}.png?v=4`;
        this.heroSprites[hid] = img;

        const endImg = new Image();
        endImg.src = `sprites/${hid}_end.png?v=4`;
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
      target.state = state;
      target.timer = durationMs;
      if (state === 'block') target.shieldTimer = durationMs;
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

      // Floating motes
      const moteColor =
        this.currentArenaId === 'volcanic_citadel'
          ? '255, 140, 60'
          : this.currentArenaId === 'enchanted_forest'
          ? '110, 231, 183'
          : '255, 224, 130';
      for (const m of this.motes) {
        m.y -= m.vy * (dt * 0.06);
        m.x += m.vx * (dt * 0.06);
        if (m.y < 0) m.y = 1;
        if (m.x < 0) m.x = 1;
        if (m.x > 1) m.x = 0;
        ctx.fillStyle = `rgba(${moteColor}, ${m.a})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ==================== 4 POSED 2D HEROES (PNG SPRITE SHEETS) ====================
    _drawHero(side, fighter, now) {
      const ctx = this.ctx;
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const dir = side === 'left' ? 1 : -1;
      const anchor = this._anchor(side);
      const s = this._scale();

      const st = fighter.state;
      let ox = 0;
      // Grounded stance: Arthur/Michelle/Magnus stand firmly on the floor; Morgana floats slightly
      let bodyY = fighter.hero === 'morgana' ? Math.sin(now * 0.004 + (side === 'left' ? 0 : 2)) * 2 * s : 0;
      let lean = 0;
      let alpha = 1;

      if (st === 'cast') {
        ox = 16 * s;
      } else if (st === 'block') {
        ox = -6 * s;
      } else if (st === 'hit') {
        ox = -12 * s;
      } else if (st === 'ko') {
        bodyY = 4 * s;
        alpha = 0.92;
      } else if (st === 'victory') {
        bodyY = -Math.abs(Math.sin(now * 0.008)) * 4 * s;
      }

      // Floor rune aura + contact shadow directly beneath feet
      ctx.save();
      ctx.translate(anchor.x, anchor.floorY);
      ctx.scale(1, 0.28);
      const runeColor = fighter.hot ? '#fbbf24' : theme.primary;
      const auraR = (fighter.hot ? 74 : 58) * s;
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
      grad.addColorStop(0, runeColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.arc(ox * dir, 0, 42 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(anchor.x + ox * dir, anchor.floorY + bodyY);
      ctx.scale(dir, 1);
      ctx.rotate(lean);
      ctx.globalAlpha = alpha;

      const useEndSheet = st === 'victory' || st === 'ko';
      const endImg = this.heroEndSprites[fighter.hero];
      const img = this.heroSprites[fighter.hero];
      const drawSize = 185 * s;
      const drawTop = -drawSize + drawSize * 0.11;

      if (useEndSheet && endImg && endImg.complete && endImg.naturalWidth > 0) {
        const halfW = endImg.naturalWidth / 2;
        const qx = st === 'ko' ? halfW : 0;
        if (st === 'victory') {
          ctx.shadowColor = '#fde047';
          ctx.shadowBlur = 16;
        }
        ctx.drawImage(
          endImg,
          qx, 0, halfW, endImg.naturalHeight,
          -drawSize * 0.5, drawTop, drawSize, drawSize
        );
        ctx.shadowBlur = 0;
      } else if (img && img.complete && img.naturalWidth > 0) {
        const halfW = img.naturalWidth / 2;
        const halfH = img.naturalHeight / 2;
        let qx = 0;
        let qy = 0;
        if (st === 'cast') {
          qx = halfW; qy = 0;
        } else if (st === 'block') {
          qx = 0; qy = halfH;
        } else if (st === 'hit' || st === 'ko') {
          qx = halfW; qy = halfH;
        }

        if (fighter.hot) {
          ctx.shadowColor = '#fbbf24';
          ctx.shadowBlur = 16;
        } else if (st === 'victory') {
          ctx.shadowColor = '#fde047';
          ctx.shadowBlur = 14;
        }

        ctx.drawImage(
          img,
          qx, qy, halfW, halfH,
          -drawSize * 0.5, drawTop, drawSize, drawSize
        );
        ctx.shadowBlur = 0;

        if (st === 'hit' && Math.floor(now / 60) % 2 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.38)';
          ctx.beginPath();
          ctx.arc(0, -drawSize * 0.42, drawSize * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = theme.robe;
        ctx.beginPath();
        ctx.arc(0, -52 * s, 28 * s, 0, Math.PI * 2);
        ctx.fill();
      }

      // Arcane shield overlay when blocking
      if (fighter.shieldTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 16;
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.ellipse(50 * s, -74 * s, 15 * s, 64 * s, 0, 0, Math.PI * 2);
        ctx.fill();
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
        pt.x += pt.vx * sec;
        pt.y += pt.vy * sec;
        pt.vy += 120 * sec;
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      ctx.save();
      ctx.textAlign = 'center';
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.life -= dt;
        t.y -= 28 * sec;
        ctx.globalAlpha = Math.min(1, t.life / 300);
        ctx.font = t.big ? 'bold 18px system-ui, sans-serif' : 'bold 15px system-ui, sans-serif';
        ctx.fillStyle = '#000000';
        ctx.fillText(t.text, t.x + 1, t.y + 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
        if (t.life <= 0) this.texts.splice(i, 1);
      }
      ctx.restore();
    }

    _loop(now) {
      const dt = Math.min(50, Math.max(1, now - this.lastTime));
      this.lastTime = now;

      for (const f of [this.left, this.right]) {
        if (f.timer > 0) {
          f.timer -= dt;
          if (f.timer <= 0 && f.state !== 'ko' && f.state !== 'victory') f.state = 'idle';
        }
        if (f.shieldTimer > 0) f.shieldTimer -= dt;
      }

      const ctx = this.ctx;
      ctx.save();
      if (this.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
        this.shake *= 0.85;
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
