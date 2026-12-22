import confetti from 'canvas-confetti';
import { reportShot } from './shot-stats';
import { dayNumber, puzzleIndex, puzzles, shoot } from './puzzles';
import { tankIcon } from './icons';
import { trackEvent } from './events';
import { Sfx } from './audio';
import { t, phrase, homePath } from './i18n';

import { read, saveBook } from './shot-records';
import { bindPuzzleGuide } from './guide';
import { loadSettings } from './storage';

const labels = [t('Miss'), phrase('Close shot','Close'), t('So close!'), t('Hit!')];
const colors = ['var(--miss)','var(--close)','var(--near)','var(--ok)'];
const difficulties = ['Easy','Easy','Medium','Medium','Tricky','Hard','Expert'];
const tiles = ['🟥','🟧','🟨','🟩'];
const slug = (name: string) => name.toLowerCase().replaceAll(' ','-');
const green = {color:'#44e6a0', dark:'#127656', light:'#bcffe1'};
const red = {color:'#ff625c', dark:'#a12e36', light:'#ffbab1'};

const settings = loadSettings();
const sfx = new Sfx(settings.volume, settings.muted, settings.musicVolume, false);
const presentLevel = bindPuzzleGuide();

function startPuzzle() {
  const box = document.querySelector<HTMLElement>('.one-shot')!;
  const get = <T extends HTMLElement = HTMLElement>(sel: string) => box.querySelector<T>(sel)!;
  const svg = box.querySelector('svg')!;
  const status = get('.os-status');
  const controls = get('.os-controls');
  const day = dayNumber();
  const today = puzzleIndex(day);
  let book = read();
  const readAngles = () => Array.isArray(book[day]) ? book[day].filter(Number.isFinite).slice(0,5) : [];
  const p = puzzles[today];
  let angles: number[] = [], angle = 0, busy = false, selected = -1;
  let shots: ReturnType<typeof shoot>[] = [];
  const won = () => shots.at(-1)?.grade === 3;
  const done = () => won() || shots.length >= 5;
  const board = 'daily-'+day;
  const resultsPanel = document.querySelector<HTMLElement>('.os-stats')!;
  function updateStats(score: number | null) {
    // Each request owns its view so a late response cannot replace a newer board.
    const view = document.createElement('div');
    resultsPanel.replaceChildren(view);
    void reportShot(board,score,view);
  }
  function load() {
    box.querySelector('.os-copy')?.remove();
    angles = readAngles();
    shots = angles.map(a => shoot(p,a));
    angle = angles.at(-1) ?? 0;
    selected = -1;
    render();
    presentLevel(p,slug(p.title));
    updateStats(done() ? (won() ? shots.length : 0) : null);
  }
  function draw() {
    const [x,y] = p.start;
    svg.setAttribute('aria-label',t(p.title) + '. ' + t('Drag to aim from the green tank at red.'));
    svg.innerHTML = `
      <defs>
        <pattern id="osGrid" width="25" height="25" patternUnits="userSpaceOnUse">
          <path d="M0 25V0H25" fill="none" stroke="#263651" stroke-width="1"/>
          <circle r="2" fill="#465978"/>
        </pattern>
        <pattern id="osSteel" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="20" height="20" fill="#384c70"/><rect width="7" height="20" fill="#41557a"/>
        </pattern>
      </defs>
      <rect width="600" height="400" fill="url(#osGrid)"/>
      ${p.walls.slice(4).map(w => `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="3" fill="url(#osSteel)" stroke="#8096b7" stroke-width="2"/>`).join('')}
      ${shots.map((s,i) => `<polyline points="${s.path.join(' ')}" fill="none" stroke="${colors[s.grade]}" stroke-width="3" stroke-dasharray="7 6" opacity="${selected === i || selected < 0 && i===shots.length-1 ? .95 : .22}"/>`).join('')}
      ${p.targets.map(([tx,ty]) => `<g transform="translate(${tx} ${ty})">
        <circle r="28" fill="#ff5c551b" stroke="#ff736e" stroke-width="2" stroke-dasharray="10 5"/>
        <g transform="rotate(225) translate(-20 -27)">${tankIcon(red,40)}</g></g>`).join('')}
      <g transform="translate(${x} ${y})"><circle r="28" fill="#40ff931b" stroke="#44e6a0" stroke-width="2"/>
        <g id="osAim"><path d="M32 0H82" stroke="#ffdc68" stroke-width="3" stroke-dasharray="6 5"/>
        <path d="M78 -5L85 0L78 5" fill="none" stroke="#ffdc68" stroke-width="3"/>
        <g transform="rotate(90) translate(-20 -27)">${tankIcon(green,40)}</g></g>
      </g>`;
    aim(angle);
  }
  function aim(a: number) {
    angle = (Math.round(a*10)+3600)%3600/10;
    svg.querySelector('#osAim')!.setAttribute('transform',`rotate(${angle})`);
    const dial = get('output');
    const value = angle.toFixed(1)+'°';
    if (dial.textContent !== value && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dial.getAnimations().forEach(animation => animation.cancel());
      dial.animate([{color:'var(--accent)'}, {color:'var(--text)'}], 150);
    }
    dial.textContent = value;
  }
  function render() {
    get('.os-level strong').textContent = t('Today')+' · '+t(p.title);
    get('.os-level b').textContent = t(difficulties[today]);
    const last = shots.at(-1);
    status.textContent = won() ? phrase('solved',`Solved in ${shots.length} / 5`,shots.length) : done() ? t('Out of tries. Watch the solution below.') :
      (last ? (last.hits.size ? t('One of two!') : labels[last.grade])+' · ' : '') +
      (p.targets.length === 2 ? t('Hit both reds') : t('Hit red'))+' · '+(p.limit===1?t('1 bounce'):phrase('bounceLimit',`Up to ${p.limit} bounces`,p.limit));
    const row = get('.os-history');
    row.replaceChildren();
    for (let i=0;i<5;i++) {
      const b = document.createElement('button');
      b.disabled = !shots[i];
      b.textContent = shots[i] ? angles[i]+'°' : String(i+1);
      if (shots[i]) {
        b.style.color = colors[shots[i].grade];
        b.title = labels[shots[i].grade]+' · '+t('Review trajectory');
        if (i===selected) b.className='chosen';
        b.onclick = () => {
          if (busy) return;
          selected = i;
          angle = angles[i];
          render();
        };
      }
      row.append(b);
    }
    controls.hidden = done();
    box.querySelector('.os-results')?.remove();
    if (done()) {
      const results = document.createElement('div');
      results.className = 'os-results';
      const action = (label: string, run: () => void) => {
        const button = document.createElement('button');
        button.textContent = t(label);
        button.onclick = () => { if (!busy) run(); };
        results.append(button);
        return button;
      };
      action(won() ? 'Replay' : 'Solution', () => play(won() ? angles.at(-1)! : p.answer, true));
      action('Share result',share).className = 'os-fire';
      controls.after(results);
    }
    draw();
    tick();
  }
  function tick() {
    if (day !== dayNumber()) { location.reload(); return; }
    get('footer').textContent = !done() ? t('Drag to aim · Hold − / + or use arrow keys to turn') :
      t('Next puzzle in')+' '+new Date((day+1)*86400000-Date.now()).toISOString().slice(11,19)+' UTC';
  }
  async function share() {
    if (busy) return;
    const title = new Date(day*86400000).toISOString().slice(0,10);
    const url = location.origin+homePath+'one-shot';
    const text = `One Shot · ${title}\n${shots.map(s=>tiles[s.grade]).join('')}${'⬛'.repeat(5-shots.length)}\n${won()?shots.length:'X'}/5\n${url}`;
    try {
      await navigator.clipboard.writeText(text);
      trackEvent('one_shot_share',{method:'copy'});
      status.textContent = t('Result copied!');
    } catch {
      box.querySelector('.os-copy')?.remove();
      const copy = document.createElement('textarea');
      copy.className = 'os-copy';
      copy.setAttribute('aria-label',t('Copy your result'));
      copy.rows = 5;
      copy.readOnly = true;
      copy.value = text;
      get('.os-results').after(copy);
      copy.select();
    }
  }
  function play(a: number, replay = false) {
    if (busy || (!replay && done())) return;
    if (day !== dayNumber()) return tick();
    if (!replay) {
      book = read();
      if (JSON.stringify(book[day] ?? []) !== JSON.stringify(angles)) return load();
      book[day] = [...angles,a];
      saveBook(book);
      trackEvent('one_shot_fire',{attempt:angles.length+1});
    }
    const shot = shoot(p,a);
    if (!replay && !angles.length) updateStats(0);
    stopHold();
    busy = true;
    get<HTMLButtonElement>('.os-controls .os-fire').disabled = true;
    sfx.unlock();
    sfx.fire(0,true);
    if (replay) draw();
    aim(a);
    const trail = document.createElementNS(svg.namespaceURI!,'polyline') as SVGPolylineElement;
    trail.setAttribute('points',shot.path.join(' '));
    trail.setAttribute('fill','none');
    trail.setAttribute('stroke','var(--aim)');
    trail.setAttribute('stroke-width','4');
    const bullet = document.createElementNS('http://www.w3.org/2000/svg','circle');
    bullet.setAttribute('r','6');
    bullet.setAttribute('fill','var(--bullet)');
    svg.append(trail,bullet);
    const length = trail.getTotalLength();
    trail.style.strokeDasharray = String(length);
    const start = performance.now();
    const frame = (time: number) => {
      const progress = Math.min(1,(time-start)/(length/(replay ? .55 : 1.1)));
      trail.style.strokeDashoffset = String(length*(1-progress));
      const pos = trail.getPointAtLength(length*progress);
      bullet.setAttribute('cx',String(pos.x));
      bullet.setAttribute('cy',String(pos.y));
      if (progress<1) { requestAnimationFrame(frame); return; }
      bullet.remove();
      if (shot.grade===3) {
        sfx.win(true);
        if (!replay && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const bounds = svg.getBoundingClientRect();
          for (const side of [0,1]) {
            void confetti({
              particleCount:68, angle:side ? 125 : 55, spread:64, startVelocity:43,
              ticks:175, gravity:1.05, scalar:.88, disableForReducedMotion:true,
              colors:['#ffc93c','#44e6a0','#ff625c','#7ccaff','#fff5de'],
              origin:{x:(side ? bounds.right : bounds.left)/innerWidth, y:Math.min(.95,bounds.bottom/innerHeight)},
            });
          }
        }
        for (const [x,y] of shot.hits) {
          const spark = document.createElementNS(svg.namespaceURI!,'circle');
          spark.setAttribute('cx',String(x));
          spark.setAttribute('cy',String(y));
          spark.setAttribute('r','33');
          spark.setAttribute('fill','#ffda63');
          svg.append(spark);
          spark.animate([{opacity:1},{opacity:0}],{duration:500,fill:'forwards'});
        }
      }
      if (!replay) {
        shots.push(shot);
        angles.push(a);
        selected = -1;
        if (done()) updateStats(won() ? shots.length : 0);
        if (done()) trackEvent('one_shot_complete',{attempt:angles.length,outcome:won()?'win':'loss'});
      }
      setTimeout(() => {
        busy = false;
        get<HTMLButtonElement>('.os-controls .os-fire').disabled = false;
        if (replay) status.textContent = t('Winning angle')+' · '+a+'°';
        else render();
      }, shot.grade===3 ? 550 : 100);
    };
    requestAnimationFrame(frame);
  }
  function point(e: PointerEvent) {
    if (busy || done()) return;
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('nav')) document.activeElement.blur();
    const r = svg.getBoundingClientRect();
    const x = (e.clientX-r.left)*600/r.width-p.start[0];
    const y = (e.clientY-r.top)*400/r.height-p.start[1];
    if (Math.hypot(x,y)>12) aim(Math.atan2(y,x)*180/Math.PI);
  }
  svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); point(e); };
  svg.onpointermove = e => { if (svg.hasPointerCapture(e.pointerId)) point(e); };
  function step(n: number) { if (!done()) aim(angle+n*.5); }
  let hold = 0;
  function stopHold() {
    clearTimeout(hold);
    hold = 0;
  }
  function turnButton(direction: number) {
    const button = get<HTMLButtonElement>(`[data-turn="${direction}"]`);
    button.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary || busy) return;
      stopHold();
      button.setPointerCapture(e.pointerId);
      step(direction);
      const repeat = () => {
        step(direction);
        hold = window.setTimeout(repeat, 55);
      };
      hold = window.setTimeout(repeat, 300);
    };
    button.onlostpointercapture = button.onpointerup = button.onpointercancel = stopHold;
    button.onclick = e => { if (e.detail === 0) step(direction); };
    button.oncontextmenu = e => e.preventDefault();
  }
  turnButton(-1);
  turnButton(1);
  window.addEventListener('blur', stopHold);
  document.addEventListener('visibilitychange', stopHold);
  get('.os-fire').onclick = () => play(angle);
  window.addEventListener('keydown', e => {
    if (done() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing ||
        document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input,select,textarea,[contenteditable],nav,summary,.site-foot')) return;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      step(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest?.('a')) {
      e.preventDefault();
      if (!e.repeat) play(angle);
    }
  });
  setInterval(tick,1000);
  trackEvent('one_shot_open');
  load();
  box.removeAttribute('aria-busy');
}
function clearOldMapLink() {
  const hash = location.hash.slice(1);
  if (/^practice-[1-7]$/.test(hash) || puzzles.some(p=>slug(p.title)===hash)) {
    history.replaceState(history.state,'',location.pathname+location.search);
  }
}
clearOldMapLink();
window.addEventListener('hashchange', clearOldMapLink);
startPuzzle();
