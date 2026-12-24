# MoveMate

Aplikasi tugas Pemrograman Mobile Modul 1–3 dengan tema jasa pindahan.

## Fitur demo
- Login/Register email atau nomor HP + password (local storage)
- Home/dashboard
- Pemesanan jasa pindahan
- Pickup & tujuan
- Pilihan kendaraan
- Input jumlah barang
- Estimasi biaya
- Jadwal
- Perbandingan kendaraan/harga
- QRIS/transfer bank (simulasi)
- Status pembayaran/pesanan
- Tracking pengiriman (simulasi)
- Notifikasi
- Riwayat pesanan
- Rating & ulasan

## Cara menjalankan
1. Pastikan Node.js dan Expo sudah siap.
2. Buka folder project di VS Code.
3. Jalankan:
   npm install
4. Jalankan:
   npx expo start --go
5. Scan QR dengan Expo Go.

## Catatan tugas
Versi ini sengaja menggunakan data lokal/simulasi agar dapat didemokan tanpa backend.
Map, QRIS, transfer, tracking, dan notifikasi belum terhubung ke layanan produksi.
Backend Firebase/Supabase, Google Maps, payment gateway, dan push notification dapat ditambahkan pada modul berikutnya.

## Penerapan materi Modul 1
- View, Text, TextInput, Pressable, ScrollView, FlatList-style data rendering
- StyleSheet external di constants/styles.ts
- Inline styling di beberapa komponen
- TypeScript type & interface
- Array of objects
- map() dan custom function
- Expo Router untuk screen/navigation
- @expo/vector-icons sebagai dependency

## Penerapan materi Modul 3 (Asynchronous & API Call)
- **External API + Interface**: `services/weatherService.ts` mengambil data dari API publik
  [Open-Meteo](https://open-meteo.com) (geocoding + forecast), lalu JSON-nya dimapping ke
  object ber-Interface `WeatherInfo` / `GeoResponse` / `ForecastResponse` di `types/api.ts`.
  Ditampilkan di Home melalui `components/WeatherCard.tsx` (fitur "Cuaca Hari Pindahan").
- **Custom async function**: `utils/delay.ts` membuat Promise sendiri dengan
  `new Promise((resolve) => setTimeout(resolve, ms))`; `getWeatherForCity()` adalah
  async function buatan sendiri.
- **Pre-built async function**: `fetch()` (HTTP request) dan `AsyncStorage.getItem/setItem`
  (AuthContext & OrderContext).
- **.resolve() dan .reject()**: `validateCity()` memakai `Promise.resolve()` saat kota valid
  dan `Promise.reject()` saat kosong/tidak ditemukan; error jaringan juga dikembalikan
  lewat `Promise.reject()`.
- **.then()**: `components/WeatherCard.tsx` memuat data dengan rantai
  `.then(result => ...)` → `.catch(err => ...)` → `.finally(...)`.

---

# PENERAPAN MATERI MODUL 4 (Database & Autentikasi)

| Codelab | File utama | Bukti |
| --- | --- | --- |
| 1. Brankas Terenkripsi | `lib/secureStore.ts`, `components/SecureVaultDemo.tsx`, `app/secure-vault.tsx` | Simpan → Muat → Wipe token via `expo-secure-store` |
| 2. Cloud Bridge | `lib/supabase.ts`, `.env.example` | Singleton client + adapter SecureStore; URL tampil di console |
| 3. Alur Register/Login | `app/(auth)/login.tsx`, `app/(auth)/register.tsx`, `context/AuthContext.tsx` | signUp/signIn/signOut, trim input, loading, error handling |
| 4. AuthContext & Route Guard | `context/AuthContext.tsx`, `app/_layout.tsx` | Rehidrasi sesi + `onAuthStateChange` + `useSegments()` |
| 5. Papan Misi Cloud | `app/missions.tsx`, `lib/missionService.ts`, `lib/offlineDb.ts`, `supabase/missions_rls.sql` | CRUD Postgres, RLS, pull-to-refresh, optimistic UI, cache SQLite |

## Cara menjalankan (LENGKAP)

### A. Tanpa Supabase (mode simulasi) — paling cepat untuk mencoba UI
```bash
cd "D:\Semester 5\Pemograman mobile\Lab\Demo\Modul 4\MoveMate"
npm install
npx expo start --go --clear
```
- Scan QR dengan Expo Go, atau tekan `w` untuk browser.
- Login demo: `demo@movemate.id` / `123456`.
- Sesi demo tetap disimpan di **SecureStore**, bukan AsyncStorage.
- Halaman **Profil → Brankas Terenkripsi** bisa dipakai untuk menguji Codelab 1.
- Menu **Papan Misi Cloud** memakai cache SQLite offline selama `.env` kosong.

### B. Dengan Supabase (wajib untuk penilaian Auth + RLS)
1. Buat proyek di https://supabase.com → **Project Settings → API**.
2. Salin template env:
   ```bash
   copy .env.example .env
   ```
3. Isi `.env` dengan credential proyek Anda sendiri (JANGAN menebak / hardcode):
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<ref-anda>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-key-anda>
   ```
4. Matikan verifikasi email untuk lab: **Authentication → Sign In / Providers → Email → Confirm email = OFF → Save**.
5. **SQL Editor → New query**, tempel seluruh isi `supabase/missions_rls.sql`, klik **Run**.
   (Membuat tabel `missions` + 4 kebijakan RLS.)
6. Restart Expo agar env terbaca:
   ```bash
   npx expo start --go --clear
   ```
   Catatan: `npx expo start --web --clear` untuk browser. Env `EXPO_PUBLIC_*` hanya dibaca saat bundler start.
7. Di console akan muncul: `Supabase URL: https://<ref-anda>.supabase.co`.

### Checklist demo ke asisten lab
1. **Cold start belum login** → otomatis diarahkan ke `/login` (tidak kedip).
2. **Daftar** akun baru → muncul di **Authentication → Users** Supabase.
3. **Login salah** → pesan "Email atau kata sandi salah", aplikasi tidak crash.
4. **Login benar** → otomatis masuk Home; refresh/reload aplikasi → tetap login (sesi dari SecureStore).
5. **Profil → Logout** → langsung terkunci kembali ke `/login`.
6. **Brankas Terenkripsi** → Simpan token, tutup aplikasi, buka lagi, Muat token, lalu Wipe.
7. **Papan Misi Cloud** → buat 2 misi, tandai selesai, hapus, tarik untuk refresh.
8. **Uji RLS multi-akun**: logout → daftar akun B → misi akun A **tidak terlihat** (array kosong).

## Troubleshooting
- `Unable to resolve module ./wa-sqlite/wa-sqlite.wasm` → pastikan `metro.config.js` ada (sudah disertakan).
- `Invalid login credentials` → cek email/password, atau status "Confirm email" masih aktif.
- `Invalid path specified in request URL` / `PGRST125` → `EXPO_PUBLIC_SUPABASE_URL` terisi sampai `/rest/v1/`. Cukup `https://<ref>.supabase.co` (kode sudah membersihkan suffix ini otomatis, tetapi tetap perbaiki `.env`).
- `Supabase URL: MODE SIMULASI` → file `.env` belum ada / belum diisi, lalu restart dengan `--clear`.
- `new row violates row-level security policy` → pastikan SQL RLS sudah dijalankan dan `user_id` diisi dari sesi login.
- Web: `SharedArrayBuffer` butuh header COEP/COOP — sudah diatur di `metro.config.js`.

---

# PENERAPAN MATERI MODUL 6 (Local & Push Notification)

| Bagian | File utama | Implementasi |
| --- | --- | --- |
| A. Notifikasi lokal langsung & terjadwal (5%) | `lib/notifications.ts`, `context/NotificationContext.tsx`, `components/PushNotificationsScreen.tsx`, `context/OrderContext.tsx` | `scheduleNotificationAsync` dengan `trigger: null` (langsung: `"Pesanan berhasil dibuat."`) dan trigger `TIME_INTERVAL` 5 atau 10 detik (terjadwal: `"Pengingat jadwal pindahan Anda dimulai 10 detik lagi."`), daftar aktif via `getAllScheduledNotificationsAsync()`, batal via `cancelScheduledNotificationAsync(notificationId)` |
| B. Pendaftaran push token (5%) | `lib/notifications.ts`, `context/NotificationContext.tsx`, `components/PushNotificationsScreen.tsx`, `app.json` | `Device.isDevice`, `requestPermissionsAsync()`, `setNotificationChannelAsync()` (channel `default` & `movemate-orders`), `expo-constants` (`projectId`), `getExpoPushTokenAsync({ projectId })`; token ditampilkan (`selectable`) + tombol **Salin ExponentPushToken** |
| C. Uji push jarak jauh (10%) | `app/(tabs)/push.tsx`, `components/PushNotificationsScreen.tsx`, `context/NotificationContext.tsx` | Tab **Notifikasi**, tombol salin `ExponentPushToken[...]` untuk diuji dari Expo Push Tool di browser, dan pencatatan otomatis notifikasi masuk via `addNotificationReceivedListener` |
| D. Penerimaan & perutean (15%) | `context/NotificationContext.tsx`, `components/NotificationRouter.tsx`, `app/_layout.tsx`, `app/tracking.tsx` | Membaca `data.type` & `data.orderId` (`{"type":"ORDER_UPDATE","orderId":"ORD-771"}`) → Detail Pesanan `/tracking?id=ORD-771`; menangani **Foreground**, **Background**, dan **Cold-start** secara akurat tanpa race condition |

## Setup projectId EAS (wajib untuk push token)
`getExpoPushTokenAsync()` membutuhkan `projectId`. Pilih salah satu:
1. **app.json** — sudah terkonfigurasi di `expo.extra.eas.projectId`.
2. **.env** — isi `EXPO_PUBLIC_EAS_PROJECT_ID=<project-id>` lalu restart `npx expo start --clear`.

## Checklist demo Modul 6
1. Buka tab **Notifikasi** (atau ikon lonceng di Beranda / **Profil → Pengaturan Notifikasi**).
2. **A. Notifikasi lokal & terjadwal** → tekan *Notifikasi Pesanan* (`"Pesanan berhasil dibuat."`). Pilih `5 dtk` atau `10 dtk`, tekan *Ingatkan* (`"Pengingat jadwal pindahan Anda dimulai 10 detik lagi."`) → lihat hitung mundur di kartu **Pengingat Aktif** atau tekan *Batalkan*.
3. **B. Push token** → jalankan di HP fisik → tekan *Izinkan Notifikasi* (layar izin onboarding muncul → izinkan dialog sistem) → `ExponentPushToken[...]` tampil di bagian **Perangkat Push Notification** → tekan *Salin*.
4. **C. Remote push** → buka Expo Push Tool di browser komputer → tempel token → isi judul, isi pesan, dan data JSON (`{"orderId":"ORD-771","discount":99}`) → kirim → notifikasi masuk ke HP & muncul di daftar **Notifikasi**.
5. **D. Perutean (Foreground, Background, Cold-start)** → kirim notifikasi dengan `{"type":"ORDER_UPDATE","orderId":"ORD-771"}` lalu ketuk notifikasinya pada kondisi aplikasi terbuka, di latar belakang, maupun ditutup total → langsung membuka halaman **Detail Pesanan** `#ORD-771`.

## Catatan Expo Go vs Development Build
- **Notifikasi lokal (A)** dan **perutean ketukan lokal (D)** berjalan di Expo Go (Android & iOS) serta preview browser (Web Notification API + banner in-app).
- **Remote push (B/C)** di **Expo Go Android** sudah dihapus oleh Expo sejak SDK 53 (`expo-notifications` melempar error di Expo Go Android). Untuk menguji `ExponentPushToken` dan remote push di Android fisik, bangun Development Build (`eas build --profile development --platform android` atau `npx expo run:android`), atau uji di iOS fisik.
- Channel Android `default` dan `movemate-orders` keduanya disiapkan dengan `AndroidImportance.MAX` sehingga notifikasi lokal (`trigger: null`) maupun remote push dari Expo Push Tool tampil sebagai heads-up banner lengkap dengan suara & getar.
