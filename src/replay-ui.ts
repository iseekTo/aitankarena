import { t as tr, phrase } from './i18n';
import { dismissPopup, showPopup } from './popup';
import { trackEvent } from './events';
import { channelButtons } from './share';
import { category, replayKeys, clock, distance, matchup, title, type Replay } from './replay';
import { ReplayScene, exportVideo, videoType } from './replay-render';
import './replay.css';

function sharing(panel: HTMLElement, clip: Replay, url: string, signal: AbortSignal) {
  const input = panel.querySelector('input')!;
  const copy = panel.querySelector('button')!;
  const feedback = panel.querySelector('output')!;
  const key = replayKeys.get(clip);
  const base = new URL('./replays?id=',location.href).href;
  if (!url && key) {
    try {
      const saved = JSON.parse(localStorage.getItem('link:' + key) || 'null');
      if (saved?.expires > Date.now() && /^[a-f0-9]{32}$/.test(saved.id)) url = base + saved.id;
    } catch { /* Storage may be unavailable. */ }
  }
  input.value = url;
  input.onclick = () => input.select();
  let pending: Promise<string> | undefined;
  async function createLink() {
    input.placeholder = tr('Creating link…');
    try {
      const res = await fetch(clip.v === 2 ? '/api/replays?kind=win' : '/api/replays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(clip),
        signal,
      });
      if (!res.ok)
        throw Error(res.status === 429 ? 'Too many shares. Try again in an hour.' : 'Could not create link.');
      const { id } = await res.json();
      url = base + id;
      if (key) {
        try {
          const expires = Date.now() + 30 * 86400000 - 60000;
          localStorage.setItem('link:' + key, JSON.stringify({ id, expires }));
        } catch { /* The generated URL is still usable in this player. */ }
      }
      input.value = url;
      return url;
    } catch (error) {
      input.placeholder = tr('Click Copy to retry');
      feedback.textContent =
        error instanceof Error && error.message.startsWith('Too many')
          ? tr(error.message)
          : tr('Could not create link. Please try again.');
      return '';
    } finally {
      pending = undefined;
    }
  }
  function getLink() {
    return (pending ??= createLink());
  }
  if (!url) void getLink();
  const channels = channelButtons(async (destination, method) => {
    trackEvent('replay_share', { clip_type: category(clip), method });
    feedback.textContent = '';
    if (url) {
      window.open(destination(url), '_blank', 'noopener,noreferrer');
      return;
    }
    // Reserve a tab during the click, before waiting for the upload.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    const link = await getLink();
    if (!link) tab?.close();
    else if (tab && !tab.closed) tab.location.replace(destination(link));
    else feedback.textContent = tr('Link ready. Select a channel again or copy the link.');
  });
  panel.querySelector('.reel-share-heading')!.after(channels);
  let reset = 0;
  copy.onclick = async () => {
    trackEvent('replay_share', { clip_type: category(clip), method: 'copy' });
    clearTimeout(reset);
    feedback.textContent = '';
    copy.disabled = true;
    try {
      const link = url || (await getLink());
      if (!link) return;
      await navigator.clipboard.writeText(link);
      copy.textContent = tr('Copied!');
      reset = window.setTimeout(() => {
        copy.textContent = tr('Copy');
      }, 2000);
    } catch {
      input.focus();
      input.select();
      feedback.textContent = tr('Link selected. Copy it using your device controls.');
    } finally {
      copy.disabled = false;
    }
  };
}

export function player(root: HTMLElement, clip: Replay, demo = false, sharedUrl = '') {
  const controller = new AbortController();
  const scene = new ReplayScene(clip);
  root.classList.add('reel');
  root.innerHTML = `<div class="reel-info"><strong></strong><span></span></div>
    <div class="reel-screen"></div>
    <div class="reel-controls"><input aria-label="${tr('Replay position')}" type="range" min="0" max="1000" value="0"><small></small><button>${tr('Play')}</button><button aria-label="${tr('Download video')}">${tr('Download')}</button></div>
    <output aria-live="polite"></output>
    <div class="reel-share">
      <div class="reel-share-heading">${tr('Share to')} <a href="./replays" target="_blank" rel="noopener">${tr('My highlights')}</a></div>
      <div class="reel-url"><input readonly aria-label="${tr('Replay link')}" placeholder="${tr('Creating link…')}"><button>${tr('Copy')}</button></div>
      <output aria-live="polite"></output>
    </div>`;
  root.querySelector('strong')!.textContent = tr(title(clip));
  root.querySelector('span')!.textContent = clip.v===2 ? matchup(clip).split(' · ')[0]+' · '+phrase('eliminations',matchup(clip).split(' · ')[1],clip.kills) : matchup(clip);
  const duration = clip.v === 2 ? scene.duration : 4000;
  const info = root.querySelector('small')!;
  if (clip.v === 1) info.textContent = (clip.via ? tr('1 bounce')+' · ' : '') + distance(clip) + ' px';
  root.querySelector('.reel-screen')!.append(scene.canvas);
  const [play, download] = root.querySelectorAll('.reel-controls button') as NodeListOf<HTMLButtonElement>;
  const range = root.querySelector('input')!,
    status = root.querySelector('output')!;
  let raf = 0,
    start = 0,
    progress = 0;
  function updatePosition(p: number) {
    progress = p;
    range.value = String(Math.round(p * 1000));
    range.style.setProperty('--played', p * 100 + '%');
    if (clip.v === 2) info.textContent = clock(p * duration) + ' / ' + clock(duration);
  }
  function seek(p: number) {
    scene.draw(p);
    updatePosition(p);
  }
  function pause() {
    cancelAnimationFrame(raf);
    raf = 0;
    play.textContent = progress >= 1 ? tr('Replay') : tr('Play');
  }
  function tick(now: number) {
    if (controller.signal.aborted) return;
    seek(Math.max(0, Math.min(1, (now - start) / duration)));
    if (progress < 1) raf = requestAnimationFrame(tick);
    else pause();
  }
  function run() {
    if (progress >= 1) seek(0);
    start = performance.now() - progress * duration;
    play.textContent = tr('Pause');
    raf = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    raf ? pause() : run();
  };
  range.oninput = () => {
    pause();
    seek(Number(range.value) / 1000);
  };
  if (!videoType()) {
    download.disabled = true;
    download.title = tr('Video export is unavailable in this browser');
  }
  download.onclick = async () => {
    pause();
    play.disabled = download.disabled = range.disabled = true;
    status.textContent =
      clip.v === 2
        ? phrase('recording','Recording the full round (' + clock(duration) + '). Keep this tab open.',clock(duration))
        : phrase('recording','Recording 7 seconds. Keep this tab open.','7 s');
    try {
      await exportVideo(scene, controller.signal, updatePosition);
      trackEvent('replay_download', { clip_type: category(clip) });
      status.textContent = tr('Video ready. Check your downloads.');
    } catch {
      status.textContent = tr('Recording interrupted. Keep the page visible and try again.');
    } finally {
      play.disabled = download.disabled = range.disabled = false;
      seek(1);
      pause();
    }
  };
  const panel = root.querySelector<HTMLElement>('.reel-share')!;
  if (demo) {
    panel.remove();
    download.remove();
  } else {
    if (document.getElementById('collection')) panel.querySelector('a')!.remove();
    sharing(panel, clip, sharedUrl, controller.signal);
  }
  seek(1);
  pause();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches || !demo) run();
  if (!demo) {
    const clip_type = category(clip);
    const plays = { wins: 'victory_play', deaths: 'kill_cam_play', kills: 'kill_replay_play' } as const;
    trackEvent(sharedUrl ? 'shared_replay_view' : plays[clip_type], { clip_type });
  }
  return () => {
    pause();
    controller.abort();
  };
}

export function watch(clip: Replay, onClose: () => void) {
  const dialog = document.createElement('dialog');
  dialog.className = 'reel-dialog';
  dialog.innerHTML = `<button class="reel-close">${tr('Close')}</button><section></section>`;
  document.body.append(dialog);
  const close = dialog.querySelector('button')!;
  close.onclick = () => void dismissPopup(dialog);
  const stop = player(dialog.querySelector('section')!, clip);
  dialog.onclose = () => {
    stop();
    dialog.remove();
    onClose();
  };
  showPopup(dialog);
  return dialog;
}
