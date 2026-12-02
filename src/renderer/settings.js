/* Font settings: applied as CSS variables, persisted in localStorage, synced across windows. */
(() => {
  const STORAGE_KEY = 'markdowner.settings';

  const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace';

  const PRESETS = [
    { label: 'System', value: SANS },
    { label: 'Helvetica Neue', value: `"Helvetica Neue", Helvetica, Arial, sans-serif` },
    { label: 'Avenir Next', value: `"Avenir Next", Avenir, ${SANS}` },
    { label: 'Georgia (Serif)', value: 'Georgia, "Times New Roman", serif' },
    { label: 'Charter (Serif)', value: 'Charter, "Iowan Old Style", Georgia, serif' },
    { label: 'Monospace', value: MONO },
  ];
  const CODE_PRESETS = [
    { label: 'System-Monospace', value: MONO },
    { label: 'Menlo', value: `Menlo, ${MONO}` },
    { label: 'Courier New', value: `"Courier New", Courier, monospace` },
  ];

  const DEFAULTS = {
    contentFont: SANS,
    editorFont: SANS,
    codeFont: MONO,
    contentSize: 16,
    editorSize: 14,
  };

  const CSS_VARS = {
    contentFont: ['--content-font', (v) => v],
    editorFont: ['--editor-font', (v) => v],
    codeFont: ['--code-font', (v) => v],
    contentSize: ['--content-size', (v) => `${v}px`],
    editorSize: ['--editor-size', (v) => `${v}px`],
  };

  let settings = load();
  let installedFamilies = null; // null = not queried yet

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULTS, ...saved };
    } catch {
      return { ...DEFAULTS };
    }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }

  function apply() {
    const root = document.documentElement.style;
    for (const [key, [prop, fmt]] of Object.entries(CSS_VARS)) {
      root.setProperty(prop, fmt(settings[key]));
    }
  }

  function familyStack(family, isCode) {
    const quoted = `"${family.replace(/"/g, '')}"`;
    return `${quoted}, ${isCode ? MONO : SANS}`;
  }

  // ---------- installed fonts (Local Font Access API) ----------
  async function loadInstalledFonts() {
    if (installedFamilies) return installedFamilies;
    const hint = document.getElementById('fonts-hint');
    if (typeof window.queryLocalFonts !== 'function') {
      installedFamilies = [];
      hint.textContent = 'Installierte Schriften konnten nicht gelesen werden – nur Voreinstellungen verfügbar.';
      return installedFamilies;
    }
    try {
      const fonts = await window.queryLocalFonts();
      installedFamilies = [...new Set(fonts.map((f) => f.family))]
        .filter((f) => f && !f.startsWith('.'))
        .sort((a, b) => a.localeCompare(b, 'de'));
      hint.textContent = `${installedFamilies.length} installierte Schriften verfügbar.`;
    } catch {
      installedFamilies = [];
      hint.textContent = 'Zugriff auf installierte Schriften wurde verweigert – nur Voreinstellungen verfügbar.';
    }
    return installedFamilies;
  }

  // ---------- dialog ----------
  const dialog = document.getElementById('settings');

  function fillSelect(select, presets, isCode) {
    const current = settings[select.dataset.setting];
    select.innerHTML = '';

    const groupPresets = document.createElement('optgroup');
    groupPresets.label = 'Voreinstellungen';
    presets.forEach((p) => groupPresets.append(new Option(p.label, p.value)));
    select.append(groupPresets);

    if (installedFamilies && installedFamilies.length) {
      const groupInstalled = document.createElement('optgroup');
      groupInstalled.label = 'Installierte Schriften';
      installedFamilies.forEach((fam) => {
        const opt = new Option(fam, familyStack(fam, isCode));
        opt.style.fontFamily = `"${fam}"`;
        groupInstalled.append(opt);
      });
      select.append(groupInstalled);
    }

    // Keep a saved value that is in neither list (e.g. font since uninstalled).
    if (![...select.options].some((o) => o.value === current)) {
      const name = current.split(',')[0].replace(/"/g, '').trim();
      select.prepend(new Option(`${name} (gespeichert)`, current));
    }
    select.value = current;
  }

  function syncControls() {
    dialog.querySelectorAll('select[data-setting]').forEach((sel) => {
      const isCode = sel.dataset.setting === 'codeFont';
      fillSelect(sel, isCode ? CODE_PRESETS : PRESETS, isCode);
    });
    dialog.querySelectorAll('input[type=range][data-setting]').forEach((input) => {
      input.value = settings[input.dataset.setting];
      dialog.querySelector(`output[data-for="${input.dataset.setting}"]`).textContent = `${input.value} px`;
    });
  }

  async function syncUpdates() {
    try {
      const [updates, edition] = await Promise.all([window.api.getUpdaterSettings(), window.api.getEdition()]);
      document.getElementById('settings-updates').hidden = !updates.enabled;
      document.getElementById('updates-auto').checked = !!updates.autoCheck;
      document.getElementById('edition-line').textContent = `${edition.name} · Version ${edition.version}`;
    } catch { /* not essential */ }
  }

  document.getElementById('updates-auto').addEventListener('change', (e) => {
    window.api.setUpdaterAutoCheck(e.target.checked);
  });

  async function open() {
    if (dialog.open) return;
    syncControls();
    syncUpdates();
    dialog.showModal();
    if (!installedFamilies) {
      await loadInstalledFonts();
      syncControls();
    }
  }

  dialog.addEventListener('input', (e) => {
    const key = e.target.dataset.setting;
    if (!key) return;
    settings[key] = e.target.type === 'range' ? Number(e.target.value) : e.target.value;
    if (e.target.type === 'range') {
      dialog.querySelector(`output[data-for="${key}"]`).textContent = `${e.target.value} px`;
    }
    apply();
    save();
  });

  document.getElementById('settings-reset').addEventListener('click', () => {
    settings = { ...DEFAULTS };
    apply();
    save();
    syncControls();
  });

  // Close when clicking the backdrop.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  // Another window changed the settings.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    settings = load();
    apply();
    if (dialog.open) syncControls();
  });

  document.getElementById('btn-settings').addEventListener('click', open);

  apply();
  window.markdownerSettings = { open };
})();
