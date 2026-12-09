# Cirquo Mobile (React Native CLI + Standalone Convex)

Aplikasi mobile native **React Native (Bare CLI)** untuk **Cirquo — Circular Food Recovery Platform**, dilengkapi backend **Convex** mandiri (`convex/`), **Live GPS Tracking & Pengantaran Batch Hemat**, **Kompas Native Android**, **Chat & Telepon VoIP In-App**, serta **Asisten AI Ciko**.

---

## Ringkasan Fitur Utama

Cirquo Mobile mencakup **14 modul fitur utama** di **5 peran pengguna** (35 layar):

1. **Autentikasi & Multi-Role Access** — Login, Register 4 peran (Consumer, Driver, Merchant, Organic Processor), Onboarding profil & koordinat GPS, status verifikasi (`pending`, `verified`, `rejected`, `suspended`), dan ubah kata sandi.
2. **Beranda & Pencarian Surplus Terdekat** — Rekomendasi Rescue Item aktif dalam radius 30 km berbasis GPS real perangkat, kategori bahan pangan, dan shortcut filter cepat.
3. **Jelajah & Peta Interaktif Mapbox** — Pencarian teks, filter bottom sheet (jarak, harga, jam pickup, preferensi dietary), tampilan Daftar dan Peta interaktif (**Mapbox Streets** dengan fallback otomatis **OpenStreetMap/Leaflet**).
4. **Asisten AI Ciko** — Floating chatbot di kanan bawah untuk tanya jawab fitur Cirquo dan rekomendasi Rescue Item aktif berbasis **Google Gemini** (`convex/ciko.ts`), dilengkapi guardrail anti-jailbreak, disclaimer deklarasi pangan, dan tombol deep-link filter ke Jelajah.
5. **Kompas Arah ke Lokasi Merchant** — Penunjuk arah kompas real-time + jarak menuju lokasi pickup merchant berbasis sensor native Android (otomatis fallback ke arah mata angin statis bila perangkat tidak memiliki magnetometer).
6. **Reservasi & Pembayaran Midtrans Snap** — Pilihan **Diantar Driver (Batch Hemat)** dengan kalkulasi ongkir bertingkat (`Rp4.000`–`Rp12.000`) atau **Ambil Sendiri**, payment hold 15 menit, checkout **Midtrans Snap Sandbox WebView**, serta verifikasi status otomatis lewat webhook, sinkronisasi saat modal ditutup, dan cron server tiap 1 menit.
7. **Live GPS Tracking & Rute Jalan In-App** — Peta rute jalan langsung di dalam aplikasi (**Mapbox Directions API** instruksi bahasa Indonesia, fallback **OSRM**), banner arah + jarak/ETA, mode **layar penuh (fullscreen)**, ikon panah arah driver, dan antrean titik pengantaran.
8. **Pengantaran Multi-Titik Driver (Batch Hemat)** — Driver dapat menggabungkan 1–4 pesanan searah (pilih manual atau *Pilih otomatis*), mengikuti urutan pickup merchant → dropoff konsumen, membatalkan batch sebelum pickup, dan melihat riwayat serta total pendapatan ongkir.
9. **Chat Real-Time Order** — Obrolan langsung berbasis Convex (`convex/orderChat.ts`) antar Konsumen, Driver, dan Merchant pada pesanan aktif.
10. **Telepon Suara VoIP In-App (+ Fallback Dialer)** — Panggilan suara in-app (`convex/voipCalls.ts`) menggunakan **LiveKit Cloud** (SFU + TURN relay) dengan fallback **WebRTC P2P** dan **Phone Dialer** (`tel:`) antar Konsumen, Driver, dan Merchant.
11. **Manajemen Surplus Merchant & Dynamic Rescue Pricing** — Buat & terbitkan Rescue Item dengan simulasi penurunan harga dinamis, ambil foto produk langsung dari **Kamera/Galeri** → Convex Storage, dan verifikasi pickup 6 digit.
12. **Circular Routing & Recovery Organic Processor** — Pengalihan sisa surplus tak terambil ke pengolah organik terdekat dengan countdown offer, pencatatan timbangan intake, serta laporan outcome olahan (kompos, larva BSF, pakan ternak, biogas) dan *process loss*.
13. **Pelacakan Dampak & Material Flow Ledger** — Metrik berat pangan terselamatkan (`kg`), estimasi emisi CO₂e yang dihindari, penghematan/pendapatan, serta audit konservasi berat dari `LISTED` hingga `RESCUED`/`RECOVERED`/`RESIDUAL`.
14. **Admin Panel & Notifikasi Real-Time** — Dashboard platform & kualitas data, verifikasi mitra (Merchant, Organic Processor, Driver), moderasi Rescue Item, Ledger Inspector, reroute batch manual, resolusi dispute, dan notifikasi in-app.

---

## Sensor & Hardware Perangkat yang Digunakan

| Sensor / Hardware | Permission / API Android | Implementasi Utama | Kegunaan di Aplikasi |
| --- | --- | --- | --- |
| **GPS / Location** | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` (`@react-native-community/geolocation`) | `src/features/discovery/use-current-location.ts`, `src/features/delivery/use-driver-gps.ts` | Lokasi real pengguna (network/fused lock cepat untuk indoor lalu refine GPS high-accuracy), reverse geocode Mapbox, radius 30 km, streaming koordinat/kecepatan/heading live driver, koordinat onboarding & titik antar. |
| **Magnetometer** | `Sensor.TYPE_MAGNETIC_FIELD` (Native Kotlin) | `android/app/src/main/java/com/cirquo/app/CompassSensorModule.kt`, `src/features/discovery/use-compass-heading.ts` | Membaca arah medan magnet (µT) untuk memutar jarum kompas penunjuk arah ke lokasi merchant secara real-time. |
| **Accelerometer** *(+ fallback Rotation Vector)* | `Sensor.TYPE_ACCELEROMETER`, `Sensor.TYPE_ROTATION_VECTOR` (Native Kotlin) | `CompassSensorModule.kt`, `src/components/common/merchant-compass-card.tsx` | Digabung dengan magnetometer (low-pass filter gravitasi + `getRotationMatrix`) untuk menghitung azimuth kompas yang stabil. Perangkat tanpa magnetometer otomatis menampilkan arah mata angin statis tanpa error. |
| **Kamera & Galeri** | `CAMERA`, `READ_MEDIA_IMAGES` (`react-native-image-picker`) | `src/lib/product-photo.ts`, `src/screens/merchant/create-surplus-screen.tsx` | Mengambil foto produk surplus langsung dari kamera belakang atau memilih dari galeri untuk di-upload ke Convex Storage. |
| **Mikrofon & Audio** | `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` | `src/lib/voip-audio.ts`, `src/components/common/voip-call-overlay.tsx` | Input/output suara dua arah untuk panggilan **VoIP in-app** (LiveKit / WebRTC) lengkap dengan kontrol mute dan overlay panggilan masuk/keluar. |

**Utilitas perangkat tambahan:**
- **Phone Dialer (`tel:` intent)** (`src/lib/phone.ts`) — fallback telepon seluler langsung ke nomor mitra/driver.
- **Clipboard** (`@react-native-clipboard/clipboard`) — salin kode pickup 6 digit sekali ketuk.
- **Local Storage** (`@react-native-async-storage/async-storage`) — penyimpanan token sesi autentikasi dan cache lokasi terakhir.

---

## Peran Pengguna & Kemampuan Tiap Role

### 1. Guest (Belum Login)
- Menjelajahi **Beranda**, **Jelajah** (Daftar & Peta Mapbox), **Kategori**, **Profil Mitra Usaha**, **Detail Rescue Item**, **Kompas Merchant**, **Tentang Cirquo**, dan bertanya ke **Asisten AI Ciko**.
- Mendaftar akun baru (Consumer, Driver, Merchant, atau Organic Processor) atau masuk ke akun yang sudah ada.

### 2. Consumer
- Mencari dan memfilter Rescue Item berdasarkan jarak, harga, kategori, waktu pickup, dan preferensi pangan.
- Menggunakan **Ciko AI** untuk rekomendasi surplus dan langsung membuka hasil filter di tab Jelajah.
- Menggunakan **Kompas Merchant** untuk melihat arah & jarak ke lokasi pengambilan.
- Melakukan reservasi dengan memilih **Diantar Driver (Batch Hemat)** (menentukan titik antar GPS & melihat estimasi ongkir) atau **Ambil Sendiri**.
- Menyelesaikan pembayaran lewat **Midtrans Snap Sandbox** dalam batas waktu payment hold 15 menit.
- Memantau **Detail Pesanan**: peta GPS live driver (rute jalan + mode fullscreen + antrean stop + ETA), **Chat real-time** dan **Telepon VoIP** ke driver, atau melihat kode pickup 6 digit untuk ambil sendiri, serta membatalkan reservasi.
- Melihat **Dampak Pribadi** (total penghematan, berat makanan terselamatkan, estimasi CO₂e) dan mengelola **Profil** (lokasi notifikasi & ubah kata sandi).

### 3. Driver
- Melihat status GPS live dan daftar pesanan berbayar yang siap dijemput di tab **Ambil Order**.
- Menggabungkan **1–4 pesanan searah** (pilih manual atau *Pilih otomatis*) lengkap dengan estimasi total ongkir batch.
- Menjalankan pengantaran di tab **Antar Aktif**: streaming GPS live ke server, melihat peta rute jalan multi-titik (merchant → konsumen) + banner navigasi + mode fullscreen + ikon panah arah, serta menghubungi merchant/konsumen lewat **Chat** dan **Telepon VoIP**.
- Mengonfirmasi pengambilan di merchant (menunjukkan kode ambil) dan mengonfirmasi **Pesanan Sudah Sampai (Selesai)** yang otomatis mencatat event `RESCUED` di ledger, atau membatalkan batch sebelum pickup pertama selesai.
- Memantau **Riwayat Pengantaran** (jumlah batch selesai, pesanan terantar, dan total pendapatan ongkir).

### 4. Merchant (Mitra Usaha)
- Melengkapi **Onboarding Usaha** dengan koordinat GPS perangkat untuk verifikasi Admin.
- Memantau **Ringkasan & Dampak Material** (berat tercatat, terselamatkan, terolah, residu, *circularity rate*, pendapatan terealisasi, estimasi CO₂e).
- Membuat & menerbitkan **Rescue Item** dengan pratinjau **Dynamic Rescue Pricing** dan upload foto dari **Kamera/Galeri**.
- Mengelola **Antrean Pickup**: melihat pesanan yang diantar driver (beserta tombol **Chat & Telepon VoIP** ke driver) dan memverifikasi kode pickup 6 digit untuk pesanan ambil sendiri.
- Mengalihkan sisa surplus yang tidak terjual ke **Organic Processor** melalui fitur Circular Routing.

### 5. Organic Processor (Mitra Pengolah)
- Melengkapi **Onboarding Fasilitas** (jenis fasilitas, material diterima, kapasitas harian, radius pickup, jenis output, jam operasional, dan koordinat GPS).
- Memantau **Ringkasan Kapasitas & Outcome** harian.
- Mengelola **Antrean Recovery** (status *Ditawarkan*, *Diterima*, *Ditimbang* beserta countdown offer): menerima atau menolak tawaran batch.
- Mencatat **berat intake terukur** saat pengambilan serta mencatat **outcome pengolahan** (kompos, larva BSF, pakan ternak, biogas) dan *process loss*.
- Melihat **Riwayat Outcome** dan memperbarui **Profil Kapasitas & Routing**.

### 6. Admin
- Memantau **Ringkasan Platform & Kualitas Data** (total Rescue Item, aliran material, *circularity/diversion rate*, jumlah Consumer/Merchant/Processor/Driver aktif).
- Melakukan **Verifikasi Mitra** (*approve*, *reject*, *suspend*, *reinstate*) untuk Merchant, Organic Processor, dan Driver.
- Melakukan **Moderasi Rescue Item** yang bermasalah.
- Mengaudit **Material Flow Ledger Inspector** (verifikasi konservasi berat & kelengkapan timeline per item).
- Menangani **Operasi Admin**: reroute manual batch recovery yang tak terutekan dan resolusi dispute pesanan.

---

## Alur Utama Aplikasi (End-to-End Flows)

### Flow 1 — Registrasi & Verifikasi Akun
```text
Register Pilih Peran
  ├─ Consumer ─────────────────────────────────────────────► Langsung aktif (Beranda)
  ├─ Driver (isi kendaraan & plat) ──► Pending Verification ──► Admin Approve ──► Driver Shell
  └─ Merchant / Processor ──► Onboarding Profil + GPS ──► Pending Verification ──► Admin Approve ──► Merchant / Processor Shell
```

### Flow 2 — Rescue Makanan Mode Ambil Sendiri (Self-Pickup)
```text
Consumer cari item (Beranda / Jelajah Peta / Ciko AI)
  └─► Detail Rescue Item (+ Kompas arah ke Merchant)
        └─► Reservasi ("Ambil sendiri") ──► Stok ditahan 15 menit (status: reserved)
              └─► Checkout Midtrans Snap ──► Verifikasi server (webhook / auto-sync) ──► status: paid
                    └─► Consumer dapat Kode Pickup 6 digit
                          └─► Merchant verifikasi kode di tab Pickup ──► status: picked_up + Ledger: RESCUED
```

### Flow 3 — Pengantaran Driver Batch Hemat + Live Tracking, Chat & VoIP
```text
Consumer reservasi ("Diantar Driver — Batch Hemat" + titik GPS + ongkir Rp4.000–Rp12.000)
  └─► Bayar Midtrans Snap ──► Terverifikasi server (status: paid, deliveryStatus: waiting_driver)
        └─► Driver pilih 1–4 pesanan searah di tab Ambil Order ──► Rute batch multi-titik dibuat
              ├─► Driver lihat peta rute jalan (Mapbox Directions/OSRM + fullscreen + panah arah)
              ├─► Consumer pantau posisi GPS live driver, antrean titik & ETA di Detail Pesanan
              ├─► Komunikasi real-time via Chat & Telepon VoIP (Driver ↔ Merchant & Driver ↔ Consumer)
              └─► Driver konfirmasi Pickup di Merchant ──► Konfirmasi Sampai di Konsumen
                    └─► status: picked_up + deliveryStatus: delivered + Ledger: RESCUED + Ongkir masuk Riwayat Driver
```

### Flow 4 — Circular Routing ke Organic Processor (Surplus Tak Terambil)
```text
Window pickup berakhir / Merchant rute-kan sisa stok
  └─► Sistem membuat Recovery Batch & menawarkan ke Organic Processor terdekat (dengan countdown offer)
        └─► Processor terima offer ──► Ambil & catat berat intake terukur
              └─► Catat hasil olahan (kompos/BSF/biogas/pakan) + residu/process loss
                    └─► Ledger mencatat event RECOVERED / RESIDUAL (konservasi berat diaudit Admin)
```

---

## Setup Convex Standalone

1. Install dependensi:
   ```bash
   npm install
   ```
2. Login ke akun Convex CLI:
   ```bash
   npx convex login
   ```
3. Push schema, fungsi, crons, dan HTTP actions ke deployment Convex milikmu:
   ```bash
   npm run convex
   ```
4. *(Opsional untuk demo)* Isi akun contoh, Rescue Item aktif, dan order delivery di area **Kampus ITS, Sukolilo / Keputih, Surabaya**:
   ```bash
   npx convex run seed:demo
   ```
5. Set Environment Variables di **Convex Dashboard → Settings → Environment Variables** (atau via `npx convex env set <KEY> <VALUE>`):
   - `MIDTRANS_SERVER_KEY`: Server Key Midtrans Sandbox milikmu (wajib untuk transaksi, verifikasi webhook, dan auto-sync status).
   - `APP_URL`: `https://<deployment-kamu>.convex.site`
   - `GEMINI_API_KEY`: API Key Google AI Studio untuk chatbot AI **Ciko** (jika kosong/placeholder, Ciko otomatis berjalan pada mode fallback katalog & FAQ).
   - `GEMINI_MODEL` *(opsional)*: Model Gemini AI Studio yang aktif pada akunmu (mis. `gemini-3.5-flash-lite`; default kode `gemini-2.5-flash`).
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` *(opsional, free tier LiveKit Cloud)*: Untuk panggilan suara **VoIP** in-app via SFU + TURN relay. Jika kosong, otomatis fallback ke **WebRTC P2P** melalui signaling Convex + STUN publik.
6. Di **Midtrans Sandbox Dashboard → Settings → Configuration → Payment Notification URL**, arahkan ke:
   ```text
   https://<deployment-kamu>.convex.site/midtrans/webhook
   ```
   *(Sebagai pengaman tambahan bila webhook tertunda, backend juga memiliki sinkronisasi status Midtrans otomatis via cron setiap 1 menit serta saat modal pembayaran ditutup.)*
7. Salin `.env.example` menjadi `.env` dan isi **hanya** variabel client (tanpa prefix `VITE_` dan tanpa secret server):
   ```env
   CONVEX_URL=https://<deployment-kamu>.convex.cloud
   MAPBOX_ACCESS_TOKEN=<token-publik-mapbox>
   MIDTRANS_CLIENT_KEY=<midtrans-sandbox-client-key>
   ```

---

## Akun Demo (`npx convex run seed:demo`)

Data lokasi demo (merchant, processor, dan order contoh) berpusat di sekitar **Kampus ITS, Sukolilo / Keputih, Surabaya**, sedangkan lokasi user/driver di aplikasi tetap memakai GPS real perangkat.

| Peran | Email | Kata Sandi |
| --- | --- | --- |
| Driver (Terverifikasi) | `driver@cirquo.id` | `Driver12345` |
| Driver (Menunggu Verifikasi) | `driver.pending@cirquo.id` | `Driver12345` |
| Consumer | `consumer@cirquo.id` | `Consumer1234` |
| Merchant 1 (`Roti Hangat Keputih`) | `merchant@cirquo.id` | `Merchant1234` |
| Merchant 2 (`Warung Sejahtera ITS`) | `merchant2@cirquo.id` | `Merchant1234` |
| Organic Processor (`BSF Farm Sukolilo`) | `processor@cirquo.id` | `Processor123` |
| Admin | `admin@cirquo.id` | `Admin12345` |

---

## Menjalankan & Build Aplikasi

```bash
# Terminal 1: sinkronkan & pantau backend Convex
npm run convex

# Terminal 2: jalankan Metro bundler (wajib --reset-cache setelah mengubah .env)
npm start -- --reset-cache

# Terminal 3: build & jalankan di Android emulator / perangkat
npm run android
```

### Catatan Windows & Perangkat HP Android (USB)

- Jika PowerShell memblokir `npm.ps1`, gunakan `npm.cmd` / `npx.cmd`.
- Jika build CMake/Ninja di Windows terkena batas path 260 karakter, bangun APK melalui virtual drive pendek (`subst Z:`):
  ```powershell
  subst Z: "C:\path\ke\cirquo-mobile"
  cd Z:\android
  # Debug APK:
  .\gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a
  # Atau Release APK standalone (tidak butuh Metro):
  .\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
  cd C:\path\ke\cirquo-mobile
  subst Z: /D
  ```
- Untuk menjalankan di HP fisik lewat kabel USB (setelah *USB Debugging* diizinkan):
  ```powershell
  adb devices
  # Untuk mode debug + Metro:
  adb reverse tcp:8081 tcp:8081
  adb install -r android\app\build\outputs\apk\debug\app-debug.apk
  # Atau untuk mode release standalone:
  adb install -r android\app\build\outputs\apk\release\app-release.apk
  adb shell am start -n com.cirquo.app/.MainActivity
  ```

---

## Verifikasi

```bash
npm run typecheck         # TypeScript app mobile
npm run typecheck:convex  # TypeScript khusus backend convex/
npm run lint              # ESLint
npm test                  # Unit test Jest (7 suite / 31 test)
```
