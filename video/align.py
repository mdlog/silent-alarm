"""Word times for the ElevenLabs narration. The MP3s are generated and downloaded from the ElevenLabs web app
(voice "Brian - Deep, Resonant and Comforting", Eleven v4) into out/tts-el/<beat>.mp3; this transcribes each one
locally with faster-whisper (word timestamps) and gives every written word of narration.json the time of the spoken
word it matches. Writes out/tts/<beat>.mp3 and out/tts/<beat>.json in the shape tts.py writes, so build.py and
captions.py do not care which voice made them.

    <venv with faster-whisper>/bin/python video/align.py
"""

import difflib
import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

VIDEO = Path(__file__).resolve().parent
OUT = VIDEO / "out"
SRC = OUT / "tts-el"
TTS = OUT / "tts"
FFPROBE = Path.home() / ".local/bin/ffprobe"
FFMPEG = Path.home() / ".local/bin/ffmpeg"


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


def duration(mp3: Path) -> float:
    out = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp3)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


def pcm16k(mp3: Path) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(mp3), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def align(written: list[str], spoken: list[dict]) -> tuple[list[dict], float]:
    a = [norm(w) for w in written]
    b = [norm(x["w"]) for x in spoken]
    at: list[int | None] = [None] * len(a)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            at[blk.a + k] = blk.b + k
    out = []
    for i, w in enumerate(written):
        j = at[i]
        if j is None:
            prev = next((at[k] for k in range(i - 1, -1, -1) if at[k] is not None), None)
            nxt = next((at[k] for k in range(i + 1, len(at)) if at[k] is not None), None)
            j = prev if prev is not None else nxt
        out.append({"w": w, "s": round(spoken[j]["s"], 3), "e": round(spoken[j]["e"], 3)})
    return out, sum(x is not None for x in at) / len(at)


def main() -> None:
    model = WhisperModel("small", device="cpu", compute_type="int8")
    beats = json.loads((VIDEO / "narration.json").read_text())
    total = 0.0
    for b in beats:
        mp3 = SRC / f"{b['id']}.mp3"
        best = None
        for prompt in (b["text"], None):  # the script as a prompt helps spelling, but can make whisper skip speech
            segs, _ = model.transcribe(pcm16k(mp3), language="en", word_timestamps=True, initial_prompt=prompt, beam_size=5)
            spoken = [{"w": w.word.strip(), "s": w.start, "e": w.end} for s in segs for w in s.words]
            words, matched = align(b["text"].split(), spoken)
            if best is None or matched > best[2]:
                best = (spoken, words, matched)
            if matched >= 0.9:
                break
        spoken, words, matched = best
        dur = duration(mp3)
        shutil.copyfile(mp3, TTS / f"{b['id']}.mp3")
        (TTS / f"{b['id']}.json").write_text(json.dumps({"id": b["id"], "voice": "elevenlabs:brian:v4", "duration": dur, "tokens": words}, indent=1))
        heard = " ".join(x["w"] for x in spoken)
        total += dur
        print(f"  {b['id']:9s} {dur:5.1f}s  matched {matched:4.0%}  heard: {heard[:110]}")
    print(f"narration total {total:.1f}s")


if __name__ == "__main__":
    main()
