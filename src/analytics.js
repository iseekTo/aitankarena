import './analytics.css';

// Even a production build may be running in a preview or in a portal.
if (location.origin === 'https://aitankarena.com' && window.top === window) {
  const initial = performance.getEntriesByType('navigation')[0]?.name || location.href;
  const sensitive = [initial, location.href, document.referrer].some(value => {
    if (!value) return false;
    const url = new URL(value);
    return url.search || url.pathname === '/replays';
  });
  const allowed = !sensitive && (!location.hash || !!document.getElementById(location.hash.slice(1)));
  if (allowed || document.getElementById('analytics-settings')) setupConsent(allowed);
}

async function setupConsent(allowed) {
  const key = 'ata.analytics.v1';
  const read = () => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const settings = document.getElementById('analytics-settings');
  if (read() === 'no' && !settings) return;
  let mode = 'ask';
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') {
    mode = 'off';
  } else {
    try {
      const response = await fetch('/api/analytics-policy', {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) mode = (await response.json()).mode;
    } catch { /* Missing edge policy falls back to explicit consent. */ }
  }
  if (mode === 'off') {
    if (settings) settings.insertAdjacentHTML('beforeend', '<p>Optional analytics are off because of your browser privacy signal.</p>');
    return;
  }
  // Do not start even reduced measurement when an opt-out cannot be saved.
  try { localStorage.getItem(key); } catch { return; }
  const choice = read();
  const basic = mode === 'basic' && !choice;
  if (allowed && (choice === 'yes' || basic)) startAnalytics(basic);
  if (settings || (!choice && !basic)) {
    const panel = document.createElement('section');
    panel.className = settings ? 'analytics-choice' : 'analytics-choice analytics-banner';
    panel.setAttribute('aria-label', 'Optional analytics');
    panel.innerHTML = `
      <p>Allow analytics cookies and session recordings? Decline turns off optional analytics.
        <a href="/privacy#analytics-settings">Privacy details</a></p>
      <div><button type="button" value="no">Decline</button>
      <button type="button" value="yes">Allow</button></div>`;
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    panel.append(status);
    function describe(value) {
      status.textContent = value === 'yes' ? 'Optional analytics enabled.'
        : basic && !value ? 'Cookieless visit counts only.' : 'Optional analytics off.';
    }
    if (settings) describe(choice);
    if (settings) panel.querySelector('a').remove();
    panel.onkeydown = e => e.stopPropagation();
    panel.onclick = e => {
      const button = e.target.closest('button');
      if (!button) return;
      const value = button.value;
      try { localStorage.setItem(key, value); } catch {
        status.textContent = 'Storage unavailable. Analytics will stay off.';
        return;
      }
      if (settings) describe(value);
      else panel.remove();
      if (value === 'no') {
        disableAnalytics();
      } else if (allowed && !window.clarity) {
        startAnalytics(false, basic);
      }
    };
    (settings || document.body).append(panel);
  }
  // Apply withdrawal in open tabs and pages restored from the back/forward cache.
  const sync = () => {
    const current = read();
    if (current === 'no' || (!current && window.clarity)) disableAnalytics();
  };
  window.addEventListener('storage', e => { if (!e.key || e.key === key) sync(); });
  window.addEventListener('pageshow', sync);
}

function disableAnalytics() {
  window.pvuv?.('consent', 'denied');
  window.clarity?.('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' });
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (/^(_clck|_clsk|_ga|_ga_.+)$/.test(name)) {
      for (const domain of ['', '; Domain=aitankarena.com']) {
        document.cookie = name + '=; Max-Age=0; Path=/' + domain;
      }
    }
  }
  if (document.querySelector('script[data-site="KeH3zZ5H"]')) location.reload();
}

function startAnalytics(basic, pvuvLoaded = false) {
  function load(src, data = {}) {
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    Object.assign(script.dataset, data);
    script.src = src;
    if (data.site && !basic) script.onload = () => window.pvuv?.('consent', 'granted');
    document.head.append(script);
  }
  if (!pvuvLoaded) load('https://www.pvuv.ai/f.js', {
    site: 'KeH3zZ5H', api: 'https://in.pvuv.ai',
    ...(basic ? { cookieless: 'always', sensors: 'off', spa: 'false', downloads: 'off', exitIntent: 'off' } : {}),
  });
  if (basic) return;
  window.clarity = function (...args) { window.clarity.q.push(args); };
  window.clarity.q = [];
  window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });
  load('https://www.clarity.ms/tag/zps2br00m2');
  const ga = import.meta.env.VITE_GA_ID?.trim();
  if (ga && /^G-[A-Z0-9]+$/i.test(ga)) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', ga, { allow_google_signals: false, allow_ad_personalization_signals: false });
    load('https://www.googletagmanager.com/gtag/js?id=' + ga);
  }
}
