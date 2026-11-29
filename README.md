# Silent Alarm

**The invisible duress signal for time-locked vaults, on Midnight.**

Silent Alarm is a NIGHT vault with four valid PINs: one normal PIN and three duress PINs. Every withdrawal looks the same, both on chain and on the owner's phone ("Sent ✓"). Only the owner's guardian can tell a duress withdrawal apart. While the time-lock runs, the guardian can prove the withdrawal was made under duress, in zero knowledge, and claw the funds back to a recovery address fixed at deploy.

> **Status, 29 Nov 2026**
>
> | Part | State |
> |---|---|
> | Contract | Complete: 7 circuits, compiled with keys |
> | Tests | 186 pass: crypto 10, contracts 92, app 74, harness 10 |
> | App | On chain only (Midnight Preview), every call through the 1AM wallet. The in-process Simulator is kept for the tests, the harness and the bench; the app no longer has a Simulator mode or a `/demo` page |
> | On chain | End-to-end run on Preview, 27 Nov 2026: all seven circuits confirmed, three contract refusals recorded, every proof made on a local proof server. See [the run](#the-run-27-nov-2026) and `judges/onchain.json` |
>
> **Not yet done:** a run with owner and guardian on two separate devices (this run held both roles in one browser).

## How it works

1. **Setup (guardian device).**
   - The guardian draws a Jubjub key pair and makes four ElGamal encryptions ("templates") under it: one of the point `NORMAL`, three of the point `DURESS`.
   - Each template is bound to its PIN and a salt by a commitment.
   - The owner's device gets the four templates and salts, shuffled and unlabelled.
   - The chain gets the four commitments, shuffled independently, also unlabelled.
   - The PINs are told to the owner in person. The labels exist nowhere but in the guardian's head and the owner's.
2. **Deploy (owner device).**
   - The constructor fixes these for good: the owner tag (a hash of an owner secret held on the owner's device), the four commitments, the guardian public key, the recovery address, the time-lock and the outstanding cap.
   - Nothing can loosen them later, including a coerced owner.
3. **Activate (guardian).** `registerGuardian` proves the guardian holds the key. Withdrawals stay closed until it does.
4. **Withdraw (owner).** The owner types a PIN. The device computes all four candidate commitments, whatever the PIN, and picks the slot the PIN opens. `withdraw` then proves, with everything private:
   - the caller holds the owner secret;
   - the PIN, salt and template open one of the four on-chain commitments;
   - the amount fits under the cap and the balance;
   - `unlockAt` is at least `now + delay` and at most `now + delay + 600 s`.

   It also re-randomises the template in-circuit (`c1 + rG`, `c2 + r·PK`). The ledger stores a ciphertext no one has seen before, under the same public fields whichever PIN was used.
5. **Watch (guardian device).** The guardian app reads pending withdrawals from the indexer and decrypts each flag locally (`c2 − sk·c1`). For every `DURESS` flag, it schedules a clawback at `unlockAt − 15 min` for time-locks of an hour or more, and at least 5 min before the unlock on shorter test vaults: on chain the clawback must still be proved, balanced and included before `unlockAt`. The attacker learns nothing until then.
6. **Clawback (guardian).**
   - `clawback` proves, in circuit, that the flag decrypts to `DURESS` (`DURESS + sk·c1 == c2`) under the registered key, before `unlockAt`.
   - It then pays that withdrawal to the recovery address and freezes the vault.
   - A clawback of a normal withdrawal fails with `flag is not DURESS`. A guardian cannot fake an alarm.
7. **Taint, sweep, re-arm.**
   - A frozen vault records `taintFrom`, the moment the duress withdrawal was made.
   - Every withdrawal still time-locked at that moment is tainted. `finalize` refuses it, and `sweep` (guardian) sends it to recovery without decrypting it. This defeats the split attack (force the normal PIN, then a duress one).
   - After everything has settled, `rearm` installs four fresh commitments and unfreezes the vault.

### Contract surface (`contracts/src/vault.compact`)

| Circuit | Who | Proves / enforces |
|---|---|---|
| `constructor` | owner | Fixes owner tag, slot commitments, guardian key, recovery, delay > 0, cap > 0 |
| `registerGuardian` | guardian | `sk·G == guardianPk` |
| `deposit` | anyone | `receiveUnshielded(NIGHT)`, amount > 0 |
| `withdraw` | owner | Owner secret, PIN opens a slot, cap, balance, unlock window, vault not frozen; re-randomises the flag |
| `clawback` | guardian | Before `unlockAt`, the guardian key decrypts the flag to `DURESS`. Pays recovery, freezes, sets `taintFrom` (earliest wins) |
| `sweep` | guardian | Vault frozen and withdrawal tainted. Pays recovery |
| `finalize` | anyone | After `unlockAt`, and not tainted. Pays the destination |
| `rearm` | guardian | Vault frozen and nothing outstanding. New commitments, unfreeze |

## Threat model

**The asset** is the NIGHT in the vault.

**The adversary** has physical control of the owner and the owner's unlocked phone (a "wrench attack"). They can:
- watch the screen and make the owner type PINs;
- read everything stored on the phone;
- run their own code on it;
- read the whole chain.

They cannot be in two places at once: the guardian is remote and unknown to them.

**What we claim**

| Attack | Result | Where it is enforced | Test |
|---|---|---|---|
| Force one PIN | A duress PIN (3 in 4): clawed back to recovery, attacker gets 0. The normal PIN (1 in 4): at most `cap`, and only after the time-lock | `withdraw` cap and window, `clawback` | `attacks.test.ts` |
| Force two or more PINs (split / iteration, Clark & Hengartner 2008) | Attacker gets 0: at least one is `DURESS`, and every sibling still time-locked is tainted | `taintFrom`, `finalize`, `sweep` | `attacks.test.ts` "split attack" |
| Tell the withdrawals apart on chain | Not better than a coin flip: every on-chain distinguisher passes at N = 1,000, including against the vault's history (harness below, DDH argument below) | In-circuit re-randomisation | `harness/` |
| Tell them apart on the phone | The same screens, copy and calls for every valid PIN. The device computes all four commitments every time and keeps no record of the slot used | `scenario.ts` `typePinAndWithdraw`, app `OwnerApp` | `withdraw.test.ts` "nothing on the owner device records…" |
| Push `unlockAt` far ahead so the duress withdrawal taints less (taint-shift) | Refused: `unlockAt ≤ now + delay + 600` | `withdraw` | "taint-shift attack" |
| Back-date `unlockAt` to shorten the clawback window | Refused: `unlockAt ≥ now + delay` | `withdraw` | "back-dated hint" |
| Withdraw with the phone's slot bundles but without the owner secret | Refused (`not owner`) | `withdraw` | "a stranger with stolen bundles…" |
| A guardian (or coerced guardian) freezes a normal withdrawal | Refused (`flag is not DURESS`) | `clawback` | "normal-PIN clawback attempt…" |
| A guardian redirects funds | Impossible: payouts go only to the destination or the recovery address fixed at deploy | `settle` | constructor tests |
| The owner slips and types a duress PIN | The funds land in recovery (the owner's own cold address): a delay, not a loss | `clawback` | "false alarm…" |
| The attacker runs modified code on the phone | They can learn which slot a PIN opens, which they could also brute-force from the bundles. They still cannot learn whether that slot is `NORMAL`: the templates are encryptions under the guardian's key | ElGamal | DDH argument |

**Why a chain observer learns nothing (DDH argument).**
- A stored flag is `(c1, c2) = ((k + r)·G, M + (k + r)·PK)`, where:
  - `M` is `NORMAL` or `DURESS`;
  - `k` is the template's randomness, discarded at setup;
  - `r` is a fresh scalar drawn by the owner's device as a private witness.
- Because `r` is uniform and independent, `k + r` is uniform, so the stored flag is a fresh ElGamal encryption of `M`.
- ElGamal on Jubjub is IND-CPA under the Decisional Diffie-Hellman assumption in Jubjub's prime-order subgroup. A distinguisher that tells `NORMAL` from `DURESS` withdrawals with advantage ε therefore yields a DDH distinguisher with the same advantage.
- Every other public field (destination, amount, unlock time, phase) is chosen by whoever is holding the phone, the same way for both PINs.
- The proof itself is zero-knowledge.
- The harness checks these claims empirically, including the parts no reduction covers: transaction size, transcript shape, ledger growth and timing.

**What we do not claim**
- **Settlement reveals the outcome.** NIGHT is unshielded. When a clawback or a release settles, anyone can see where the funds went. The guardian's timing (late by default) is what keeps the attacker unaware during the window. The disclosure at settlement cannot be avoided, and we say so.
- **An attacker who waits out the time-lock with the normal PIN gets up to `cap`.** We do not meet the "never a slower path" bar of the Delving Bitcoin "Deadly Race" thread. We cap the loss and keep a remote rescuer.
- **The slot count is public (4).** Two of the three duress PINs are random, so even a coerced owner cannot reliably name the normal one.
- **The PINs can be brute-forced from the phone's bundles** (about 10⁶ candidates). Classification stays hidden, and two or more forced PINs still pay 0.
- **A coerced guardian** can decrypt flags, or refuse to act. They cannot move funds or freeze a normal withdrawal, so an attacker needs to hold two people in two places. Threshold guardians (2-of-3) are on the roadmap.
- **A frozen vault waits for the guardian.** After a clawback the remaining balance stays frozen until the guardian sweeps the tainted withdrawals and re-arms. A deposit also sits idle until the guardian activates the vault. A guardian who disappears locks the remaining balance; an owner-side timeout to the recovery address is on the roadmap.
- **Vault balances are public and identify a Silent Alarm user.** A shared multi-user vault is on the roadmap.
- **The prover is trusted.** Whoever proves a withdrawal sees its witnesses, PIN and owner secret included.
  - Confirmed on 27 Nov 2026: 1AM proves on its own server (`api-preview.1am.xyz` on Preview). With 1AM's prover, the PIN reaches 1AM.
  - The app can prove on a proof server you run instead: wallet menu → **Proofs are made by** → Change, after `docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2`. 1AM then only balances, signs and submits; its own fee proof carries none of this app's witnesses.
  - The choice is kept per browser. If the chosen server is down, proving fails and says so; the app never falls back to 1AM's prover on its own.
- **Keys in the browser.** Between making the guardian key (New vault, step 1) and opening the deployed vault, the guardian key waits in the browser's `localStorage`; after that it moves into the encrypted private-state store. The setup bundle (no PINs, no secret) also waits there, so a reload does not lose it. The PINs are shown once and never stored.
- **The key-store passphrase cannot be recovered.** The first unlock on an account asks for it twice and keys the store to it; any other passphrase is then rejected at unlock. Losing it loses the vault keys this browser holds.

## Evidence

### Tests

`npm test` runs four suites:

| Suite | Tests | Covers |
|---|---|---|
| `packages/crypto` | 10 | ElGamal, re-randomisation, commitments, setup, CSPRNG shuffle, χ² |
| `contracts` | 92 | Every circuit and assert, unlock-window edges, clock near zero, taint ordering, re-arm, and the attack scenarios above as end-to-end tests |
| `app` | 74 | The dashboard's routes and old-page redirects, its setup checklist, per-vault guardian signals and policy form; the on-chain rules (clawback lead, the re-arm bundle check, DUST display, proof-server URL, the call log and which calls count as evidence in `judges/onchain.json`), whose words an error message quotes (wallet, prover or contract), retrying reads the indexer briefly misses, key-store unlock against a real LevelDB (new store typed twice, wrong passphrase rejected), the indexer wait after deploy, wallet errors, guardian scheduling and taint classification, the bundle codec, units, and the Simulator client running the whole withdraw / clawback / sweep / re-arm script |
| `harness` | 10 | Statistics helpers, plus a small-N smoke run of every distinguisher with a regression guard (constant transcript length across slots) |

### Statistical harness (`harness/`)

- **Setup.** N = 1,000 fresh vaults. In each, one normal-PIN and one duress-PIN withdrawal are made, in random order, on the compiled `withdraw` circuit.
- **Classifiers.** Trained on 500 vaults, tested on the other 500, split by vault.
- **Pass band.** Held-out accuracy within 50% ± 4.2 pp.
- **Slot order.** Checked with χ² over 1,000 setups.

See [harness/README.md](harness/README.md) for the method and `harness/results.json` for the latest run: N = 1,000 vaults, 3,000 withdrawals, about 7 minutes. Two observers:
- **Single-tx** sees one withdrawal.
- **With history** also sees the vault's earlier normal withdrawals, which is what a real chain observer can do.

| Who can see it | Distinguishers | Result |
|---|---|---|
| The chain | flag bits, transcript shape, ledger growth, proven tx size (each single-tx and with history), slot order (χ² p = 0.29 / 0.58 / 0.76) | **All pass**, 50.0–52.8% |
| The owner's device | owner-side timing, tx build time (single-tx and with history) | **All pass**, 48.4–51.9% |
| The prover only | unproven tx size, single-tx | Pass, 50.5% |
| The prover only | unproven tx size, with history | **Fails: 62.9%** (see "Residual" below) |
| Control | the guardian's key decrypts the flag | 100%, as it must be |

**Finding: the harness found a real leak, and we fixed it.**
- **The bug.** The first `withdraw` checked the PIN as `c == slotCommit[0] || c == slotCommit[1] || …`. Each operand was its own ledger read, and the chain stopped at the first match. The public transcript therefore had `60 + 3 × slot` ops.
- **Why it mattered.** An owner's normal withdrawals always hit the same slot. Against a vault's history, transcript length and proven tx size picked out a duress withdrawal **100%** of the time, and tx build time leaked about 1.6 ms per slot.
- **The fix.** Read `slotCommit` once into a local, then compare.
- **After the fix,** transcripts are a constant 60 ops, proven withdrawals are 7,233–7,235 bytes for every PIN, and all three distinguishers are back at chance.
- **The record.** `harness/results-before-fix.json` keeps the before numbers. A regression test fails if the transcript length ever varies by slot again.

**Residual (prover-only).**
- The *unproven* transaction, handed to the prover, still differs slightly in length by bundle, because witness field encodings vary in length. Against history, that size guesses right 62.9% of the time.
- It never reaches the chain: proven sizes are identical.
- A prover sees every witness in plaintext anyway, the PIN and the owner secret included, so the size tells it nothing new. Silent Alarm therefore assumes a **trusted prover** (see the threat model).

### Owner-device trace (`app/e2e/device-trace.mjs`)

What the owner's browser does between the last PIN digit and the "Sent" screen, in a real Chrome, 20 normal-PIN and 20 duress-PIN withdrawals, each on a fresh page:

| | Normal PIN | Duress PIN |
|---|---|---|
| Network requests | 0 | 0 |
| localStorage / sessionStorage / IndexedDB / Cache Storage writes | 0 | 0 |
| "Sent" screen text | identical | identical |
| Mean time, last digit → "Sent" | 152.8 ms | 152.5 ms |

- A positive control in every round (one write to each store, plus one fetch) confirms the instrumentation sees writes when they happen.
- This was measured on 26 Nov 2026 in the app's former Simulator mode, which the app no longer has, so the script cannot re-run against the current app until it is ported to an on-chain run with a wallet. On chain the owner's private state lives in the encrypted IndexedDB store, and every withdrawal writes the same two updates (set the selection, then drop it) whatever the PIN; that run has not been measured yet.
- Reproduce with `BASE=http://localhost:5173 npm --workspace app run trace`, which writes `app/e2e/device-trace.json`.

### Proving benchmark

- **Setup.** Local proof server `midnightntwrk/proof-server:9.0.2`, AMD Ryzen 9 5950X, 3 runs each.
- **Method.** Real unproven call transactions, built with `createUnprovenCallTxFromInitialStates` against the simulator's state and proven with `httpClientProofProvider`.
- **To reproduce:** `npm run bench`. It writes `contracts/bench.json`.

| Circuit | Prover key | Prove time |
|---|---|---|
| `withdraw` | 24.65 MB | 2.35–2.44 s |
| `clawback` | 2.10 MB | 0.40–0.47 s |
| `sweep` | 1.06 MB | 0.20–0.29 s |
| `registerGuardian` | 0.53 MB | 0.14–0.23 s |
| `deposit` | 0.45 MB | 0.09–0.14 s |

`judges/snapshot.json` feeds the `/judges` page. It is regenerated from real runs only, by `npm run snapshot`, which reads:
- the test reports;
- `contracts/bench.json`;
- `harness/results.json`;
- after the on-chain run, `judges/onchain.json`.

## Quick start

Prerequisites:
- Node 22+.
- The Compact toolchain with compactc 0.36.1: `compact update 0.36.1`.
- Docker, for the proof server: benchmarks, the harness's proven-size check, and private proving in the app.

```bash
npm ci
npm run compile          # compactc 0.36.1 with keygen
npm test                 # crypto, contract, app and harness suites
npm run dev              # the app on Midnight Preview: needs the 1AM wallet (see below)
npm run harness          # N = 1,000 per distinguisher -> harness/results.json (~8 min)
npm run snapshot         # refresh judges/snapshot.json
```

Proof server. The ledger v9 era needs a 9.x image; 8.x does not match compactc 0.36.1:

```bash
docker run -d --name silentalarm-proof-server -p 127.0.0.1:6301:6300 midnightntwrk/proof-server:9.0.2
PROOF_SERVER=http://127.0.0.1:6301 npm run bench
```

### The app

One dashboard per vault. Every screen needs 1AM connected and the key store unlocked: both happen in the wallet menu at the top right, and the first unlock on an account asks for the passphrase twice. The vault picker in the top bar switches vaults, starts a new one, or opens one by its contract address.

| Route | What |
|---|---|
| `/` | Landing page: an animated scene of one real duress withdrawal (the owner's phone shows "Sent ✓", the chain shows an ordinary `withdraw`, only the guardian's console raises the alarm), how it works, the evidence in numbers, and the demo video. **Launch App** (top right) opens `/app` |
| `/app` | Overview: what to do next ("Finish setting up"), open alarms with their clawback (only in a browser that holds the vault's guardian key), balance, time-lock, limit, and the withdrawals with **Release** |
| `/app/withdraw` | Send, PIN pad, "Sent ✓". The same for every PIN, and no red, ever: an attacker over the owner's shoulder sees an ordinary wallet |
| `/app/deposit` | Add funds from the wallet |
| `/app/activity` | The withdrawals, and every call this browser made, with its transaction |
| `/app/guardian` | Only for a vault whose guardian key is in this browser: decrypted flags, the SILENT ALARM card with its clawback countdown, "Victim is safe → claw back now", sweep, re-arm, and the call log export |
| `/app/settings` | Name, contract address, time-lock, limit, guardian status, and "Guardian gave you new PINs?" after a re-arm |
| `/app/new` | A new vault in four steps: guardian key and PINs (or "I have a bundle from my guardian"), policy, deploy and fund, activate |
| `/judges` | The evidence above, and the on-chain transactions once recorded |

Until 1AM is connected and the key store is open, every `/app` path shows the **Connect 1AM wallet** gate, then the section it names. The pages before the dashboard redirect: `/owner` to `/app`, `/guardian` to `/app/guardian`, `/guardian/setup` and `/owner/setup` to `/app/new`.

## End-to-end test on chain (Preview)

It needs a funded 1AM account, so a person on the team runs it.

**Why Preview, not Preprod.** On 26 Nov 2026, 1AM 6.4.20 still pointed Preprod at `wss://rpc.preprod.midnight.network`, which Midnight decommissioned (it answers `410 ENDPOINT_DECOMMISSIONED` and points to Blockfrost). 1AM does not let you change that URL on Preprod. Preview's public RPC and indexer still answer, and the event accepts Preview, Preprod or mainnet. The app targets Preview by default; build with `VITE_NETWORK_ID=preprod` to target Preprod once the wallets have moved to Blockfrost.

1. **Wallet.**
   - Install the [1AM wallet](https://chromewebstore.google.com/detail/1am/bphnkdkcnfhompoegfpgnkidcjfbojjp), switch it to **preview**, fund the account from the [Preview faucet](https://faucet.preview.midnight.network/) and let DUST accrue.
   - One browser and one account can play both roles for a test. For the real separation, use two browsers (or profiles): one owner, one guardian.
   - Keep a single 1AM window open (popup or side panel, not both) and stay on the funded account: 1AM refuses a connection when its active account changes while it asks.
2. **Serve the app.** `npm run dev` serves the ZK artifacts from `contracts/src/managed/vault` at `/zk/vault/`. For a hosted build, run `npm run compile && npm run build` and host `app/dist` (`public/_redirects` handles routes). The public deployment, https://silent-alarm.mdloglabs.org, is that build behind Caddy on Railway: `deploy/deploy.sh` builds here (the proving keys are not in git) and uploads `dist/` with `deploy/Dockerfile` and `deploy/Caddyfile`.
3. **Proof server (recommended).** `docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2`, then in the wallet menu: **Proofs are made by** → Change → `http://localhost:6300`. Without it, 1AM's server proves, and sees the PIN.
4. **Connect and unlock.** Click **Connect wallet** and approve in 1AM. In the wallet menu, type a key-store passphrase (16+ characters, 3 kinds of character), then type it again. Keep it: it cannot be recovered.
5. **Guardian key.** In the guardian's browser: **New vault** (vault picker), step 1, **Generate key and PINs**. Note the four PINs now: they are shown once.
   - One browser: **Continue: set up the vault here too**.
   - Two browsers: send the owner the bundle (copy or download), then **Done: the owner sets up the vault**. Overview shows "Waiting for the owner".
6. **Policy and deploy.** One browser: steps 2 and 3 follow. Two browsers: in the owner's browser, **New vault** → "I have a bundle from my guardian", and paste or open the bundle.
   - Recovery address: a different wallet's `mn_addr_preview1…`, ideally a cold one.
   - Time-lock: 15 min for a test run, 24 h by policy. Cap, and an optional first deposit.
   - **Deploy the vault**, and approve each call in 1AM. The app waits for the indexer, then opens the vault.
7. **Activate.** One browser: the guardian key joins by itself; step 4 shows **Activate**. Two browsers: the owner copies the contract address from step 4 (or Settings), the guardian pastes it into **Open by address** (vault picker, or the "Waiting for the owner" card), then presses **Activate now** on Overview.
8. **Run the beats.** Together they call all seven circuits.
   - Owner: **Deposit** if the vault is empty. In **Withdraw**: one withdrawal with the normal PIN, then one with a duress PIN (the destination can be your own address).
   - Guardian: in **Guardian**, **Attempt clawback** on the normal one: it is rejected at proving, and the log records that.
   - Guardian: the duress one claws back by itself 5 min before its unlock while the app is open on any page, or press **Victim is safe → claw back now** (Overview or Guardian). The vault freezes.
   - Guardian: **Sweep** every withdrawal the ledger marks *Tainted*. Owner, after the unlock: **Release** the others (Overview or Activity).
   - Guardian: **Re-arm with fresh PINs** once nothing is pending. One browser: the owner's bundle updates by itself. Two browsers: the owner pastes the new bundle in **Settings**, under "Guardian gave you new PINs?". Then one withdrawal with a new PIN.
9. **Record the run.**
   - In **Guardian** or **Activity**: **Export for judges/onchain.json**. The call log survives reloads in this browser and includes the deploy.
   - Save it as `judges/onchain.json` (two browsers: merge the `txs` arrays; keep `"network": "preview"`) and run `npm run snapshot`. On Preview each confirmed transaction already links to [Midnight Explorer](https://preview.midnightexplorer.com), a community-run explorer; a call the contract refused has no link, since it never reached the chain.

**Gate items, after the run below:**
- (iii) `nativeToken()` is NIGHT on Preview, and `receiveUnshielded` / `sendUnshielded` move it. **Done** for the contract: `deposit` took 20 tNIGHT in, and `clawback` (3), `sweep` (2) and `finalize` (1) paid out; the vault's own accounting shows 5 NIGHT sent to recovery, and the recovery wallet's balance in 1AM rose by 5 tNIGHT.
- (iv) `blockTime*` behaves on chain as in the simulator. **Done** for this run: `withdraw` accepted `unlockAt = now + delay + 300 s`, `clawback` landed before `unlockAt`, and `finalize` went through 64 s after it.
- Proofs verify on chain for all seven circuits. **Done**: all seven confirmed, proved on `midnightntwrk/proof-server:9.0.2` on the test machine; 1AM balanced, signed and submitted.

### The run, 27 Nov 2026

One browser, one 1AM account holding both roles, a 15-minute vault (`51dd868a…49aa97`), 20 tNIGHT. The recovery address was a second account. Each confirmed transaction in `judges/onchain.json` links to its page on [Midnight Explorer](https://preview.midnightexplorer.com); every hash and block was checked against the public Preview indexer (`indexer.preview.midnight.network/api/v4/graphql`).

| Step | Circuit | Block | Result |
|---|---|---|---|
| Owner deploys from the guardian's bundle | deploy | 288299 | Confirmed |
| Guardian proves the key | `registerGuardian` | 288340 | Confirmed |
| Owner adds 20 NIGHT | `deposit` | 288353 | Confirmed |
| Owner, normal PIN, 2 NIGHT | `withdraw` | 288365 | "Sent ✓" |
| Owner, duress PIN, 3 NIGHT | `withdraw` | 288392 | "Sent ✓", the same screen. The guardian console read DURESS and showed the alarm |
| Guardian claws back a normal withdrawal | `clawback` | – | Refused by the circuit: `flag is not DURESS`. Nothing sent. Recorded twice (on #0, and later on #2) |
| Guardian app, by itself, at `unlockAt − 5 min` | `clawback` | 288528 | 3 NIGHT to recovery, vault frozen |
| Guardian sweeps the normal one, held by the freeze | `sweep` | 288543 | 2 NIGHT to recovery |
| Guardian re-arms | `rearm` | 288558 | Fresh PINs; the owner's bundle in this browser updated |
| Owner, the old normal PIN | `withdraw` | – | Refused by the circuit: `wrong PIN` |
| Owner, the new normal PIN, 1 NIGHT | `withdraw` | 288569 | "Sent ✓" |
| Owner, after the unlock | `finalize` | 288775 | Released |

What the run turned up, and what changed:
- **The indexer's answers are not monotonic.** Right after the deploy, one read found the contract and the next one, inside `findDeployedContract`, did not; later a sweep's state read failed the same way. Both reads happen before anything is proved or sent, so the app now retries them for up to 2 minutes (`retryWhileNotFound`).
- **1AM sometimes refuses with a bare "Request failed".** Twice, the first call after 1AM sat idle for 10+ minutes failed at balancing in about a second, and the same call went through on the next try. The scheduled clawback retries by itself after 30 s, which is how the run's clawback landed. The app's message now says to try again.
- **Proving stayed local.** With the wallet menu's proof server set to `http://localhost:6301`, the PIN and the owner secret never left the machine. The 11 proofs took 0.1 to 1.9 s each; each call took 24 to 50 s end to end, almost all of it 1AM and block inclusion.

## Midnight integration

- **Private witnesses.** These live only on their device and never leave it, except inside a zero-knowledge proof:
  - on the owner's device: the owner secret, the PIN, the slot salt and template, and the re-randomisation scalar;
  - on the guardian's device: the guardian secret key.
- **In-circuit Jubjub.** The contract uses `ecAdd`, `ecMul`, `ecMulGenerator` and `hashToCurve` for ElGamal re-randomisation and verified decryption.
- **Unshielded NIGHT custody.** Through `receiveUnshielded` / `sendUnshielded(nativeToken(), …)` to `UserAddress` recipients.
- **Block-time kernel checks.** `blockTimeLte`, `blockTimeLt` and `blockTimeGte` enforce the time-lock window and the unlock-time bounds.
- **Midnight.js 5.0.1.** The app uses these providers: `dappConnectorProofProvider` (or `httpClientProofProvider` when you prove on your own proof server) and `dappConnectorWalletProviders` (DApp Connector API v4, 1AM only; the network comes from the wallet's own configuration, see `app/src/vault/wallet.ts`), `indexerPublicDataProvider`, `levelPrivateStateProvider` (encrypted) and `FetchZkConfigProvider`.

## Repository layout

| Path | What |
|---|---|
| `contracts/src/vault.compact` | The contract (compactc 0.36.1, language 0.28) |
| `contracts/src/managed/vault/` | compactc output. The contract JS is committed; keys and zkir are rebuilt by `npm run compile` |
| `contracts/src/simulator.ts` | In-memory simulator: the real compiled circuits, no proofs, a controllable clock |
| `contracts/src/scenario.ts` | Shared setup and "type a PIN" logic, used by the tests, the harness, the bench and the app |
| `contracts/src/witnesses.ts` | Private state and witnesses |
| `contracts/src/test/` | Contract tests |
| `contracts/scripts/prove-bench.ts` | Proving benchmark |
| `packages/crypto/` | ElGamal on Jubjub, slot commitments, guardian setup, CSPRNG. Built on compact-runtime primitives, so the encodings match the circuits exactly |
| `harness/` | The statistical indistinguishability harness |
| `app/` | React 19 + Vite app: owner and guardian roles, on chain (Preview) through 1AM |
| `judges/` | `snapshot.json` (the evidence for `/judges`), `onchain.json` after the on-chain run |
| `scripts/snapshot.mjs` | Regenerates `judges/snapshot.json` |

## Compiler notes

- On compactc 0.36.1, `persistentCommit` / `persistentHash` over a struct that contains a `JubjubPoint` type-checks but crashes ZKIR key generation ("Unexpected output length of encode instruction"). The contract commits over the point coordinates (`Vector<4, Field>`) instead.
- A vector index derived from a witness is not allowed. The slot check is an OR over the four commitments.
- compactc output, including keygen, is deterministic. CI recompiles and fails if `contracts/src/managed/vault` changes.

## License and attribution

Apache-2.0. See [LICENSE](LICENSE).

Built on [Midnight](https://midnight.network): the contract is written in [Compact](https://docs.midnight.network) and the app uses Midnight.js. Made for the Midnight Buildathon, Wave 3.
