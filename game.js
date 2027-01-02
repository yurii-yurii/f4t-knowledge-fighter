// Hardened Free4Talk Room Arena: 1v1 Duel (Bo3) + Spectator Mode (No Bot, No Tournament)
(function () {
  const MAX_HP = 100;
  const BASE_DAMAGE = 14;
  const BEST_OF_WINS = 2;
  const ROUND_DURATION_SEC = 120;
  const CAST_WINDUP_MS = 240;
  const SPEAR_FLIGHT_MS = 1050;
  const QUESTION_TIMEOUT_MS = 14000;
  const DISCONNECT_GRACE_MS = 7000;
  const MATCH_COUNTER_BASE = 'https://countapi.mileshilliard.com/api/v1';
  const MATCH_COUNTER_KEY = 'knowledge_kombat_f4t_matches_v1';
  const IS_LOCAL_DEV = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  let totalMatchesPlayed = null;
  const VALID_HEROES = new Set(['arthur', 'michelle', 'magnus', 'morgana']);
  const VALID_CATEGORIES = new Set([
    'english', 'geography', 'history', 'space', 'science', 'biology', 'general', 'technology'
  ]);
  const VALID_ARENA_CHOICES = new Set([
    'random', 'academy_courtyard', 'enchanted_forest', 'volcanic_citadel', 'joseon_palace'
  ]);
  const ARENA_LABELS = {
    random: '🎲 Random Arena',
    academy_courtyard: '🏰 Academy Courtyard',
    enchanted_forest: '🌲 Enchanted Forest',
    volcanic_citadel: '🌋 Volcanic Citadel',
    joseon_palace: '🏯 Korea'
  };

  function safeArenaChoice(val) {
    return typeof val === 'string' && VALID_ARENA_CHOICES.has(val) ? val : 'random';
  }
  const CATEGORY_LABELS = {
    english: '🇬🇧 ENGLISH',
    geography: '🌍 GEOGRAPHY',
    history: '🏛️ HISTORY',
    space: '🚀 SPACE',
    science: '⚗️ SCIENCE',
    biology: '🧬 BIOLOGY',
    general: '💡 GENERAL',
    technology: '💻 TECH & IT'
  };
  const CATEGORY_FULL_LABELS = {
    english: '🇬🇧 English Language',
    geography: '🌍 Geography',
    history: '🏛️ History',
    space: '🚀 Space',
    science: '⚗️ Science',
    biology: '🧬 Biology',
    general: '💡 General Knowledge',
    technology: '💻 Tech & IT'
  };

  function safeCategory(cat) {
    return typeof cat === 'string' && VALID_CATEGORIES.has(cat) ? cat : 'english';
  }

  const HERO_COLORS = {
    arthur: '#38b6ff',
    michelle: '#ff4d8d',
    magnus: '#ff6a1a',
    morgana: '#c44dff'
  };
  const HERO_NAMES = {
    arthur: 'ARTHUR',
    michelle: 'MICHELLE - K POP CUPID',
    magnus: 'MAGNUS',
    morgana: 'MORGANA'
  };

  function safeHero(hero) {
    if (hero === 'sylvana') return 'michelle';
    return typeof hero === 'string' && VALID_HEROES.has(hero) ? hero : 'arthur';
  }

  function heroDisplayName(hero) {
    return HERO_NAMES[safeHero(hero)] || 'ARTHUR';
  }

  function clampInt(val, min, max, fallback = min) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function safeText(val, maxLen = 180) {
    if (typeof val !== 'string') return '';
    return val.slice(0, maxLen);
  }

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
  const $ = (id) => document.getElementById(id);

  let arena = null;
  const questionDecks = {};
  let qTimeout = null;
  let flightTimer = null;
  let windupTimer = null;
  let nextQTimer = null;
  let speedTickTimer = null;
  let roundTimer = null;
  let roundNextTimer = null;
  let countdownTimer = null;
  let roundBannerTimer = null;
  let disconnectTimer = null;
  let disconnectSlot = null;
  let fireworksRaf = null;
  const lastUpdateByPeer = new Map();

  const room = {
    phase: 'LOBBY', // LOBBY | MATCH | END
    players: {},    // id -> { id, hero, ready, seenViaMsg }
    myHero: 'arthur',
    myReady: false,
    category: 'english',
    arena: 'random',
    hostId: null    // Whoever clicks START becomes the active match host
  };

  const match = {
    aId: null,
    bId: null,
    aHero: 'arthur',
    bHero: 'morgana',
    mySlot: 'SPEC', // 'A' | 'B' | 'SPEC'
    category: 'english',
    arenaId: 'academy_courtyard',
    hp: { A: MAX_HP, B: MAX_HP },
    wins: { A: 0, B: 0 },
    streak: { A: 0, B: 0 },
    round: 1,
    roundTimeLeft: ROUND_DURATION_SEC,
    roundTransition: false,
    qSeq: 0,
    currentQ: null,
    qStartAt: 0,
    qSentAt: 0,
    answered: { A: false, B: false },
    firstHit: null,
    myPickedIdx: -1,
    currentLog: null,
    log: [],
    reviewOnlyErrors: false
  };

  function getActiveRoomIds() {
    const ids = new Set((window.F4TBridge.participants || []).map((p) => p.id));
    if (window.F4TBridge.me && window.F4TBridge.isSafeId(window.F4TBridge.me.id)) {
      ids.add(window.F4TBridge.me.id);
    }
    return ids;
  }

  function getHostId() {
    const bridge = window.F4TBridge;
    const list = bridge.participants || [];
    const me = bridge.me;
    const myId = me && bridge.isSafeId(me.id) ? me.id : null;

    if (room.hostId && bridge.isSafeId(room.hostId)) {
      if (
        room.phase !== 'LOBBY' ||
        room.hostId === myId ||
        list.length === 0 ||
        list.some((p) => p.id === room.hostId)
      ) {
        return room.hostId;
      }
      room.hostId = null;
    }

    const all = list.slice();
    if (myId && !all.some((p) => p.id === myId)) {
      all.push({ id: myId, role: me.role === 'OWNER' ? 'OWNER' : 'GUEST' });
    }
    const owner = all.find((p) => p.role === 'OWNER');
    if (owner) return owner.id;
    if (all.length > 0) {
      return all.map((p) => p.id).sort()[0];
    }
    return myId || 'local-player';
  }

  function isHost() {
    return window.F4TBridge.me.id === getHostId();
  }

  function getPoolForCategory(cat) {
    const bank = window.F4T_CATEGORY_BANK || {};
    return Array.isArray(bank[cat]) ? bank[cat] : [];
  }

  function drawFromDeck(cat) {
    if (!questionDecks[cat] || questionDecks[cat].length === 0) {
      const pool = getPoolForCategory(cat).slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      questionDecks[cat] = pool;
    }
    return questionDecks[cat].pop();
  }

  function drawNextQuestion() {
    return drawFromDeck(safeCategory(match.category));
  }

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

  function slotToSide(slot) {
    if (match.mySlot === 'B') return slot === 'B' ? 'left' : 'right';
    return slot === 'A' ? 'left' : 'right';
  }

  function sideToSlot(side) {
    if (match.mySlot === 'B') return side === 'left' ? 'B' : 'A';
    return side === 'left' ? 'A' : 'B';
  }

  // XSS-safe DOM builder for participant names (zero innerHTML)
  function renderNameNode(container, id) {
    container.textContent = '';
    const bridge = window.F4TBridge;
    if (bridge.inF4T && bridge.isSafeId(id) && id !== 'local-player') {
      const ifr = document.createElement('iframe');
      ifr.className = 'f4t-name';
      ifr.setAttribute('scrolling', 'no');
      ifr.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      ifr.src = bridge.profileUrl('name', id);
      container.appendChild(ifr);
    } else {
      container.textContent = safeText(String(id || 'PLAYER'), 24);
    }
  }

  function updateHUD() {
    const leftSlot = sideToSlot('left');
    const rightSlot = sideToSlot('right');

    $('hp-left-fill').style.width = `${clampInt(match.hp[leftSlot], 0, MAX_HP)}%`;
    $('hp-right-fill').style.width = `${clampInt(match.hp[rightSlot], 0, MAX_HP)}%`;
    $('hp-left-text').textContent = `${clampInt(match.hp[leftSlot], 0, MAX_HP)} HP`;
    $('hp-right-text').textContent = `${clampInt(match.hp[rightSlot], 0, MAX_HP)} HP`;
    $('score-text').textContent = `R${match.round} • ${match.wins[leftSlot]} : ${match.wins[rightSlot]}`;
    $('round-timer').textContent = `${match.roundTimeLeft}s`;
    $('streak-left').textContent = `⚡ ${match.streak[leftSlot]}/3`;
    $('streak-right').textContent = `⚡ ${match.streak[rightSlot]}/3`;

    if (arena) {
      arena.setBreakerHot('left', match.streak[leftSlot] >= 2);
      arena.setBreakerHot('right', match.streak[rightSlot] >= 2);
    }
  }

  function renderMatchNames() {
    const leftSlot = sideToSlot('left');
    const rightSlot = sideToSlot('right');
    const leftId = leftSlot === 'A' ? match.aId : match.bId;
    const rightId = rightSlot === 'A' ? match.aId : match.bId;
    renderNameNode($('left-name-slot'), leftId);
    renderNameNode($('right-name-slot'), rightId);

    if (arena) {
      const leftHero = leftSlot === 'A' ? match.aHero : match.bHero;
      const rightHero = rightSlot === 'A' ? match.aHero : match.bHero;
      arena.setHeroes(leftHero, rightHero);
    }
  }

  // ==================== ROOM LOBBY (AUTO-HANDSHAKE) ====================
  function ensurePlayer(id) {
    if (!window.F4TBridge.isSafeId(id)) return null;
    const isMe = id === window.F4TBridge.me.id;
    if (!room.players[id]) {
      room.players[id] = {
        id,
        hero: isMe ? room.myHero : 'morgana',
        ready: isMe ? room.myReady : false,
        seenViaMsg: false
      };
    }
    return room.players[id];
  }

  function syncPlayersFromParticipants() {
    const bridge = window.F4TBridge;
    const myId = (bridge.me && bridge.isSafeId(bridge.me.id)) ? bridge.me.id : 'local-player';

    const meEntry = ensurePlayer(myId);
    if (meEntry) {
      meEntry.hero = room.myHero;
      meEntry.ready = room.myReady;
    }
    if (myId !== 'local-player' && room.players['local-player']) {
      delete room.players['local-player'];
    }

    for (const p of bridge.participants) {
      if (p && p.id) ensurePlayer(p.id);
    }
  }

  function syncHeroUI() {
    document.querySelectorAll('.hero-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hero === room.myHero);
    });
    const hint = $('selected-hero-hint');
    if (hint) hint.textContent = `Selected: ${heroDisplayName(room.myHero)}`;
  }

  function syncTopicUI() {
    const bridge = window.F4TBridge;
    const cat = safeCategory(room.category);
    const ar = safeArenaChoice(room.arena);
    document.querySelectorAll('.topic-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.topic === cat);
      btn.disabled = !bridge.inF4T;
    });
    document.querySelectorAll('.arena-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.arena === ar);
      btn.disabled = !bridge.inF4T;
    });
    const hint = $('selected-topic-hint');
    if (hint) {
      const catText = CATEGORY_FULL_LABELS[cat] || '🇬🇧 English Language';
      const arText = ARENA_LABELS[ar] || '🎲 Random Arena';
      hint.textContent = `${catText} • ${arText}`;
    }
  }

  function syncMuteButtons() {
    const label = audio.muted ? 'SOUND: OFF' : 'SOUND: ON';
    if ($('btn-mute')) $('btn-mute').textContent = label;
    if ($('btn-mute-lobby')) $('btn-mute-lobby').textContent = label;
  }

  function renderLobby() {
    const bridge = window.F4TBridge;
    syncPlayersFromParticipants();
    syncHeroUI();
    syncTopicUI();

    const list = Object.values(room.players);
    const readyList = list.filter((p) => p.ready);
    const readyFighterIds = new Set(readyList.slice(0, 2).map((p) => p.id));
    const statusEl = $('lobby-status');
    const rosterEl = $('roster-list');
    const rosterTitle = $('roster-count-title');
    const readyBtn = $('btn-ready');
    const startBtn = $('btn-start');
    const hostId = getHostId();

    if (rosterTitle) {
      rosterTitle.textContent = bridge.inF4T ? `Room Players (${list.length})` : 'Room Players';
    }

    if (!bridge.inF4T) {
      statusEl.textContent = 'Open inside a Free4Talk room (?app-store-dev=true) with 2+ players!';
      readyBtn.disabled = true;
      readyBtn.classList.remove('is-ready');
      readyBtn.textContent = 'READY TO FIGHT';
      startBtn.disabled = true;
      startBtn.classList.remove('can-start');
      startBtn.textContent = 'START (0/2 READY)';
      rosterEl.textContent = '';
      return;
    }

    readyBtn.disabled = false;
    readyBtn.classList.toggle('is-ready', room.myReady);
    readyBtn.textContent = room.myReady ? '✓ READY (CANCEL)' : 'READY TO FIGHT';

    if (list.length < 2) {
      statusEl.textContent = 'Waiting for 2nd player to open the app...';
    } else if (readyList.length < 2) {
      statusEl.textContent = `Press READY (${readyList.length}/2 min)`;
    } else {
      statusEl.textContent = 'Ready! Press START to begin.';
    }

    rosterEl.classList.remove('size-xs');
    if (list.length >= 5) rosterEl.classList.add('size-xs');

    rosterEl.textContent = '';
    list.forEach((p, idx) => {
      const heroCode = safeHero(p.hero);
      const item = document.createElement('div');
      item.className = `roster-item${p.ready ? ' is-ready' : ''}`;

      const nameWrap = document.createElement('span');
      nameWrap.className = 'roster-name';

      const avatar = document.createElement('span');
      avatar.className = `hero-sprite mini-avatar ${heroCode}`;
      nameWrap.appendChild(avatar);

      const prefixSpan = document.createElement('span');
      prefixSpan.textContent = p.id === hostId ? '👑' : `#${idx + 1}`;
      nameWrap.appendChild(prefixSpan);

      const frameSlot = document.createElement('span');
      renderNameNode(frameSlot, p.id);
      nameWrap.appendChild(frameSlot);

      if (p.id === bridge.me.id) {
        const youSpan = document.createElement('span');
        youSpan.className = 'roster-you';
        youSpan.textContent = 'YOU';
        nameWrap.appendChild(youSpan);
      }

      const tag = document.createElement('span');
      tag.className = 'roster-tag';
      if (p.ready) {
        tag.textContent = readyFighterIds.has(p.id) ? 'READY ✓' : 'SPECTATOR';
      } else {
        tag.textContent = readyList.length >= 2 ? 'SPECTATOR' : 'WAITING';
      }

      item.appendChild(nameWrap);
      item.appendChild(tag);
      rosterEl.appendChild(item);
    });

    const enoughReady = readyList.length >= 2;
    if (enoughReady) {
      startBtn.disabled = false;
      startBtn.classList.add('can-start');
      startBtn.textContent = '⚔️ START 1v1 DUEL';
    } else {
      startBtn.disabled = true;
      startBtn.classList.remove('can-start');
      startBtn.textContent = `START (${readyList.length}/2 READY)`;
    }

    if (room.phase === 'LOBBY' && arena) {
      arena.left.state = 'idle';
      arena.right.state = 'idle';
      arena.left.timer = 0;
      arena.right.timer = 0;
      arena.left.shieldTimer = 0;
      arena.right.shieldTimer = 0;
      const opp = list.find((p) => p.id !== bridge.me.id);
      arena.setHeroes(room.myHero, opp ? safeHero(opp.hero) : 'morgana');
    }
  }

  function broadcastRoom(data, protocol = 'TCP') {
    const bridge = window.F4TBridge;
    if (!bridge || !bridge.inF4T) return;
    const targets = new Set((bridge.participants || []).map((p) => p.id));
    Object.keys(room.players).forEach((id) => targets.add(id));
    if (room.phase === 'MATCH' || room.phase === 'END') {
      if (match.aId) targets.add(match.aId);
      if (match.bId) targets.add(match.bId);
    }
    if (bridge.me && bridge.me.id) targets.delete(bridge.me.id);
    targets.delete('local-player');
    if (targets.size > 0) {
      bridge.send(Array.from(targets), data, protocol);
    }
  }

  function sendMyProfile() {
    const bridge = window.F4TBridge;
    if (!bridge.inF4T) return;
    broadcastRoom({
      type: 'PLAYER_UPDATE',
      hero: room.myHero,
      ready: room.phase === 'LOBBY' ? room.myReady : false
    }, 'TCP');
  }

  function cancelCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function beginMatchSequence() {
    if (!isHost() || room.phase !== 'LOBBY' || countdownTimer) {
      if (room.phase === 'LOBBY' && !countdownTimer) renderLobby();
      return;
    }
    const readyPlayers = Object.values(room.players).filter((p) => p.ready);
    if (readyPlayers.length < 2) {
      renderLobby();
      return;
    }

    const loader = window.F4TQuestionLoader;
    const preloadPromise = loader ? loader.ensureReadyForStart(safeCategory(room.category)) : Promise.resolve();

    let step = 3;
    $('lobby-status').textContent = `Starting in ${step}...`;
    broadcastRoom({ type: 'COUNTDOWN', step }, 'TCP');

    countdownTimer = setInterval(() => {
      step--;
      if (step > 0) {
        $('lobby-status').textContent = `Starting in ${step}...`;
        broadcastRoom({ type: 'COUNTDOWN', step }, 'TCP');
      } else {
        cancelCountdown();
        launchDuelMatch(preloadPromise);
      }
    }, 500);
  }

  async function launchDuelMatch(preloadPromise) {
    if (!isHost()) {
      if (room.phase === 'LOBBY') renderLobby();
      return;
    }
    const readyPlayers = Object.values(room.players).filter((p) => p.ready);
    if (readyPlayers.length < 2) {
      if (room.phase === 'LOBBY') renderLobby();
      return;
    }

    const cat = safeCategory(room.category);
    try {
      if (preloadPromise) await preloadPromise;
      else if (window.F4TQuestionLoader) await window.F4TQuestionLoader.ensureReadyForStart(cat);
    } catch (e) {
      if (room.phase === 'LOBBY') {
        renderLobby();
        $('lobby-status').textContent = 'Failed to load questions. Please try again.';
      }
      return;
    }

    const pA = readyPlayers[0];
    const pB = readyPlayers[1];
    const chosenArena = safeArenaChoice(room.arena);
    const arenaId = chosenArena === 'random' ? arena.getRandomArenaId() : chosenArena;

    const payload = {
      type: 'MATCH_START',
      aId: pA.id,
      bId: pB.id,
      aHero: safeHero(pA.hero),
      bHero: safeHero(pB.hero),
      category: cat,
      arenaId
    };

    broadcastRoom(payload, 'TCP');
    applyMatchStart(payload, window.F4TBridge.me.id);
    nextQuestion();
  }

  function clearDisconnectTimer() {
    if (disconnectTimer) {
      clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
    disconnectSlot = null;
  }

  function applyMatchStart(data, hostFrom) {
    if (!window.F4TBridge.isSafeId(data.aId) || !window.F4TBridge.isSafeId(data.bId)) return;
    if (data.aId === data.bId) return;
    cancelCountdown();
    clearQuestionTimers();
    clearTimeout(roundNextTimer);
    roundNextTimer = null;
    clearDisconnectTimer();
    room.phase = 'MATCH';
    if (hostFrom && window.F4TBridge.isSafeId(hostFrom)) {
      room.hostId = hostFrom;
    }
    // Reset ready flags immediately so players in MATCH/END never advertise stale ready=true to new joiners
    room.myReady = false;
    Object.values(room.players).forEach((p) => (p.ready = false));

    const myId = window.F4TBridge.me.id;
    match.aId = data.aId;
    match.bId = data.bId;
    match.aHero = safeHero(data.aHero);
    match.bHero = safeHero(data.bHero);
    match.mySlot = myId === data.aId ? 'A' : (myId === data.bId ? 'B' : 'SPEC');
    match.category = safeCategory(data.category);
    match.arenaId = typeof data.arenaId === 'string' ? data.arenaId : 'academy_courtyard';
    match.hp = { A: MAX_HP, B: MAX_HP };
    match.wins = { A: 0, B: 0 };
    match.streak = { A: 0, B: 0 };
    match.round = 1;
    match.roundTimeLeft = ROUND_DURATION_SEC;
    match.roundTransition = false;
    match.qSeq = 0;
    match.currentLog = null;
    match.log = [];
    match.counterSent = false;
    match.reviewOnlyErrors = false;

    arena.clearCombatEffects();
    arena.setArena(match.arenaId);
    arena.left.state = 'idle';
    arena.right.state = 'idle';
    renderMatchNames();
    updateHUD();

    $('combat-hud').classList.remove('hidden');
    $('combat-stage').classList.remove('hidden');
    $('lobby-panel').classList.add('hidden');
    $('result-panel').classList.add('hidden');
    $('duel-panel').classList.remove('hidden');
    if (arena && arena._resize) {
      arena._resize();
      requestAnimationFrame(() => arena._resize());
    }

    const badge = $('stage-badge');
    const catLabel = CATEGORY_LABELS[match.category] || '🇬🇧 ENGLISH';
    if (match.mySlot === 'SPEC') {
      badge.textContent = `👁️ SPECTATOR • ${catLabel}`;
      badge.classList.remove('hidden');
    } else if (match.category !== 'english') {
      badge.textContent = catLabel;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    startRoundClock();
  }

  // ==================== COMBAT & QUESTIONS ====================
  function clearQuestionTimers() {
    clearTimeout(qTimeout);
    clearTimeout(flightTimer);
    clearTimeout(windupTimer);
    clearTimeout(nextQTimer);
    clearInterval(speedTickTimer);
    qTimeout = null;
    flightTimer = null;
    windupTimer = null;
    nextQTimer = null;
    speedTickTimer = null;
  }

  function startRoundClock() {
    clearInterval(roundTimer);
    roundTimer = setInterval(() => {
      if (room.phase !== 'MATCH') return;
      match.roundTimeLeft = Math.max(0, match.roundTimeLeft - 1);
      $('round-timer').textContent = `${match.roundTimeLeft}s`;
      if (match.roundTimeLeft <= 0 && isHost()) {
        clearInterval(roundTimer);
        if (match.hp.A !== match.hp.B) {
          resolveRoundEnd(match.hp.A > match.hp.B ? 'A' : 'B');
        } else {
          resolveRoundEnd('DRAW');
        }
      }
    }, 1000);
  }

  function showQuestion(q) {
    clearQuestionTimers();
    match.roundTransition = false;
    match.currentQ = q;
    match.qStartAt = Date.now();
    match.answered = { A: false, B: false };
    match.firstHit = null;
    match.myPickedIdx = -1;

    const card = $('duel-panel');
    card.classList.remove('state-incoming', 'state-guardbreak');

    if (arena && match.hp.A > 0 && match.hp.B > 0) {
      if (arena.left.state === 'ko' || arena.left.state === 'victory') arena.left.state = 'idle';
      if (arena.right.state === 'ko' || arena.right.state === 'victory') arena.right.state = 'idle';
    }

    const isSpec = match.mySlot === 'SPEC';
    const myStreak = isSpec ? 0 : match.streak[match.mySlot];
    if (isSpec) {
      $('duel-status').textContent = '👁️ Watching live match...';
    } else if (myStreak >= 2) {
      card.classList.add('state-guardbreak');
      $('duel-status').textContent = '🔥 2/3 STREAK — NEXT HIT BREAKS SHIELD!';
    } else {
      $('duel-status').textContent = 'Answer fast for up to x2.50 DMG!';
    }

    $('q-prompt').textContent = safeText(q.p, 160);
    const box = $('q-options');
    box.textContent = '';

    q.o.slice(0, 4).forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.className = 'opt-btn';
      btn.textContent = safeText(opt, 48);
      btn.disabled = isSpec;
      if (!isSpec) btn.onclick = () => submitLocalAnswer(idx, btn);
      box.appendChild(btn);
    });

    const updateSpeedUI = () => {
      if (room.phase !== 'MATCH' || match.firstHit) return;
      const elapsedSec = (Date.now() - match.qStartAt) / 1000;
      const { mult, barPct } = getSpeedMultiplier(elapsedSec);
      $('speed-pill').textContent = `DMG x${mult.toFixed(2)}`;
      $('speed-bar-fill').style.width = `${barPct}%`;
    };
    updateSpeedUI();
    speedTickTimer = setInterval(updateSpeedUI, 50);

    if (isHost()) {
      qTimeout = setTimeout(() => {
        if (room.phase === 'MATCH' && !match.firstHit) nextQuestion();
      }, QUESTION_TIMEOUT_MS);
    }
  }

  function submitLocalAnswer(idx, btn) {
    if (room.phase !== 'MATCH' || match.mySlot === 'SPEC' || match.roundTransition || !match.currentQ) return;
    if (match.answered[match.mySlot]) return;

    const elapsed = Date.now() - match.qStartAt;
    match.myPickedIdx = idx;
    document.querySelectorAll('.opt-btn').forEach((b) => (b.disabled = true));

    if (!isHost()) {
      match.answered[match.mySlot] = true;
      btn.classList.add('selected');
      $('duel-status').textContent = '⏳ Sending answer...';
      window.F4TBridge.send(getHostId(), { type: 'ANS', qId: match.qSeq, idx, elapsed }, 'TCP');
      return;
    }

    handleAnswer(match.mySlot, idx, elapsed);
  }

  function handleAnswer(slot, idx, elapsedMs) {
    if (match.roundTransition || match.answered[slot] || !match.currentQ) return;
    if (!Number.isInteger(idx) || idx < 0 || idx >= match.currentQ.o.length) return;

    // Anti-cheat: clamp client elapsed against host's real question send time (allow up to 400ms RTT jitter)
    const hostElapsed = Math.max(0, Date.now() - match.qSentAt);
    const clampedElapsed = Math.max(
      Math.max(0, hostElapsed - 450),
      Math.min(Number.isFinite(elapsedMs) ? elapsedMs : hostElapsed, QUESTION_TIMEOUT_MS)
    );

    match.answered[slot] = true;
    const isCorrect = idx === match.currentQ.c;

    if (match.currentLog) {
      if (slot === 'A' && match.currentLog.aIdx === -1) {
        match.currentLog.aIdx = idx;
        match.currentLog.aMs = Math.round(clampedElapsed);
      } else if (slot === 'B' && match.currentLog.bIdx === -1) {
        match.currentLog.bIdx = idx;
        match.currentLog.bMs = Math.round(clampedElapsed);
      }
    }

    if (slot === match.mySlot) {
      const btns = document.querySelectorAll('.opt-btn');
      if (btns[idx]) btns[idx].classList.add(isCorrect ? 'correct' : 'wrong');
      if (!isCorrect) audio.wrong();
    }

    if (!isCorrect) {
      match.streak[slot] = 0;
      updateHUD();
      // Send wrong feedback privately only to the player who missed (never leak idx to opponent)
      const wrongPlayerId = slot === 'A' ? match.aId : match.bId;
      if (wrongPlayerId && wrongPlayerId !== window.F4TBridge.me.id) {
        window.F4TBridge.send(wrongPlayerId, {
          type: 'EVT',
          kind: 'WRONG',
          qId: match.qSeq,
          wrongSlot: slot,
          idx,
          streak: match.streak
        }, 'TCP');
      }
      if (slot === match.mySlot && !match.firstHit) {
        $('duel-status').textContent = '❌ Wrong! Waiting for opponent...';
      }
      if (match.answered.A && match.answered.B && !match.firstHit) {
        commitCurrentLog();
        const btns = document.querySelectorAll('.opt-btn');
        btns.forEach((b) => { b.disabled = true; b.classList.remove('selected'); });
        if (btns[match.currentQ.c]) btns[match.currentQ.c].classList.add('correct');
        broadcastRoom({
          type: 'EVT',
          kind: 'REVEAL',
          qId: match.qSeq,
          correctIdx: match.currentQ.c
        }, 'TCP');
        clearTimeout(nextQTimer);
        nextQTimer = setTimeout(() => nextQuestion(), 850);
      }
      return;
    }

    match.streak[slot]++;
    const isGuardBreak = match.streak[slot] >= 3;
    if (isGuardBreak) match.streak[slot] = 0;
    updateHUD();

    if (!match.firstHit) {
      const { mult } = getSpeedMultiplier(clampedElapsed / 1000);
      const rawDmg = Math.round(BASE_DAMAGE * mult);
      match.firstHit = {
        qId: match.qSeq,
        round: match.round,
        casterSlot: slot,
        rawDmg,
        finalDmg: rawDmg,
        isGuardBreak,
        blocked: false,
        impactApplied: false
      };
      if (match.currentLog) {
        match.currentLog.first = slot;
        match.currentLog.gb = isGuardBreak;
      }

      launchAttack(slot, isGuardBreak, match.firstHit);

      // NEVER send correctIdx in CAST while the opponent can still answer to block!
      broadcastRoom({
        type: 'EVT',
        kind: 'CAST',
        qId: match.qSeq,
        casterSlot: slot,
        rawDmg,
        isGuardBreak,
        streak: match.streak
      }, 'TCP');

      if (match.mySlot !== 'SPEC' && slot !== match.mySlot) {
        if (!match.answered[match.mySlot]) {
          $('duel-panel').classList.add('state-incoming');
          $('duel-status').textContent = isGuardBreak
            ? '💥 INCOMING GUARD BREAK! UNBLOCKABLE!'
            : '🛡️ INCOMING SPELL! ANSWER NOW TO BLOCK!';
        } else {
          $('duel-status').textContent = '💥 Incoming hit!';
        }
      }

      flightTimer = setTimeout(() => finishQuestionCycle(), CAST_WINDUP_MS + SPEAR_FLIGHT_MS + 120);
    } else if (match.firstHit.casterSlot !== slot) {
      if (match.firstHit.isGuardBreak) {
        if (slot === match.mySlot) $('duel-status').textContent = '💥 SHIELD SHATTERED BY GUARD BREAK!';
      } else {
        const blockedDmg = Math.max(2, Math.round(match.firstHit.rawDmg * 0.20));
        match.firstHit.finalDmg = blockedDmg;
        match.firstHit.blocked = true;
        if (match.currentLog) match.currentLog.blocked = true;
        arena.triggerState(slotToSide(slot), 'block', 900);
        audio.block();

        broadcastRoom({
          type: 'EVT',
          kind: 'BLOCK',
          qId: match.qSeq,
          blockerSlot: slot,
          finalDmg: blockedDmg,
          streak: match.streak
        }, 'TCP');
      }
    }
  }

  function applyHitImpact(hitRef) {
    if (!hitRef || hitRef.impactApplied || room.phase !== 'MATCH' || match.roundTransition) return;
    if (hitRef.qId !== match.qSeq || (typeof hitRef.round === 'number' && hitRef.round !== match.round)) return;
    hitRef.impactApplied = true;

    const targetSlot = hitRef.casterSlot === 'A' ? 'B' : 'A';
    const targetSide = slotToSide(targetSlot);
    const hero = hitRef.casterSlot === 'A' ? match.aHero : match.bHero;
    const dmg = clampInt(hitRef.finalDmg, 0, 50, BASE_DAMAGE);
    match.hp[targetSlot] = Math.max(0, match.hp[targetSlot] - dmg);
    arena.triggerState(targetSide, match.hp[targetSlot] <= 0 ? 'ko' : 'hit', 420);

    let label = `-${dmg}`;
    let labelColor = '#f43f5e';
    if (hitRef.isGuardBreak) {
      label = `GUARD BREAK! -${dmg}`;
      labelColor = '#ffe07d';
      audio.guardBreak();
    } else if (hitRef.blocked) {
      label = `BLOCK -${dmg}`;
      labelColor = '#38bdf8';
      audio.block();
    } else {
      audio.hit();
    }

    arena.spawnImpact(
      targetSide,
      HERO_COLORS[hero] || '#38b6ff',
      hitRef.isGuardBreak,
      label,
      labelColor
    );
    updateHUD();
  }

  function launchAttack(casterSlot, isGuardBreak, hitRef) {
    const casterSide = slotToSide(casterSlot);
    const hero = casterSlot === 'A' ? match.aHero : match.bHero;
    const expectedQId = hitRef ? hitRef.qId : match.qSeq;

    arena.triggerState(casterSide, 'cast', 360);
    audio.cast();

    windupTimer = setTimeout(() => {
      if (room.phase !== 'MATCH' || match.qSeq !== expectedQId) return;
      arena.spawnProjectile(casterSide, hero, SPEAR_FLIGHT_MS, isGuardBreak, () => {
        applyHitImpact(hitRef || match.firstHit);
      });
    }, CAST_WINDUP_MS);
  }

  function showRoundBanner(finishedRound, winnerSlot) {
    clearTimeout(roundBannerTimer);
    $('round-banner-title').textContent = `ROUND ${finishedRound} COMPLETE!`;
    const winEl = $('round-banner-winner');
    winEl.textContent = '';

    if (winnerSlot === 'A' || winnerSlot === 'B') {
      const winnerId = winnerSlot === 'A' ? match.aId : match.bId;
      const prefix = document.createElement('span');
      prefix.textContent = '🏅 ROUND WINNER: ';
      const nameSpan = document.createElement('span');
      renderNameNode(nameSpan, winnerId);
      winEl.appendChild(prefix);
      winEl.appendChild(nameSpan);
    } else {
      winEl.textContent = '⚖️ ROUND DRAW!';
    }

    const leftSlot = sideToSlot('left');
    const rightSlot = sideToSlot('right');
    $('round-banner-sub').textContent = `Score ${match.wins[leftSlot]} : ${match.wins[rightSlot]} • Round ${finishedRound + 1} starting...`;
    $('round-overlay').classList.remove('hidden');

    roundBannerTimer = setTimeout(() => {
      $('round-overlay').classList.add('hidden');
    }, 2300);
  }

  function resolveRoundEnd(winnerSlot) {
    clearQuestionTimers();
    clearInterval(roundTimer);
    clearTimeout(roundNextTimer);
    roundNextTimer = null;
    match.roundTransition = true;
    match.currentQ = null;
    match.firstHit = null;
    match.answered = { A: true, B: true };
    match.qSeq++;
    document.querySelectorAll('.opt-btn').forEach((b) => (b.disabled = true));
    if (arena) arena.clearCombatEffects();
    const finishedRound = match.round;
    if (winnerSlot === 'A' || winnerSlot === 'B') {
      match.wins[winnerSlot]++;
    }
    updateHUD();

    if (match.wins.A >= BEST_OF_WINS || match.wins.B >= BEST_OF_WINS) {
      const matchWinnerSlot = match.wins.A > match.wins.B ? 'A' : 'B';
      endCurrentMatch(matchWinnerSlot);
      return;
    }

    if (isHost()) {
      commitCurrentLog();
      broadcastRoom({
        type: 'ROUND_END',
        finishedRound,
        winnerSlot,
        wins: match.wins
      }, 'TCP');
    }

    showRoundBanner(finishedRound, winnerSlot);

    match.round++;
    match.hp = { A: MAX_HP, B: MAX_HP };
    match.roundTimeLeft = ROUND_DURATION_SEC;
    arena.left.state = 'idle';
    arena.right.state = 'idle';
    updateHUD();

    roundNextTimer = setTimeout(() => {
      roundNextTimer = null;
      if (room.phase !== 'MATCH') return;
      startRoundClock();
      nextQuestion();
    }, 2400);
  }

  function commitCurrentLog() {
    if (!match.currentLog) return;
    match.log.push(match.currentLog);
    match.currentLog = null;
  }

  function finishQuestionCycle() {
    if (room.phase !== 'MATCH') return;
    // Guarantee damage is applied even if rAF was throttled in a background tab
    if (match.firstHit && !match.firstHit.impactApplied) {
      applyHitImpact(match.firstHit);
    }
    if (isHost() && match.currentQ) {
      commitCurrentLog();
      // Reveal correct answer only AFTER the flight/block window has closed
      const btns = document.querySelectorAll('.opt-btn');
      btns.forEach((b) => { b.disabled = true; b.classList.remove('selected'); });
      if (btns[match.currentQ.c]) btns[match.currentQ.c].classList.add('correct');
      broadcastRoom({
        type: 'EVT',
        kind: 'REVEAL',
        qId: match.qSeq,
        correctIdx: match.currentQ.c
      }, 'TCP');
    }
    if (match.hp.A <= 0 || match.hp.B <= 0) {
      const roundWinner = match.hp.A > 0 ? 'A' : 'B';
      if (isHost()) resolveRoundEnd(roundWinner);
      return;
    }
    if (isHost()) {
      clearTimeout(nextQTimer);
      nextQTimer = setTimeout(() => nextQuestion(), 550);
    }
  }

  function nextQuestion() {
    if (room.phase !== 'MATCH' || !isHost()) return;
    commitCurrentLog();
    const raw = drawNextQuestion();
    const q = shuffleQuestion(raw);
    match.qSeq++;
    match.qSentAt = Date.now();
    match.currentLog = {
      r: match.round,
      p: q.p,
      o: q.o,
      c: q.c,
      aIdx: -1,
      aMs: 0,
      bIdx: -1,
      bMs: 0,
      first: '',
      blocked: false,
      gb: false
    };
    showQuestion(q);

    broadcastRoom({
      type: 'Q',
      qId: match.qSeq,
      p: q.p,
      o: q.o,
      round: match.round,
      roundTimeLeft: match.roundTimeLeft,
      hp: match.hp,
      wins: match.wins,
      streak: match.streak
    }, 'TCP');
  }

  function updateMatchesCounterUI() {
    const el = $('matches-played-value');
    if (!el) return;
    if (typeof totalMatchesPlayed === 'number' && Number.isFinite(totalMatchesPlayed)) {
      el.textContent = totalMatchesPlayed.toLocaleString('en-US');
    } else {
      el.textContent = '—';
    }
  }

  function fetchMatchesPlayed() {
    fetch(`${MATCH_COUNTER_BASE}/get/${MATCH_COUNTER_KEY}`, { cache: 'no-store' })
      .then((res) => {
        if (res.status === 404) return { value: 0 };
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (data && typeof data.value === 'number' && Number.isFinite(data.value) && data.value >= 0) {
          totalMatchesPlayed = Math.floor(data.value);
        }
        updateMatchesCounterUI();
      })
      .catch(() => {
        updateMatchesCounterUI();
      });
  }

  function recordCompletedMatch() {
    if (match.counterSent || IS_LOCAL_DEV) return;
    match.counterSent = true;
    fetch(`${MATCH_COUNTER_BASE}/hit/${MATCH_COUNTER_KEY}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.value === 'number' && Number.isFinite(data.value) && data.value >= 0) {
          totalMatchesPlayed = Math.floor(data.value);
          updateMatchesCounterUI();
          if (window.F4TBridge && window.F4TBridge.inF4T) {
            broadcastRoom({ type: 'MATCHES_COUNT', value: totalMatchesPlayed }, 'TCP');
          }
        }
      })
      .catch(() => {});
  }

  function endCurrentMatch(winnerSlot, reason = 'normal') {
    const safeReason = reason === 'forfeit' ? 'forfeit' : 'normal';
    clearQuestionTimers();
    clearInterval(roundTimer);
    clearTimeout(roundNextTimer);
    roundNextTimer = null;
    clearDisconnectTimer();
    if (arena) arena.clearCombatEffects();

    const loserSlot = winnerSlot === 'A' ? 'B' : 'A';
    const winnerId = winnerSlot === 'A' ? match.aId : match.bId;

    arena.triggerState(slotToSide(winnerSlot), 'victory', 4000);
    arena.triggerState(slotToSide(loserSlot), 'ko', 4000);
    if (match.mySlot === winnerSlot) audio.win();

    if (isHost()) {
      commitCurrentLog();
      if (safeReason !== 'forfeit' || match.wins.A + match.wins.B > 0) {
        recordCompletedMatch();
      }
      // Keep log payload safely under F4T's 8KB message limit
      let safeLog = match.log.slice(-30);
      while (safeLog.length > 0 && JSON.stringify(safeLog).length > 6800) {
        safeLog = safeLog.slice(1);
      }
      broadcastRoom({
        type: 'MATCH_END',
        winnerId,
        winsA: match.wins.A,
        winsB: match.wins.B,
        reason: safeReason,
        log: safeLog
      }, 'TCP');
      showDuelResult(winnerId, safeReason);
    }
  }

  function stopVictoryCelebration() {
    if (fireworksRaf) {
      cancelAnimationFrame(fireworksRaf);
      fireworksRaf = null;
    }
    $('victory-overlay').classList.add('hidden');
  }

  function startFireworks() {
    stopVictoryCelebration();
    $('victory-overlay').classList.remove('hidden');

    const canvas = $('fireworks-canvas');
    const ctx = canvas.getContext('2d');
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const colors = ['#fbbf24', '#38bdf8', '#4ade80', '#f43f5e', '#c084fc', '#fb923c'];
    const sparks = [];
    let lastBurst = 0;

    const spawnBurst = () => {
      const cx = (0.15 + Math.random() * 0.7) * canvas.width;
      const cy = (0.15 + Math.random() * 0.45) * canvas.height;
      const col = colors[Math.floor(Math.random() * colors.length)];
      for (let i = 0; i < 42; i++) {
        const ang = (Math.PI * 2 * i) / 42 + (Math.random() - 0.5) * 0.2;
        const spd = 1.6 + Math.random() * 4.4;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.6,
          r: 2 + Math.random() * 2.2,
          col,
          life: 50 + Math.random() * 30,
          maxLife: 80
        });
      }
    };

    spawnBurst();
    spawnBurst();

    const step = (now) => {
      if ($('victory-overlay').classList.contains('hidden')) return;
      if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) resize();

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (now - lastBurst > 520) {
        spawnBurst();
        lastBurst = now;
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.06;
        s.vx *= 0.985;
        s.life--;
        ctx.save();
        ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
        ctx.fillStyle = s.col;
        ctx.shadowColor = s.col;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (s.life <= 0) sparks.splice(i, 1);
      }

      fireworksRaf = requestAnimationFrame(step);
    };
    fireworksRaf = requestAnimationFrame(step);
  }

  function showDuelResult(winnerId, reason = 'normal') {
    const isForfeit = reason === 'forfeit';
    room.phase = 'END';
    clearTimeout(roundBannerTimer);
    clearDisconnectTimer();
    $('round-overlay').classList.add('hidden');
    $('duel-panel').classList.add('hidden');
    $('stage-badge').classList.add('hidden');
    $('result-panel').classList.remove('hidden');

    if (match.mySlot === 'SPEC') {
      $('result-title').textContent = isForfeit ? '⚠️ OPPONENT LEFT' : '⚔️ DUEL RESULT';
      $('victory-heading').textContent = isForfeit ? '⚠️ OPPONENT LEFT' : '⚔️ MATCH COMPLETE!';
    } else {
      const myId = match.mySlot === 'A' ? match.aId : match.bId;
      const won = myId === winnerId;
      if (isForfeit) {
        $('result-title').textContent = won ? '🏆 WIN BY FORFEIT!' : '🚪 DISCONNECTED';
        $('victory-heading').textContent = won ? '🏆 WIN BY FORFEIT!' : '🚪 DISCONNECTED';
      } else {
        $('result-title').textContent = won ? '🏆 VICTORY!' : '💀 DEFEAT!';
        $('victory-heading').textContent = won ? '🏆 VICTORY!' : '⚔️ MATCH WINNER!';
      }
    }

    renderNameNode($('victory-winner-name'), winnerId);
    const leftSlot = sideToSlot('left');
    const rightSlot = sideToSlot('right');
    $('victory-score').textContent = isForfeit
      ? `Opponent left • Score ${match.wins[leftSlot]} : ${match.wins[rightSlot]}`
      : `Final Score: ${match.wins[leftSlot]} : ${match.wins[rightSlot]}`;

    // Always allow BOTH players (and spectators) to return to the lobby
    $('btn-rematch').classList.remove('hidden');
    startFireworks();

    const rows = [
      { id: match.aId, score: match.wins.A, won: winnerId === match.aId },
      { id: match.bId, score: match.wins.B, won: winnerId === match.bId }
    ].sort((x, y) => Number(y.won) - Number(x.won));

    const table = $('standings-table');
    table.textContent = '';
    rows.forEach((row) => {
      const div = document.createElement('div');
      div.className = `standings-row${row.won ? ' top1' : ''}`;

      const leftSpan = document.createElement('span');
      leftSpan.style.display = 'flex';
      leftSpan.style.alignItems = 'center';
      leftSpan.style.gap = '4px';

      const iconSpan = document.createElement('span');
      iconSpan.textContent = row.won ? '🏆' : (isForfeit ? '🚪' : '⚔️');
      leftSpan.appendChild(iconSpan);

      const nameSpan = document.createElement('span');
      renderNameNode(nameSpan, row.id);
      leftSpan.appendChild(nameSpan);

      const statsSpan = document.createElement('span');
      const roleText = row.won ? 'WINNER' : (isForfeit ? 'LEFT MATCH' : 'RUNNER-UP');
      statsSpan.textContent = `${roleText} (${row.score} rounds)`;

      div.appendChild(leftSpan);
      div.appendChild(statsSpan);
      table.appendChild(div);
    });
  }

  function resetToLobbyView() {
    clearQuestionTimers();
    clearInterval(roundTimer);
    clearTimeout(roundNextTimer);
    roundNextTimer = null;
    clearTimeout(roundBannerTimer);
    clearDisconnectTimer();
    cancelCountdown();
    stopVictoryCelebration();
    room.phase = 'LOBBY';
    room.hostId = null;
    room.myReady = false;
    Object.values(room.players).forEach((p) => (p.ready = false));

    match.hp = { A: MAX_HP, B: MAX_HP };
    match.wins = { A: 0, B: 0 };
    match.streak = { A: 0, B: 0 };
    match.round = 1;
    match.roundTimeLeft = ROUND_DURATION_SEC;
    match.roundTransition = false;
    match.qSeq = 0;

    if (arena) {
      arena.clearCombatEffects();
      arena.left.state = 'idle';
      arena.right.state = 'idle';
      arena.left.timer = 0;
      arena.right.timer = 0;
      arena.left.shieldTimer = 0;
      arena.right.shieldTimer = 0;
      arena.setBreakerHot('left', false);
      arena.setBreakerHot('right', false);
    }

    $('combat-hud').classList.add('hidden');
    $('combat-stage').classList.add('hidden');
    $('round-overlay').classList.add('hidden');
    $('result-panel').classList.add('hidden');
    $('review-panel').classList.add('hidden');
    $('copy-fallback-box').classList.add('hidden');
    $('duel-panel').classList.add('hidden');
    $('stage-badge').classList.add('hidden');
    $('lobby-panel').classList.remove('hidden');
    updateHUD();
    renderLobby();
    sendMyProfile();
    fetchMatchesPlayed();
  }

  // ==================== FIGHT REVIEW & COPY ====================
  function sanitizeLog(raw) {
    if (!Array.isArray(raw)) return [];
    const clean = [];
    for (const item of raw.slice(-40)) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.p !== 'string' || !Array.isArray(item.o) || item.o.length < 2) continue;
      const opts = item.o.slice(0, 4).map((x) => safeText(String(x || ''), 48));
      clean.push({
        r: clampInt(item.r, 1, 10, 1),
        p: safeText(item.p, 160),
        o: opts,
        c: clampInt(item.c, 0, opts.length - 1, 0),
        aIdx: clampInt(item.aIdx, -1, opts.length - 1, -1),
        aMs: clampInt(item.aMs, 0, 60000, 0),
        bIdx: clampInt(item.bIdx, -1, opts.length - 1, -1),
        bMs: clampInt(item.bMs, 0, 60000, 0),
        first: item.first === 'A' || item.first === 'B' ? item.first : '',
        blocked: !!item.blocked,
        gb: !!item.gb
      });
    }
    return clean;
  }

  function formatPlayerAnswer(item, slot) {
    const idx = slot === 'A' ? item.aIdx : item.bIdx;
    const ms = slot === 'A' ? item.aMs : item.bMs;
    if (idx < 0 || idx >= item.o.length) return { text: 'No answer', ok: null };
    const sec = (ms / 1000).toFixed(2) + 's';
    const optText = item.o[idx];
    const ok = idx === item.c;
    return { text: `${optText} (${sec})`, ok };
  }

  function renderReviewList() {
    const listEl = $('review-list');
    const filterBtn = $('btn-review-filter');
    filterBtn.textContent = match.reviewOnlyErrors ? 'ERRORS ONLY' : 'ALL';
    filterBtn.classList.toggle('active', match.reviewOnlyErrors);

    const items = match.log.filter((item) => {
      if (!match.reviewOnlyErrors) return true;
      const aErr = item.aIdx >= 0 && item.aIdx !== item.c;
      const bErr = item.bIdx >= 0 && item.bIdx !== item.c;
      const noAns = item.aIdx < 0 && item.bIdx < 0;
      return aErr || bErr || noAns;
    });

    $('review-title').textContent = `📜 KNOWLEDGE KOMBAT (${items.length}/${match.log.length})`;
    listEl.textContent = '';

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lobby-status';
      empty.textContent = match.log.length === 0 ? 'No questions recorded.' : 'No mistakes in this match!';
      listEl.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'review-card';

      const top = document.createElement('div');
      top.className = 'review-card-top';
      const numSpan = document.createElement('span');
      numSpan.textContent = `R${item.r} • Q${idx + 1}`;
      const badgeSpan = document.createElement('span');
      if (item.gb) badgeSpan.textContent = '💥 GUARD BREAK';
      else if (item.blocked) badgeSpan.textContent = '🛡️ BLOCKED';
      else if (item.first) badgeSpan.textContent = '⚔️ HIT';
      else badgeSpan.textContent = '⏱️ NO HIT';
      top.appendChild(numSpan);
      top.appendChild(badgeSpan);

      const qDiv = document.createElement('div');
      qDiv.className = 'review-q';
      qDiv.textContent = item.p;

      const corrDiv = document.createElement('div');
      corrDiv.className = 'review-correct';
      corrDiv.textContent = `✓ Answer: ${item.o[item.c] || ''}`;

      card.appendChild(top);
      card.appendChild(qDiv);
      card.appendChild(corrDiv);

      const slots = match.mySlot === 'B' ? ['B', 'A'] : ['A', 'B'];
      slots.forEach((slot) => {
        const pid = slot === 'A' ? match.aId : match.bId;
        const ans = formatPlayerAnswer(item, slot);
        const row = document.createElement('div');
        row.className = 'review-ans-row';

        const nameBox = document.createElement('span');
        renderNameNode(nameBox, pid);

        const ansSpan = document.createElement('span');
        ansSpan.className = ans.ok === true ? 'ans-ok' : (ans.ok === false ? 'ans-bad' : 'ans-none');
        ansSpan.textContent = ans.ok === true ? `✓ ${ans.text}` : (ans.ok === false ? `✗ ${ans.text}` : '— No answer');

        row.appendChild(nameBox);
        row.appendChild(ansSpan);
        card.appendChild(row);
      });

      listEl.appendChild(card);
    });
  }

  function buildReviewText() {
    const nameA = heroDisplayName(match.aHero);
    const nameB = heroDisplayName(match.bHero);
    const labelA = match.mySlot === 'A' ? `YOU (${nameA})` : (match.mySlot === 'SPEC' ? `Player 1 (${nameA})` : `OPPONENT (${nameA})`);
    const labelB = match.mySlot === 'B' ? `YOU (${nameB})` : (match.mySlot === 'SPEC' ? `Player 2 (${nameB})` : `OPPONENT (${nameB})`);
    const lines = [
      `KNOWLEDGE KOMBAT — FIGHT REVIEW`,
      `Topic: ${CATEGORY_LABELS[match.category] || 'English Language'}`,
      `Score: ${labelA} ${match.wins.A} : ${match.wins.B} ${labelB}`,
      `----------------------------------------`
    ];
    match.log.forEach((item, i) => {
      const a = formatPlayerAnswer(item, 'A');
      const b = formatPlayerAnswer(item, 'B');
      const tag = item.gb ? '[GUARD BREAK]' : (item.blocked ? '[BLOCKED]' : (item.first ? '[HIT]' : '[NO HIT]'));
      lines.push(`${i + 1}. [R${item.r}] ${item.p} ${tag}`);
      lines.push(`   Correct: ${item.o[item.c] || ''}`);
      lines.push(`   ${labelA}: ${a.ok === true ? '✓' : (a.ok === false ? '✗' : '-')} ${a.text}`);
      lines.push(`   ${labelB}: ${b.ok === true ? '✓' : (b.ok === false ? '✗' : '-')} ${b.text}`);
    });
    return lines.join('\n');
  }

  async function copyReviewText() {
    const text = buildReviewText();
    const btn = $('btn-copy-review');
    const fallbackBox = $('copy-fallback-box');
    let copied = false;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (e) {}

    if (!copied) {
      try {
        fallbackBox.value = text;
        fallbackBox.classList.remove('hidden');
        fallbackBox.select();
        copied = document.execCommand('copy');
      } catch (e) {}
    }

    if (copied) {
      fallbackBox.classList.add('hidden');
      btn.classList.add('copied');
      btn.textContent = 'COPIED ✓';
      setTimeout(() => {
        btn.classList.remove('copied');
        btn.textContent = '📋 COPY';
      }, 2000);
    } else {
      fallbackBox.value = text;
      fallbackBox.classList.remove('hidden');
      fallbackBox.select();
    }
  }

  // ==================== INIT & F4T ROUTING ====================
  function init() {
    arena = new window.PixelArena($('arena-canvas'));
    const bridge = window.F4TBridge;

    document.querySelectorAll('.hero-chip').forEach((btn) => {
      btn.onclick = () => {
        room.myHero = safeHero(btn.dataset.hero);
        renderLobby();
        sendMyProfile();
      };
    });

    $('btn-ready').onclick = () => {
      if (room.phase !== 'LOBBY' || !bridge.inF4T) return;
      room.myReady = !room.myReady;
      renderLobby();
      sendMyProfile();
    };

    document.querySelectorAll('.topic-card').forEach((btn) => {
      btn.onclick = () => {
        if (room.phase !== 'LOBBY' || !bridge.inF4T) return;
        room.category = safeCategory(btn.dataset.topic);
        syncTopicUI();
        if (window.F4TQuestionLoader) window.F4TQuestionLoader.preload(room.category);
        broadcastRoom({ type: 'CATEGORY_UPDATE', category: room.category }, 'TCP');
      };
    });

    document.querySelectorAll('.arena-card').forEach((btn) => {
      btn.onclick = () => {
        if (room.phase !== 'LOBBY' || !bridge.inF4T) return;
        room.arena = safeArenaChoice(btn.dataset.arena);
        syncTopicUI();
        broadcastRoom({ type: 'ARENA_UPDATE', arena: room.arena }, 'TCP');
      };
    });

    $('btn-start').onclick = () => {
      if (room.phase !== 'LOBBY' || countdownTimer) return;
      const readyCount = Object.values(room.players).filter((p) => p.ready).length;
      if (readyCount < 2) return;
      room.hostId = bridge.me.id;
      $('btn-start').disabled = true;
      $('btn-start').textContent = 'STARTING...';
      broadcastRoom({ type: 'CLAIM_HOST' }, 'TCP');
      beginMatchSequence();
    };

    $('btn-rematch').onclick = () => {
      if (isHost()) {
        broadcastRoom({ type: 'BACK_TO_LOBBY' }, 'TCP');
      }
      resetToLobbyView();
    };

    $('btn-victory-close').onclick = stopVictoryCelebration;
    $('victory-overlay').onclick = (e) => {
      if (e.target === $('victory-overlay')) stopVictoryCelebration();
    };

    const toggleMute = () => {
      audio.muted = !audio.muted;
      syncMuteButtons();
    };
    $('btn-mute').onclick = toggleMute;
    if ($('btn-mute-lobby')) $('btn-mute-lobby').onclick = toggleMute;
    syncMuteButtons();

    $('btn-review').onclick = () => {
      $('result-panel').classList.add('hidden');
      $('copy-fallback-box').classList.add('hidden');
      $('review-panel').classList.remove('hidden');
      renderReviewList();
    };

    $('btn-review-back').onclick = () => {
      $('review-panel').classList.add('hidden');
      $('result-panel').classList.remove('hidden');
    };

    $('btn-review-filter').onclick = () => {
      match.reviewOnlyErrors = !match.reviewOnlyErrors;
      renderReviewList();
    };

    $('btn-copy-review').onclick = copyReviewText;

    bridge.on('me', () => {
      if (room.phase === 'LOBBY') {
        renderLobby();
        sendMyProfile();
      }
    });

    bridge.on('ready', () => {
      renderLobby();
      sendMyProfile();
    });

    bridge.on('participants', () => {
      if (room.phase === 'LOBBY') {
        const activeIds = new Set(bridge.participants.map((p) => p.id));
        if (activeIds.size > 0) {
          for (const id of Object.keys(room.players)) {
            if (id !== bridge.me.id && !activeIds.has(id)) delete room.players[id];
          }
        }
        renderLobby();
        sendMyProfile();
      } else if (room.phase === 'MATCH' && isHost()) {
        // Always include local me.id (in Free4Talk PARTICIPANT_LIST may list only other peers)
        const ids = getActiveRoomIds();
        const hasA = ids.has(match.aId);
        const hasB = ids.has(match.bId);
        if (hasA && hasB) {
          clearDisconnectTimer();
          return;
        }
        if (!hasA && !hasB) return;

        const missingSlot = !hasA ? 'A' : 'B';
        const winnerSlot = missingSlot === 'A' ? 'B' : 'A';
        if (disconnectTimer && disconnectSlot === missingSlot) return;

        clearDisconnectTimer();
        disconnectSlot = missingSlot;
        disconnectTimer = setTimeout(() => {
          disconnectTimer = null;
          disconnectSlot = null;
          if (room.phase !== 'MATCH' || !isHost()) return;
          const latestIds = getActiveRoomIds();
          const missingId = missingSlot === 'A' ? match.aId : match.bId;
          const winnerId = winnerSlot === 'A' ? match.aId : match.bId;
          if (!latestIds.has(missingId) && latestIds.has(winnerId)) {
            endCurrentMatch(winnerSlot, 'forfeit');
          }
        }, DISCONNECT_GRACE_MS);
      }
    });

    bridge.on('displayMode', (mode) => {
      audio.minimized = mode === 'MINIMIZED';
    });

    bridge.on('message', ({ from, data }) => {
      if (!data || typeof data !== 'object') return;
      const hostId = getHostId();

      if (data.type === 'CLAIM_HOST') {
        // Accept host claim in LOBBY from any known participant; deterministic tie-break on simultaneous START
        const known = !!room.players[from] || bridge.participants.some((p) => p.id === from);
        if (room.phase === 'LOBBY' && known) {
          if (countdownTimer && from > bridge.me.id) return;
          const hadCountdown = !!countdownTimer;
          room.hostId = from;
          cancelCountdown();
          if (hadCountdown) renderLobby();
        }
      } else if (data.type === 'CATEGORY_UPDATE' && room.phase === 'LOBBY') {
        room.category = safeCategory(data.category);
        syncTopicUI();
        if (window.F4TQuestionLoader) window.F4TQuestionLoader.preload(room.category);
      } else if (data.type === 'ARENA_UPDATE' && room.phase === 'LOBBY') {
        room.arena = safeArenaChoice(data.arena);
        syncTopicUI();
      } else if (data.type === 'MATCHES_COUNT' && from === hostId) {
        if (typeof data.value === 'number' && Number.isFinite(data.value) && data.value >= 0) {
          const val = Math.floor(data.value);
          if (totalMatchesPlayed === null || val >= totalMatchesPlayed) {
            totalMatchesPlayed = val;
            updateMatchesCounterUI();
          }
        }
      } else if (data.type === 'PLAYER_UPDATE') {
        // Rate limit peer lobby updates (150ms) to prevent UI spam
        const now = Date.now();
        const prev = lastUpdateByPeer.get(from) || 0;
        if (now - prev < 150) return;
        lastUpdateByPeer.set(from, now);

        const isNewPeer = !room.players[from] || !room.players[from].seenViaMsg;
        const peer = ensurePlayer(from);
        if (peer) {
          peer.seenViaMsg = true;
          peer.hero = safeHero(data.hero);
          if (typeof data.ready === 'boolean') peer.ready = data.ready;
        }
        if (room.phase === 'LOBBY') renderLobby();
        if (isNewPeer && from !== bridge.me.id) {
          bridge.send(from, {
            type: 'PLAYER_UPDATE',
            hero: room.myHero,
            ready: room.phase === 'LOBBY' ? room.myReady : false
          }, 'TCP');
          if (room.category !== 'english') {
            bridge.send(from, { type: 'CATEGORY_UPDATE', category: room.category }, 'TCP');
          }
          if (room.arena !== 'random') {
            bridge.send(from, { type: 'ARENA_UPDATE', arena: room.arena }, 'TCP');
          }
        }
      } else if (data.type === 'COUNTDOWN' && from === hostId && !isHost() && room.phase === 'LOBBY') {
        const s = clampInt(data.step, 1, 5, 1);
        $('lobby-status').textContent = `Starting in ${s}...`;
      } else if (data.type === 'MATCH_START' && from !== bridge.me.id) {
        const validMatch =
          bridge.isSafeId(data.aId) &&
          bridge.isSafeId(data.bId) &&
          data.aId !== data.bId;
        const knownSender =
          from === hostId ||
          !!room.players[from] ||
          bridge.participants.some((p) => p.id === from) ||
          from === data.aId ||
          from === data.bId;
        if (validMatch && ((from === hostId && !isHost()) || (room.phase === 'LOBBY' && !countdownTimer && knownSender))) {
          applyMatchStart(data, from);
        }
      } else if (data.type === 'Q' && from === hostId && !isHost() && room.phase === 'MATCH') {
        if (typeof data.p !== 'string' || !Array.isArray(data.o) || data.o.length < 2) return;
        match.qSeq = typeof data.qId === 'number' ? clampInt(data.qId, 0, 100000, match.qSeq + 1) : (match.qSeq + 1);
        match.round = clampInt(data.round, 1, 10, match.round);
        match.roundTimeLeft = clampInt(data.roundTimeLeft, 0, ROUND_DURATION_SEC, ROUND_DURATION_SEC);
        if (data.hp && typeof data.hp === 'object') {
          match.hp = { A: clampInt(data.hp.A, 0, MAX_HP, MAX_HP), B: clampInt(data.hp.B, 0, MAX_HP, MAX_HP) };
        }
        if (data.wins && typeof data.wins === 'object') {
          match.wins = { A: clampInt(data.wins.A, 0, 5), B: clampInt(data.wins.B, 0, 5) };
        }
        if (data.streak && typeof data.streak === 'object') {
          match.streak = { A: clampInt(data.streak.A, 0, 3), B: clampInt(data.streak.B, 0, 3) };
        }
        updateHUD();
        showQuestion({ p: data.p, o: data.o, c: -1 });
      } else if (data.type === 'ANS' && isHost() && room.phase === 'MATCH') {
        if (match.roundTransition || !match.currentQ) return;
        if (typeof data.qId === 'number' && data.qId !== match.qSeq) return;
        const senderSlot = from === match.aId ? 'A' : (from === match.bId ? 'B' : null);
        if (senderSlot) handleAnswer(senderSlot, data.idx, data.elapsed);
      } else if (data.type === 'EVT' && from === hostId && !isHost() && room.phase === 'MATCH') {
        if (match.roundTransition) return;
        if (typeof data.qId === 'number' && data.qId !== match.qSeq) return;
        if (data.kind === 'CAST' && (data.casterSlot === 'A' || data.casterSlot === 'B')) {
          const rawDmg = clampInt(data.rawDmg, 0, 50, BASE_DAMAGE);
          match.firstHit = {
            qId: match.qSeq,
            round: match.round,
            casterSlot: data.casterSlot,
            rawDmg,
            finalDmg: rawDmg,
            isGuardBreak: !!data.isGuardBreak,
            blocked: false,
            impactApplied: false
          };
          if (data.streak && typeof data.streak === 'object') {
            match.streak = { A: clampInt(data.streak.A, 0, 3), B: clampInt(data.streak.B, 0, 3) };
            updateHUD();
          }
          launchAttack(data.casterSlot, !!data.isGuardBreak, match.firstHit);
          // Only highlight our OWN picked button green if we were the caster; never reveal opponent's answer!
          if (data.casterSlot === match.mySlot && match.myPickedIdx >= 0) {
            const btns = document.querySelectorAll('.opt-btn');
            if (btns[match.myPickedIdx]) {
              btns[match.myPickedIdx].classList.remove('selected');
              btns[match.myPickedIdx].classList.add('correct');
            }
          }
          if (match.mySlot !== 'SPEC' && data.casterSlot !== match.mySlot) {
            if (!match.answered[match.mySlot]) {
              $('duel-panel').classList.add('state-incoming');
              $('duel-status').textContent = data.isGuardBreak
                ? '💥 INCOMING GUARD BREAK! UNBLOCKABLE!'
                : '🛡️ INCOMING SPELL! ANSWER NOW TO BLOCK!';
            } else {
              $('duel-status').textContent = '💥 Incoming hit!';
            }
          }
        } else if (data.kind === 'REVEAL') {
          const btns = document.querySelectorAll('.opt-btn');
          btns.forEach((b) => { b.disabled = true; b.classList.remove('selected'); });
          const cIdx = clampInt(data.correctIdx, -1, btns.length - 1, -1);
          if (cIdx >= 0 && btns[cIdx]) btns[cIdx].classList.add('correct');
        } else if (data.kind === 'WRONG' && (data.wrongSlot === 'A' || data.wrongSlot === 'B')) {
          if (data.streak && typeof data.streak === 'object') {
            match.streak = { A: clampInt(data.streak.A, 0, 3), B: clampInt(data.streak.B, 0, 3) };
            updateHUD();
          }
          if (data.wrongSlot === match.mySlot) {
            const btns = document.querySelectorAll('.opt-btn');
            const wIdx = clampInt(data.idx, -1, btns.length - 1, -1);
            if (wIdx >= 0 && btns[wIdx]) {
              btns[wIdx].classList.remove('selected');
              btns[wIdx].classList.add('wrong');
            }
            audio.wrong();
            if (!match.firstHit) {
              $('duel-status').textContent = '❌ Wrong! Waiting for opponent...';
            }
          }
        } else if (data.kind === 'BLOCK' && (data.blockerSlot === 'A' || data.blockerSlot === 'B')) {
          if (match.firstHit) {
            match.firstHit.finalDmg = clampInt(data.finalDmg, 0, 50, match.firstHit.finalDmg);
            match.firstHit.blocked = true;
          }
          if (data.streak && typeof data.streak === 'object') {
            match.streak = { A: clampInt(data.streak.A, 0, 3), B: clampInt(data.streak.B, 0, 3) };
            updateHUD();
          }
          if (data.blockerSlot === match.mySlot && match.myPickedIdx >= 0) {
            const btns = document.querySelectorAll('.opt-btn');
            if (btns[match.myPickedIdx]) {
              btns[match.myPickedIdx].classList.remove('selected');
              btns[match.myPickedIdx].classList.add('correct');
            }
          }
          arena.triggerState(slotToSide(data.blockerSlot), 'block', 900);
          audio.block();
        }
      } else if (data.type === 'ROUND_END' && from === hostId && !isHost() && room.phase === 'MATCH') {
        clearQuestionTimers();
        clearInterval(roundTimer);
        clearTimeout(roundNextTimer);
        roundNextTimer = null;
        match.roundTransition = true;
        match.currentQ = null;
        match.firstHit = null;
        match.answered = { A: true, B: true };
        match.qSeq++;
        document.querySelectorAll('.opt-btn').forEach((b) => (b.disabled = true));
        if (arena) arena.clearCombatEffects();
        if (data.wins && typeof data.wins === 'object') {
          match.wins = { A: clampInt(data.wins.A, 0, 5), B: clampInt(data.wins.B, 0, 5) };
        }
        const finishedRound = clampInt(data.finishedRound, 1, 10, match.round);
        const wSlot = data.winnerSlot === 'A' || data.winnerSlot === 'B' ? data.winnerSlot : 'DRAW';
        showRoundBanner(finishedRound, wSlot);
        match.round = finishedRound + 1;
        match.hp = { A: MAX_HP, B: MAX_HP };
        match.roundTimeLeft = ROUND_DURATION_SEC;
        arena.left.state = 'idle';
        arena.right.state = 'idle';
        updateHUD();
        roundNextTimer = setTimeout(() => {
          roundNextTimer = null;
          if (room.phase === 'MATCH') startRoundClock();
        }, 2350);
      } else if (data.type === 'MATCH_END' && from === hostId && !isHost()) {
        clearQuestionTimers();
        clearInterval(roundTimer);
        clearTimeout(roundNextTimer);
        roundNextTimer = null;
        clearDisconnectTimer();
        if (arena) arena.clearCombatEffects();
        if (typeof data.winsA === 'number') match.wins.A = clampInt(data.winsA, 0, 5);
        if (typeof data.winsB === 'number') match.wins.B = clampInt(data.winsB, 0, 5);
        if (Array.isArray(data.log)) match.log = sanitizeLog(data.log);
        const reason = data.reason === 'forfeit' ? 'forfeit' : 'normal';
        const winnerSlot = data.winnerId === match.aId ? 'A' : 'B';
        const loserSlot = winnerSlot === 'A' ? 'B' : 'A';
        arena.triggerState(slotToSide(winnerSlot), 'victory', 4000);
        arena.triggerState(slotToSide(loserSlot), 'ko', 4000);
        if (match.mySlot === winnerSlot) audio.win();
        showDuelResult(winnerSlot === 'A' ? match.aId : match.bId, reason);
      } else if (data.type === 'BACK_TO_LOBBY' && from === hostId && !isHost()) {
        if (room.phase !== 'LOBBY') resetToLobbyView();
      }
    });

    if (bridge.ready) {
      renderLobby();
      sendMyProfile();
    }
    fetchMatchesPlayed();
  }

  window.addEventListener('DOMContentLoaded', init);
})();
