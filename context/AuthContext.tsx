import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import type { AuthResponse, User } from "@/types";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  deleteAuthToken,
  deleteDemoSession,
  getDemoSession,
  saveAuthToken,
  saveDemoSession,
} from "@/lib/secureStore";

/* ------------------------------------------------------------------ */
/* CODELAB 3 + 4 - Autentikasi cloud & status global                    */
/* ------------------------------------------------------------------ */

const DEMO_USER: User = {
  id: "demo-local",
  name: "Demo User",
  email: "demo@movemate.id",
  phone: "081234567890",
};
// Hanya dipakai bila .env Supabase kosong (mode simulasi lab).
const DEMO_PASSWORD = "123456";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<AuthResponse>;
  signUp: (
    email: string,
    password: string,
    metadata?: Record<string, string>
  ) => Promise<AuthResponse>;
  signOut: () => Promise<void>;
  /** Alias kompatibel dengan kode Modul 3. */
  login: (identity: string, password: string) => Promise<AuthResponse>;
  register: (
    name: string,
    email: string,
    phone: string,
    password: string
  ) => Promise<AuthResponse>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toAppUser(user: SupabaseUser | null): User | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: user.id,
    name: String(meta.name ?? meta.full_name ?? meta.callsign ?? user.email?.split("@")[0] ?? "Pengguna"),
    email: user.email ?? "",
    phone: String(meta.phone ?? ""),
  };
}

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Email atau kata sandi salah.";
  if (/email not confirmed/i.test(message))
    return "Email belum diverifikasi. Cek inbox email atau matikan 'Confirm email' di dashboard Supabase.";
  if (/already registered|user already exists/i.test(message))
    return "Email ini sudah terdaftar. Silakan login.";
  if (/password should be at least/i.test(message)) return "Kata sandi minimal 6 karakter.";
  if (/unable to validate email/i.test(message)) return "Format email tidak valid.";
  if (/failed to fetch|network|fetch failed/i.test(message))
    return "Tidak dapat terhubung ke Supabase. Periksa koneksi internet dan URL di .env.";
  return message;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Terjadi kesalahan yang tidak diketahui.";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  /* Rehidrasi sesi + langganan perubahan auth (onAuthStateChange). */
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    const bootstrap = async () => {
      try {
        if (isSupabaseConfigured) {
          const client = getSupabase();
          const { data } = await client.auth.getSession();
          if (!active) return;
          setSession(data.session ?? null);
          setUser(toAppUser(data.session?.user ?? null));
          if (data.session?.access_token) await saveAuthToken(data.session.access_token);
        } else {
          // Mode simulasi: sesi demo tetap dibaca dari brankas terenkripsi.
          const saved = await getDemoSession<User>();
          if (active && saved) setUser(saved);
        }
      } catch (error) {
        console.error("Gagal memulihkan sesi:", error);
      } finally {
        if (active) setLoading(false);
      }
    };

    void bootstrap();

    if (isSupabaseConfigured) {
      const client = getSupabase();
      const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        setSession(nextSession);
        setUser(toAppUser(nextSession?.user ?? null));
        setLoading(false);
        if (nextSession?.access_token) void saveAuthToken(nextSession.access_token);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signIn = async (email: string, password: string): Promise<AuthResponse> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, message: "Format email tidak valid." };
    }
    if (!password) return { success: false, message: "Kata sandi wajib diisi." };

    if (!isSupabaseConfigured) {
      if (cleanEmail === DEMO_USER.email && password === DEMO_PASSWORD) {
        await saveDemoSession(DEMO_USER);
        await saveAuthToken("local-demo-token");
        setUser(DEMO_USER);
        return { success: true, message: "Login demo berhasil (mode simulasi)." };
      }
      return {
        success: false,
        message: "Mode simulasi: pakai demo@movemate.id / 123456, atau isi .env Supabase untuk akun asli.",
      };
    }

    try {
      const { data, error } = await getSupabase().auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) return { success: false, message: translateAuthError(error.message) };

      setSession(data.session);
      setUser(toAppUser(data.user));
      if (data.session?.access_token) await saveAuthToken(data.session.access_token);
      return { success: true, message: "Login berhasil!" };
    } catch (error) {
      return { success: false, message: translateAuthError(errorMessage(error)) };
    }
  };

  const signUp = async (
    email: string,
    password: string,
    metadata: Record<string, string> = {}
  ): Promise<AuthResponse> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, message: "Format email tidak valid." };
    }
    if (password.length < 6) {
      return { success: false, message: "Kata sandi minimal 6 karakter." };
    }

    if (!isSupabaseConfigured) {
      return {
        success: false,
        message: "Pendaftaran akun asli membutuhkan Supabase. Isi file .env lalu restart Expo.",
      };
    }

    try {
      const { data, error } = await getSupabase().auth.signUp({
        email: cleanEmail,
        password,
        options: { data: metadata },
      });
      if (error) return { success: false, message: translateAuthError(error.message) };

      // Supabase mengembalikan identities kosong bila email memang sudah terdaftar.
      if (!data.session && data.user && (data.user.identities?.length ?? 0) === 0) {
        return { success: false, message: "Email ini sudah terdaftar. Silakan login." };
      }

      setSession(data.session ?? null);
      setUser(toAppUser(data.user));
      if (data.session?.access_token) await saveAuthToken(data.session.access_token);

      return {
        success: true,
        message: data.session
          ? "Pendaftaran berhasil! Selamat datang di MoveMate."
          : "Akun dibuat. Verifikasi email Anda terlebih dahulu, lalu login.",
      };
    } catch (error) {
      return { success: false, message: translateAuthError(errorMessage(error)) };
    }
  };

  const signOut = async (): Promise<void> => {
    if (isSupabaseConfigured) {
      await getSupabase().auth.signOut();
    }
    await deleteAuthToken();
    await deleteDemoSession();
    setSession(null);
    setUser(null);
  };

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      session,
      loading,
      isConfigured: isSupabaseConfigured,
      signIn,
      signUp,
      signOut,
      login: (identity, password) => signIn(identity, password),
      register: (name, email, phone, password) =>
        signUp(email.trim(), password, {
          name: name.trim(),
          full_name: name.trim(),
          phone: phone.trim(),
        }),
      logout: signOut,
    }),
    [user, session, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
