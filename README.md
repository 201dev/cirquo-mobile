# Cirquo Mobile (React Native CLI + Standalone Convex)

Aplikasi mobile native React Native (Bare CLI) untuk **Cirquo — Circular Food Recovery Platform**, dilengkapi backend **Convex** mandiri (`convex/`) dan fitur **GPS Live Tracking & Pengantaran Batch Hemat** oleh Driver.

## Cakupan Fitur

Seluruh peran dan alur utama Cirquo tersedia secara native:

- **Public & Auth**: Tentang Kami, Login, Pilih Peran & Register (Consumer, Driver, Merchant, Organic Processor), Onboarding Merchant & Organic Processor (dengan GPS perangkat), Pending/Rejected/Suspended Verification, dan Notifikasi.
- **Consumer**: Beranda, Jelajah (filter bottom sheet + peta interaktif Mapbox dengan fallback OpenStreetMap/Leaflet + daftar), Halaman Kategori, Profil Mitra Usaha, Detail Rescue Item + Reserve Sheet (pilih **Diantar Driver — Batch Hemat** dengan titik GPS & estimasi ongkir, atau **Ambil sendiri**), Checkout (timer payment hold 15 menit + rincian ongkir + Midtrans Snap Sandbox WebView), Daftar Pesanan, Detail Pesanan (**pelacakan GPS live driver**, antrean titik batch hemat, ETA & jarak tersisa, atau kode pickup 6 digit untuk ambil sendiri + pembatalan reservasi + timeline), Dampak Pribadi, dan Profil (lokasi notifikasi & ubah kata sandi).
- **Driver**: Ambil Order (pilih 1–4 pesanan searah ala batch hemat atau *Pilih otomatis* + estimasi ongkir), Antar Aktif (streaming GPS live ke Convex, peta rute jalan in-app multi-titik merchant → konsumen dengan Mapbox Directions/OSRM & banner navigasi, konfirmasi ambil di merchant beserta kode ambil, konfirmasi **Pesanan Sudah Sampai (Selesai)** yang mencatat event `RESCUED` ke ledger, serta batalkan batch sebelum pickup), dan Riwayat Pengantaran (total pendapatan ongkir & jumlah batch selesai).
- **Merchant**: Ringkasan Dampak Material, Daftar Rescue Item, Buat Rescue Item (Dynamic Rescue Pricing live preview + upload foto galeri ke Convex Storage), Detail Rescue Item (terbitkan draf + pilih Organic Processor untuk batch recovery), Antrean Pickup (penanda `Diantar Driver` & konfirmasi pickup 6 digit untuk ambil sendiri), Dampak Merchant, dan Notifikasi.
- **Organic Processor**: Ringkasan Kapasitas & Outcome, Antrean Recovery (Ditawarkan / Diterima / Ditimbang + countdown offer), Detail Batch (terima/tolak offer, catat intake terukur, catat outcome & process loss), Riwayat Outcome, Profil Kapasitas & Routing, dan Notifikasi.
- **Admin**: Ringkasan Platform & Kualitas Data (termasuk jumlah Driver aktif), Verifikasi Mitra (approve/reject/suspend/reinstate untuk Merchant, Organic Processor, dan Driver), Moderasi Rescue Item, Material Flow Ledger Inspector (cek konservasi berat & kelengkapan + inspeksi timeline per item), Operasi Admin (manual reroute & dispute order), dan Notifikasi.
- **Asisten AI Ciko**: Tombol floating shortcut di kanan bawah untuk tanya jawab seputar fitur aplikasi Cirquo Mobile dan pencarian preferensi makanan / Rescue Item aktif menggunakan model Gemini AI Studio (`gemini-2.5-flash`), lengkap dengan guardrail ketat dan proteksi anti-jailbreak.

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
4. *(Opsional untuk demo)* Isi akun contoh, Rescue Item aktif, dan 2 order delivery siap diambil Driver:
   ```bash
   npx convex run seed:demo
   ```
5. Set Environment Variables di **Convex Dashboard → Settings → Environment Variables**:
   - `MIDTRANS_SERVER_KEY`: Server Key Midtrans Sandbox milikmu (wajib untuk transaksi & verifikasi webhook)
   - `APP_URL`: `https://<deployment-kamu>.convex.site`
   - `GEMINI_API_KEY`: API Key dari Google AI Studio untuk chatbot AI **Ciko** (saat masih placeholder `YOUR_GEMINI_AI_STUDIO_API_KEY` atau kosong, Ciko tetap berjalan dalam mode placeholder aman berbasis katalog & FAQ Cirquo)
   - `GEMINI_MODEL` *(opsional)*: Default `gemini-2.5-flash`
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` *(opsional, free tier LiveKit Cloud Build Plan)*: Untuk panggilan suara **VoIP** in-app lewat SFU + TURN relay LiveKit Cloud. Jika dikosongkan, panggilan VoIP otomatis berjalan gratis menggunakan **WebRTC P2P** melalui signaling Convex Cloud + STUN publik.
6. Di **Midtrans Sandbox Dashboard → Settings → Configuration → Payment Notification URL**, arahkan ke:
   ```text
   https://<deployment-kamu>.convex.site/midtrans/webhook
   ```
7. Salin `.env.example` menjadi `.env` dan isi (tanpa prefix `VITE_`):
   ```env
   CONVEX_URL=https://<deployment-kamu>.convex.cloud
   MAPBOX_ACCESS_TOKEN=<opsional-token-mapbox>
   MIDTRANS_CLIENT_KEY=<midtrans-sandbox-client-key>
   ```

## Akun Demo (`npx convex run seed:demo`)

| Peran | Email | Kata Sandi |
| --- | --- | --- |
| Driver (Terverifikasi) | `driver@cirquo.id` | `Driver12345` |
| Driver (Menunggu Verifikasi) | `driver.pending@cirquo.id` | `Driver12345` |
| Consumer | `consumer@cirquo.id` | `Consumer1234` |
| Merchant 1 | `merchant@cirquo.id` | `Merchant1234` |
| Merchant 2 | `merchant2@cirquo.id` | `Merchant1234` |
| Organic Processor | `processor@cirquo.id` | `Processor123` |
| Admin | `admin@cirquo.id` | `Admin12345` |

## Menjalankan Aplikasi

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
- Jika build CMake/Ninja di Windows terkena batas path 260 karakter, bangun APK melalui virtual drive pendek:
  ```powershell
  subst Z: "C:\path\ke\cirquo-mobile"
  cd Z:\android
  .\gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a
  ```
- Untuk menjalankan debug APK di HP fisik lewat kabel USB (setelah *USB Debugging* diizinkan):
  ```powershell
  adb devices
  adb reverse tcp:8081 tcp:8081
  adb install -r android\app\build\outputs\apk\debug\app-debug.apk
  adb shell am start -n com.cirquo.app/.MainActivity
  ```

## Verifikasi

```bash
npm run typecheck         # TypeScript app mobile
npm run typecheck:convex  # TypeScript khusus backend convex/
npm run lint              # ESLint
npm test                  # Unit test Jest
```
