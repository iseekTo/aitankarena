import { t as tr, phrase, locale } from './i18n';
import { ICONS } from './icons';
import artUrl from './first-win.jpg';
import { cardBlob, SITE_URL, socialLinks } from './share';

import { MODELS, type ModelDef } from './config';
import type { FirstWin } from './storage';

// Repaint the blue armor in the tank sprite, preserving shading and gold highlights.
function paintArmor(c: CanvasRenderingContext2D, model: ModelDef) {
  if (model.id === 'deepseek') return;
  const pixels = c.getImageData(1250, 250, 650, 395);
  const rgb = [1, 3, 5].map(i => parseInt(model.color.slice(i, i + 2), 16));
  const low = Math.min(...rgb);
  const tint = rgb.map(v => (v - low) / (Math.max(...rgb) - low));
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (b < 48 || b <= g || b <= r) continue;
    const base = Math.min(r, g);
    const strength = Math.min(1, (b - g) / 24, (b - 48) / 45);
    for (let j = 0; j < 3; j++) {
      d[i + j] += strength * (base + (b - base) * tint[j] - d[i + j]);
    }
  }
  c.putImageData(pixels, 1250, 250);
}

function winText(round: number, name: string) {
  return `🏆 AI Tank Arena · ${name}\n` + (round === 1
    ? tr('First round, first win! Can you match that? 🏆')
    : locale!=='en' ? tr('firstRounds',round)+' '+tr('firstBeat',round) : `It took me ${round} rounds to finally win ONE game. 😭\nThese damn AI tanks are way too smart.\nCan you win in fewer rounds? 👀`);
}

export async function drawWin(canvas: HTMLCanvasElement, {round, tank}: FirstWin) {
  const model = MODELS.find(m => m.id === tank)!;
  const art = new Image();
  art.src = artUrl;
  const ready = await art.decode().then(() => true, () => false);
  await document.fonts.ready;
  canvas.width = 1920;
  canvas.height = 800;
  canvas.setAttribute('aria-label', `${tr('First win')} · ${tr('ROUND')} ${round} · ${model.name} · AI Tank Arena`);
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#071533';
  c.fillRect(0, 0, 1920, 800);
  if (ready) c.drawImage(art, 0, 0, 1920, 800);
  if (ready) paintArmor(c, model);
  const gold = '#ffd14b';
  function line(text: string, y: number, size: number, color: string, x = 116, width = 920) {
    c.save();
    c.translate(x, y);
    c.transform(1, 0, -0.14, 1, 0, 0);
    c.fillStyle = color;
    c.font = `${size}px "Russo One", "Arial Black", sans-serif`;
    c.fillText(text, 0, 0, width);
    c.restore();
  }
  line(tr('FIRST WIN!'), 258, 202, '#fff', 106, 886);
  line(round === 1 ? tr('On my first try!') : phrase('firstRounds',`It took me ${round} rounds.`,round), 393, 90, gold);
  line(tr('These AI tanks are way too smart.'), 528, 56, '#d7e4ff');
  c.fillStyle = '#ad9052';
  c.fillRect(116, 612, 940, 3);
  line('aitankarena.com', 698, 52, '#fff', 116, 442);
  line(round === 1 ? tr('Can you match it?') : phrase('firstBeat',`Can you beat ${round}?`,round), 698, 52, gold, 608, 454);
  return cardBlob(canvas);
}

export function shareWin(canvas: HTMLCanvasElement, { round, tank }: FirstWin, blob: Blob | null) {
  const text = winText(round, MODELS.find(m => m.id === tank)!.name);
  const caption = text + '\n\n' + SITE_URL;
  const body = document.createElement('div');
  body.className = 'share win-share';
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.className = 'share-card win-copy';
  copy.setAttribute('role', 'img');
  copy.setAttribute('aria-label', canvas.getAttribute('aria-label')!);
  copy.getContext('2d')!.drawImage(canvas, 0, 0);
  const hint = document.createElement('p');
  hint.className = 'share-hint';
  hint.setAttribute('role', 'status');
  function action(icon: string, label: string, onClick: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = icon;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.onclick = onClick;
    return button;
  }

  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      clearTimeout(hintTimer);
      hint.textContent = value === SITE_URL ? tr('Link copied!') : tr('Caption and link copied!');
      hintTimer = setTimeout(() => { hint.textContent = ''; }, 3000);
    } catch {
      clearTimeout(hintTimer);
      hint.textContent = value;
      const range = document.createRange();
      range.selectNodeContents(hint);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
  }

  const heading = document.createElement('div');
  heading.className = 'win-link-heading';
  const captionButton = action(ICONS.copy, tr('Copy text & link'), () => copyText(caption));
  captionButton.append(tr('Copy text & link'));
  const save = action(ICONS.download, tr('Save image'), () => {
    const link = document.createElement('a');
    link.download = 'ai-tank-first-win.png';
    link.href = blob ? URL.createObjectURL(blob) : copy.toDataURL();
    link.click();
    if (blob) setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  });
  heading.append(tr('Game link'), captionButton, save);

  const linkRow = document.createElement('div');
  linkRow.className = 'win-link';
  linkRow.append(SITE_URL, action(ICONS.copy, tr('Copy link'), () => copyText(SITE_URL)));

  const title = document.createElement('div');
  title.textContent = tr('Share to');
  const channels = socialLinks(text, SITE_URL, true);
  const file = blob && new File([blob], 'ai-tank-first-win.png', { type: 'image/png' });
  const data = file && { files: [file], text, url: SITE_URL };
  if (data && typeof navigator.share === 'function' && navigator.canShare?.(data)) {
    const native = action(ICONS.share, tr('Share with image'), async () => {
      hint.textContent = '';
      try { await navigator.share(data); }
      catch (error) {
        // A dismissed share sheet can also reject without an AbortError.
        if (!(error instanceof Error && error.name === 'AbortError')) {
          console.debug('System share dismissed or unavailable', error);
        }
      }
    });
    native.append(tr('More'));
    channels.append(native);
  }
  body.append(copy, heading, linkRow, hint, title, channels);
  return { body };
}
