# Dashboard per vault — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengganti enam halaman bermenu-atas dengan satu dashboard per vault (menu samping, kartu langkah berikutnya, wizard New vault) dalam satu tema terang.

**Architecture:** Logika baru yang bisa dites ditaruh di modul murni `app/src/shell/{routes,model,actions}.ts` (Vitest, environment node, tanpa DOM). Kerangka React (`shell/AppShell.tsx`) me-resolve rute, menampilkan gerbang wallet, dan merender satu komponen per bagian (`app/src/sections/*.tsx`). Bagian-bagian ini dibangun dari potongan `OwnerApp.tsx` dan `GuardianConsole.tsx` yang sudah ada. CSS baru yang mudah dibaca ditulis di `app/src/app.css` dengan prefiks kelas `app-`. Halaman lama dan CSS mati dihapus di akhir.

**Tech Stack:** React 19, TypeScript 5.9, Vite 8, Vitest 3 (node), lucide-react, router sendiri (`app/src/router.tsx`).

**Spec:** `docs/superpowers/specs/2026-11-27-dashboard-shell-design.md`

## Global Constraints

- `app/src/vault/*`, `app/src/lib/*`, `contracts/`, `packages/crypto/`, `harness/` tidak diubah.
- Withdraw menampilkan hal yang sama persis (teks, warna, waktu, "Sent ✓") untuk PIN apa pun. Permukaan owner tidak memakai merah ("No red, ever", README).
- Sinyal guardian (bagian Guardian, badge, peringatan alarm) hanya untuk vault terpilih dengan `hasGuardianKey === true`. Pemilih vault memberi titik merah untuk setiap vault ber-kunci-guardian yang punya alarm terbuka.
- `connect1AM()` dipanggil langsung di handler klik, sebelum `await` apa pun.
- `useTicker()`, `useVaultPolling()`, dan `useGuardianDaemon()` dipasang tepat sekali, di kerangka.
- Keterbacaan: label huruf kapital ≥11px, teks biasa ≥13px di layar aplikasi, kontras ≥4.5:1. Token: `--paper #f4f2ec`, `--ink #20241f`, `--olive #65705f`, `--red-ink #c4251c`. Merah hanya untuk alarm, beku, dan aksi berbahaya.
- Rute: `/` (sambutan, atau ke `/app` bila terbuka), `/app`, `/app/withdraw`, `/app/deposit`, `/app/activity`, `/app/guardian`, `/app/settings`, `/app/new`, `/judges`. Pengalihan: `/owner`→`/app`, `/guardian`→`/app/guardian`, `/guardian/setup`→`/app/new`, `/owner/setup`→`/app/new`.
- Ponsel ≤720px: tab bar bawah berisi Overview, Withdraw, Activity, Guardian (bersyarat), Settings. Deposit dicapai lewat tombol di Overview.
- Teks tetap (dari spec dan mockup):
  - Sambutan: "A vault with a silent alarm", "Connect 1AM wallet", "See the evidence".
  - Overview: "Create a vault", "Open by address", "Finish setting up", "Activate now", "Add funds", "Claw back", "Release", "Waiting for the owner".
  - Wizard: "I have a bundle from my guardian", "Continue: set up the vault here too", "Done: the owner sets up the vault".
- `tsc --noEmit`, `npm run build`, dan semua tes (159 lama + baru) lulus.
- Commit tanpa atribusi AI dan tanpa trailer. Commit hanya bila pemilik sudah setuju (tanyakan sekali di awal eksekusi).

## Review Focus

1. **Deep link saat key store terkunci:** membuka `/app/withdraw` sebelum unlock menampilkan gerbang di dalam kerangka, lalu tetap di Withdraw setelah unlock (bukan ke sambutan atau Overview). Diuji di Task 1.
2. **URL dengan garis miring di akhir atau tidak dikenal:** `/app/` → Overview, `/owner/` → `/app`, `/app/nope` → Not found, bukan layar kosong. Diuji di Task 1.
3. **Vault terpilih berganti ke vault tanpa kunci guardian saat sedang di bagian Guardian:** berpindah ke Overview, tanpa layar kosong. `guardSection` diuji di Task 1; pemasangannya diperiksa di Task 7.
4. **Isian policy yang salah** (cap `0`, alamat recovery asal-asalan, deposit `abc`, bundle bukan JSON): menghasilkan pesan yang jelas, dan tidak ada panggilan ke chain. Diuji di Task 3.
5. **Halaman dimuat ulang di tengah wizard setelah kunci dibuat:** bundle tetap ada, PIN hilang (memang hanya ditampilkan sekali). Langkah 1 menampilkan bundle, catatan bahwa PIN hanya ditampilkan sekali, dan tombol untuk membuat ulang. Tidak crash, dan Continue tetap bisa. Pemeriksaan manual di Task 8.

---

### Task 0: Cabang kerja dan titik awal

**Files:** — (git saja)

- [ ] **Step 1:** Minta persetujuan pemilik untuk commit, lalu buat cabang: `git switch -c dashboard-shell`.
- [ ] **Step 2:** Commit pekerjaan yang tertunda sebagai titik awal.

```bash
git add app/src/styles.css .gitignore docs/superpowers
git commit -m "Readability fix, dashboard design and plan"
```

Expected: `git status` bersih.

---

### Task 1: Rute dan pengalihan

**Files:**
- Create: `app/src/shell/routes.ts`
- Test: `app/src/shell/routes.test.ts`

**Interfaces:**
- Produces:
  - `type Section = 'overview' | 'withdraw' | 'deposit' | 'activity' | 'guardian' | 'settings' | 'new'`
  - `type Route = { kind: 'welcome' } | { kind: 'app'; section: Section } | { kind: 'evidence' } | { kind: 'redirect'; to: string } | { kind: 'notFound' }`
  - `LEGACY_REDIRECTS: Readonly<Record<string, string>>`
  - `resolveRoute(path: string, ctx: { unlocked: boolean }): Route`
  - `sectionPath(section: Section): string`
  - `guardSection(section: Section, hasGuardianKey: boolean): Section`

- [ ] **Step 1: Tulis tes yang gagal**

```ts
import { LEGACY_REDIRECTS, guardSection, resolveRoute, sectionPath } from './routes';

describe('routes', () => {
  it('sends a visitor to the welcome screen, and an unlocked account to the dashboard', () => {
    expect(resolveRoute('/', { unlocked: false })).toEqual({ kind: 'welcome' });
    expect(resolveRoute('/', { unlocked: true })).toEqual({ kind: 'redirect', to: '/app' });
  });
  it('maps every section path, with or without a trailing slash', () => {
    expect(resolveRoute('/app', { unlocked: true })).toEqual({ kind: 'app', section: 'overview' });
    expect(resolveRoute('/app/', { unlocked: true })).toEqual({ kind: 'app', section: 'overview' });
    for (const s of ['withdraw', 'deposit', 'activity', 'guardian', 'settings', 'new'] as const)
      expect(resolveRoute(`/app/${s}/`, { unlocked: true })).toEqual({ kind: 'app', section: s });
  });
  it('keeps a deep link while the key store is locked', () => {
    expect(resolveRoute('/app/withdraw', { unlocked: false })).toEqual({ kind: 'app', section: 'withdraw' });
  });
  it('redirects the old pages', () => {
    expect(LEGACY_REDIRECTS).toEqual({ '/owner': '/app', '/guardian': '/app/guardian', '/guardian/setup': '/app/new', '/owner/setup': '/app/new' });
    expect(resolveRoute('/owner/', { unlocked: false })).toEqual({ kind: 'redirect', to: '/app' });
    expect(resolveRoute('/guardian/setup', { unlocked: true })).toEqual({ kind: 'redirect', to: '/app/new' });
  });
  it('keeps /judges as the evidence page and answers everything else with not found', () => {
    expect(resolveRoute('/judges', { unlocked: false })).toEqual({ kind: 'evidence' });
    expect(resolveRoute('/app/nope', { unlocked: true })).toEqual({ kind: 'notFound' });
    expect(resolveRoute('/nope', { unlocked: true })).toEqual({ kind: 'notFound' });
  });
  it('builds section paths', () => {
    expect(sectionPath('overview')).toBe('/app');
    expect(sectionPath('guardian')).toBe('/app/guardian');
  });
  it('sends the Guardian section to Overview when this browser has no guardian key for the vault', () => {
    expect(guardSection('guardian', false)).toBe('overview');
    expect(guardSection('guardian', true)).toBe('guardian');
    expect(guardSection('withdraw', false)).toBe('withdraw');
  });
});
```

- [ ] **Step 2: Jalankan dan pastikan gagal.** `cd app && npx vitest run src/shell/routes.test.ts`. Expected: FAIL, `Cannot find module './routes'`.
- [ ] **Step 3: Implementasikan `routes.ts`** dengan signature di atas. Buang satu `/` di akhir sebelum dicocokkan (kecuali path `/` sendiri).
- [ ] **Step 4: Jalankan lagi.** Expected: PASS, 7 tes.
- [ ] **Step 5: Commit.** `git add app/src/shell && git commit -m "Dashboard routes and old-page redirects"`

---

### Task 2: Model dashboard — progres setup dan sinyal guardian

**Files:**
- Create: `app/src/shell/model.ts`
- Test: `app/src/shell/model.test.ts`

**Interfaces:**
- Consumes: `classify`, `openAlarms` dari `vault/guardian.ts`; `VaultClient`, `VaultView`, `PendingView` dari `vault/types.ts`.
- Produces:
  - `type SetupStepKey = 'key' | 'deployed' | 'funded' | 'activated'`
  - `type NextAction = 'activate' | 'send-address' | 'fund'`
  - `interface SetupProgress { steps: { key: SetupStepKey; done: boolean }[]; next: NextAction | null }`
  - `setupProgress(view: Pick<VaultView, 'balance' | 'guardianReady' | 'pending'>, hasGuardianKey: boolean): SetupProgress`
  - `interface VaultSignalInput { id: string; hasGuardianKey: boolean; alarms: number }`
  - `interface GuardianSignals { showGuardian: boolean; badge: number; alarmVaults: string[] }`
  - `guardianSignals(vaults: VaultSignalInput[], selectedId: string | null): GuardianSignals`
  - `alarmCount(vault: VaultClient): number`

Aturan yang dipatok spec:
- `key` dan `deployed` selalu selesai.
- `funded` berarti `balance > 0n || pending.length > 0`; `activated` berarti `guardianReady`.
- `next`: bila belum aktif, `activate` (punya kunci guardian) atau `send-address` (tidak punya). Bila sudah aktif tetapi belum berisi dana, `fund`. Selain itu `null`.
- `alarmCount` bernilai 0 bila `!hasGuardianKey` atau `view()` melempar error. Selain itu `openAlarms(classify(view, p => vault.readFlag(p), vault.clawbackLead, vault.now())).length`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { decodeBundle, encodeBundle } from '../lib/bundle';
import { toUnits } from '../lib/format';
import { deploySimVault } from '../vault/sim';
import type { PendingView, VaultClient } from '../vault/types';
import { alarmCount, guardianSignals, setupProgress } from './model';

const v = (o: { balance?: bigint; guardianReady?: boolean; pending?: PendingView[] }) => ({ balance: 0n, guardianReady: false, pending: [], ...o });
const done = (p: ReturnType<typeof setupProgress>) => p.steps.map((s) => `${s.key}:${s.done}`);

describe('setup progress', () => {
  it('asks the guardian browser to activate first', () => {
    const p = setupProgress(v({}), true);
    expect(done(p)).toEqual(['key:true', 'deployed:true', 'funded:false', 'activated:false']);
    expect(p.next).toBe('activate');
  });
  it('asks an owner-only browser to send the address to the guardian', () => {
    expect(setupProgress(v({ balance: 5n }), false).next).toBe('send-address');
  });
  it('asks for funds once the vault is active', () => {
    expect(setupProgress(v({ guardianReady: true }), false).next).toBe('fund');
  });
  it('is finished when funded and active, also with everything on its way', () => {
    expect(setupProgress(v({ guardianReady: true, balance: 1n }), true).next).toBeNull();
    expect(setupProgress(v({ guardianReady: true, pending: [{} as PendingView] }), true).next).toBeNull();
  });
});

describe('guardian signals', () => {
  it('shows nothing on a browser without guardian keys', () => {
    expect(guardianSignals([{ id: 'a', hasGuardianKey: false, alarms: 3 }], 'a')).toEqual({ showGuardian: false, badge: 0, alarmVaults: [] });
    expect(guardianSignals([], null)).toEqual({ showGuardian: false, badge: 0, alarmVaults: [] });
  });
  it('badges the selected guardian vault', () => {
    expect(guardianSignals([{ id: 'a', hasGuardianKey: true, alarms: 2 }], 'a')).toEqual({ showGuardian: true, badge: 2, alarmVaults: ['a'] });
  });
  it('marks alarms on another guardian vault while an owner vault is selected', () => {
    const vaults = [{ id: 'a', hasGuardianKey: false, alarms: 0 }, { id: 'b', hasGuardianKey: true, alarms: 1 }];
    expect(guardianSignals(vaults, 'a')).toEqual({ showGuardian: false, badge: 0, alarmVaults: ['b'] });
  });
});

describe('alarm count', () => {
  it('counts open duress withdrawals, not normal ones', async () => {
    const sk = sampleScalar();
    const setup = makeVaultSetup({ pk: publicKey(sk) });
    const bundle = decodeBundle(encodeBundle({ guardianPk: publicKey(sk), commits: setup.commits, bundles: setup.bundles }));
    const vault = await deploySimVault({ name: 't', guardianSk: sk, pins: setup.pins, bundle, recovery: new Uint8Array(32).fill(7), delaySecs: 3_600, cap: toUnits('100') });
    await vault.deposit(toUnits('50'));
    await vault.registerGuardian();
    await vault.withdraw(setup.pins.normal, new Uint8Array(32).fill(1), 1n);
    expect(alarmCount(vault)).toBe(0);
    await vault.withdraw(setup.pins.duress[0], new Uint8Array(32).fill(1), 1n);
    expect(alarmCount(vault)).toBe(1);
  });
  it('is 0 without the guardian key, even if the view cannot load', () => {
    const owner = { hasGuardianKey: false, view: () => { throw new Error('not loaded'); } } as unknown as VaultClient;
    expect(alarmCount(owner)).toBe(0);
  });
});
```

- [ ] **Step 2: Jalankan dan pastikan gagal.** `cd app && npx vitest run src/shell/model.test.ts`. Expected: FAIL, `Cannot find module './model'`.
- [ ] **Step 3: Implementasikan `model.ts`** dengan signature dan aturan di atas. `alarmVaults` diisi id setiap vault dengan `hasGuardianKey && alarms > 0`, sesuai urutan input.
- [ ] **Step 4: Jalankan lagi.** Expected: PASS, 9 tes.
- [ ] **Step 5: Commit.** `git add app/src/shell && git commit -m "Dashboard model: setup progress and guardian signals"`

---

### Task 3: Aksi — validasi policy, deploy, buka vault, buat kunci guardian

**Files:**
- Create: `app/src/shell/actions.ts`
- Test: `app/src/shell/actions.test.ts`

**Interfaces:**
- Consumes: `decodeBundle` (`lib/bundle`), `parseUserAddress` (`lib/address`), `toUnits` (`lib/format`), `vault/chain` (lazy `import()` seperti sekarang), dan `store` (`addVault`, `selectVault`, `setChain`, `setPendingGuardian`, `recordEvent`, `act`, `toast`, `getState`).
- Produces:
  - `interface PolicyInput { name: string; bundleText: string; recovery: string; delaySecs: number; cap: string; deposit: string }`
  - `interface ParsedPolicy { name: string; bundle: OwnerBundle; recovery: Uint8Array; delaySecs: number; cap: bigint; deposit: bigint }`
  - `parsePolicy(input: PolicyInput): ParsedPolicy`: murni, melempar `Error` yang pesannya siap ditampilkan.
  - `deployFromPolicy(input: PolicyInput, onProgress: (msg: string | null) => void): Promise<VaultClient>`: isi `deploy` di `routes/OwnerSetup.tsx:33-72` tanpa `navigate`. Mencatat event deploy, `setPendingGuardian(null)`, `joinAsGuardian` bila browser ini memegang kuncinya, deposit awal opsional, `addVault`, lalu `selectVault`.
  - `openByAddress(address: string): Promise<VaultClient>`: isi tombol Open di `components/Chrome.tsx` (`ChainGate`), ditambah `setPendingGuardian(null)` setelah `joinAsGuardian` berhasil.
  - `generateGuardianKey(name: string): Promise<void>`: isi `generate` di `routes/GuardianSetup.tsx:33-40`.

- [ ] **Step 1: Tulis tes yang gagal** (hanya `parsePolicy`; tiga lainnya menyentuh chain dan diperiksa manual di Task 8).

```ts
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { encodeBundle } from '../lib/bundle';
import { parsePolicy } from './actions';

const pk = publicKey(sampleScalar());
const setup = makeVaultSetup({ pk });
const ok = { name: 'Mum', bundleText: encodeBundle({ guardianPk: pk, commits: setup.commits, bundles: setup.bundles }), recovery: 'ab'.repeat(32), delaySecs: 900, cap: '100', deposit: '' };

describe('policy form', () => {
  it('turns the form into deploy input', () => {
    expect(parsePolicy(ok)).toMatchObject({ name: 'Mum', delaySecs: 900, cap: 100_000_000n, deposit: 0n });
    expect(parsePolicy({ ...ok, deposit: '5' }).deposit).toBe(5_000_000n);
    expect(parsePolicy(ok).recovery).toEqual(new Uint8Array(32).fill(0xab));
  });
  it('rejects junk with a message a person can act on', () => {
    expect(() => parsePolicy({ ...ok, cap: '0' })).toThrow('The cap must be positive.');
    expect(() => parsePolicy({ ...ok, deposit: 'abc' })).toThrow('Enter an amount like 250 or 12.5');
    expect(() => parsePolicy({ ...ok, bundleText: 'nope' })).toThrow('not JSON');
    expect(() => parsePolicy({ ...ok, recovery: 'xyz' })).toThrow();
  });
});
```

- [ ] **Step 2: Jalankan dan pastikan gagal.** `cd app && npx vitest run src/shell/actions.test.ts`. Expected: FAIL, `Cannot find module './actions'`.
- [ ] **Step 3: Implementasikan `actions.ts`.** Urutan validasi `parsePolicy` sama dengan `OwnerSetup` sekarang: bundle, recovery, cap (>0), lalu deposit (kosong berarti `0n`). Modul `vault/chain` hanya di-`import()` di dalam fungsi async, supaya `parsePolicy` bisa dites tanpa memuat chain.
- [ ] **Step 4: Jalankan lagi.** Expected: PASS, 2 tes.
- [ ] **Step 5: Commit.** `git add app/src/shell && git commit -m "Dashboard actions: policy parsing, deploy, open by address"`

---

### Task 4: Kerangka, gerbang wallet, sambutan, dan routing

**Files:**
- Create:
  - `app/src/shell/AppShell.tsx`: `AppShell`, `ShellTop`, `Sidebar`, `TabBar`, `GateCard`, `NoVault`
  - `app/src/shell/VaultPicker.tsx`
  - `app/src/shell/Welcome.tsx`
  - `app/src/app.css`
- Modify:
  - `app/src/App.tsx`: ditulis ulang.
  - `app/src/router.tsx`: tambah `redirect(to: string): void`, yaitu `replaceState` lalu `popstate`.
  - `app/src/main.tsx`: impor `./app.css` setelah `./styles.css`.

**Interfaces:**
- Consumes: Task 1 (`resolveRoute`, `sectionPath`, `guardSection`, `Section`), Task 2 (`guardianSignals`, `alarmCount`), Task 3 (`openByAddress`), `WalletButton`, `connect1AM`, `openWalletMenu`, `use1AM` (`components/WalletMenu.tsx`), `Brand` (`components/ui.tsx`), `Toasts` (`components/Chrome.tsx`).
- Produces:
  - `AppShell({ section }: { section: Section }): JSX.Element`
  - `SECTIONS: Record<Section, () => JSX.Element>` di `AppShell.tsx`. Sampai Task 5–8 mengisinya, setiap entri boleh berupa placeholder `<NoVault />` atau kartu "Coming soon".
  - `GateCard(): JSX.Element | null`: kartu connect, unlock, atau loading dari `ChainGate`; `null` bila sudah terbuka.
  - `NoVault(): JSX.Element`: keadaan kosong dengan tombol "Create a vault" (`/app/new`) dan "Open by address" (membuka pemilih).

Perilaku:
- `App` me-resolve `resolveRoute(path, { unlocked: !!s.chainCtx })`.
  - `redirect`: memanggil `redirect(to)` di dalam `useEffect`.
  - `welcome`: `<Welcome />`.
  - `evidence`: `<ShellTop />` + `<Judges />`.
  - `app`: `<AppShell section={guardSection(section, selected?.hasGuardianKey ?? false)} />`.
  - `notFound`: kartu dengan tautan ke `/app`.
- `AppShell` memasang ketiga hook global. Bila belum terbuka, render `ShellTop` + `GateCard` tanpa menu samping, dan path dibiarkan apa adanya (Review Focus 1). Bila terbuka, render menu samping dan isi `SECTIONS[section]`.
- Tautan Guardian di menu dan tab bar hanya muncul bila `guardianSignals(...).showGuardian`, dengan badge `badge` bila > 0. `VaultPicker` memberi titik merah untuk id di `alarmVaults`, dan berisi daftar vault, "+ New vault", serta "Open by address" (input + tombol, memanggil `openByAddress`, menampilkan error via `toast('fail', 'Could not open vault', errorMessage(e))`).
- `Welcome`: `ShellTop`, judul dan dua kalimat dari mockup, tombol "Connect 1AM wallet" yang memanggil `connect1AM()` langsung di `onClick`, `GateCard` setelah terhubung, dan tautan "See the evidence" ke `/judges`.
- `app.css`: semua kelas baru diawali `app-`. Kerangka berupa grid (menu samping 220px, konten fleksibel). Di ≤720px, menu samping disembunyikan dan `app-tabbar` tampil `position: fixed; bottom: 0`. Font antarmuka DM Sans; mono hanya untuk alamat dan angka.

- [ ] **Step 1: Bangun komponen dan CSS di atas.** Pakai satu `Section`→label map: Overview, Withdraw, Deposit, Activity, Guardian, Settings, New vault.
- [ ] **Step 2: Cek tipe dan build.** `cd app && npx tsc --noEmit -p . && npm run build`. Expected: tanpa error.
- [ ] **Step 3: Tes lengkap.** `npm test` (dari root). Expected: semua lulus (159 + 18 baru).
- [ ] **Step 4: Periksa di browser** (dev server :5173, tanpa wallet):
  - `/` menampilkan sambutan.
  - `/owner`, `/guardian/setup`, dan `/app/withdraw/` menunjukkan URL yang benar dan gerbang di dalam kerangka.
  - `/app/nope` menampilkan Not found.
  - `/judges` menampilkan Evidence.
  - Lebar 390px tidak meluber.
- [ ] **Step 5: Periksa dengan 1AM** (persetujuan diklik pemilik): klik "Connect 1AM wallet" di sambutan, jendela 1AM terbuka (tidak diblokir), unlock di menu wallet, lalu halaman pindah ke `/app`.
- [ ] **Step 6: Commit.** `git add -A app/src && git commit -m "Dashboard shell: top bar, sidebar, vault picker, welcome, routing"`

---

### Task 5: Bagian Withdraw, Deposit, Activity, Settings

**Files:**
- Create: `app/src/sections/Withdraw.tsx`, `Deposit.tsx`, `Activity.tsx`, `Settings.tsx`
- Modify:
  - `app/src/components/OwnerApp.tsx`: ekspor `SendForm`, `PinPad`, `ProofScreen`, `Activity` (sebagai `OwnerActivity`), `AddFunds`, `NewBundle`, dan `ownerError`; hapus fungsi `OwnerApp`.
  - `app/src/components/GuardianConsole.tsx`: ekspor `EventLog`.
  - `app/src/shell/AppShell.tsx`: isi entri `SECTIONS`.
  - `app/src/app.css`

**Interfaces:**
- Consumes: `selectedVault`, `useStore`, `busy`, `act` (`store.ts`); `NoVault` (Task 4).
- Produces: `WithdrawSection()`, `DepositSection()`, `ActivitySection()`, `SettingsSection()`. Masing-masing merender `<NoVault />` bila belum ada vault terpilih.

Perilaku:
- **Withdraw:** mesin layar `form → pin → sent` dari `OwnerApp` (state `Screen`, reset saat `vault.id` berubah), dengan saldo tersedia dan "on its way / limit" di atasnya. Tidak ada kode yang membaca flag atau `hasGuardianKey` di berkas ini.
- **Deposit:** `AddFunds`.
- **Activity:** `OwnerActivity` (Release) lalu `EventLog` ("Calls from this browser", dengan tautan explorer).
- **Settings:** nama, alamat kontrak dengan tombol salin (`navigator.clipboard.writeText`), time-lock (`fmtDelay`), limit (`fmtNight`), status guardian (`STATUS_LABEL`), dan `NewBundle` bila `vault.loadOwnerBundle` ada.
- Gaya terang di `app.css` untuk kelas lama yang dipakai ulang (`.send-panel`, `.pin-*`, `.sent-screen`, `.activity-*`), dibatasi di bawah `.app-main`. Tidak ada merah.

- [ ] **Step 1: Pindahkan dan rangkai komponen di atas.**
- [ ] **Step 2: Cek grep.** `grep -nE "readFlag|hasGuardianKey|useGuardian|red-ink|--red\b" app/src/sections/Withdraw.tsx`. Expected: tidak ada hasil.
- [ ] **Step 3: Cek tipe, build, dan tes.** `cd app && npx tsc --noEmit -p . && npm run build && cd .. && npm test`. Expected: lulus.
- [ ] **Step 4: Periksa dengan 1AM akun 2** (vault E2E "E2E test 27 Nov"): keempat bagian tampil benar di desktop dan 390px. Satu deposit kecil berhasil (pemilik menyetujui di 1AM).
- [ ] **Step 5: Commit.** `git add -A app/src && git commit -m "Withdraw, Deposit, Activity and Settings sections"`

---

### Task 6: Overview

**Files:**
- Create: `app/src/sections/Overview.tsx`
- Modify: `app/src/shell/AppShell.tsx` (entri `overview`), `app/src/app.css`

**Interfaces:**
- Consumes: Task 2 `setupProgress`; `useGuardian`, `AlarmCard`, `FrozenBanner` (`components/GuardianConsole.tsx`); `OwnerActivity` (Task 5); `generateGuardianKey`, `openByAddress` (Task 3).
- Produces: `OverviewSection()`, `WaitingForOwnerCard()`

Perilaku, dari atas ke bawah:
1. **`WaitingForOwnerCard`** bila `s.pendingGuardian` ada. Isinya bundle dengan Copy dan Download (blob URL seperti di `GuardianSetup`), input dan tombol "Open by address", serta tautan "Continue: set up the vault here too" ke `/app/new`.
2. **Tanpa vault terpilih:** `NoVault`.
3. **"Finish setting up"** bila `next !== null`.
   - Daftar centang dari `steps`.
   - Satu tombol sesuai `next`:
     - `activate`: "Activate now", yang menjalankan `g.run('registerGuardian', () => vault.registerGuardian(), 'Vault activated')`.
     - `send-address`: alamat beserta tombol salin, dan teks "Send this address to your guardian".
     - `fund`: "Add funds" ke `/app/deposit`.
4. **Peringatan alarm,** hanya bila `vault.hasGuardianKey`. Satu `AlarmCard` per `g.alarms` (tombol "Claw back"), dan `FrozenBanner` bila `g.status === 'frozen'` dengan tautan ke `/app/guardian`.
5. **Tiga angka:** saldo tersedia, time-lock, dan on its way / limit.
6. **`OwnerActivity`.**

- [ ] **Step 1: Bangun `Overview.tsx` dan gayanya.**
- [ ] **Step 2: Cek tipe, build, dan tes.** Expected: lulus.
- [ ] **Step 3: Periksa dengan 1AM akun 2:**
  - Vault E2E (sudah aktif dan berisi) tidak menampilkan kartu setup.
  - Setelah unlock, vault yang dibuka lewat alamat dari akun tanpa kunci guardian tidak menampilkan peringatan maupun badge.
- [ ] **Step 4: Commit.** `git add -A app/src && git commit -m "Overview with next-step card and alarms"`

---

### Task 7: Bagian Guardian (tema terang)

**Files:**
- Create: `app/src/sections/Guardian.tsx`
- Modify:
  - `app/src/components/GuardianConsole.tsx`: komponen `GuardianConsole` menjadi isi bagian, tanpa judul halaman gelap.
  - `app/src/shell/AppShell.tsx`: entri `guardian` dan pemindahan otomatis.
  - `app/src/app.css`

**Interfaces:**
- Consumes: `useGuardian`, `GuardianConsole`; Task 1 `guardSection`.
- Produces: `GuardianSection()`

Perilaku:
- Isi `GuardianConsole` sekarang: banner aktivasi ("Prove guardian key"), kartu alarm, ledger dengan flag, sweep, beku dan re-arm, hasil terakhir, ekspor "Export for judges/onchain.json".
- Bila vault terpilih berganti ke vault tanpa kunci guardian selagi di `/app/guardian`, `AppShell` memanggil `redirect('/app')` (Review Focus 3).
- Gaya terang di `app.css` untuk `.alarm-card`, `.ledger-table`, `.guardian-overview`, `.frozen-banner`, `.rearm-*`, `.export-button`, `.confirm-*`, dibatasi di bawah `.app-main`. Merah memakai `var(--red-ink)` hanya untuk alarm, beku, DURESS, dan tombol clawback atau sweep.

- [ ] **Step 1: Bangun `Guardian.tsx`, pasang pemindahan, dan tulis gayanya.**
- [ ] **Step 2: Cek tipe, build, dan tes.** Expected: lulus.
- [ ] **Step 3: Periksa dengan 1AM akun 2** (vault E2E, akun ini memegang kunci guardian):
  - Bagian Guardian tampil terang.
  - Ledger memperlihatkan riwayat run 27 Nov.
  - Ganti vault ke vault tanpa kunci guardian (bila ada) memindahkan ke Overview.
  - Pindai keterbacaan: tidak ada kontras gagal.
- [ ] **Step 4: Commit.** `git add -A app/src && git commit -m "Guardian section on the light theme"`

---

### Task 8: Wizard New vault

**Files:**
- Create: `app/src/sections/NewVault.tsx`
- Modify: `app/src/shell/AppShell.tsx` (entri `new`), `app/src/app.css`

**Interfaces:**
- Consumes:
  - Task 3: `generateGuardianKey`, `parsePolicy`, `deployFromPolicy`
  - `PinCard` (`components/GuardianConsole.tsx`)
  - `useGuardian(vault).run` untuk aktivasi
  - `s.pendingGuardian`
- Produces: `NewVaultSection()`

Perilaku: `WIZARD_STEPS = ['key', 'policy', 'deploy', 'activate'] as const`. Langkah dipegang di `useState`; langkah yang sudah lewat bisa diklik. Tombol Back dan Continue.

1. **key:**
   - Sebelum kunci dibuat: nama vault dan tombol Generate (`generateGuardianKey`). Ada juga tautan "I have a bundle from my guardian", yang memunculkan textarea bundle dan input berkas, lalu Continue ke `policy` dengan bundle itu.
   - Setelah kunci dibuat: kunci publik, 4 `PinCard` (bila `pins` masih di memori), serta bundle dengan Copy dan Download.
   - Bila `pins === null` setelah muat ulang: tampilkan catatan bahwa PIN hanya ditampilkan sekali, plus tombol "Start over" (`setPendingGuardian(null)`, lalu buat kunci baru).
   - Dua tombol akhir: "Continue: set up the vault here too" (ke `policy`) dan "Done: the owner sets up the vault" (ke `/app`, tempat `WaitingForOwnerCard` muncul).
2. **policy:** nama, recovery, time-lock (15 min, 1 h, 24 h; default 24 h), cap (default `100`), dan deposit awal opsional. Continue menjalankan `parsePolicy` dan menampilkan pesannya bila gagal.
3. **deploy:** ringkasan dan tombol Deploy yang memanggil `deployFromPolicy`, dengan progres dari `onProgress`. Tombol nonaktif selama berjalan (mencegah deploy ganda). Selesai, lanjut ke `activate`.
4. **activate:**
   - Bila `vault.hasGuardianKey`: tombol Activate (`registerGuardian`); selesai, ke `/app`.
   - Bila tidak: alamat vault beserta tombol salin dan teks agar guardian membukanya lewat "Open by address", dengan tombol "Go to overview".

- [ ] **Step 1: Bangun wizard dan gayanya.**
- [ ] **Step 2: Cek tipe, build, dan tes.** Expected: lulus.
- [ ] **Step 3: Periksa tanpa chain:**
  - Generate menampilkan PIN dan bundle.
  - Muat ulang menampilkan bundle tanpa PIN, dengan catatan dan "Start over" (Review Focus 5).
  - Isian policy yang salah menampilkan pesan dari `parsePolicy`.
- [ ] **Step 4: Periksa dengan 1AM akun 2** (pemilik menyetujui): satu browser, time-lock 15 min. Generate → policy → deploy dan deposit kecil → Activate → Overview tanpa kartu setup.
- [ ] **Step 5: Commit.** `git add -A app/src && git commit -m "New vault wizard"`

---

### Task 9: Bersih-bersih, Evidence, dan README

**Files:**
- Delete: `app/src/routes/Home.tsx`, `Owner.tsx`, `Guardian.tsx`, `GuardianSetup.tsx`, `OwnerSetup.tsx`
- Modify:
  - `app/src/components/ui.tsx`: hapus `Header`, `NAV`, `Footer`, dan `PageTitle` bila tak dipakai lagi.
  - `app/src/components/Chrome.tsx`: hapus `VaultTabs` dan `ChainGate`; `Toasts` tetap.
  - `app/src/styles.css`: hapus aturan untuk kelas yang tidak lagi dirender, termasuk `.guardian-shell`, `.header-dark`, beranda, mockup ponsel, kuis, dan Simulator.
  - `README.md`: tabel rute di baris 218–226 dan langkah runbook 5–9 diganti ke rute dan nama tombol yang baru.
- Tidak disentuh: `app/e2e/device-trace.mjs` (menggerakkan UI Simulator yang sudah dihapus; di luar cakupan).

- [ ] **Step 1: Hapus berkas dan ekspor yang tidak dipakai.** `cd app && npx tsc --noEmit -p .` menjadi pemandu sampai bersih.
- [ ] **Step 2: Buang CSS mati.** Untuk setiap selector di `styles.css`, pertahankan hanya yang kelasnya masih muncul di `app/src/**/*.tsx`. Cek: `npm run build`, lalu bandingkan screenshot `/`, `/judges`, dan setiap bagian dengan sebelum langkah ini; tidak boleh ada perbedaan.
- [ ] **Step 3: Perbarui README** (tabel rute dan runbook: wizard, Open by address, Overview, Guardian).
- [ ] **Step 4: Tes lengkap.** `npm test`. Expected: 159 + 18 lulus.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "Remove the old pages and dead CSS; README for the dashboard"`

---

### Task 10: Verifikasi akhir dan gladi demo dua browser

**Files:** — (tanpa perubahan kode kecuali perbaikan yang ditemukan)

- [ ] **Step 1: Pemeriksaan otomatis.** `cd app && npx tsc --noEmit -p . && npm run build && cd .. && npm test`. Expected: semua lulus.
- [ ] **Step 2: Pindai keterbacaan** dengan pemindai dari sesi ini: `/`, `/judges`, serta setiap bagian dalam keadaan terbuka, di desktop dan 390px. Expected: tanpa kontras gagal (kecuali glyph dekoratif), tanpa luberan, dan teks biasa ≥13px.
- [ ] **Step 3: Gladi dua browser** (pemilik menyetujui setiap panggilan 1AM di kedua browser):
  1. **Browser guardian:** wizard langkah 1, lalu "Done: the owner sets up the vault". Overview menampilkan "Waiting for the owner".
  2. **Browser owner:** "I have a bundle from my guardian" (tempel bundle), policy 15 min, lalu deploy dan deposit. Langkah 4 menampilkan alamat.
  3. **Browser guardian:** "Open by address", kartu "Waiting for the owner" hilang, lalu Activate.
  4. **Owner:** withdraw dengan PIN normal, lalu dengan PIN duress. Layar owner identik ("Sent ✓", tanpa merah, tanpa badge).
  5. **Guardian:** badge dan peringatan muncul, lalu clawback (otomatis atau tombol "Claw back"), sweep, dan re-arm. Owner memuat bundle baru di Settings.
- [ ] **Step 4: Laporkan hasilnya** (termasuk yang gagal) kepada pemilik. Commit perbaikan bila ada.
