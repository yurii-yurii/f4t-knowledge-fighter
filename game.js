// Autonomous English Fighter Duel Engine (1:1 mechanics from main app + F4T postMessage + Offline Bot)
(function () {
  const MAX_HP = 100;
  const BASE_DAMAGE = 14;
  const BEST_OF_WINS = 2;
  const ROUND_DURATION_SEC = 60;
  const CAST_WINDUP_MS = 240;
  const SPEAR_FLIGHT_MS = 1050; // Total block window = 1290ms
  const QUESTION_TIMEOUT_MS = 14000;

  const HERO_COLORS = {
    arthur: '#38b6ff',
    sylvana: '#26e6b8',
    magnus: '#ff6a1a',
    morgana: '#c44dff'
  };

  function getSpeedMultiplier(elapsedSec) {
    if (elapsedSec <= 0.9) return { mult: 2.5, barPct: 100 };
    if (elapsedSec <= 3.0) {
      const f = (elapsedSec - 0.9) / 2.1;
      return { mult: 2.5 - 0.8 * f, barPct: Math.round(100 - 38 * f) };
    }
    if (elapsedSec <= 6.5) {
      const f = (elapsedSec - 3.0) / 3.5;
      return { mult: 1.7 - 0.55 * f, barPct: Math.round(62 - 36 * f) };
    }
    const f = Math.min(1, (elapsedSec - 6.5) / 3.5);
    return { mult: 1.15 - 0.15 * f, barPct: Math.round(26 - 14 * f) };
  }

  class DuelAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.minimized = false;
    }

    _beep(freq, dur, type = 'triangle', vol = 0.08) {
      if (this.muted || this.minimized) return;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        }
        if (!this.ctx) return;
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + dur);
      } catch (e) {}
    }

    cast() { this._beep(520, 0.11, 'triangle'); setTimeout(() => this._beep(780, 0.1, 'triangle'), 50); }
    hit() { this._beep(130, 0.18, 'sawtooth', 0.1); }
    guardBreak() { this._beep(220, 0.14, 'sawtooth', 0.12); setTimeout(() => this._beep(440, 0.2, 'square', 0.1), 70); }
    block() { this._beep(380, 0.1, 'sine'); setTimeout(() => this._beep(560, 0.12, 'sine'), 60); }
    wrong() { this._beep(160, 0.18, 'sawtooth', 0.07); }
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this._beep(f, 0.14, 'triangle'), i * 90)); }
  }

  const audio = new DuelAudio();
  let arena = null;
  let botTimer = null;
  let qTimeout = null;
  let flightTimer = null;
  let windupTimer = null;
  let speedTickTimer = null;
  let roundTimer = null;
  let countdownTimer = null;

  const state = {
    mode: 'LOBBY',
    offline: !window.F4TBridge.inF4T,
    myHero: 'arthur',
    oppHero: 'morgana',
    oppId: 'bot',
    myReady: false,
    oppReady: false,
    arenaId: 'academy_courtyard',
    hp: { left: MAX_HP, right: MAX_HP },
    wins: { left: 0, right: 0 },
    streak: { left: 0, right: 0 },
    round: 1,
    roundTimeLeft: ROUND_DURATION_SEC,
    currentQ: null,
    qStartAt: 0,
    answered: { left: false, right: false },
    firstHit: null // { side, rawDmg, finalDmg, isGuardBreak, blocked }
  };

  const $ = (id) => document.getElementById(id);

  function shuffleQuestion(raw) {
    const indices = raw.o.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return {
      p: raw.p,
      o: indices.map((i) => raw.o[i]),
      c: indices.indexOf(raw.c)
    };
  }

  function updateHUD() {
    $('hp-left-fill').style.width = `${Math.max(0, state.hp.left)}%`;
    $('hp-right-fill').style.width = `${Math.max(0, state.hp.right)}%`;
    $('hp-left-text').textContent = `${Math.max(0, state.hp.left)} HP`;
    $('hp-right-text').textContent = `${Math.max(0, state.hp.right)} HP`;
    $('score-text').textContent = `R${state.round} • ${state.wins.left} : ${state.wins.right}`;
    $('round-timer').textContent = `${state.roundTimeLeft}s`;
    $('streak-left').textContent = `⚡ ${state.streak.left}/3`;
    $('streak-right').textContent = `⚡ ${state.streak.right}/3`;

    if (arena) {
      arena.setBreakerHot('left', state.streak.left >= 2);
      arena.setBreakerHot('right', state.streak.right >= 2);
    }
  }

  function renderProfileFrames() {
    const bridge = window.F4TBridge;
    if (bridge.inF4T) {
      $('left-name-slot').innerHTML = `<iframe class="f4t-name" src="${bridge.profileUrl('name', bridge.me.id)}" sandbox="allow-scripts allow-same-origin"></iframe>`;
      if (state.oppId && state.oppId !== 'bot') {
        $('right-name-slot').innerHTML = `<iframe class="f4t-name" src="${bridge.profileUrl('name', state.oppId)}" sandbox="allow-scripts allow-same-origin"></iframe>`;
      } else {
        $('right-name-slot').textContent = 'ARCANE BOT';
      }
    } else {
      $('left-name-slot').textContent = 'YOU (LOCAL)';
      $('right-name-slot').textContent = 'ARCANE BOT';
    }
  }

  function renderReadyBadges() {
    const myB = $('my-ready-badge');
    const oppB = $('opp-ready-badge');
    const btn = $('btn-start-match');

    myB.textContent = state.myReady ? 'YOU: READY ✓' : 'YOU: NOT READY';
    myB.classList.toggle('is-ready', state.myReady);

    const oppLabel = state.oppId === 'bot' ? 'BOT' : 'OPP';
    oppB.textContent = state.oppReady ? `${oppLabel}: READY ✓` : `${oppLabel}: NOT READY`;
    oppB.classList.toggle('is-ready', state.oppReady);

    btn.classList.toggle('is-ready', state.myReady);
    btn.textContent = state.myReady ? 'CANCEL READY' : 'READY TO FIGHT';
    btn.disabled = false;
  }

  function cancelCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    $('countdown-text').textContent = 'VS';
  }

  function runCountdown(onDone) {
    cancelCountdown();
    let step = 3;
    $('countdown-text').textContent = `${step}...`;
    countdownTimer = setInterval(() => {
      step--;
      if (step > 0) {
        $('countdown-text').textContent = `${step}...`;
      } else if (step === 0) {
        $('countdown-text').textContent = 'FIGHT!';
      } else {
        cancelCountdown();
        if (onDone) onDone();
      }
    }, 550);
  }

  function toggleReady() {
    if (state.mode !== 'LOBBY') return;
    state.myReady = !state.myReady;
    if (!state.myReady) cancelCountdown();

    if (state.oppId === 'bot') {
      state.oppReady = state.myReady;
    }

    renderReadyBadges();

    if (window.F4TBridge.inF4T && state.oppId !== 'bot') {
      window.F4TBridge.broadcast({
        type: 'READY_STATE',
        ready: state.myReady,
        hero: state.myHero
      }, 'TCP');
    }

    if (state.myReady && state.oppReady) {
      if (state.offline || window.F4TBridge.isOwner()) {
        if (window.F4TBridge.inF4T && state.oppId !== 'bot') {
          window.F4TBridge.broadcast({ type: 'COUNTDOWN' }, 'TCP');
        }
        runCountdown(() => startMatch());
      }
    }
  }

  function renderLobby() {
    const bridge = window.F4TBridge;
    const guests = bridge.participants.filter((p) => p.id !== bridge.me.id);
    const statusEl = $('lobby-status');

    if (!bridge.inF4T) {
      statusEl.textContent = 'Offline Preview Mode (Press READY TO FIGHT to start)';
      state.oppId = 'bot';
      renderReadyBadges();
      return;
    }

    if (guests.length === 0) {
      statusEl.textContent = `Connected (${bridge.me.role}). Practice vs Bot or wait for a player...`;
      state.oppId = 'bot';
      state.oppReady = state.myReady;
    } else {
      state.oppId = guests[0].id;
      statusEl.textContent = `Players in app: ${bridge.participants.length}. Both press READY TO FIGHT!`;
    }
    renderReadyBadges();
    renderProfileFrames();
  }

  function clearQuestionTimers() {
    clearTimeout(botTimer);
    clearTimeout(qTimeout);
    clearTimeout(flightTimer);
    clearTimeout(windupTimer);
    clearInterval(speedTickTimer);
  }

  function startRoundClock() {
    clearInterval(roundTimer);
    roundTimer = setInterval(() => {
      if (state.mode !== 'FIGHT') return;
      state.roundTimeLeft = Math.max(0, state.roundTimeLeft - 1);
      $('round-timer').textContent = `${state.roundTimeLeft}s`;
      if (state.roundTimeLeft <= 0 && (state.offline || window.F4TBridge.isOwner())) {
        clearInterval(roundTimer);
        if (state.hp.left !== state.hp.right) {
          resolveRoundEnd(state.hp.left > state.hp.right ? 'left' : 'right');
        } else {
          resolveRoundEnd('draw');
        }
      }
    }, 1000);
  }

  function showQuestion(q) {
    clearQuestionTimers();

    state.currentQ = q;
    state.qStartAt = Date.now();
    state.answered = { left: false, right: false };
    state.firstHit = null;

    const card = $('duel-panel');
    card.classList.remove('state-incoming', 'state-guardbreak');
    if (state.streak.left >= 2) {
      card.classList.add('state-guardbreak');
      $('duel-status').textContent = '🔥 2/3 STREAK — NEXT HIT BREAKS SHIELD!';
    } else {
      $('duel-status').textContent = 'Answer fast for up to x2.50 DMG!';
    }

    $('q-prompt').textContent = q.p;
    const box = $('q-options');
    box.innerHTML = '';

    q.o.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.className = 'opt-btn';
      btn.textContent = opt;
      btn.onclick = () => submitLocalAnswer(idx, btn);
      box.appendChild(btn);
    });

    // Live speed multiplier UI update
    const updateSpeedUI = () => {
      if (state.mode !== 'FIGHT' || state.firstHit) return;
      const elapsedSec = (Date.now() - state.qStartAt) / 1000;
      const { mult, barPct } = getSpeedMultiplier(elapsedSec);
      $('speed-pill').textContent = `DMG x${mult.toFixed(2)}`;
      $('speed-bar-fill').style.width = `${barPct}%`;
    };
    updateSpeedUI();
    speedTickTimer = setInterval(updateSpeedUI, 50);

    // Bot AI when playing solo/practice
    if (state.oppId === 'bot' && (state.offline || window.F4TBridge.isOwner())) {
      const delay = 2200 + Math.random() * 2800;
      botTimer = setTimeout(() => {
        if (state.mode !== 'FIGHT' || state.answered.right) return;
        const botCorrect = Math.random() < 0.72;
        const pick = botCorrect ? q.c : (q.c + 1) % q.o.length;
        handleAnswer('right', pick, delay);
      }, delay);
    }

    if (state.offline || window.F4TBridge.isOwner()) {
      qTimeout = setTimeout(() => {
        if (state.mode === 'FIGHT' && !state.firstHit) {
          nextQuestion();
        }
      }, QUESTION_TIMEOUT_MS);
    }
  }

  function submitLocalAnswer(idx, btn) {
    if (state.mode !== 'FIGHT' || state.answered.left) return;
    const elapsed = Date.now() - state.qStartAt;
    document.querySelectorAll('.opt-btn').forEach((b) => (b.disabled = true));

    if (window.F4TBridge.inF4T && !window.F4TBridge.isOwner()) {
      state.answered.left = true;
      btn.classList.add('selected');
      window.F4TBridge.send(
        window.F4TBridge.participants.find((p) => p.role === 'OWNER')?.id,
        { type: 'ANS', idx, elapsed },
        'TCP'
      );
      return;
    }

    handleAnswer('left', idx, elapsed);
  }

  function handleAnswer(side, idx, elapsedMs) {
    if (state.answered[side] || !state.currentQ) return;
    state.answered[side] = true;
    const isCorrect = idx === state.currentQ.c;

    if (side === 'left') {
      const btns = document.querySelectorAll('.opt-btn');
      if (btns[idx]) btns[idx].classList.add(isCorrect ? 'correct' : 'wrong');
      if (!isCorrect && btns[state.currentQ.c]) btns[state.currentQ.c].classList.add('correct');
      if (!isCorrect) audio.wrong();
    }

    if (!isCorrect) {
      state.streak[side] = 0;
      updateHUD();
      if (state.answered.left && state.answered.right && !state.firstHit) {
        setTimeout(() => nextQuestion(), 850);
      }
      return;
    }

    // Correct answer!
    state.streak[side]++;
    const isGuardBreak = state.streak[side] >= 3;
    if (isGuardBreak) state.streak[side] = 0;
    updateHUD();

    if (!state.firstHit) {
      const { mult } = getSpeedMultiplier(elapsedMs / 1000);
      const rawDmg = Math.round(BASE_DAMAGE * mult);
      state.firstHit = { side, rawDmg, finalDmg: rawDmg, isGuardBreak, blocked: false };

      launchAttack(side, isGuardBreak);

      if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
        window.F4TBridge.broadcast({
          type: 'EVT',
          kind: 'CAST',
          caster: side === 'left' ? 'OWNER' : 'GUEST',
          rawDmg,
          isGuardBreak,
          streak: state.streak,
          correctIdx: state.currentQ.c
        });
      }

      if (side === 'right' && !state.answered.left) {
        $('duel-panel').classList.add('state-incoming');
        $('duel-status').textContent = isGuardBreak
          ? '💥 INCOMING GUARD BREAK! UNBLOCKABLE!'
          : '🛡️ INCOMING SPELL! ANSWER NOW TO BLOCK!';
      }

      flightTimer = setTimeout(() => finishQuestionCycle(), CAST_WINDUP_MS + SPEAR_FLIGHT_MS + 120);
    } else if (state.firstHit.side !== side) {
      // Second player answered correctly during flight window!
      if (state.firstHit.isGuardBreak) {
        // Shield shattered by 3/3 Guard Break!
        $('duel-status').textContent = '💥 SHIELD SHATTERED BY GUARD BREAK!';
      } else {
        const blockedDmg = Math.max(2, Math.round(state.firstHit.rawDmg * 0.20));
        state.firstHit.finalDmg = blockedDmg;
        state.firstHit.blocked = true;
        arena.triggerState(side, 'block', 900);
        audio.block();

        if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
          window.F4TBridge.broadcast({
            type: 'EVT',
            kind: 'BLOCK',
            blocker: side === 'left' ? 'OWNER' : 'GUEST',
            finalDmg: blockedDmg,
            streak: state.streak
          });
        }
      }
    }
  }

  function launchAttack(casterSide, isGuardBreak) {
    const targetSide = casterSide === 'left' ? 'right' : 'left';
    const hero = casterSide === 'left' ? state.myHero : state.oppHero;
    arena.triggerState(casterSide, 'cast', 360);
    audio.cast();

    windupTimer = setTimeout(() => {
      if (state.mode !== 'FIGHT') return;
      arena.spawnProjectile(casterSide, hero, SPEAR_FLIGHT_MS, isGuardBreak, () => {
        const hitInfo = state.firstHit || { finalDmg: BASE_DAMAGE, isGuardBreak: false, blocked: false };
        const dmg = hitInfo.finalDmg;
        state.hp[targetSide] = Math.max(0, state.hp[targetSide] - dmg);
        arena.triggerState(targetSide, state.hp[targetSide] <= 0 ? 'ko' : 'hit', 420);

        let label = `-${dmg}`;
        let labelColor = '#f43f5e';
        if (hitInfo.isGuardBreak) {
          label = `GUARD BREAK! -${dmg}`;
          labelColor = '#ffe07d';
          audio.guardBreak();
        } else if (hitInfo.blocked) {
          label = `BLOCK -${dmg}`;
          labelColor = '#38bdf8';
          audio.block();
        } else {
          audio.hit();
        }

        arena.spawnImpact(
          targetSide,
          HERO_COLORS[hero] || '#38b6ff',
          hitInfo.isGuardBreak,
          label,
          labelColor
        );
        updateHUD();
      });
    }, CAST_WINDUP_MS);
  }

  function resolveRoundEnd(winnerSide) {
    clearQuestionTimers();
    clearInterval(roundTimer);
    if (winnerSide === 'left' || winnerSide === 'right') {
      state.wins[winnerSide]++;
    }
    updateHUD();

    if (state.wins.left >= BEST_OF_WINS || state.wins.right >= BEST_OF_WINS) {
      endMatch(state.wins.left > state.wins.right);
      return;
    }

    state.round++;
    state.hp = { left: MAX_HP, right: MAX_HP };
    state.roundTimeLeft = ROUND_DURATION_SEC;
    arena.left.state = 'idle';
    arena.right.state = 'idle';
    updateHUD();
    startRoundClock();
    setTimeout(() => nextQuestion(), 900);
  }

  function finishQuestionCycle() {
    if (state.mode !== 'FIGHT') return;
    if (state.hp.left <= 0 || state.hp.right <= 0) {
      const roundWinner = state.hp.left > 0 ? 'left' : 'right';
      if (state.offline || window.F4TBridge.isOwner()) {
        resolveRoundEnd(roundWinner);
      }
      return;
    }
    if (state.offline || window.F4TBridge.isOwner()) {
      setTimeout(() => nextQuestion(), 550);
    }
  }

  function nextQuestion() {
    if (state.mode !== 'FIGHT') return;
    if (window.F4TBridge.inF4T && !window.F4TBridge.isOwner()) return;
    const raw = window.F4T_QUESTIONS[Math.floor(Math.random() * window.F4T_QUESTIONS.length)];
    const q = shuffleQuestion(raw);
    showQuestion(q);

    if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
      window.F4TBridge.broadcast({
        type: 'Q',
        p: q.p,
        o: q.o,
        round: state.round,
        roundTimeLeft: state.roundTimeLeft,
        hp: state.hp,
        wins: state.wins,
        streak: state.streak
      });
    }
  }

  function startMatch() {
    state.mode = 'FIGHT';
    state.hp = { left: MAX_HP, right: MAX_HP };
    state.wins = { left: 0, right: 0 };
    state.streak = { left: 0, right: 0 };
    state.round = 1;
    state.roundTimeLeft = ROUND_DURATION_SEC;
    state.arenaId = arena.getRandomArenaId();

    arena.setArena(state.arenaId);
    arena.left.state = 'idle';
    arena.right.state = 'idle';
    arena.setHeroes(state.myHero, state.oppHero);

    $('lobby-panel').classList.add('hidden');
    $('result-panel').classList.add('hidden');
    $('duel-panel').classList.remove('hidden');
    updateHUD();
    renderProfileFrames();
    startRoundClock();

    if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
      window.F4TBridge.broadcast({
        type: 'START',
        ownerHero: state.myHero,
        arenaId: state.arenaId
      });
    }
    nextQuestion();
  }

  function endMatch(localWon) {
    state.mode = 'END';
    clearQuestionTimers();
    clearInterval(roundTimer);
    if (arena) {
      arena.triggerState(localWon ? 'left' : 'right', 'victory', 5000);
      arena.triggerState(localWon ? 'right' : 'left', 'ko', 5000);
    }
    $('duel-panel').classList.add('hidden');
    $('result-panel').classList.remove('hidden');
    $('result-title').textContent = localWon ? 'VICTORY!' : 'DEFEAT!';
    if (localWon) audio.win();
  }

  function init() {
    arena = new window.PixelArena($('arena-canvas'));

    document.querySelectorAll('.hero-chip').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.hero-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.myHero = btn.dataset.hero;
        arena.setHeroes(state.myHero, state.oppHero);
        if (window.F4TBridge.inF4T) {
          window.F4TBridge.broadcast({ type: 'HERO', hero: state.myHero }, 'UDP');
        }
      };
    });

    $('btn-start-match').onclick = toggleReady;
    $('btn-rematch').onclick = () => {
      $('result-panel').classList.add('hidden');
      $('lobby-panel').classList.remove('hidden');
      state.mode = 'LOBBY';
      state.myReady = false;
      state.oppReady = false;
      cancelCountdown();
      renderLobby();
    };
    $('btn-mute').onclick = () => {
      audio.muted = !audio.muted;
      $('btn-mute').textContent = audio.muted ? 'SFX: OFF' : 'SFX: ON';
    };

    const bridge = window.F4TBridge;
    bridge.on('ready', renderLobby);
    bridge.on('participants', renderLobby);
    bridge.on('displayMode', (mode) => {
      audio.minimized = mode === 'MINIMIZED';
    });
    if (bridge.ready) {
      renderLobby();
    }

    bridge.on('message', ({ from, data }) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'HERO') {
        state.oppHero = data.hero;
        arena.setHeroes(state.myHero, state.oppHero);
      } else if (data.type === 'READY_STATE') {
        state.oppId = from;
        state.oppReady = !!data.ready;
        if (data.hero) state.oppHero = data.hero;
        arena.setHeroes(state.myHero, state.oppHero);
        if (!state.oppReady) cancelCountdown();
        renderReadyBadges();
        if (bridge.isOwner() && state.myReady && state.oppReady) {
          bridge.broadcast({ type: 'COUNTDOWN' }, 'TCP');
          runCountdown(() => startMatch());
        }
      } else if (data.type === 'COUNTDOWN' && !bridge.isOwner()) {
        runCountdown();
      } else if (data.type === 'START' && !bridge.isOwner()) {
        state.oppId = from;
        state.oppHero = data.ownerHero || 'arthur';
        state.arenaId = data.arenaId || arena.getRandomArenaId();
        state.mode = 'FIGHT';
        state.hp = { left: MAX_HP, right: MAX_HP };
        state.wins = { left: 0, right: 0 };
        state.streak = { left: 0, right: 0 };
        state.round = 1;
        state.roundTimeLeft = ROUND_DURATION_SEC;
        arena.setArena(state.arenaId);
        arena.setHeroes(state.myHero, state.oppHero);
        $('lobby-panel').classList.add('hidden');
        $('result-panel').classList.add('hidden');
        $('duel-panel').classList.remove('hidden');
        updateHUD();
        renderProfileFrames();
        startRoundClock();
      } else if (data.type === 'Q' && !bridge.isOwner()) {
        state.round = data.round;
        state.roundTimeLeft = data.roundTimeLeft ?? ROUND_DURATION_SEC;
        state.hp = { left: data.hp.right, right: data.hp.left };
        state.wins = { left: data.wins.right, right: data.wins.left };
        state.streak = { left: data.streak.right, right: data.streak.left };
        updateHUD();
        showQuestion({ p: data.p, o: data.o, c: -1 });
      } else if (data.type === 'ANS' && bridge.isOwner()) {
        handleAnswer('right', data.idx, data.elapsed);
      } else if (data.type === 'EVT' && !bridge.isOwner()) {
        if (data.kind === 'CAST') {
          const casterSide = data.caster === 'OWNER' ? 'right' : 'left';
          state.firstHit = {
            side: casterSide,
            rawDmg: data.rawDmg,
            finalDmg: data.rawDmg,
            isGuardBreak: !!data.isGuardBreak,
            blocked: false
          };
          if (data.streak) {
            state.streak = { left: data.streak.right, right: data.streak.left };
            updateHUD();
          }
          launchAttack(casterSide, !!data.isGuardBreak);
          const btns = document.querySelectorAll('.opt-btn');
          if (btns[data.correctIdx]) btns[data.correctIdx].classList.add('correct');
          if (casterSide === 'right' && !state.answered.left) {
            $('duel-panel').classList.add('state-incoming');
            $('duel-status').textContent = data.isGuardBreak
              ? '💥 INCOMING GUARD BREAK! UNBLOCKABLE!'
              : '🛡️ INCOMING SPELL! ANSWER NOW TO BLOCK!';
          }
          setTimeout(() => {
            if (state.hp.left <= 0 || state.hp.right <= 0) {
              const won = state.hp.left > 0;
              state.wins[won ? 'left' : 'right']++;
              updateHUD();
              if (state.wins.left >= BEST_OF_WINS || state.wins.right >= BEST_OF_WINS) {
                endMatch(won);
              }
            }
          }, CAST_WINDUP_MS + SPEAR_FLIGHT_MS + 180);
        } else if (data.kind === 'BLOCK') {
          const blockerSide = data.blocker === 'OWNER' ? 'right' : 'left';
          if (state.firstHit) {
            state.firstHit.finalDmg = data.finalDmg;
            state.firstHit.blocked = true;
          }
          if (data.streak) {
            state.streak = { left: data.streak.right, right: data.streak.left };
            updateHUD();
          }
          arena.triggerState(blockerSide, 'block', 900);
          audio.block();
        }
      }
    });
  }

  window.addEventListener('DOMContentLoaded', init);
})();
