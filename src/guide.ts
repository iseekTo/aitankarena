import type { Puzzle } from './puzzles';
import { dismissPopup, showPopup } from './popup';
import { IS_PORTAL } from './platform';
import { tankIcon } from './icons';
import { trackEvent } from './events';
import { t, phrase } from './i18n';

const green = {color:'#44e6a0', dark:'#127656', light:'#bcffe1'};
const red = {color:'#ff625c', dark:'#a12e36', light:'#ffbab1'};
function tank(x: number, y: number, angle: number, enemy = false) {
  return `<g transform="translate(${x} ${y}) rotate(${angle+90}) translate(-17 -23)">${tankIcon(enemy ? red : green,34)}</g>`;
}
const wall = '<rect x="143" y="78" width="34" height="92" rx="3" fill="#41577d" stroke="#8197ba"/>';
const bank = 'M48 120L160 8L272 120';
const line = (d: string, color='#ffdb66') => `<path d="${d}" stroke="${color}" stroke-width="3" fill="none" stroke-dasharray="7 4"/>`;
const duel = tank(48,120,-45)+wall+tank(272,120,180,true);
const bankShot = duel+line(bank)+'<circle cx="160" cy="8" r="6" fill="#ffdb66"/>';
const keys = (text: string, y=142) => `<text x="160" y="${y}" fill="#fff" text-anchor="middle" font-size="20" font-weight="bold">${text}</text>`;
const group = tank(160,84,-45)+tank(45,33,30,true)+tank(275,33,150,true)+tank(45,135,-30,true)+tank(275,135,-150,true);

const arenaLessons = [
    ['The arena','Pick one of five tanks',group,'You drive the tank you choose. Four bots take the other tanks. Each new round starts in a different maze.'],
    ['Movement','Find a way out',tank(70,78,0)+line('M94 78H230V26')+keys('W A S D   /   ← ↑ ↓ →'),'Use WASD or the arrows to drive. On a phone, use the joystick. Leave room to reverse when a shot comes down the corridor.'],
    ['Fire','One hit knocks a tank out',tank(52,70,0)+line('M80 70H243')+tank(268,70,180,true)+keys('K   /   C   /   FIRE'),'Face your target and press K or C, or tap FIRE. Wait for the reload. If the barrel touches a wall, back up first.'],
    ['Ricochets','Shoot around cover',bankShot,'An ordinary shot bounces once. It disappears when it hits a second wall. Watch where enemy shots bounce before moving into an open lane.'],
    ['Power-ups','Grab a five-second boost',tank(54,70,0)+line('M83 70H136')+'<rect x="137" y="47" width="46" height="46" rx="7" fill="#ffca49"/><path d="M145 55L175 85M145 85L175 55" stroke="#82532d" stroke-width="5"/>'+keys('15 s   ·   30 s   ·   50 s'),'Drive over a crate for stealth, shots that pass through walls or invincibility with faster shots. Crates drop at the three times shown.'],
    ['How to win','Be the last tank standing',tank(160,72,-35)+'<circle cx="160" cy="72" r="42" fill="none" stroke="#4ce4a1" stroke-width="3"/>'+keys('1 survivor · 10 rounds'),'Stay alive until all four opponents are out. You can win without landing the final hit. In a ten-round series, aim for the most round wins.'],
  ];

function setup(mode: 'arena' | 'puzzle') {
  const opener = document.getElementById('howPlay')!;
  if (new Date().getMonth() === 11) {
    const heading = document.querySelector(mode === 'arena' ? '.logo-ai' : '.one-shot h1');
    heading?.classList.add('christmas-title');
  }
  return opener;
}

export function bindArenaGuide() {
  const opener = setup('arena');
  function open() {
    if (document.querySelector('.play-guide')) return;
    const slides = arenaLessons.map(([topic,heading,art,body],i) => {
      const [category,title,text] = phrase('arena'+i,[topic,heading,body].join('~')).split('~');
      return [category,title,art.replace('FIRE',t('FIRE')).replace('1 survivor · 10 rounds',t('1 survivor · 10 rounds')),text];
    });
    const dialog = document.createElement('dialog');
    dialog.className = 'play-guide';
    dialog.setAttribute('aria-label',t('How to play'));
    dialog.innerHTML = `<header>${t('How to play')} · ${t('Arena')}<span></span><button aria-label="${t('Close')}">×</button></header>
      <section aria-live="polite"></section>
      <footer><button>${t('← Back')}</button><div></div><button>${t('Next →')}</button></footer>
      <a href="./contact">${t('Send feedback')}</a>`;
    if (IS_PORTAL) dialog.querySelector('a')?.remove();
    const [close, back, next] = dialog.querySelectorAll('button');
    const dots = dialog.querySelector('footer div')!;
    let step = 0;
    function show(index: number) {
      step = index;
      const [topic,title,art,body] = slides[step];
      dialog.querySelector('header span')!.textContent = `${step+1} / ${slides.length}`;
      dialog.querySelector('section')!.innerHTML = `<b>${topic}</b><h2>${title}</h2>
        <svg aria-hidden="true" viewBox="0 0 320 170">${art}</svg><p>${body}</p>`;
      back.disabled = step===0;
      next.textContent = step===slides.length-1 ? t('Play →') : t('Next →');
      [...dots.children].forEach((dot,i) => dot.setAttribute('aria-current',String(i===step)));
    }
    slides.forEach(([topic],i) => {
      const dot = document.createElement('button');
      dot.setAttribute('aria-label',topic);
      dot.onclick = () => show(i);
      dots.append(dot);
    });
    close.onclick = () => void dismissPopup(dialog);
    back.onclick = () => show(step-1);
    next.onclick = () => step===slides.length-1 ? void dismissPopup(dialog) : show(step+1);
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
        e.preventDefault();
        show(Math.max(0,Math.min(slides.length-1,step+(e.key==='ArrowLeft'?-1:1))));
      }
    };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    show(0);
    showPopup(dialog);
    next.focus({preventScroll:true});
    trackEvent('arena_guide_open');
  }
  opener.onclick = open;
}

export function bindPuzzleGuide() {
  const opener = setup('puzzle');
  const seen = new Set<string>();
  const rules = document.querySelectorAll<HTMLElement>('#rules [data-level]');
  return (p: Puzzle, slug: string) => {
    const key = 'ata.guide.puzzle.' + slug;
    for (const rule of rules) rule.hidden = rule.dataset.level !== slug;
    const goal = document.querySelector('#rules [data-level]:not([hidden]) p')!;
    document.getElementById('daily-goal')!.textContent = goal.textContent;
    function open() {
      if (document.querySelector('.play-guide')) return;
      const walls = p.walls.slice(4).map(({x,y,w,h}) =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#41577d" stroke="#8197ba" stroke-width="2"/>`).join('');
      const dialog = document.createElement('dialog');
      dialog.className = 'play-guide level-guide';
      dialog.setAttribute('aria-labelledby','level-title');
      dialog.setAttribute('aria-describedby','level-goal');
      dialog.innerHTML = `<header>${t('How to play')}<button aria-label="${t('Close')}">×</button></header>
        <section><h2 id="level-title">${t(p.title)}</h2>
          <svg aria-hidden="true" viewBox="0 0 600 400">${walls}${tank(...p.start,-45)}
          ${p.targets.map(([x,y])=>tank(x,y,135,true)).join('')}</svg>
          <p id="level-goal"></p></section>
        <footer><button>${t('Play →')}</button></footer>`;
      dialog.querySelector('p')!.textContent = goal.textContent;
      for (const button of dialog.querySelectorAll('button')) button.onclick = () => void dismissPopup(dialog);
      dialog.onkeydown = e => e.stopPropagation();
      dialog.onclose = () => {
        dialog.remove();
        document.querySelector<HTMLButtonElement>('.os-controls .os-fire')?.focus({preventScroll:true});
      };
      document.body.append(dialog);
      showPopup(dialog);
      dialog.querySelector<HTMLButtonElement>('footer button')!.focus({preventScroll:true});
      seen.add(key);
      try { localStorage.setItem(key,'seen'); } catch { /* Use the in-memory record. */ }
      trackEvent('one_shot_guide_open');
    }
    opener.onclick = open;
    try { if (localStorage.getItem(key) === 'seen') seen.add(key); } catch { /* Storage unavailable. */ }
    if (!seen.has(key)) open();
  };
}
