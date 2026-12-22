import { t as tr, phrase, locale } from './i18n';
function participantFor(board: string) {
  const key = 'ata.participant.daily';
  try {
    const existing = localStorage.getItem(key);
    if (existing?.startsWith(board+':')) return existing.slice(board.length+1);
    const id = crypto.randomUUID();
    localStorage.setItem(key,board+':'+id);
    return id;
  } catch { return null; }
}

export async function reportShot(board: string, shots: number | null, panel: HTMLElement) {
  const participant = shots === null ? null : participantFor(board);
  panel.textContent = tr('Loading puzzle results…');
  try {
    if (shots !== null && !participant) throw Error();
    const res = shots === null ? await fetch('/api/one-shot?board='+board) : await fetch('/api/one-shot', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({board,participant,shots}), keepalive:true,
    });
    if (!panel.isConnected) return;
    if (!res.ok) throw Error();
    const {bins}: {bins:number[]} = await res.json();
    if (!Array.isArray(bins) || bins.length !== 6 || !bins.every(n => Number.isSafeInteger(n) && n >= 0)) throw Error();
    const total = bins.reduce((a,b)=>a+b,0);
    const solved = total-bins[0];
    const faster = bins.slice(1,shots ?? 0).reduce((a,b)=>a+b,0);
    panel.innerHTML = `<b>${tr('Daily leaderboard')}</b>
      <div>${phrase('counts',`${total} played · ${solved} solved`,total.toLocaleString(locale),solved.toLocaleString(locale))}</div>
      ${shots ? `<strong>${phrase('rankLine',`Rank #${faster+1} of ${solved} solved`,faster+1,solved)}${bins[shots]>1 ? ' · '+tr('tied') : ''}</strong>` : ''}
      ${bins.slice(1).map((n,i)=>`<div class="os-bar${shots===i+1?' mine':''}">
      <span>${phrase('shots',`${i+1} shot${i?'s':''}`,i+1)}</span><i><u style="width:${100*n/Math.max(1,solved)}%"></u></i><span>${n.toLocaleString(locale)}</span></div>`).join('')}
      <small>${tr('One entry per browser')} · ${tr('Equal scores share a rank')}</small>`;
  } catch {
    panel.textContent = tr('Community results unavailable.');
  }
}
