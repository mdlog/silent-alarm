"""Narration: one MP3 per beat (edge-tts, en-US-AndrewNeural) plus the time of every written word, so build.py can
hold each clip to its narration and captions.py can time cues. Adapted from the mezodot pipeline.

    <venv>/bin/python video/tts.py [rate]
"""

import asyncio
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

import edge_tts

VIDEO = Path(__file__).resolve().parent
OUT = VIDEO / "out"
TTS = OUT / "tts"
VOICE = "en-US-AndrewNeural"
FFPROBE = Path.home() / ".local/bin/ffprobe"


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


async def synth(text: str, rate: str, mp3: Path) -> list[dict]:
    com = edge_tts.Communicate(text, VOICE, rate=rate, boundary="WordBoundary")
    words = []
    with mp3.open("wb") as f:
        async for chunk in com.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 1e7
                words.append({"w": chunk["text"], "s": start, "e": start + chunk["duration"] / 1e7})
    return words


def align(written: list[str], bounds: list[dict]) -> list[dict]:
    """Each written word gets the time of the spoken word it matches; unmatched ones take a neighbour's."""
    a = [norm(w) for w in written]
    b = [norm(x["w"]) for x in bounds]
    at: list[int | None] = [None] * len(a)
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            at[blk.a + k] = blk.b + k
    out = []
    for i, w in enumerate(written):
        j = at[i]
        if j is None:
            prev = next((at[k] for k in range(i - 1, -1, -1) if at[k] is not None), None)
            nxt = next((at[k] for k in range(i + 1, len(at)) if at[k] is not None), None)
            j = prev if prev is not None else nxt
        out.append({"w": w, "s": round(bounds[j]["s"], 3), "e": round(bounds[j]["e"], 3)})
    return out


def duration(mp3: Path) -> float:
    out = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp3)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


async def main(rate: str) -> None:
    TTS.mkdir(parents=True, exist_ok=True)
    beats = json.loads((VIDEO / "narration.json").read_text())
    total = 0.0
    for b in beats:
        mp3 = TTS / f"{b['id']}.mp3"
        bounds = await synth(b["text"], rate, mp3)
        dur = duration(mp3)
        words = align(b["text"].split(), bounds)
        (TTS / f"{b['id']}.json").write_text(json.dumps({"id": b["id"], "rate": rate, "duration": dur, "tokens": words}, indent=1))
        total += dur
        print(f"  {b['id']:9s} {dur:5.1f}s  {len(words)} words")
    print(f"narration total {total:.1f}s at {rate}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "+0%"))
