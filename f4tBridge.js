// Free4Talk External App Bridge (window.postMessage protocol)
// Supports both https://www.free4talk.com and https://free4talk.com + offline fallback.
(function () {
  const ALLOWED_ORIGINS = ['https://www.free4talk.com', 'https://free4talk.com'];

  function detectParentOrigin() {
    try {
      if (document.referrer) {
        const u = new URL(document.referrer);
        if (ALLOWED_ORIGINS.includes(u.origin)) return u.origin;
      }
    } catch (e) {}
    return 'https://www.free4talk.com';
  }

  class F4TBridge {
    constructor() {
      this.inF4T = window.self !== window.top;
      this.parentOrigin = detectParentOrigin();
      this.me = { id: 'local-player', role: 'OWNER' };
      this.participants = [{ id: 'local-player', role: 'OWNER' }];
      this.displayMode = 'NORMAL';
      this.ready = false;
      this.listeners = new Map();
      this._init();
    }

    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, []);
      this.listeners.get(event).push(fn);
    }

    emit(event, payload) {
      const list = this.listeners.get(event);
      if (!list) return;
      for (const fn of list) fn(payload);
    }

    _markReady(offline) {
      if (this.ready) return;
      this.ready = true;
      this.emit('ready', { offline });
    }

    _init() {
      if (!this.inF4T) {
        setTimeout(() => {
          this.emit('me', this.me);
          this.emit('participants', this.participants);
          this.emit('displayMode', this.displayMode);
          this._markReady(true);
        }, 50);
        return;
      }

      window.addEventListener('message', (event) => {
        if (event.source !== window.parent) return;
        if (!ALLOWED_ORIGINS.includes(event.origin)) return;

        this.parentOrigin = event.origin;
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;

        switch (msg.cmd) {
          case 'ME':
            this.me = msg.data || this.me;
            this.emit('me', this.me);
            break;
          case 'PARTICIPANT_LIST':
            this.participants = Array.isArray(msg.data) ? msg.data : [];
            this.emit('participants', this.participants);
            break;
          case 'DISPLAY_MODE':
            this.displayMode = msg.data === 'MINIMIZED' ? 'MINIMIZED' : 'NORMAL';
            this.emit('displayMode', this.displayMode);
            break;
          case 'READY':
            this._markReady(false);
            break;
          case 'MESSAGE':
            this.emit('message', { from: msg.from, data: msg.data });
            break;
        }
      });

      window.parent.postMessage({ cmd: 'READY' }, '*');

      // Safety fallback so UI never stays stuck on "Initializing..."
      setTimeout(() => {
        if (!this.ready) this._markReady(false);
      }, 2000);
    }

    send(toIds, data, protocol = 'TCP') {
      if (!this.inF4T) return;
      const to = Array.isArray(toIds) ? toIds.join('|') : toIds;
      if (!to) return;
      window.parent.postMessage(
        { cmd: 'MESSAGE', protocol, to, data },
        this.parentOrigin
      );
    }

    broadcast(data, protocol = 'TCP') {
      const others = this.participants
        .filter((p) => p.id !== this.me.id)
        .map((p) => p.id);
      if (others.length > 0) {
        this.send(others, data, protocol);
      }
    }

    isOwner() {
      return this.me && this.me.role === 'OWNER';
    }

    profileUrl(type, id) {
      return `${this.parentOrigin}/external-app-client.html?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
    }
  }

  window.F4TBridge = new F4TBridge();
})();
