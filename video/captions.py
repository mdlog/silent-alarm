"""Burned-in captions (ASS) and an SRT for the upload, timed from the narration's word times and out/timeline.json,
plus a chip naming what is on screen and an "N× faster" chip over every fast-forward. Adapted from mezodot.

    python3 video/captions.py
"""

import json
from pathlib import Path

VIDEO = Path(__file__).resolve().parent
OUT = VIDEO / "out"
LEAD = 0.35
LINE = 46
MIN_CUE_S = 1.2
ENDS = (".", "?", "!", ":", ";")

HEADER = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Inter,44,&H00FFFFFF,&H00FFFFFF,&H3A1F2420,&H00000000,0,0,0,0,100,100,0,0,3,14,0,2,220,220,56,1
Style: Chip,DejaVu Sans Mono,22,&H00F4F2EC,&H00FFFFFF,&H3A1F2420,&H00000000,0,0,0,0,100,100,0,0,3,8,0,1,40,40,22,1
Style: Fast,DejaVu Sans Mono,28,&H00FFFFFF,&H00FFFFFF,&H202F3BC4,&H00000000,1,0,0,0,100,100,0,0,3,10,0,7,600,40,120,1
"""


def ass_time(s: float) -> str:
    cs = int(round(s * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def srt_time(s: float) -> str:
    ms = int(round(s * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def two_lines(words: list[str]) -> str:
    text = " ".join(words)
    if len(text) <= LINE:
        return text
    best = min(range(1, len(words)), key=lambda k: abs(len(" ".join(words[:k])) - len(" ".join(words[k:]))))
    return " ".join(words[:best]) + "\n" + " ".join(words[best:])


def length(toks: list[dict]) -> int:
    return len(" ".join(t["w"] for t in toks))


def split_sentence(sent: list[dict]) -> list[list[dict]]:
    if length(sent) <= 2 * LINE or len(sent) < 4:
        return [sent]
    n = -(-length(sent) // (2 * LINE))
    target = length(sent) / n

    def cost(k: int) -> float:
        return abs(length(sent[:k]) - target) - (12 if sent[k - 1]["w"].endswith(",") else 0)

    k = min(range(2, len(sent) - 1), key=cost)
    return [sent[:k], *split_sentence(sent[k:])]


def cues(tokens: list[dict], offset: float) -> list[tuple[float, float, str]]:
    sentences, cur = [], []
    for tok in tokens:
        cur.append(tok)
        if tok["w"].endswith(ENDS):
            sentences.append(cur)
            cur = []
    if cur:
        sentences.append(cur)
    out = [c for s in sentences for c in split_sentence(s)]
    timed = []
    for i, c in enumerate(out):
        start, end = c[0]["s"] + offset, c[-1]["e"] + offset + 0.2
        nxt = out[i + 1][0]["s"] + offset if i + 1 < len(out) else None
        end = max(end, start + MIN_CUE_S)
        if nxt is not None:
            end = min(end, nxt - 0.02)
        timed.append((start, end, two_lines([t["w"] for t in c])))
    return timed


def main() -> None:
    chips = {b["id"]: b["chip"] for b in json.loads((VIDEO / "narration.json").read_text())}
    tl = json.loads((OUT / "timeline.json").read_text())
    events, srt = [], []
    for clip in tl["beats"]:
        at, dur = clip["start"], clip["dur"]
        words = json.loads((OUT / "tts" / f"{clip['id']}.json").read_text())
        for start, end, text in cues(words["tokens"], at + LEAD):
            events.append(f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Cap,,0,0,0,,{text.replace(chr(10), r'\N')}")
            srt.append((start, end, text))
        if clip["id"] not in ("hook", "outro"):
            events.append(f"Dialogue: 1,{ass_time(at)},{ass_time(at + dur)},Chip,,0,0,0,,{chips[clip['id']]}")
    for a, z, speed in tl["speed"]:
        events.append(f"Dialogue: 2,{ass_time(a)},{ass_time(z)},Fast,,0,0,0,,▶▶ {speed:.0f}× faster")
    (OUT / "captions.ass").write_text(HEADER + "\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" + "\n".join(events) + "\n")
    (OUT / "silent-alarm-demo.srt").write_text("\n".join(f"{i}\n{srt_time(s)} --> {srt_time(e)}\n{t}\n" for i, (s, e, t) in enumerate(srt, 1)))
    print(f"captions: {len(srt)} cues, {len(tl['speed'])} speed chips")


if __name__ == "__main__":
    main()
