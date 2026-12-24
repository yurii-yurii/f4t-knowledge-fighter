// Lightweight 2D Vector/Canvas Renderer: 3 Procedural Arenas + 4 Posed Heroes + VFX (0 external image assets)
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
    sylvana: {
      primary: '#26e6b8',
      secondary: '#a7f3d0',
      robe: '#065f46',
      trim: '#34d399',
      skin: '#fde68a',
      hair: '#fde047'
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
      if (ARENA_IDS.includes(arenaId)) this.currentArenaId = arenaId;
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

    _anchor(side) {
      const floorY = this.h * 0.80;
      const x = side === 'left' ? this.w * 0.17 : this.w * 0.83;
      return { x, y: floorY, floorY };
    }

    spawnProjectile(fromSide, hero, flightMs, isGuardBreak, onImpact) {
      const start = this._anchor(fromSide);
      const end = this._anchor(fromSide === 'left' ? 'right' : 'left');
      const dir = fromSide === 'left' ? 1 : -1;
      const scale = Math.min(this.w / 760, this.h / 340);
      const sx = start.x + dir * (44 * scale);
      const sy = start.floorY - 48 * scale;
      const ex = end.x - dir * (24 * scale);
      const ey = end.floorY - 46 * scale;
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
      const iy = pos.floorY - 46 * Math.min(this.w / 760, this.h / 340);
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

    // ==================== 3 PROCEDURAL ARENAS ====================
    _drawArena(dt, now) {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const floorY = h * 0.80;

      if (this.currentArenaId === 'enchanted_forest') {
        // 1. Enchanted Forest
        const sky = ctx.createLinearGradient(0, 0, 0, floorY);
        sky.addColorStop(0, '#041a1d');
        sky.addColorStop(1, '#0b3b36');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, floorY);

        // Glowing moonbeam
        const glow = ctx.createRadialGradient(w * 0.5, h * 0.25, 10, w * 0.5, h * 0.25, w * 0.45);
        glow.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, floorY);

        // Silhouetted ancient trees
        ctx.fillStyle = '#052622';
        for (let i = 0; i < 9; i++) {
          const tx = (i / 8) * w;
          const tw = 16 + (i % 3) * 8;
          ctx.fillRect(tx - tw * 0.5, 0, tw, floorY);
          ctx.beginPath();
          ctx.arc(tx, h * 0.14 + (i % 2) * 18, tw * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Glowing forest crystals
        for (const cx of [w * 0.08, w * 0.92]) {
          ctx.fillStyle = '#2dd4bf';
          ctx.beginPath();
          ctx.moveTo(cx, floorY - 36);
          ctx.lineTo(cx - 10, floorY);
          ctx.lineTo(cx + 10, floorY);
          ctx.closePath();
          ctx.fill();
        }

        // Mossy stone floor
        const fl = ctx.createLinearGradient(0, floorY, 0, h);
        fl.addColorStop(0, '#0f3f32');
        fl.addColorStop(1, '#061814');
        ctx.fillStyle = fl;
        ctx.fillRect(0, floorY, w, h - floorY);
        ctx.fillStyle = '#34d399';
        ctx.fillRect(0, floorY, w, 2);

      } else if (this.currentArenaId === 'volcanic_citadel') {
        // 2. Volcanic Citadel
        const sky = ctx.createLinearGradient(0, 0, 0, floorY);
        sky.addColorStop(0, '#1a060b');
        sky.addColorStop(1, '#4c1111');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, floorY);

        // Distant volcano peaks
        ctx.fillStyle = '#280a0d';
        ctx.beginPath();
        ctx.moveTo(0, floorY);
        ctx.lineTo(w * 0.28, floorY * 0.36);
        ctx.lineTo(w * 0.55, floorY);
        ctx.lineTo(w * 0.78, floorY * 0.42);
        ctx.lineTo(w, floorY);
        ctx.closePath();
        ctx.fill();

        // Lava glow pillars
        const pulse = 0.75 + Math.sin(now * 0.005) * 0.25;
        for (const lx of [w * 0.12, w * 0.88]) {
          ctx.fillStyle = `rgba(255, 106, 26, ${0.5 * pulse})`;
          ctx.fillRect(lx - 6, h * 0.2, 12, floorY - h * 0.2);
          ctx.fillStyle = '#fde047';
          ctx.fillRect(lx - 2, h * 0.2, 4, floorY - h * 0.2);
        }

        // Obsidian floor with lava cracks
        const fl = ctx.createLinearGradient(0, floorY, 0, h);
        fl.addColorStop(0, '#271216');
        fl.addColorStop(1, '#0f0608');
        ctx.fillStyle = fl;
        ctx.fillRect(0, floorY, w, h - floorY);
        ctx.fillStyle = '#f97316';
        ctx.fillRect(0, floorY, w, 2);

      } else {
        // 3. Academy Courtyard (Starry Night + Arches + Torches)
        const sky = ctx.createLinearGradient(0, 0, 0, floorY);
        sky.addColorStop(0, '#090d22');
        sky.addColorStop(1, '#1a274c');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, floorY);

        // Crescent Moon
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(w * 0.78, h * 0.18, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0d142c';
        ctx.beginPath();
        ctx.arc(w * 0.78 + 8, h * 0.18 - 4, 19, 0, Math.PI * 2);
        ctx.fill();

        // Stone arches / castle wall
        ctx.fillStyle = '#111a33';
        ctx.fillRect(0, floorY - 56, w, 56);
        ctx.fillStyle = '#0d1429';
        for (let x = w * 0.1; x < w * 0.92; x += w * 0.16) {
          ctx.beginPath();
          ctx.arc(x, floorY - 22, 22, Math.PI, 0);
          ctx.lineTo(x + 22, floorY);
          ctx.lineTo(x - 22, floorY);
          ctx.closePath();
          ctx.fill();
        }

        // Torches
        const flame = Math.sin(now * 0.015) * 3;
        for (const tx of [w * 0.06, w * 0.94]) {
          ctx.fillStyle = '#78350f';
          ctx.fillRect(tx - 2, floorY - 42, 4, 16);
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.arc(tx, floorY - 45 + flame * 0.3, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(tx, floorY - 44, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Courtyard stone floor
        const fl = ctx.createLinearGradient(0, floorY, 0, h);
        fl.addColorStop(0, '#222f4d');
        fl.addColorStop(1, '#0c1222');
        ctx.fillStyle = fl;
        ctx.fillRect(0, floorY, w, h - floorY);
        ctx.fillStyle = '#475569';
        ctx.fillRect(0, floorY, w, 2);
      }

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

    // ==================== 4 POSED 2D HEROES ====================
    _drawHero(side, fighter, now) {
      const ctx = this.ctx;
      const theme = HERO_THEMES[fighter.hero] || HERO_THEMES.arthur;
      const dir = side === 'left' ? 1 : -1;
      const anchor = this._anchor(side);
      const s = Math.max(0.55, Math.min(this.w / 760, this.h / 340));

      // Pose parameters
      const st = fighter.state;
      let lean = 0;
      let bodyY = Math.sin(now * 0.004 + (side === 'left' ? 0 : 2)) * 2.5 * s;
      let ox = 0;
      let armAngle = 0.15;
      let legSpread = 9 * s;
      let alpha = 1;

      if (st === 'cast') {
        ox = 14 * s;
        lean = 0.22;
        armAngle = -1.25; // thrust weapon forward
        legSpread = 14 * s;
      } else if (st === 'block') {
        ox = -6 * s;
        lean = -0.14;
        bodyY += 5 * s; // crouch guard stance
        armAngle = -0.55;
        legSpread = 13 * s;
      } else if (st === 'hit') {
        ox = -14 * s;
        lean = -0.28;
        armAngle = 0.65;
      } else if (st === 'ko') {
        bodyY += 32 * s;
        lean = -1.25;
        alpha = 0.55;
      } else if (st === 'victory') {
        bodyY -= Math.abs(Math.sin(now * 0.009)) * 8 * s;
        armAngle = -2.3; // weapon raised high
      }

      // Floor rune aura
      ctx.save();
      ctx.translate(anchor.x, anchor.floorY + 2);
      ctx.scale(1, 0.30);
      const runeColor = fighter.hot ? '#fbbf24' : theme.primary;
      const auraR = (fighter.hot ? 46 : 36) * s;
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, auraR);
      grad.addColorStop(0, runeColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Draw articulated hero in local space (facing right, mirrored if side === 'right')
      ctx.save();
      ctx.translate(anchor.x + ox * dir, anchor.floorY + bodyY);
      ctx.scale(dir, 1);
      ctx.rotate(lean);
      ctx.globalAlpha = alpha;

      // Legs
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4 * s, -22 * s);
      ctx.lineTo(-legSpread, -2 * s);
      ctx.moveTo(4 * s, -22 * s);
      ctx.lineTo(legSpread, -2 * s);
      ctx.stroke();

      // Cloak / Torso
      ctx.fillStyle = theme.robe;
      ctx.strokeStyle = fighter.hot ? '#ffe07d' : theme.trim;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(-16 * s, -12 * s);
      ctx.lineTo(14 * s, -14 * s);
      ctx.lineTo(10 * s, -52 * s);
      ctx.lineTo(-10 * s, -52 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Head
      ctx.fillStyle = theme.skin;
      ctx.beginPath();
      ctx.arc(0, -64 * s, 12 * s, 0, Math.PI * 2);
      ctx.fill();

      // Eyes
      ctx.fillStyle = fighter.hero === 'morgana' ? '#f43f5e' : '#0f172a';
      ctx.beginPath();
      ctx.arc(4 * s, -65 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.arc(9 * s, -65 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();

      // Hero-specific headgear / hair
      if (fighter.hero === 'arthur') {
        // Golden crown + blonde hair
        ctx.fillStyle = theme.hair;
        ctx.beginPath();
        ctx.arc(-2 * s, -68 * s, 12 * s, Math.PI * 0.9, Math.PI * 2.05);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(-9 * s, -74 * s);
        ctx.lineTo(-6 * s, -83 * s);
        ctx.lineTo(0, -76 * s);
        ctx.lineTo(6 * s, -83 * s);
        ctx.lineTo(9 * s, -74 * s);
        ctx.closePath();
        ctx.fill();
      } else if (fighter.hero === 'sylvana') {
        // Emerald hood + pointed ear + quiver
        ctx.fillStyle = '#065f46';
        ctx.beginPath();
        ctx.arc(-3 * s, -66 * s, 13.5 * s, Math.PI * 0.75, Math.PI * 1.95);
        ctx.fill();
        ctx.fillStyle = theme.hair;
        ctx.fillRect(-10 * s, -66 * s, 5 * s, 14 * s);
      } else if (fighter.hero === 'magnus') {
        // Fiery hair + beard
        ctx.fillStyle = theme.hair;
        ctx.beginPath();
        ctx.arc(-2 * s, -68 * s, 12.5 * s, Math.PI * 0.85, Math.PI * 2.05);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-4 * s, -56 * s);
        ctx.lineTo(8 * s, -56 * s);
        ctx.lineTo(3 * s, -45 * s);
        ctx.closePath();
        ctx.fill();
      } else if (fighter.hero === 'morgana') {
        // Dark horned diadem
        ctx.fillStyle = '#1e1b4b';
        ctx.beginPath();
        ctx.arc(-1 * s, -66 * s, 13 * s, Math.PI * 0.8, Math.PI * 2.0);
        ctx.fill();
        ctx.fillStyle = '#c44dff';
        ctx.beginPath();
        ctx.moveTo(-8 * s, -73 * s);
        ctx.lineTo(-14 * s, -87 * s);
        ctx.lineTo(-2 * s, -76 * s);
        ctx.moveTo(4 * s, -75 * s);
        ctx.lineTo(12 * s, -87 * s);
        ctx.lineTo(9 * s, -72 * s);
        ctx.fill();
      }

      // Weapon Arm & Weapon
      ctx.save();
      ctx.translate(6 * s, -44 * s);
      ctx.rotate(armAngle);
      ctx.strokeStyle = theme.robe;
      ctx.lineWidth = 6 * s;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 18 * s);
      ctx.stroke();

      // Weapon at hand (0, 18*s)
      ctx.translate(0, 18 * s);
      if (fighter.hero === 'sylvana') {
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.arc(0, 0, 18 * s, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();
        ctx.strokeStyle = '#a7f3d0';
        ctx.lineWidth = 1.2 * s;
        ctx.beginPath();
        ctx.moveTo(4 * s, -16 * s);
        ctx.lineTo(st === 'cast' ? -6 * s : 4 * s, 0);
        ctx.lineTo(4 * s, 16 * s);
        ctx.stroke();
      } else if (fighter.hero === 'morgana') {
        ctx.fillStyle = '#c44dff';
        ctx.shadowColor = '#c44dff';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(6 * s, 2 * s, 7 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(6 * s, 2 * s, 3 * s, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Staff / Wand (Arthur & Magnus)
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.moveTo(0, -14 * s);
        ctx.lineTo(0, 22 * s);
        ctx.stroke();
        ctx.fillStyle = theme.primary;
        ctx.shadowColor = theme.primary;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 24 * s, 5.5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Hit flash
      if (st === 'hit' && Math.floor(now / 60) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(0, -40 * s, 34 * s, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shield pose visual
      if (fighter.shieldTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 14;
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.ellipse(26 * s, -40 * s, 9 * s, 38 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    _drawProjectiles(dt) {
      const ctx = this.ctx;
      const s = Math.max(0.55, Math.min(this.w / 760, this.h / 340));

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.elapsed += dt;
        const t = Math.min(1, p.elapsed / p.duration);
        const theme = HERO_THEMES[p.hero] || HERO_THEMES.arthur;

        const arc = p.hero === 'sylvana' ? 0 : Math.sin(t * Math.PI) * -28 * s;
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

        if (p.hero === 'sylvana') {
          const len = 48 * s * mul;
          ctx.strokeStyle = p.isGuardBreak ? '#ffe07d' : '#a16207';
          ctx.lineWidth = 3 * s;
          ctx.beginPath();
          ctx.moveTo(-len * 0.6, 0);
          ctx.lineTo(len * 0.4, 0);
          ctx.stroke();
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.moveTo(-len * 0.6, 0);
          ctx.lineTo(-len * 0.8, -5 * s);
          ctx.lineTo(-len * 0.8, 5 * s);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = p.isGuardBreak ? '#ffffff' : '#26e6b8';
          ctx.beginPath();
          ctx.moveTo(len * 0.52, 0);
          ctx.lineTo(len * 0.32, -5 * s);
          ctx.lineTo(len * 0.32, 5 * s);
          ctx.closePath();
          ctx.fill();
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
