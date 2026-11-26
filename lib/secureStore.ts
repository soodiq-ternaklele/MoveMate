import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * CODELAB 1 - Brankas Terenkripsi
 * Token sesi TIDAK pernah disimpan di AsyncStorage.
 * - Native (iOS/Android): expo-secure-store -> Keychain / Keystore.
 * - Web: expo-secure-store tidak punya implementasi, jadi memakai localStorage
 *   HANYA sebagai fallback demo browser (tidak terenkripsi perangkat keras).
 */
const TOKEN_KEY = "movemate_session_token";
const DEMO_SESSION_KEY = "movemate_demo_session";

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function webStorage(): WebStorage | undefined {
  return (globalThis as unknown as { localStorage?: WebStorage }).localStorage;
}

/** Primordial storage: SecureStore di native, localStorage di web. */
export async function getSecureValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") return webStorage()?.getItem(key) ?? null;
  return await SecureStore.getItemAsync(key);
}

export async function setSecureValue(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function removeSecureValue(key: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

/** Simpan token (atau data rahasia lain) ke brankas terenkripsi. */
export async function saveAuthToken(token: string): Promise<void> {
  await setSecureValue(TOKEN_KEY, token);
}

/** Ambil token saat aplikasi dibuka ulang (rehidrasi sesi). */
export async function getAuthToken(): Promise<string | null> {
  return await getSecureValue(TOKEN_KEY);
}

/** Hapus token ketika logout. */
export async function deleteAuthToken(): Promise<void> {
  await removeSecureValue(TOKEN_KEY);
}

/* --- Khusus mode simulasi (Tanpa .env Supabase) ------------------------- */
/** Sesi demo juga disimpan di brankas, bukan AsyncStorage. */
export async function saveDemoSession<T>(value: T): Promise<void> {
  await setSecureValue(DEMO_SESSION_KEY, JSON.stringify(value));
}

export async function getDemoSession<T>(): Promise<T | null> {
  const raw = await getSecureValue(DEMO_SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function deleteDemoSession(): Promise<void> {
  await removeSecureValue(DEMO_SESSION_KEY);
}
