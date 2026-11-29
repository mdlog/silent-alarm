# YouTube upload

**Title** (≤ 80 chars)

Silent Alarm: an invisible duress PIN for crypto vaults, on Midnight

**Description**

Someone forces you to open your crypto vault. You type a PIN and the screen says "Sent", like always. But that PIN was a duress PIN, and only your guardian can tell.

Silent Alarm is a time-locked vault on Midnight. Each withdrawal carries an ElGamal-encrypted flag (Jubjub curve, re-randomised inside the circuit) that only the guardian's key can decrypt. On chain a normal and a duress withdrawal look the same. During the time-lock the guardian can claw back a duress withdrawal to the owner's recovery address, proving in zero knowledge that its flag decrypts to DURESS, and sweep any other withdrawal from the same window.

Everything in this video is one real run on Midnight Preview, recorded on 29 Nov 2026: a new vault from the setup wizard to the sweep, every step approved in the 1AM wallet, proofs from a local proof server, 7 transactions. Waiting periods are sped up and marked on screen; the PIN digits are blurred. One browser plays both the owner and the guardian in this take. Narration: ElevenLabs.

Vault: de4f3a152d567a1e3a041adaa35fe1988c2d9eeb0f778d8f5babebea7efe23a2
Deploy tx: 83b6c89f9f4ccaba5513016f2b20b8120c5f08717db11cb97abf726d86177b7d (block 318288)
Code (Apache-2.0): https://github.com/mdlog/silent-alarm
Built for the Midnight Buildathon, Wave 3.

**Chapters**

0:00 Four PINs, one cry for help
0:14 Creating the vault (guardian key, PINs, policy, deploy)
0:41 A normal withdrawal
0:59 A duress withdrawal: the silent alarm
1:17 What the chain sees
1:37 The guardian can't cheat
1:48 Clawback and sweep
2:12 The statistical harness
2:30 Same PIN pad, same transaction

**Captions:** upload `out/silent-alarm-demo.srt` as English subtitles. The captions are also burned into the video.
