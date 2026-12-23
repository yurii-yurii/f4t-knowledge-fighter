// 2D Arcane Arena Renderer using existing game assets (arenas, hero portraits, VFX projectiles)
(function () {
  const ARENA_IDS = [
    'academy_courtyard',
    'astral_observatory',
    'desert_citadel',
    'enchanted_forest',
    'frozen_sanctuary',
    'grand_library',
    'shadow_cathedral',
    'sky_bastion',
    'sunken_atlantis',
    'volcanic_citadel'
  ];

  const HERO_THEMES = {
    arthur: {
      name: 'Arthur',
      primary: '#38b6ff',
      secondary: '#9ee8ff',
      robe: '#1e3a8a',
      sprite: 'assets/vfx/proj_arthur.png'
    },
    sylvana: {
      name: 'Sylvana',
      primary: '#26e6b8',
      secondary: '#b8fff0',
      robe: '#065f46',
      sprite: null
    },
    magnus: {
      name: 'Magnus',
      primary: '#ff6a1a',
      secondary: '#ffe270',
      robe: '#7c2d12',
      sprite: 'assets/vfx/proj_magnus.png'
    },
    morgana: {
      name: 'Morgana',
      primary: '#c44dff',
      secondary: '#f3b8ff',
      robe: '#4c1d95',
      sprite: 'assets/vfx/proj_morgana.png'
    }
  };

  class ArcaneArena2D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = 760;
      this.h = 340;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.portraits = {};
      this.projSprites = {};
      this.arenaImages = {};
      this.currentArenaId = ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];

      this.left = { hero: 'arthur', state: 'idle', timer: 0, shieldTimer: 0, hot: false };
      this.right = { hero: 'morgana', state: 'idle', timer: 0, shieldTimer: 0, hot: false };

      this.projectiles = [];
      this.portals = [];
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this.motes = Array.from({ length: 28 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 1 + Math.random() * 2,
        vy: 0.0004 + Math.random() * 0.0008,
        vx: (Math.random() - 0.5) * 0.0004,
        a: 0.25 + Math.random() * 0.55
      }));

      this.shake = 0;
      this.lastTime = performance.now();

      this._preloadAssets();
      this._resize();
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => this._resize()).observe(canvas.parentElement);
      } else {
        window.addEventListener('resize', () => this._resize());
      }
      requestAnimationFrame((t) => this._loop(t));
    }

    _preloadAssets() {
      Object.keys(HERO_THEMES).forEach((hid) => {
        const pImg = new Image();
        pImg.src = `assets/heroes/${hid}/portrait.png`;
        this.portraits[hid] = pImg;

        const sf = HERO_THEMES[hid].sprite;
        if (sf) {
          const sImg = new Image();
          sImg.src = sf;
          this.projSprites[hid] = sImg;
        }
      });
      this.setArena(this.currentArenaId);
    }

    getRandomArenaId() {
      return ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];
    }

    setArena(arenaId) {
      if (!ARENA_IDS.includes(arenaId)) return;
      this.currentArenaId = arenaId;
      if (!this.arenaImages[arenaId]) {
        const img = new Image();
        img.src = `assets/arenas/${arenaId}.jpg`;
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
      if (state === 'block') {
        target.shieldTimer = durationMs;
      }
    }

    _anchor(side) {
      const floorY = this.h * 0.80;
      const x = side === 'left' ? this.w * 0.16 : this.w * 0.84;
      return { x, y: floorY - this.h * 0.16, floorY };
    }

    spawnProjectile(fromSide, hero, flightMs, isGuardBreak, onImpact) {
      const start = this._anchor(fromSide);
      const end = this._anchor(fromSide === 'left' ? 'right' : 'left');
      const dir = fromSide === 'left' ? 1 : -1;
      const sx = start.x + dir * (this.w * 0.05);
      const sy = start.y - 6;
      const ex = end.x - dir * (this.w * 0.03);
      const ey = end.y - 4;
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
        elapsed: 0,
        duration: Math.max(300, flightMs || 1050),
        isGuardBreak: !!isGuardBreak,
        onImpact
      });
    }

    spawnImpact(side, color, isGuardBreak, text, textColor) {
      const pos = this._anchor(side);
      this.shake = isGuardBreak ? 10 : 5;
      this.rings.push({
        x: pos.x,
        y: pos.y,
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
          y: pos.y,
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
          y: pos.y - 42,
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

    _drawBackground(dt) {
      const ctx = this.ctx;
      const img = this.arenaImages[this.currentArenaId];
      if (img && img.complete && img.naturalWidth > 0) {
        const scale = Math.max(this.w / img.naturalWidth, this.h / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        const dx = (this.w - dw) * 0.5;
        const dy = (this.h - dh) * 0.65;
        ctx.drawImage(img, dx, dy, dw, dh);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, this.h);
        g.addColorStop(0, '#0b1124');
        g.addColorStop(1, '#18223d');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, this.w, this.h);
      }

      // Contrast vignette & floor shadow
      const vig = ctx.createLinearGradient(0, 0, 0, this.h);
      vig.addColorStop(0, 'rgba(7,10,20,0.22)');
      vig.addColorStop(0.55, 'rgba(7,10,20,0.12)');
      vig.addColorStop(1, 'rgba(7,10,20,0.68)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.w, this.h);

      // Floating arcane motes
      for (const m of this.motes) {
        m.y -= m.vy * (dt * 0.06);
        m.x += m.vx * (dt * 0.06);
        if (m.y < 0) m.y = 1;
        if (m.x < 0) m.x = 1;
        if (m.x > 1) m.x = 0;
        ctx.fillStyle = `rgba(255, 224, 130, ${m.a})`;
        ctx.beginPath();
        ctx.arc(m.x * this.w, m.y * this.h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawFighter(side, fighter, now) {
      const ctx = this.ctx;
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const dir = side === 'left' ? 1 : -1;
      const anchor = this._anchor(side);
      const scale = Math.min(this.w / 760, this.h / 340);
      const size = Math.max(42, Math.min(78, 66 * scale));

      let ox = 0;
      let oy = Math.sin(now * 0.004 + (side === 'left' ? 0 : 2)) * 3;
      let alpha = 1;

      if (fighter.state === 'cast') {
        ox = dir * 16 * scale;
        oy -= 4;
      } else if (fighter.state === 'hit') {
        ox = -dir * 12 * scale;
      } else if (fighter.state === 'ko') {
        oy += size * 0.35;
        alpha = 0.45;
      }

      const cx = anchor.x + ox;
      const cy = anchor.y + oy;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Floor rune aura
      ctx.save();
      ctx.translate(anchor.x, anchor.floorY + 2);
      ctx.scale(1, 0.32);
      const runeColor = fighter.hot ? '#fbbf24' : theme.primary;
      const auraR = size * (fighter.hot ? 0.95 : 0.75);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
      grad.addColorStop(0, runeColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = runeColor;
      ctx.lineWidth = fighter.hot ? 3 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, auraR * 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Stylized 2D cape/body silhouette
      ctx.fillStyle = theme.robe;
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.38, cy + size * 0.58);
      ctx.lineTo(cx + size * 0.38, cy + size * 0.58);
      ctx.lineTo(cx + size * 0.22, cy + size * 0.05);
      ctx.lineTo(cx - size * 0.22, cy + size * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Hero portrait medallion (2D head/bust from assets/heroes/<hero>/portrait.png)
      const r = size * 0.44;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.14, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      const pImg = this.portraits[fighter.hero];
      if (pImg && pImg.complete && pImg.naturalWidth > 0) {
        if (side === 'right') {
          ctx.translate(cx, cy - size * 0.14);
          ctx.scale(-1, 1);
          ctx.drawImage(pImg, -r, -r, r * 2, r * 2);
        } else {
          ctx.drawImage(pImg, cx - r, cy - size * 0.14 - r, r * 2, r * 2);
        }
      } else {
        ctx.fillStyle = theme.robe;
        ctx.fill();
      }
      ctx.restore();

      // Medallion border (glows gold when 2/3 Guard Break hot!)
      ctx.strokeStyle = fighter.hot ? '#ffe07d' : theme.secondary;
      ctx.lineWidth = fighter.hot ? 3.5 : 2.5;
      ctx.shadowColor = fighter.hot ? '#fbbf24' : theme.primary;
      ctx.shadowBlur = fighter.hot ? 16 : 8;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.14, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Hit white flash
      if (fighter.state === 'hit' && Math.floor(now / 60) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(cx, cy - size * 0.14, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2D Weapon
      if (fighter.state !== 'ko') {
        const wx = cx + dir * (r + 10 * scale);
        const wy = cy + 4;
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(dir * (fighter.state === 'cast' ? 0.55 : 0.18));
        if (fighter.hero === 'sylvana') {
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.34, -Math.PI * 0.42, Math.PI * 0.42, dir < 0);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(0, size * 0.35);
          ctx.lineTo(0, -size * 0.32);
          ctx.stroke();
          ctx.fillStyle = theme.primary;
          ctx.shadowColor = theme.primary;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(0, -size * 0.36, 5 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Arcane Shield when blocking
      if (fighter.shieldTimer > 0) {
        const sx = cx + dir * (r + 18 * scale);
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 14;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(sx, cy, 10 * scale, size * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    _drawSylvanaArrow(ctx, x, y, dir, scale, isGuardBreak) {
      ctx.save();
      ctx.translate(x, y);
      if (dir < 0) ctx.scale(-1, 1);
      const len = 56 * scale * (isGuardBreak ? 1.25 : 1);

      // Flame aura
      ctx.shadowColor = isGuardBreak ? '#ffe07d' : '#ff8a24';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = isGuardBreak ? '#ffe07d' : '#8b5a2b';
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.moveTo(-len * 0.6, 0);
      ctx.lineTo(len * 0.4, 0);
      ctx.stroke();

      // Crimson fletching
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(-len * 0.6, 0);
      ctx.lineTo(-len * 0.78, -6 * scale);
      ctx.lineTo(-len * 0.5, 0);
      ctx.lineTo(-len * 0.78, 6 * scale);
      ctx.closePath();
      ctx.fill();

      // Glowing tip
      ctx.fillStyle = isGuardBreak ? '#ffffff' : '#26e6b8';
      ctx.beginPath();
      ctx.moveTo(len * 0.52, 0);
      ctx.lineTo(len * 0.32, -5 * scale);
      ctx.lineTo(len * 0.32, 5 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawProjectiles(dt) {
      const ctx = this.ctx;
      const scale = Math.max(0.55, Math.min(this.w / 760, this.h / 340));

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.elapsed += dt;
        const t = Math.min(1, p.elapsed / p.duration);
        const theme = HERO_THEMES[p.hero] || HERO_THEMES.arthur;

        // Sylvana arrow flies strictly horizontally (arc = 0); others have gentle arc
        const arc = p.hero === 'sylvana' ? 0 : Math.sin(t * Math.PI) * -28 * scale;
        const nx = p.sx + (p.ex - p.sx) * t;
        const ny = p.sy + (p.ey - p.sy) * t + arc;
        const ang = Math.atan2(ny - p.y, nx - p.x);
        p.x = nx;
        p.y = ny;

        // Wake particles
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

        if (p.hero === 'sylvana') {
          this._drawSylvanaArrow(ctx, p.x, p.y, p.dir, scale, p.isGuardBreak);
        } else {
          const img = this.projSprites[p.hero];
          const drawLen = 96 * scale * (p.isGuardBreak ? 1.28 : 1);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          ctx.globalCompositeOperation = 'lighter';
          if (p.isGuardBreak) {
            ctx.shadowColor = '#ffe07d';
            ctx.shadowBlur = 18;
          }
          if (img && img.complete && img.naturalWidth > 0) {
            const aspect = img.naturalHeight / img.naturalWidth;
            ctx.drawImage(img, -drawLen * 0.78, -(drawLen * aspect) * 0.5, drawLen, drawLen * aspect);
          } else {
            ctx.fillStyle = p.isGuardBreak ? '#ffe07d' : theme.primary;
            ctx.beginPath();
            ctx.arc(0, 0, 10 * scale, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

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
          if (f.timer <= 0 && f.state !== 'ko') f.state = 'idle';
        }
        if (f.shieldTimer > 0) f.shieldTimer -= dt;
      }

      const ctx = this.ctx;
      ctx.save();
      if (this.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
        this.shake *= 0.85;
      }

      this._drawBackground(dt);
      this._drawFighter('left', this.left, now);
      this._drawFighter('right', this.right, now);
      this._drawProjectiles(dt);
      this._drawEffects(dt);
      ctx.restore();

      requestAnimationFrame((t) => this._loop(t));
    }
  }

  window.PixelArena = ArcaneArena2D;
})();
