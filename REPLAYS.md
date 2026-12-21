# Kill cam and highlights

The website saves three types of replay. Kills and final-duel deaths (exactly two tanks alive immediately before impact) keep up to three seconds of snapshots. Wins keep the entire round at game speed, including victories with no player kills. A win is one additional replay alongside any individual highlights. Recording starts when the countdown ends. No replay dialog opens automatically.

All types share a 24-item browser history. Short clips and win previews live in localStorage. The full v2 win payload lives in IndexedDB, gzip compressed where supported. The preview is for listing only. Load the original with readVictory before playback, sharing or export. Eviction and removal clear both stores.

The portal build skips capture. The guide at /kill-cam loads a real simulated clip from public/ricochet.json. The gallery at /replays reads local clips, while /replays?id=… additionally fetches one shared clip.

## Deployment

Apply migrations/0006_replays.sql to the existing D1 database bound as DB before publishing the website Worker. Keep the Worker in front of static assets for /api/replays. Local Vite dev and preview automatically apply the migration to local SQLite. No additional binding or video storage is required.

Opening a local replay creates a share link automatically. The browser reuses the link until expiry. Treat links as public to anyone who knows the URL. The Worker accepts at most 128 KiB for short clips or 4 MiB of JSON for a full round posted to /api/replays?kind=win and 20 successful shares per hourly window per address (daily bucket rotation at UTC midnight). D1 stores full rounds as gzip with Base64 encoding in the existing payload column, capped at 1,500,000 encoded characters. Reads expire after 30 days. Each successful upload removes up to 50 expired rows. If uploads stop, expired rows remain inaccessible until cleanup runs again. Shared clips are client-provided and must never count toward scores.

## Compatibility and verification

Both the v1 highlight and v2 victory formats in src/replay.ts rely on the current model order, power order, maze generator and world geometry. Keep both decoders and these mappings stable if the game changes. Update server validation and the demo fixture when adding a new schema. Video uses a local canvas stream and MediaRecorder, prefers MP4 and falls back to WebM. Export requires keeping the tab visible.

Run node --test scripts/*.test.mjs and npm run build. To smoke test, lose a final duel, open Kill cam, seek, close and resume. Open My highlights, share a clip and load its link in another browser profile. Download a highlight and check that both passes show the same hit. Win a round and verify that Full round opens on demand, appears in Wins and downloads once at its original duration.
