"""Writes youtube.md (title, description, chapters) from out/timeline.json, out/txs.json and out/chainview.json."""
import json
from pathlib import Path

VIDEO = Path(__file__).resolve().parent
OUT = VIDEO / "out"
tl = json.loads((OUT / "timeline.json").read_text())["beats"]
chain = json.loads((OUT / "chainview.json").read_text())
txs = json.loads((OUT / "txs.json").read_text())["txs"]
deploy = next(t for t in txs if t["kind"] == "ContractDeploy")
names = {"hook": "Four PINs, one cry for help", "create": "Creating the vault (guardian key, PINs, policy, deploy)",
         "normal": "A normal withdrawal", "duress": "A duress withdrawal: the silent alarm", "chain": "What the chain sees",
         "cheat": "The guardian can't cheat", "clawback": "Clawback and sweep", "harness": "The statistical harness",
         "outro": "Same PIN pad, same transaction"}
chapters = "\n".join(f"{int(b['start']) // 60}:{int(b['start']) % 60:02d} {names[b['id']]}" for b in tl)
(VIDEO / "youtube.md").write_text(f"""# YouTube upload

**Title** (≤ 80 chars)

Silent Alarm: an invisible duress PIN for crypto vaults, on Midnight

**Description**

Someone forces you to open your crypto vault. You type a PIN and the screen says "Sent", like always. But that PIN was a duress PIN, and only your guardian can tell.

Silent Alarm is a time-locked vault on Midnight. Each withdrawal carries an ElGamal-encrypted flag (Jubjub curve, re-randomised inside the circuit) that only the guardian's key can decrypt. On chain a normal and a duress withdrawal look the same. During the time-lock the guardian can claw back a duress withdrawal to the owner's recovery address, proving in zero knowledge that its flag decrypts to DURESS, and sweep any other withdrawal from the same window.

Everything in this video is one real run on Midnight Preview, recorded on 29 Nov 2026: a new vault from the setup wizard to the sweep, every step approved in the 1AM wallet, proofs from a local proof server, {len(txs)} transactions. Waiting periods are sped up and marked on screen; the PIN digits are blurred. One browser plays both the owner and the guardian in this take. Narration: ElevenLabs.

Vault: {chain['address']}
Deploy tx: {deploy['hash']} (block {deploy['block']})
Code (Apache-2.0): https://github.com/mdlog/silent-alarm
Built for the Midnight Buildathon, Wave 3.

**Chapters**

{chapters}

**Captions:** upload `out/silent-alarm-demo.srt` as English subtitles. The captions are also burned into the video.
""")
print(chapters)
