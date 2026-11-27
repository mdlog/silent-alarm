# Silent Alarm: satu dashboard per vault

Tanggal: 27 Nov 2026 · Status: draf untuk disetujui

## Maksud

Saat ini aplikasi tersebar di enam halaman yang dipilih lewat menu atas (Beranda, Owner, Guardian, Setup, Owner setup, Evidence). Satu siklus vault (setup guardian → deploy → aktivasi → tarik dana → clawback) berarti lima kali pindah halaman. Langkah berikutnya juga hanya disebut di dalam kalimat ("Next: activate it on the Guardian page…"). Pemilik proyek merasa bagian paling rumit adalah *harus berpindah-pindah tab menu halaman untuk tiap fitur*. Ia ingin aplikasi terasa sederhana seperti aplikasi profesional standar industri.

Arah yang dipilih: **satu dashboard per vault**. Semua urusan satu vault ada di satu tempat (menu samping), dan langkah berikutnya selalu tampil sebagai kartu dengan tombolnya sendiri.

## Tujuan

- Semua fitur satu vault dapat dicapai dari satu dashboard tanpa kembali ke menu atas.
- Langkah berikutnya selalu terlihat dan bisa dijalankan dengan satu klik dari Overview.
- Setup vault menjadi satu wizard bertahap dengan tombol Continue, tidak lagi tersebar di dua halaman.
- Tampilan bersih bergaya aplikasi (sans-serif, kartu, tabel, form), bukan halaman editorial.

## Bukan tujuan

- Tidak mengubah kontrak, sirkuit, kriptografi, atau logika vault (`app/src/vault/*`, `app/src/lib/*`, `contract/`, `crypto/`).
- Tidak mengubah isi halaman Evidence (`/judges`); halaman ini hanya dipindah ke dalam kerangka baru dengan gaya yang sama.
- Tidak menambah fitur baru di luar yang sudah ada (deploy, deposit, withdraw, finalize, registerGuardian, clawback, sweep, rearm, buka vault berdasarkan alamat, ekspor bukti).

## Anti-tujuan (gagal walaupun "berfungsi")

- **Layar owner berbeda antara PIN normal dan PIN duress.** Alur Withdraw harus menampilkan hal yang sama persis ("Sent ✓", teks, warna, waktu) apa pun PIN-nya. Ini inti keamanan produk.
- **Ada tanda guardian di perangkat owner.** Di perangkat yang tidak menyimpan kunci guardian (`vault.hasGuardianKey === false`), bagian Guardian, badge alarm, dan peringatan duress tidak boleh muncul sama sekali, baik disembunyikan, dinonaktifkan, maupun kosong.
- **Clawback otomatis berhenti karena pengguna membuka bagian lain.** Daemon clawback saat ini hanya berjalan selama halaman `/guardian` terbuka. Di dashboard baru, daemon harus tetap berjalan di bagian mana pun selama ada vault dengan kunci guardian.
- **Keterbacaan mundur.** Perbaikan keterbacaan hari ini (label kapital ≥11px, teks biasa ≥12–13px, kontras ≥4.5:1) tidak boleh hilang.

## Batasan

- **Hanya on-chain.** Setiap aksi butuh 1AM terhubung dan key store terbuka, keduanya lewat menu wallet di kanan atas. `connect()` harus dipanggil langsung di handler klik, sebelum `await` apa pun, karena kalau tidak jendela persetujuan 1AM diblokir (lihat `WalletMenu.tsx`).
- **Router buatan sendiri.** Navigasi memakai `router.tsx` (`usePath`, `navigate`, `Link`) berbasis path, dan hosting statis mengirim semua path ke `index.html` (`public/_redirects`).
- **Tes:** 159 tes yang ada (contract 10, crypto 92, app 47, harness 10) harus tetap lulus; `npm run build` dan `tsc --noEmit` bersih.
- **Demo memakai dua browser berbeda:** satu untuk owner dan satu untuk guardian, masing-masing dengan 1AM-nya sendiri. Jalur dua perangkat di wizard ("Done: the owner sets up the vault" di browser guardian, "I have a bundle from my guardian" di browser owner, lalu **Open by address** dan **Activate** di browser guardian) adalah jalur utama demo dan harus paling mulus. Jalur ini belum pernah dijalankan ujung ke ujung (README: "Not yet done: a two-device run").
- **Satu browser dengan dua peran tetap didukung untuk pengujian.** Di situ sinyal guardian ditampilkan apa adanya, termasuk badge yang muncul setelah penarikan duress. Sinyal tidak disembunyikan, karena owner sungguhan tidak pernah memegang kunci guardian.

## Pendekatan yang dipertimbangkan

| | Pendekatan | Keuntungan | Kerugian |
|---|---|---|---|
| **A (dipilih)** | Satu dashboard per vault: menu samping, kartu langkah berikutnya, wizard setup di dalamnya | Klik paling sedikit; selalu jelas apa yang harus dilakukan; pola dashboard profesional (Stripe, Safe, aplikasi bank) | Fitur owner dan guardian berada di aplikasi yang sama (ditangani dengan menampilkan Guardian hanya bila kunci guardian ada) |
| B | Wizard setup, lalu dua halaman kerja (Owner, Guardian) | Setup terasa seperti onboarding | Pemakaian harian masih bolak-balik antara dua halaman |
| C | Dua ruang kerja dengan pengalih peran Owner/Guardian dan tab di dalamnya | Pemisahan peran paling jelas | Saat demo oleh satu orang, peran tetap harus diganti berkali-kali |

Pemilik memilih **A** setelah melihat mockup ketiganya.

## Desain

### Kerangka

```
┌────────────────────────────────────────────────────────────────────┐
│ silentalarm   [Vault: Mum's savings ▾]        Midnight Preview  [● 1AM yfas…aey] │
├──────────────┬─────────────────────────────────────────────────────┤
│ Overview     │                                                     │
│ Withdraw     │   isi bagian yang dipilih                           │
│ Deposit      │                                                     │
│ Activity     │                                                     │
│ Guardian (1) │   ← hanya bila vault.hasGuardianKey; angka = alarm  │
│ Settings     │                                                     │
│              │                                                     │
│ Evidence ↗   │                                                     │
└──────────────┴─────────────────────────────────────────────────────┘
```

- **Bilah atas:** logo, pemilih vault, label jaringan, dan chip wallet yang sudah ada (`WalletButton`). Pemilih vault menggantikan `VaultTabs` dan kotak "Open a vault" di `ChainGate`; isinya daftar vault, **+ New vault**, dan **Open by address** (memakai logika `ChainGate` yang ada, termasuk `joinAsGuardian`).
- **Menu samping:** Overview, Withdraw, Deposit, Activity, Guardian (bersyarat), dan Settings, dengan Evidence di bagian bawah.
- **Ponsel (≤720px):** menu samping berubah menjadi tab bar di bawah layar dengan Overview, Withdraw, Activity, Guardian (bersyarat), dan Settings. Deposit dicapai lewat tombol di Overview.
- **Hook global:** `useTicker`, `useVaultPolling`, dan `useGuardianDaemon` dipasang sekali di kerangka, bukan per halaman.

### Status sebelum dashboard

1. **Wallet belum terhubung:** layar sambutan singkat menggantikan beranda panjang. Isinya satu judul ("A vault with a silent alarm"), satu atau dua kalimat penjelasan, tombol **Connect 1AM wallet** (memanggil `connect1AM()` langsung di handler klik), dan tautan **See the evidence**.
2. **Terhubung tetapi key store terkunci, atau sedang memuat:** kartu di area konten yang mengarahkan ke menu wallet. Isinya kartu "Unlock your vault keys" dan "Loading this account's vaults…" yang sudah ada di `ChainGate`, dengan gaya baru.
3. **Terbuka tanpa vault:** Overview menampilkan keadaan kosong dengan dua tombol, **Create a vault** (membuka wizard) dan **Open by address**.

### Rute

| Path | Isi |
|---|---|
| `/` | Layar sambutan bila wallet belum terhubung; selain itu langsung ke `/app` |
| `/app` | Overview |
| `/app/withdraw`, `/app/deposit`, `/app/activity`, `/app/settings` | Bagian masing-masing |
| `/app/guardian` | Bagian Guardian; kembali ke `/app` bila vault terpilih tidak punya kunci guardian |
| `/app/new` | Wizard New vault |
| `/judges` | Evidence (path dipertahankan karena dirujuk README dan bundle) |

Rute lama dialihkan dengan `replaceState`: `/owner` → `/app`, `/guardian` → `/app/guardian`, `/guardian/setup` dan `/owner/setup` → `/app/new`.

### Overview

- **Kartu "Finish setting up":** tampil sampai vault aktif. Isinya daftar centang *Guardian key & PINs → Vault deployed → Funded → Activated* yang diturunkan dari status vault (vault ada; `view.balance > 0`; `view.guardianReady`), plus satu tombol untuk langkah berikutnya:
  - *Activate now* menjalankan `registerGuardian` bila `hasGuardianKey`.
  - Bila tidak ada kunci guardian, tampil alamat vault untuk dikirim ke guardian, dengan tombol salin.
  - *Add funds* menuju Deposit.
- **Peringatan alarm:** hanya bila `hasGuardianKey` dan ada alarm (`openAlarms`). Satu baris per penarikan duress berisi tenggat dan tombol **Claw back**. Bila vault beku, tampil peringatan beku dengan tombol menuju re-arm.
- **Angka:** saldo tersedia, time-lock, dan jumlah "on its way" terhadap limit.
- **Penarikan tertunda:** daftar dengan tombol **Release** (finalize) untuk yang sudah boleh dilepas, sama seperti `Activity` di `OwnerApp`.

### Withdraw

Alur `SendForm → PinPad → Sent` dari `OwnerApp` dipindah apa adanya sebagai isi halaman, bukan lagi gambar ponsel. Logika, pesan error (`ownerError`), dan tampilan "Sent ✓" tidak berubah. Lihat anti-tujuan pertama.

### Deposit, Activity, Settings

- **Deposit:** isi `AddFunds`.
- **Activity:** penarikan owner (dengan Release) ditambah tabel "Calls from this browser" (`EventLog`, dengan tautan explorer).
- **Settings:**
  - Detail vault: nama, alamat kontrak dengan tombol salin, time-lock, limit.
  - "Guardian gave you new PINs?" (`NewBundle`).
  - Status guardian.

  *Keputusan Claude:* alamat recovery tidak ditampilkan. `VaultView` tidak memuatnya, dan `vault/*` tidak diubah.

### Guardian (hanya bila `hasGuardianKey`)

Isi `GuardianConsole` saat ini, dalam satu tema terang:

- banner aktivasi;
- kartu alarm dengan clawback;
- tabel ledger dengan flag;
- sweep;
- banner beku dan re-arm (PIN baru);
- hasil terakhir;
- ekspor bukti.

Badge angka di menu samping menunjukkan jumlah alarm terbuka.

### Aturan tampilan sinyal guardian

*Keputusan Claude:* aturan berlaku per vault.

- Bagian Guardian, badge, dan peringatan alarm di Overview mengikuti `hasGuardianKey` dari **vault yang sedang dipilih**.
- Agar alarm vault lain tidak terlewat, pemilih vault memberi titik merah pada setiap vault yang punya kunci guardian dan alarm terbuka.
- Toast dari daemon clawback tetap seperti sekarang, untuk semua vault yang punya kunci guardian.
- Di perangkat yang tidak memegang kunci guardian satu vault pun, tidak ada sinyal guardian sama sekali.
- Tes wajib memeriksa aturan per vault ini.

### Wizard New vault (`/app/new`)

Wizard memiliki penanda langkah, tombol Back dan Continue, dan langkah yang sudah lewat bisa diklik kembali.

1. **Guardian key & PINs:** isi `GuardianSetup` (buat kunci dan PIN, tampilkan 4 PIN satu kali, bundle dengan Copy dan Download). Ada pilihan alternatif *"I have a bundle from my guardian"* (tempel atau unggah bundle) untuk pemilik di perangkat terpisah; pilihan ini melewati pembuatan kunci.

   *Keputusan Claude:* di akhir langkah 1 ada dua tombol.
   - **Continue: set up the vault here too** untuk satu browser yang memegang dua peran.
   - **Done: the owner sets up the vault** untuk guardian di perangkatnya sendiri. Wizard berhenti, dan Overview menampilkan kartu "Waiting for the owner" berisi bundle (Copy dan Download lagi) serta kolom **Open by address** untuk saat owner mengirim alamat vault.
2. **Policy:** nama vault, alamat recovery, time-lock, dan limit, seperti di `OwnerSetup`.
3. **Deploy & fund:** deploy, lalu deposit awal yang boleh dilewati. Progres deploy memakai tahap yang sudah ada.
4. **Activate:**
   - Bila browser ini memegang kunci guardian, tombol **Activate** menjalankan `registerGuardian`.
   - Bila tidak, tampil alamat vault dan instruksi agar guardian membukanya lewat **Open by address**.

   Selesai, pengguna diarahkan ke Overview vault baru.

Data wizard bertahan saat halaman dimuat ulang sebagaimana `PendingGuardian` sekarang (nama dan bundle di localStorage; PIN hanya di memori dan ditampilkan sekali).

### Gaya visual

- **Satu tema terang:** token yang ada dipakai (paper, ink, olive, `--red-ink`). Tema gelap `guardian-shell` dan `header-dark` dihapus. Merah hanya untuk alarm, beku, dan aksi berbahaya.
- **Tipografi:** teks antarmuka memakai sans-serif (DM Sans). Mono hanya untuk alamat, hash, angka tabel, dan label kecil. Serif hanya untuk logo dan judul halaman yang pendek.
- **Hapus dari layar aplikasi:** judul editorial ("A clear signal. A careful response."), ilustrasi dekoratif, dan paragraf penjelasan panjang. Sisakan satu baris bantuan per kartu bila perlu.
- **Batas keterbacaan:** sama seperti perbaikan hari ini (label kapital ≥11px, teks biasa ≥13px di layar aplikasi, kontras ≥4.5:1).

## Yang tidak berubah

- `vault/*`, `lib/*`, kontrak, kripto, dan harness.
- Logika store, kecuali tempat hook dipasang.
- Toast.
- Isi halaman Evidence.
- Format bundle dan key store.

## Diserahkan ke builder

- Susunan berkas komponen, misalnya `components/shell/*` dan `routes/app/*`, serta pemecahan `OwnerApp` dan `GuardianConsole` menjadi bagian-bagian.
- Organisasi CSS: boleh membuat bagian stylesheet baru dan membuang aturan yang tidak lagi dipakai, termasuk sisa Simulator dan kuis.
- Teks persis, ikon, dan detail jarak.
- Cara menyimpan langkah wizard yang sedang berjalan, dengan syarat tidak menyimpan PIN.
- Tes baru untuk logika murni yang ditambahkan, minimal:
  - penurunan daftar centang setup dari status vault;
  - peta pengalihan rute lama;
  - aturan "bagian Guardian hanya bila `hasGuardianKey`".

## Verifikasi

- `tsc --noEmit`, `npm run build`, dan seluruh 159 tes lama ditambah tes baru, semuanya lulus.
- Pemeriksaan browser di desktop dan 390px:
  - setiap bagian dan wizard tampil tanpa luberan;
  - pemindaian keterbacaan tidak menemukan kontras gagal selain glyph dekoratif.
- Pemeriksaan manual dengan 1AM akun 2 di Preview:
  - menghubungkan dan membuka key store;
  - membuka vault E2E yang ada;
  - menavigasi semua bagian;
  - satu deposit kecil dan satu penarikan untuk memastikan alur tetap jalan (persetujuan 1AM dilakukan pemilik).
- Gladi demo dua browser (persetujuan 1AM di kedua browser dilakukan pemilik):
  1. Browser guardian: wizard langkah 1, lalu **Done**.
  2. Bundle dipindah ke browser owner: wizard lewat "I have a bundle", lalu deploy dan isi saldo.
  3. Alamat vault dipindah ke browser guardian: **Open by address**, lalu **Activate**.
  4. Owner menarik dana dengan PIN duress: layar owner hanya menampilkan "Sent ✓", sedangkan browser guardian menampilkan alarm dan clawback.
