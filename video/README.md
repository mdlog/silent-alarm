# Demo video pipeline

Builds `out/silent-alarm-demo.mp4` (1080p30, about 2:44) from one real on-chain run. Nothing on screen is mocked.

1. `out/raw/take2.mkv`: an `ffmpeg x11grab` screen recording of one take on Midnight Preview: a new vault from the
   setup wizard (guardian key and PINs, policy, deploy and first deposit, activation) through a normal and a duress
   withdrawal, a refused clawback, the duress clawback and the sweep. Every 1AM approval was clicked by a person; the
   PIN digits were blurred live in the page. Event times are in `out/raw/take2.events.json`.
2. `find-txs.py <deployTx> <lastTx>` lists the take's transactions from the Preview indexer (`out/txs.json`);
   `chainview.mjs` decodes the public ledger at the duress withdrawal's block (`out/chainview.json`). Run it from `app/`:
   `npx vite-node ../video/chainview.mjs <vault> <height> <normalTx> <duressTx>`.
3. `cards.mjs` renders the stills (hook, the two frames, chain cards, harness before/after, outro) with headless Chromium.
4. `judges-rec.mjs` films `/judges` headless (needs the dev server on :5173).
5. Narration: `narration.json`, voiced in the ElevenLabs web app (voice "Brian - Deep, Resonant and Comforting",
   Eleven v4), one MP3 per beat downloaded into `out/tts-el/<beat>.mp3`. `align.py` (run with a Python that has
   faster-whisper) times every written word locally and writes `out/tts/`. `tts.py` is the edge-tts fallback.
6. `build.py` cuts the take per beat. The narration is the clock: each fast-forward ends on its anchor phrase, and its
   speed is shown on screen. `captions.py` writes the burned-in ASS captions and the SRT; `youtube.py` writes `youtube.md`.
7. Final encode (captions burned in, loudness to -14 LUFS):

```sh
cd video/out && ffmpeg -i joined.mp4 -vf "ass=captions.ass" -af "loudnorm=I=-14:TP=-1.5:LRA=11" \
  -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -movflags +faststart silent-alarm-demo.mp4
```

`out/` (the recordings, the MP4, the intermediates) is not committed.
