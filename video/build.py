"""Assembles out/silent-alarm-demo.mp4 from the real screen recording (out/raw/take2.mkv: one take, a new vault from the
wizard to the sweep, every 1AM approval clicked by a person), the /judges recording, the cards and the narration. The
narration is the clock: a fast-forward segment ends exactly when its anchor phrase is spoken (its speed is computed, then
shown on screen as "N× faster"). Captions are burned in and written as SRT.

    python3 video/build.py
"""

import json
import re
import subprocess
from pathlib import Path

VIDEO = Path(__file__).resolve().parent
OUT = VIDEO / "out"
FF = str(Path.home() / ".local/bin/ffmpeg")
FPS = 30
RAW = OUT / "raw/take2.mkv"
JUDGES = OUT / "judges/judges.webm"
LEAD = 0.35  # narration starts this long after its clip
TAIL = 0.6

# Where each window sits in the 3440x1440 screen recording (crop w, h, x, y), and where it goes on the 1920x1080 frame.
OWNER = dict(crop=(650, 700, 300, 236), size=(838, 904), at=(60, 100))
GUARD = dict(crop=(910, 1002, 1378, 236), size=(821, 904), at=(1040, 100))
WIZARD = dict(crop=(760, 744, 320, 236), size=(923, 904), at=(498, 100))
# The 1AM approval for the deploy: its title, requesting site and action. Its details list says "Network: mainnet"
# although the transaction is on Preview (see out/txs.json), so that part is left out rather than shown unexplained.
WALLET = dict(crop=(380, 238, 2920, 225), size=(418, 262), at=(1462, 326))
LAYOUTS = {"split": ("frame.png", [OWNER, GUARD]), "solo": ("frame-solo.png", [WIZARD])}

judges_t = json.loads((OUT / "judges/timing.json").read_text())

# Times are seconds into take2.mkv, from the browser's event log against take2.start (out/raw/take2.events.json).
# 50.3 -> 178.3 skips two deploy attempts that 1AM refused before it showed an approval (an idle-wallet quirk).
BEATS = [
    {"id": "hook", "kind": "card", "cards": [("hook", None)]},
    {"id": "create", "kind": "split", "layout": "solo", "segs": [
        {"in": 6.0, "out": 15.9, "anchor": "the guardian's device"},
        {"in": 15.9, "out": 27.3, "anchor": "the policy is written"},
        {"in": 27.3, "out": 50.3, "anchor": "the wallet signs"},
        {"in": 178.9, "out": 179.6, "speed": 1.0},
        {"in": 179.6, "out": 180.4, "speed": 1.0, "wallet": True},
        {"freeze": 180.4, "dur": 1.2, "wallet": True},
        {"in": 180.4, "out": 181.1, "speed": 1.0, "wallet": True},
        {"in": 181.1, "out": 265.8, "anchor": "then the guardian proves"},
        {"in": 265.8, "out": 301.6, "anchor": "three transactions"},
        {"in": 301.6, "out": 316.0, "fill": True},
    ]},
    {"id": "normal", "kind": "split", "segs": [
        {"in": 392.5, "out": 405.9, "anchor": "the wallet signs"},
        {"in": 405.9, "out": 439.6, "anchor": "sent. on the right"},
        {"in": 439.6, "out": 444.6, "speed": 2.0},
        {"in": 444.6, "out": 449.0, "speed": 1.0},
    ]},
    {"id": "duress", "kind": "split", "segs": [
        {"in": 457.5, "out": 471.3, "anchor": "same keypad"},
        {"in": 471.3, "out": 505.2, "anchor": "sent. but"},
        {"in": 505.2, "out": 514.5, "speed": 1.0},
    ]},
    {"id": "chain", "kind": "card", "cards": [("chain-q", None), ("chain-a", "only the guardian's key")]},
    {"id": "cheat", "kind": "split", "segs": [
        {"in": 515.5, "out": 522.95, "anchor": "the circuit refuses"},
        {"in": 522.95, "out": 529.0, "speed": 1.0},
    ]},
    {"id": "clawback", "kind": "split", "segs": [
        {"in": 529.0, "out": 534.0, "speed": 1.0},
        {"in": 534.0, "out": 558.3, "anchor": "and the vault freezes"},
        {"in": 558.3, "out": 569.4, "anchor": "the normal withdrawal"},
        {"in": 569.4, "out": 614.7, "anchor": "and swept too"},
        {"in": 614.7, "out": 621.0, "speed": 1.0},
    ]},
    {"id": "harness", "kind": "judges", "cards": [("fix", "it caught a real")]},
    {"id": "outro", "kind": "card", "cards": [("outro", None)]},
]


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def words(beat: str) -> dict:
    return json.loads((OUT / "tts" / f"{beat}.json").read_text())


def phrase_at(beat: str, phrase: str) -> float:
    """Clip time (seconds) at which the phrase starts being spoken."""
    toks = words(beat)["tokens"]
    want = [norm(w) for w in phrase.split()]
    seq = [norm(t["w"]) for t in toks]
    for i in range(len(seq) - len(want) + 1):
        if seq[i:i + len(want)] == want:
            return LEAD + toks[i]["s"]
    raise SystemExit(f"{beat}: phrase not found: {phrase!r}")


def plan_split(b: dict, audio: float) -> tuple[list[dict], float]:
    """Resolves each segment's speed and output span."""
    t, plan = 0.0, []
    target = LEAD + audio + TAIL
    for s in b["segs"]:
        if "freeze" in s:
            plan.append({**s, "start": t, "outdur": s["dur"], "speed": None})
            t += s["dur"]
            continue
        src = s["out"] - s["in"]
        if "anchor" in s:
            want = phrase_at(b["id"], s["anchor"]) - t
            speed = src / max(want, 0.3)
            speed = min(max(speed, 0.5), 60.0)
        elif s.get("fit"):
            speed = src / target
        elif s.get("fill"):  # a closing hold at 1x that ends with the narration (at least 1.5 s)
            src = min(src, max(target - t, 1.5))
            s = {**s, "out": s["in"] + src}
            speed = 1.0
        else:
            speed = s["speed"]
        d = src / speed
        plan.append({**s, "start": t, "outdur": d, "speed": speed})
        t += d
    return plan, max(t, target)


def run(args: list[str]) -> None:
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def clip_split(b: dict, plan: list[dict], dur: float, out: Path) -> None:
    lo = max(0.0, min(s.get("in", s.get("freeze", 0)) for s in plan) - 1)
    hi = max(s.get("out", s.get("freeze", 0)) for s in plan) + 1
    parts, labels = [], []
    for k, s in enumerate(plan):
        if s["speed"] is None:
            a = s["freeze"] - lo
            parts.append(f"[0:v]trim=start={a:.3f}:duration={1 / FPS:.4f},setpts=PTS-STARTPTS,"
                         f"tpad=stop_mode=clone:stop_duration={s['dur']:.3f},fps={FPS}[s{k}]")
        else:
            a, z = s["in"] - lo, s["out"] - lo
            parts.append(f"[0:v]trim=start={a:.3f}:end={z:.3f},setpts=(PTS-STARTPTS)/{s['speed']:.5f},fps={FPS}[s{k}]")
        labels.append(f"[s{k}]")
    frame, panels = LAYOUTS[b.get("layout", "split")]
    w = WALLET
    wspans = [(s["start"], s["start"] + s["outdur"]) for s in plan if s.get("wallet")]
    n = len(panels) + (1 if wspans else 0)
    graph = ";".join(parts) + ";" + "".join(labels) + f"concat=n={len(plan)}:v=1:a=0,tpad=stop_mode=clone:stop_duration={dur:.3f},trim=duration={dur:.3f},split={n}" + "".join(f"[v{i}]" for i in range(n)) + ";"
    for i, p in enumerate(panels):
        c = p["crop"]
        graph += f"[v{i}]crop={c[0]}:{c[1]}:{c[2]}:{c[3]},scale={p['size'][0]}:{p['size'][1]}:flags=lanczos[p{i}];"
    if wspans:
        c = w["crop"]
        graph += f"[v{len(panels)}]crop={c[0]}:{c[1]}:{c[2]}:{c[3]},scale={w['size'][0]}:{w['size'][1]}:flags=lanczos[ww];"
    graph += f"[1:v]loop=loop=-1:size=1,trim=duration={dur:.3f},fps={FPS}[b0]"
    for i, p in enumerate(panels):
        graph += f";[b{i}][p{i}]overlay={p['at'][0]}:{p['at'][1]}[b{i + 1}]"
    last = f"[b{len(panels)}]"
    if wspans:
        a, z = wspans[0][0], wspans[-1][1]
        graph += f";{last}[ww]overlay={w['at'][0]}:{w['at'][1]}:enable='between(t,{a:.3f},{z:.3f})'[vout]"
    else:
        graph += f";{last}null[vout]"
    run(["-ss", f"{lo:.3f}", "-t", f"{hi - lo:.3f}", "-i", str(RAW), "-i", str(OUT / "cards" / frame),
         "-filter_complex", graph, "-map", "[vout]", "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "17",
         "-pix_fmt", "yuv420p", str(out)])


def clip_cards(b: dict, dur: float, out: Path) -> None:
    cards = b["cards"]
    switches = [0.0] + [phrase_at(b["id"], ph) for _, ph in cards[1:]]
    inputs, parts, labels = [], [], []
    for k, (name, _) in enumerate(cards):
        start = switches[k]
        end = switches[k + 1] if k + 1 < len(cards) else dur
        inputs += ["-loop", "1", "-framerate", str(FPS), "-t", f"{end - start:.3f}", "-i", str(OUT / f"cards/{name}.png")]
    for k, (name, _) in enumerate(cards):
        start = switches[k]
        end = switches[k + 1] if k + 1 < len(cards) else dur
        d = end - start
        z = "zoompan=z='min(1+0.0004*on,1.04)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30" if b["id"] in ("hook", "outro") else f"fps={FPS}"
        parts.append(f"[{k}:v]scale=1920:1080,{z},trim=duration={d:.3f},setpts=PTS-STARTPTS[c{k}]")
        labels.append(f"[c{k}]")
    graph = ";".join(parts) + ";" + "".join(labels) + f"concat=n={len(cards)}:v=1:a=0,fade=t=in:st=0:d=0.35[vout]"
    run([*inputs, "-filter_complex", graph, "-map", "[vout]", "-r", str(FPS), "-c:v", "libx264", "-preset", "medium",
         "-crf", "17", "-pix_fmt", "yuv420p", str(out)])


def clip_judges(b: dict, dur: float, out: Path) -> None:
    """/judges (from just after load, through the scroll) until the anchor, then the before/after card."""
    sw = phrase_at(b["id"], b["cards"][0][1])
    start = judges_t["loaded"] / 1000 + 0.8
    graph = (f"[0:v]trim=start={start:.3f}:duration={sw:.3f},setpts=PTS-STARTPTS,fps={FPS},scale=1920:1080[j];"
             f"[1:v]scale=1920:1080,fps={FPS},trim=duration={dur - sw:.3f},setpts=PTS-STARTPTS,fade=t=in:st=0:d=0.3[c];"
             f"[j][c]concat=n=2:v=1:a=0[vout]")
    run(["-i", str(JUDGES), "-loop", "1", "-framerate", str(FPS), "-t", f"{dur - sw + 0.1:.3f}", "-i", str(OUT / "cards/fix.png"),
         "-filter_complex", graph, "-map", "[vout]", "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "17",
         "-pix_fmt", "yuv420p", str(out)])


def with_audio(video: Path, beat: str, dur: float, out: Path) -> None:
    mp3 = OUT / "tts" / f"{beat}.mp3"
    run(["-i", str(video), "-i", str(mp3), "-filter_complex",
         f"[1:a]adelay={int(LEAD * 1000)}|{int(LEAD * 1000)},apad,atrim=duration={dur:.3f},aresample=48000[a]",
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", str(out)])


def main() -> None:
    clips = OUT / "clips"
    clips.mkdir(exist_ok=True)
    timeline, speedchips = [], []
    at = 0.0
    for b in BEATS:
        audio = words(b["id"])["duration"]
        silent = clips / f"{b['id']}.v.mp4"
        if b["kind"] == "split":
            plan, dur = plan_split(b, audio)
            clip_split(b, plan, dur, silent)
            for s in plan:
                if s["speed"] and s["speed"] > 1.6:
                    speedchips.append((at + s["start"], at + s["start"] + s["outdur"], s["speed"]))
            desc = ["freeze" if s["speed"] is None else "%.2fx" % s["speed"] for s in plan]
            print(f"{b['id']:9s} {dur:5.1f}s  " + "  ".join(f"{d}:{s['outdur']:.1f}s" for d, s in zip(desc, plan)))
        else:
            dur = LEAD + audio + TAIL + (0.4 if b["id"] == "outro" else 0)
            (clip_judges if b["kind"] == "judges" else clip_cards)(b, dur, silent)
            print(f"{b['id']:9s} {dur:5.1f}s")
        final = clips / f"{b['id']}.mp4"
        with_audio(silent, b["id"], dur, final)
        timeline.append({"id": b["id"], "start": round(at, 3), "dur": round(dur, 3)})
        at += dur
    (OUT / "timeline.json").write_text(json.dumps({"beats": timeline, "speed": speedchips}, indent=1))
    (clips / "list.txt").write_text("".join(f"file '{b['id']}.mp4'\n" for b in BEATS))
    run(["-f", "concat", "-safe", "0", "-i", str(clips / "list.txt"), "-c", "copy", str(OUT / "joined.mp4")])
    print(f"total {at:.1f}s")


if __name__ == "__main__":
    main()
