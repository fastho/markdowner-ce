/*
 * Draggable dividers: the width of the sidebar and, in Split mode, the share of the source
 * editor. Drag the divider, use the arrow keys when it has focus, double-click to reset.
 * Sizes are remembered (localStorage, shared by all windows) and kept in CSS variables.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement.style;

  const store = {
    get(key) { try { return localStorage.getItem(`markdowner.${key}`); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(`markdowner.${key}`, value); } catch { /* ignore */ } },
  };

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  function divider({ el, key, fallback, min, max, step, apply, measure, label }) {
    let value = Number(store.get(key)) || fallback;

    const set = (v, persist) => {
      value = clamp(Math.round(v * 10) / 10, min(), max());
      apply(value);
      el.setAttribute('aria-valuenow', String(Math.round(value)));
      el.title = `${label} – ziehen zum Ändern, Doppelklick setzt zurück`;
      if (persist) store.set(key, String(value));
    };

    el.setAttribute('role', 'separator');
    el.setAttribute('aria-orientation', 'vertical');
    el.setAttribute('aria-label', label);
    el.tabIndex = 0;

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      document.body.classList.add('pane-resizing');
      const move = (ev) => set(measure(ev.clientX), false);
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        document.body.classList.remove('pane-resizing');
        store.set(key, String(value));
        window.dispatchEvent(new Event('resize')); // let editors and tables re-measure
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });

    el.addEventListener('dblclick', () => set(fallback, true));
    el.addEventListener('keydown', (e) => {
      const delta = { ArrowLeft: -step, ArrowRight: step }[e.key];
      if (delta) { e.preventDefault(); set(value + delta, true); }
      if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); set(fallback, true); }
    });

    // Another window changed the size.
    window.addEventListener('storage', (e) => {
      if (e.key === `markdowner.${key}` && e.newValue) set(Number(e.newValue) || fallback, false);
    });
    // Keep within limits when the window gets smaller.
    window.addEventListener('resize', () => set(value, false));

    set(value, false);
  }

  // ---------- sidebar width (px) ----------
  const sidebar = $('sidebar');
  divider({
    el: $('sidebar-resizer'),
    key: 'sidebarWidth',
    fallback: 250,
    min: () => 160,
    max: () => Math.max(160, Math.min(600, window.innerWidth * 0.5)),
    step: 10,
    label: 'Breite der Seitenleiste',
    apply: (v) => root.setProperty('--sidebar-width', `${v}px`),
    measure: (x) => x - sidebar.getBoundingClientRect().left,
  });

  // ---------- Split mode: share of the source editor (%) ----------
  const workspace = document.querySelector('.workspace');
  divider({
    el: $('split-resizer'),
    key: 'splitRatio',
    fallback: 50,
    min: () => 20,
    max: () => 80,
    step: 2,
    label: 'Aufteilung zwischen Quelltext und gerenderter Ansicht',
    apply: (v) => root.setProperty('--split', `${v}%`),
    measure: (x) => {
      const r = workspace.getBoundingClientRect();
      return ((x - r.left) / r.width) * 100;
    },
  });
})();
