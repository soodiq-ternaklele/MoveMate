/**
 * CODELAB 2 - Cloud Bridge
 * Satu (singleton) Supabase client untuk seluruh aplikasi.
 * Session disimpan oleh Supabase memakai adapter expo-secure-store.
 */
import "react-native-url-polyfill/auto";
import { getRandomBytes } from "expo-crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSecureValue, removeSecureValue, setSecureValue } from "./secureStore";

// Sebagian library Supabase membutuhkan crypto.getRandomValues; Expo menyediakan
// versi native melalui expo-crypto. Aman dipanggil berulang (hanya saat belum ada).
if (!globalThis.crypto?.getRandomValues) {
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: {
      ...(globalThis.crypto ?? {}),
      getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
        if (!array) return array;
        const random = getRandomBytes(array.byteLength);
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(random);
        return array;
      },
    },
  });
}

/** Adapter penyimpanan Supabase -> SecureStore (native) / localStorage (web demo). */
export const ExpoSecureStoreAdapter = {
  getItem: (key: string) => getSecureValue(key),
  setItem: (key: string, value: string) => setSecureValue(key, value),
  removeItem: (key: string) => removeSecureValue(key),
};

const env = process.env as Record<string, string | undefined>;
// Beberapa dashboard menyalin URL lengkap "/rest/v1/". SDK sudah menambahkan
// path itu sendiri, jadi buang agar tidak menjadi ".../rest/v1/rest/v1/...".
const rawUrl = (env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim();
const SUPABASE_URL = rawUrl.replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
const SUPABASE_ANON_KEY = (env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

/** true hanya bila .env sudah diisi dengan credential dari project Supabase sendiri. */
export const supabaseUrl = SUPABASE_URL;

export const isSupabaseConfigured =
  SUPABASE_URL.startsWith("https://") && SUPABASE_ANON_KEY.length > 20;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: ExpoSecureStoreAdapter,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/** Ambil client. Melempar pesan jelas bila .env belum diisi. */
export function getSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      "Supabase belum dikonfigurasi. Salin .env.example menjadi .env lalu isi " +
        "EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY, lalu restart Expo dengan --clear."
    );
  }
  return supabase;
}
