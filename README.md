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
