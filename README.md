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

### Gameplay events

The Worker build reads the public ID `G-ZNXTCCG4LN` from `.env.worker`. Set an empty VITE_GA_ID in the build environment to disable GA4. Keep enhanced measurement off for this stream. Confirm delivery in GA4 Realtime after an authorized release.

Call `trackEvent` in `src/events.ts` for game actions. GA4 and PVUV receive these events only after opt-in. The regional cookieless mode counts visits only. Replay and invitation pages load no provider scripts. For opted-in visitors, up to 40 sanitized events wait in session storage for the next eligible page in that tab. Closing the tab can lose those events. Deferred events have the receiving page's context. Never send names, raw URLs, IDs or tokens as gameplay fields.

| Event | Trigger | Fields |
| --- | --- | --- |
| tank_select | Tank card selection | tank |
| game_start | First countdown of a series, including a restart | tank, difficulty |
| round_end | Player round resolved | tank, difficulty, round_number, outcome, kills |
| series_complete | Last round resolved | tank, difficulty, wins |
| highlights_click | Click a link to the library on an instrumented page | — |
| highlights_open | Library opens without a shared ID, including direct visits | — |
| kill_cam_play, kill_replay_play, victory_play | Local death, kill or victory playback starts, excluding demos | clip_type |
| replay_share | Social or copy button pressed, regardless of completion | clip_type, method |
| shared_replay_view | Shared clip loaded and playback started | clip_type |
| replay_download | Video export succeeded | clip_type |
| revive_invite | Invite creation succeeded. The current UI has no creation button | tank, round_number |
| revive_claim | First successful claim | — |
| leaderboard_open | Rankings page with analytics enabled | — |
| my_stats_click | Records or My Stats button pressed on tank selection | — |
| settings_open | Settings opened | — |

Use game_start → round_end → series_complete for the play funnel. Review highlights_click → highlights_open → playback → replay_share separately. Shared views measure reach and cannot be attributed to individual shares. The six event dimensions are tank, difficulty, round_number, outcome, clip_type and method. Sum kills across rounds and wins across completed series.

### One Shot

Apply 0008_player_renames.sql before deploying player renames. The dev server applies migrations/0009_one_shot.sql automatically. On a Workers Builds release, the One Shot API also initializes the table and index if the table is missing.
Open /one-shot on the website. Seven boards rotate Monday to Sunday at UTC midnight.
Daily angles stay in this browser. The community chart counts distinct per-board browser keys from the first shot. Scores are self-reported. Daily ties share rank.
Run `node --import tsx --test scripts/puzzles.test.mjs` to check the routes.

Tutorial opens are tracked as arena_guide_open and one_shot_guide_open.
Events include one_shot_open, one_shot_fire (attempt), one_shot_complete (attempt, outcome),
one_shot_share (method). No angles or identifiers go to analytics.

### Localized game pages

The Vite plugin in scripts/i18n.mjs renders the two games at /es/, /pt-br/, /ko/ and /zh/ and the corresponding one-shot, replays, kill-cam and ai-tank-rankings paths, both in development and in the static build. English stays at the root. The language dictionaries in locales/{en,es,pt-br,ko,zh}.json share the same keys. Lesson fields use ~ between topic, heading and body. The common footer is inserted at the site-footer marker. The standalone public/404.html has a copy checked by the locale tests.

One Shot offers one board per UTC day. All languages share gameplay records, dates and leaderboards.
