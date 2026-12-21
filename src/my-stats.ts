import { MODEL_BY_ID, TABLE_ORDER } from './config';
import { tankIcon } from './icons';
import { loadStats } from './storage';

function render() {
  const stats = loadStats();
  const y = stats.you;
  const first = stats.firstWin;
  const summary = first ? `First win with ${MODEL_BY_ID[first.tank].name} in round ${first.round}.`
    : y.rounds ? 'Your all-time record.' : 'Play a round to start your record.';
  document.getElementById('summary')!.textContent = summary + ' Saved in this browser.';
  const metrics = {
    Rounds: y.rounds, Wins: y.wins, 'Win rate': y.rounds ? Math.round(100 * y.wins / y.rounds) + '%' : '—',
    Kills: y.kills, Deaths: y.deaths, 'Current streak': y.streak, 'Best streak': y.bestStreak,
    'Series won': `${stats.seriesWon}/${stats.series}`,
  };
  document.getElementById('personal')!.replaceChildren(...Object.entries(metrics).map(([label, value]) => {
    const cell = document.createElement('div');
    const key = document.createElement('dt');
    const figure = document.createElement('dd');
    key.textContent = label;
    figure.textContent = String(value);
    cell.append(key, figure);
    return cell;
  }));

  document.getElementById('arena-summary')!.textContent =
    `Includes you and the bots · ${stats.rounds} rounds · ${stats.draws} draws`;
  const max = Math.max(1, ...TABLE_ORDER.map(id => stats.modelWins[id]));
  document.getElementById('tank-wins')!.replaceChildren(...TABLE_ORDER.map(id => {
    const m = MODEL_BY_ID[id];
    const row = document.createElement('div');
    row.innerHTML = tankIcon(m, 28) + `<strong>${m.name}</strong><div class="track"><div></div></div><b></b>`;
    const wins = stats.modelWins[m.id];
    const bar = row.querySelector<HTMLElement>('.track div')!;
    bar.style.background = m.color;
    bar.style.width = 100 * wins / max + '%';
    row.querySelector('b')!.textContent = String(wins);
    return row;
  }));
}

window.addEventListener('pageshow', render);
window.addEventListener('storage', render);
