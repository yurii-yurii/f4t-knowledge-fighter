// Free4Talk External App Bridge (Hardened window.postMessage protocol)
// Supports https://www.free4talk.com and https://free4talk.com + strict validation.
(function () {
  const isLocalDev = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  const ALLOWED_ORIGINS = isLocalDev
    ? ['https://www.free4talk.com', 'https://free4talk.com', window.location.origin]
    : ['https://www.free4talk.com', 'https://free4talk.com'];
  const SAFE_ID_RE = /^[a-zA-Z0-9_.:-]{1,96}$/;

  function detectParentOrigin() {
    try {
      if (document.referrer) {
        const u = new URL(document.referrer);
        if (ALLOWED_ORIGINS.includes(u.origin)) return u.origin;
      }
    } catch (e) {}
    return null;
  }

  function sanitizeId(id) {
    return typeof id === 'string' && SAFE_ID_RE.test(id) ? id : null;
  }

  class F4TBridge {
    constructor() {
      this.inF4T = window.self !== window.top;
      this.detectedOrigin = detectParentOrigin();
      this.parentOrigin = this.detectedOrigin || 'https://www.free4talk.com';
      this.me = { id: 'local-player', role: 'OWNER' };
      this.participants = [{ id: 'local-player', role: 'OWNER' }];
      this.displayMode = 'NORMAL';
      this.ready = false;
      this.listeners = new Map();
      this._init();
    }

    isSafeId(id) {
      return !!sanitizeId(id);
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
          case 'ME': {
            const d = msg.data;
            if (d && typeof d === 'object' && sanitizeId(d.id)) {
              this.me = {
                id: d.id,
                role: d.role === 'OWNER' ? 'OWNER' : 'GUEST'
              };
              this.emit('me', this.me);
            }
            break;
          }
          case 'PARTICIPANT_LIST': {
            if (Array.isArray(msg.data)) {
              this.participants = msg.data
                .filter((p) => p && typeof p === 'object' && sanitizeId(p.id))
                .slice(0, 64)
                .map((p) => ({
                  id: p.id,
                  role: p.role === 'OWNER' ? 'OWNER' : 'GUEST'
                }));
              this.emit('participants', this.participants);
            }
            break;
          }
          case 'DISPLAY_MODE':
            this.displayMode = msg.data === 'MINIMIZED' ? 'MINIMIZED' : 'NORMAL';
            this.emit('displayMode', this.displayMode);
            break;
          case 'READY':
            this._markReady(false);
            break;
          case 'MESSAGE': {
            const from = sanitizeId(msg.from);
            if (!from || !msg.data || typeof msg.data !== 'object') return;
            this.emit('message', { from, data: msg.data });
            break;
          }
        }
      });

      // Send READY strictly to verified Free4Talk origin(s) instead of '*'
      if (this.detectedOrigin) {
        window.parent.postMessage({ cmd: 'READY' }, this.detectedOrigin);
      } else {
        ALLOWED_ORIGINS.forEach((origin) => {
          window.parent.postMessage({ cmd: 'READY' }, origin);
        });
      }

      setTimeout(() => {
        if (!this.ready) this._markReady(false);
      }, 2000);
    }

    send(toIds, data, protocol = 'TCP') {
      if (!this.inF4T || !data || typeof data !== 'object') return;
      const list = (Array.isArray(toIds) ? toIds : [toIds]).filter((id) => sanitizeId(id));
      if (list.length === 0) return;

      try {
        const serialized = JSON.stringify(data);
        if (serialized.length > 8192) return;
      } catch (e) {
        return;
      }

      window.parent.postMessage(
        {
          cmd: 'MESSAGE',
          protocol: protocol === 'UDP' ? 'UDP' : 'TCP',
          to: list.join('|'),
          data
        },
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
      const safeType = type === 'avatar' ? 'avatar' : 'name';
      const safeId = sanitizeId(id);
      if (!safeId) return 'about:blank';
      return `${this.parentOrigin}/external-app-client.html?type=${safeType}&id=${encodeURIComponent(safeId)}`;
    }
  }

  window.F4TBridge = new F4TBridge();
})();
