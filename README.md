# AI Tank Arena

Ricochet tank battle — pick GPT / Claude / DeepSeek / Gemini and fight the other three bots. Spec: `tank_arena.md`.

```bash
npm install
npm run dev                # http://localhost:5173
npm run build              # static site → dist/ (aitankarena.com)
npm run build:crazygames   # portal build → dist-crazygames/ (no comments board)
npm run sim -- 40 normal slow   # headless AI-vs-AI balance run: rounds, difficulty, bullet speed
```

## Layout

| File | What |
| --- | --- |
| `src/config.ts` | All tunable numbers + roster (names/colours are data, swappable for a portal build) |
| `src/game.ts` | Deterministic fixed-step simulation (tanks, bullets, rounds, effects) |
| `src/ai.ts` | Bot brain: bullet-path prediction & evasion planner, ricochet aim scan, nav/goal choice, personalities, difficulty, perception model |
| `src/physics.ts` | Continuous ray casting (no wall tunnelling), shared by sim and AI prediction |
| `src/maze.ts` / `src/nav.ts` | 7×5 maze generation + fair spawns / AI path grid |
| `src/render.ts` | Canvas renderer |
| `src/audio.ts` | Synthesised SFX (WebAudio, no audio assets) |
| `src/main.ts` | Screens, HUD, modals, input wiring, series/stats flow |
| `src/comments.ts` | Comment board (localStorage for now, `CommentStore` interface for a real backend) |
| `src/platform.ts` | CrazyGames SDK seam (no-ops for now) |
| [Replays](REPLAYS.md) | Kill cam, highlights, video export and D1 setup |

## Traffic reporting

Apply `migrations/0007_daily_page_requests.sql` to D1 before shipping the page counter. Workers Builds does not run migrations. The counter uses one background D1 write per eligible HTML request. It deliberately counts requests including reloads and possible bots, not people. Do not add these totals to PVUV. Read them separately with

```sql
SELECT day, page, requests FROM daily_page_requests ORDER BY day DESC, requests DESC;
```

The optional analytics policy uses Cloudflare country metadata in `functions/traffic.js`. Review the cookieless market list before rollout. Missing locations require opt-in. Browser privacy signals and saved refusals disable third-party analytics. The query-free public pages are eligible for optional analytics. Replay pages and invite links are excluded.
