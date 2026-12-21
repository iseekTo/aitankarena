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
