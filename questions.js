// Lightweight lazy loader for Knowledge Kombat question categories (zero lag on startup)
(function () {
  const ALL_CATS = ['english', 'geography', 'history', 'space', 'science', 'biology', 'general', 'technology'];
  const VERSION = '25';
  const pending = new Map();

  window.F4T_CATEGORY_BANK = window.F4T_CATEGORY_BANK || {};

  function loadOne(cat) {
    const safeCat = ALL_CATS.includes(cat) ? cat : 'english';
    if (Array.isArray(window.F4T_CATEGORY_BANK[safeCat])) {
      return Promise.resolve(window.F4T_CATEGORY_BANK[safeCat]);
    }
    if (pending.has(safeCat)) return pending.get(safeCat);

    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `./q/${safeCat}.js?v=${VERSION}`;
      s.async = true;
      s.onload = () => resolve(window.F4T_CATEGORY_BANK[safeCat] || []);
      s.onerror = () => {
        pending.delete(safeCat);
        reject(new Error('Failed to load category: ' + safeCat));
      };
      document.head.appendChild(s);
    });
    pending.set(safeCat, p);
    return p;
  }

  window.F4TQuestionLoader = {
    ALL_CATS,
    loadOne,
    preload(cat) {
      loadOne(cat).catch(() => {});
    },
    async ensureReadyForStart(cat) {
      await loadOne(cat);
    }
  };
})();
