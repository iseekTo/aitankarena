// Run before paint, including on static pages without a game bundle.
(() => {
  const root = document.documentElement;
  const key = 'ata.theme';
  const system = matchMedia('(prefers-color-scheme: light)');
  function apply(mode) {
    root.dataset.theme = mode === 'dark' || mode === 'light' ? mode : 'system';
    root.dataset.palette = root.dataset.theme === 'system' ? (system.matches ? 'light' : 'dark') : root.dataset.theme;
    const control = document.getElementById('shotTheme');
    if (control) {
      control.value = root.dataset.theme;
      control.parentElement.querySelector('span').textContent = control.selectedOptions[0].text;
    }
    const chrome = document.querySelector('meta[name="theme-color"]');
    if (chrome) chrome.content = root.dataset.palette === 'light' ? '#edf4fe' : '#0b1020';
  }
  let saved;
  try { saved = localStorage.getItem(key) ?? localStorage.getItem('ata.one-shot.theme'); } catch {}
  apply(saved);
  system.addEventListener('change', () => apply(root.dataset.theme));
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    const menu = document.querySelector('.foot-settings .languages');
    if (menu) {
      const url = new URL(location.href);
      const seed = url.searchParams.get('challenge');
      const replay = url.searchParams.get('id');
      for (const link of menu.querySelectorAll('a')) {
        const target = new URL(link.href);
        if (url.pathname.endsWith('/') && seed && /^[a-z0-9]{1,8}$/i.test(seed)) target.searchParams.set('challenge',seed);
        if (url.pathname.endsWith('/replays') && replay && /^[a-f0-9]{32}$/.test(replay)) target.searchParams.set('id',replay);
        if (url.pathname.endsWith('/ai-tank-rankings')) target.hash = location.hash;
        link.href = target.href;
      }
      if (url.pathname.endsWith('/ai-tank-rankings')) window.addEventListener('hashchange', () => {
        for (const link of menu.querySelectorAll('a')) link.hash = location.hash;
      });
      document.addEventListener('click',e => { if (!menu.contains(e.target)) menu.open = false; });
      menu.onkeydown = e => {
        if (e.key==='Escape') {
          menu.open = false;
          menu.querySelector('summary').focus();
        }
      };
    }
    const control = document.getElementById('shotTheme');
    if (!control) return;
    control.onchange = () => {
      apply(control.value);
      control.blur();
      try { localStorage.setItem(key,root.dataset.theme); } catch {}
    };
  });
})();
