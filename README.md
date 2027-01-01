# BursaEdge v3.4 — Analisa Bursa Malaysia (Android + iOS)

Enjin analisa yang berjalan **sendiri setiap hari bekerja** di GitHub Actions, menyenaraikan
**Top 10 Bullish** dan **Top 10 Bearish** bagi tiga jenis pedagang, belajar daripada ketepatan
ranking lepas, dan menghantar **notifikasi ke telefon** setiap kali ada penemuan baru.
Versi 3.1 menambah **cadangan BELI/ELAK** untuk dagangan Harian, Mingguan dan Bulanan,
**graf harga** setiap saham (1 hari hingga sejak mula disenaraikan) dan **Pilihan Saya**.

> Analisa teknikal automatik untuk rujukan sahaja. **Bukan nasihat pelaburan.**

```
 GitHub Actions (6:17 ptg + 9:47 mlm MYT, Isnin–Jumaat; GitHub kerap lewat beberapa jam)
   └─ engine/  → muat turun harga (Yahoo Finance) → 3 horizon → ranking 1–10
                → nilai ketepatan semalam & laraskan pemberat faktor
                → cadangan BELI/ELAK + simulasi keputusan cadangan lepas
                → fail graf setiap saham ─► cawangan `carta` (ditulis semula setiap hari)
                → tulis data/latest.json  ─┬─► App BursaEdge (Android/iOS) semak di latar belakang
                                            │      → notifikasi tempatan bila ada penemuan baru
                                            └─► ntfy / Telegram (pilihan, push segera)
```

## Tiga jenis pedagang

| Horizon | Untuk | Pegangan | Faktor (berpemberat, belajar sendiri) | Dinilai selepas | Henti rugi |
|---|---|---|---|---|---|
| **Harian** | Day trader | 1–2 hari | Momentum 3 hari, volum disahkan arah harga, posisi harga tutup, gap pembukaan, tembusan julat 5 hari, lantunan RSI(2) | 1 hari | 1× ATR |
| **Mingguan** | Swing trader | 1–3 minggu | Momentum 10 hari, EMA9/EMA21, cerun MACD, RSI(14), tembusan julat 20 hari, aliran volum | 5 hari | 2× ATR |
| **Bulanan** | Position / musiman | 1–3 bulan | **Corak musim** (prestasi bulan yang sama sehingga 10 tahun lalu), momentum 6 bulan, SMA50/SMA200, kekuatan relatif vs KLCI, jarak dari tinggi 52 minggu | 21 hari | 3× ATR |

Setiap horizon ada penapis kecairan sendiri (contoh: Harian perlukan nilai dagangan ≥ RM1 juta sehari
dan ATR ≥ 1%). Faktor dinormalkan (z-skor) merentas semua saham, digabung, kemudian disusun:
skor tertinggi = Bullish #1, skor terendah = Bearish #1. Setiap saham disertakan alasan,
tahap keyakinan dan paras rujukan (masuk / henti rugi / sasaran).

**Pembelajaran kendiri:** selepas tempoh pegangan berlalu, enjin mengira korelasi pangkat (IC)
setiap faktor dengan pulangan sebenar dan melaraskan pemberat (had 0.4×–2× nilai asal).
Ketepatan setiap ranking direkod dan dipaparkan dalam tab **Prestasi**.

## Cadangan BELI / ELAK (tab Cadangan)

Cadangan ialah subset ranking yang lulus syarat tambahan, bagi setiap horizon:

- skor ≥ 65 dan keyakinan ≥ 60% (diketatkan +10% apabila KLCI dalam aliran menurun, dan cadangan
  BELI Mingguan/Bulanan dihadkan kepada 3);
- penapis aliran: **Harian** — tidak mengejar saham yang sudah bergerak > 2.5× ATR hari itu;
  **Mingguan** — harga atas EMA21 (BELI) / bawah EMA21 (ELAK); **Bulanan** — harga atas/bawah SMA50;
- **maklum balas kendiri**: jika ranking sesuatu horizon tepat < 40% dalam 30 penilaian terkini,
  cadangan dihadkan kepada 2 dan syarat keyakinan dinaikkan.

Setiap cadangan disertakan **gred** (A = isyarat sangat kuat dan selari dengan horizon lain,
B = kuat, C = memadai), **zon masuk**, **henti rugi**, **sasaran** dan nisbah ganjaran:risiko.
Pegangan maksimum: Harian 2, Mingguan 15, Bulanan 42 hari dagangan.

**Rekod cadangan:** setiap cadangan diikuti bar demi bar selepas tarikhnya — keputusan
*sasaran*, *henti rugi* (diperiksa dahulu jika kedua-dua paras dicapai pada hari yang sama) atau
*tamat tempoh* (keluar pada harga tutup). Kadar menang dan purata R dipaparkan dalam app.

## Graf harga & Pilihan Saya

- Tekan mana-mana saham (Cadangan, Ranking, Saham, Penemuan) untuk graf dengan julat
  **1 Hari** (bar 5 minit sesi terakhir), **1 Minggu** (30 minit), **1 Bulan**, **1 Tahun** dan
  **Sejak mula** (mingguan, sejak rekod terawal Yahoo — biasanya tahun 2000 bagi saham lama).
  Sentuh dan seret pada graf untuk melihat harga pada masa tertentu.
- **Pilih untuk dagangan**: simpan saham ke *Pilihan Saya* untuk Harian/Mingguan/Bulanan dengan
  pelan cadangan (atau pelan berasaskan ATR). App memaklumkan apabila harga tutup mencapai sasaran,
  henti rugi atau tempoh pegangan tamat. Pilihan disimpan dalam telefon sahaja.

## Hari Ini: Top 5 beli & Top 5 jual (v3.3)

Tab pertama **Hari Ini** menjawab satu soalan: apa yang patut saya beli dan jual sekarang?

- **Top 5 BELI**, disusun ikut urgensi dengan label **HARI INI / ESOK / LUSA**. Calon ialah cadangan
  BELI enjin (Gred A/B/C) dan saham bullish teratas (keyakinan ≥ 50) setiap horizon. Isyarat yang
  belum lulus syarat cadangan ditanda **Isyarat ranking** dan diundur satu sesi untuk pengesahan harga.
  Setiap kad menunjukkan zon beli, henti rugi, sasaran, anggaran untung/rugi bersih dan sebabnya.
- **Top 5 JUAL**, disusun ikut urgensi: pegangan dalam Pilihan Saya dan cadangan lepas yang masih
  terbuka (henti rugi/sasaran disentuh, hari terakhir, untung ≥ ambang, isyarat bertukar bearish),
  kemudian saham ELAK/bearish ("Jika dipegang").
- Jika enjin menggantung cadangan BELI kerana rekod lemah, kotak amaran menunjukkan kadar menang
  sebenar supaya isyarat dibaca dengan berhati-hati.
- Kesegaran data dipaparkan: tarikh harga tutup yang digunakan, dan amaran jika analisa terkini belum tiba.

## Ringkasan pagi & petang (v3.3)

Dijadualkan dalam telefon pada masa tepat (waktu Malaysia), walaupun app ditutup. Notifikasi
tempatan, tanpa pelayan push. Menekan notifikasi membuka tab Hari Ini.

- **8:30 pg — Ringkasan pagi** (boleh ubah 8:00–9:00): Top 5 beli dan saham yang perlu dijual hari
  ini, berdasarkan analisa terkini (tarikh harga tutup dinyatakan). Jika analisa baharu tiba selepas
  8:30 pg, ringkasan dihantar semula sebaik data diterima (sebelum 4 ptg).
- **4:30 ptg — Ringkasan jual** (boleh ubah), sebelum dagangan berterusan tamat 4:45 ptg: dihantar
  setiap hari dagangan, dengan saham yang perlu dijual segera di atas, menggunakan harga langsung
  terakhir yang diambil.
- **Amaran serta-merta** apabila harga langsung mencapai ambang untung (sekali sehari setiap saham).
- Butang **Uji peringatan** dan **Uji ringkasan petang** dalam Tetapan menghantar contoh dalam 1 minit.

Harga langsung diambil terus dari Yahoo Finance oleh telefon (lewat ±15 minit) setiap kali semakan
latar belakang berjalan (±30 minit, tidak dijamin oleh Android) atau app dibuka. Tanpa harga
langsung, ringkasan menggunakan harga tutup terakhir. Cuti umum Bursa tidak dikenali — ringkasan
tetap dihantar pada hari bekerja.

## Anggaran untung/rugi bersih (kos moomoo)

Setiap cadangan dan Pilihan Saya memaparkan untung/rugi **bersih** bagi modal yang anda tetapkan
(lalai RM5,000 setiap dagangan, lot 100 unit) selepas kos beli + jual moomoo Malaysia: komisen
0.03%, yuran platform RM3 setiap pesanan, yuran penjelasan Bursa 0.03% (maks RM1,000), duti setem
RM1 setiap RM1,000 atau sebahagiannya (maks RM1,000; REIT RM200), SST 8% atas komisen & yuran
platform untuk REIT. Kadar boleh diubah dalam Tetapan; semak jadual yuran rasmi moomoo.

## Tempoh pemantauan → notifikasi

1. Semasa mula guna app, pilih jenis pedagang dan **tempoh pemantauan** (10 / 20 / 40 hari dagangan).
2. Sepanjang tempoh itu enjin berjalan setiap hari, app menyemak di latar belakang dan merekod
   ketepatan — notifikasi ditahan (boleh dihidupkan awal dalam Tetapan).
3. Bila tempoh tamat, app memaklumkan ketepatan dan bertanya: **teruskan notifikasi**,
   pantau 10 hari lagi, atau senyap.
4. Fasa aktif: notifikasi dihantar setiap kali saham **baru masuk Top 10** atau **naik ≥ 2 anak
   tangga**, mengikut horizon, arah (bullish/bearish) dan had kedudukan (Top 3/5/10) yang anda pilih.

## Pasang di Android

**Pautan terus (buka di telefon):**
https://github.com/zackjay/BursaEdge/releases/download/terkini/BursaEdge.apk

<img src="docs/pasang-android-qr.png" width="260" alt="Kod QR muat turun BursaEdge.apk">

1. Imbas kod QR dengan kamera telefon (atau buka pautan di atas) → muat turun bermula.
2. Buka **BursaEdge.apk** → *Pasang*. Jika disekat, benarkan "Pasang apl tidak diketahui" untuk
   pelayar anda. Pada Samsung, matikan sementara *Tetapan → Keselamatan dan privasi → Auto Blocker*.
3. **Kemas kini:** pasang APK baru terus di atas yang lama — jangan nyahpasang — supaya tetapan,
   pemantauan dan Pilihan Saya kekal. App memaklumkan sendiri apabila versi baru tersedia
   (notifikasi + sepanduk biru; tekan untuk muat turun).
4. Supaya notifikasi tepat masa, matikan *pengoptimuman bateri* untuk BursaEdge.

## Pasang di iPhone (ditangguhkan)

> Buat masa ini iOS diketepikan: aliran kerja `bina-ios.yml` tidak berjalan automatik. Bila
> diperlukan, cetuskan manual di *Actions → Bina App iOS → Run workflow*.

iOS tidak membenarkan pemasangan APK-style. Workflow menghasilkan **BursaEdge-unsigned.ipa**;
tandatangan dengan Apple ID anda sendiri:

- **Sideloadly** (Windows/Mac, percuma): sambung iPhone ke PC → seret IPA → log masuk Apple ID →
  Start. Di iPhone: *Settings → General → VPN & Device Management* → percayai Apple ID anda, dan
  hidupkan *Developer Mode*. Apple ID percuma: app perlu ditandatangan semula setiap **7 hari**
  (Sideloadly boleh auto-refresh melalui Wi-Fi).
- **AltStore / SideStore**: alternatif yang boleh refresh terus dari iPhone.
- **Apple Developer Program (USD99/tahun)**: tandatangan sah 1 tahun atau edar melalui TestFlight.

Pada iPhone, iOS sendiri menentukan bila semakan latar belakang berjalan (boleh lewat beberapa jam).
Untuk **push segera**, aktifkan ntfy (di bawah).

## Notifikasi segera (pilihan): ntfy atau Telegram

Tetapkan di GitHub → repo → *Settings → Secrets and variables → Actions*:

| Secret | Kegunaan |
|---|---|
| `NTFY_TOPIC` | Nama topik rahsia, contoh `bursaedge-zack-8f3k2`. Pasang app **ntfy** (Android/iOS) dan langgan topik yang sama. |
| `NTFY_TOKEN` | (pilihan) jika guna pelayan ntfy sendiri yang berkata laluan |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Hantar ke bot Telegram sedia ada |

Variables (pilihan): `NOTIFIKASI_HORIZON` (contoh `harian,mingguan`), `NOTIFIKASI_SISI`
(`bullish` / `bearish`), `NOTIFIKASI_HAD_KEDUDUKAN` (contoh `5`), `NTFY_SERVER`.

## Repo private

Apabila repo ini **private**, app perlukan token untuk membaca data dan versi baharu:

1. GitHub → *Settings → Developer settings → Fine-grained tokens → Generate new token*.
2. *Repository access*: **Only select repositories** → BursaEdge. *Permissions*: **Contents: Read-only**.
   Tambah **Actions: Read and write** hanya jika mahu butang "Jalankan analisa sekarang".
3. Dalam app: *Tetapan → Sumber data (GitHub)* → tampal token → **Simpan & uji sambungan**.

Token ada tarikh luput; jana semula apabila app memaparkan "Token GitHub ditolak".
Pautan terus dan kod QR di atas hanya berfungsi dalam pelayar yang sudah log masuk GitHub.
GitHub Actions pada repo private menggunakan kuota minit akaun (bina iOS dikira 10×).

## Ujian balik dan moomoo

- `ujian_balik/LAPORAN.md` — keputusan ujian strategi mingguan dengan kos sebenar. Syarat lulus
  ditetapkan lebih awal dalam `ujian_balik/strategi_mingguan.json`. Jalankan semula melalui
  *Actions → Ujian Balik*.
- `akses_moomoo/` — alat PC untuk melihat akaun dan menghantar pesanan yang anda sahkan sendiri
  melalui OpenD. Lihat `akses_moomoo/BACA_SAYA.md`.
- Dalam app, setiap saham ada butang **Buka di moomoo**.

## Tandatangan APK

Secara lalai APK ditandatangan dengan `app/kunci/bursaedge-peribadi.keystore` supaya setiap
versi boleh dipasang sebagai kemas kini. Untuk kunci sendiri, tetapkan secrets
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD` (tukar kunci = perlu buang app lama sekali).

## Konfigurasi enjin

- `engine/universe.json` — senarai saham (kod Bursa). Kod yang gagal dimuat turun disenaraikan
  dalam app (Tetapan, bawah) dan dalam `data/latest.json` → `ticker_gagal`.
- `engine/config.json` — pemberat asas faktor, penapis kecairan, gandaan ATR, tempoh penilaian.
- Jalankan analisa manual: GitHub → *Actions → Analisa Harian → Run workflow*, atau butang
  "Jalankan analisa sekarang" dalam app (perlu token).

Uji enjin di komputer dengan data rawak (tanpa internet):

```bash
cd engine
pip install -r requirements.txt
python -m bursaedge.jalan --sampel --keluar /tmp/ujian-bursaedge
```

## Struktur

```
engine/            Enjin Python (faktor, skor, cadangan, carta, pembelajaran, notifikasi)
data/              Output harian: latest.json, state.json, sejarah/ (ditulis oleh Actions)
(cawangan carta)   Fail graf <kod>.json setiap saham — ditulis semula setiap hari
app/               App Expo / React Native (Android + iOS)
.github/workflows/ analisa-harian.yml, bina-android.yml, uji-android.yml (emulator), bina-ios.yml
```

## Had yang perlu diketahui

- Data harga akhir hari daripada Yahoo Finance (bukan suapan rasmi Bursa) — boleh lewat atau
  kadang-kadang tidak lengkap untuk saham kecil. Jika bar harian Yahoo lewat, enjin membinanya
  daripada data intraday 5 minit; bar separa semasa pasaran masih dibuka (sebelum 5 ptg) diabaikan.
- Harga sejarah dalam graf 1 Tahun / Sejak mula dilaraskan untuk dividen & pecahan saham.
- Jadual GitHub Actions boleh lewat 5–20 minit; repo public yang tiada aktiviti 60 hari akan
  menghentikan jadual (commit data harian dikira aktiviti).
- Kadar ketepatan sekitar 50% bermaksud tiada kelebihan — pantau tab Prestasi sebelum bergantung
  pada mana-mana horizon.
