import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import type { AppRole, AuthResponse, User } from "@/types";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  deleteAuthToken,
  deleteDemoSession,
  getDemoSession,
  saveAuthToken,
  saveDemoSession,
} from "@/lib/secureStore";

/* ------------------------------------------------------------------ */
/* Autentikasi Cloud & Mode 2 Peran (Pelanggan / User & Admin)         */
/* ------------------------------------------------------------------ */

const ROLE_STORAGE_KEY = "movemate_active_role_v1";

const DEMO_USER: User = {
  id: "demo-local",
  name: "Demo User",
  email: "demo@movemate.id",
  phone: "081234567890",
  role: "user",
};
const DEMO_PASSWORD = "123456";

export const ADMIN_DEMO_EMAIL = "admin@movemate.id";
export const ADMIN_DEMO_PASSWORD = "admin123";

const ADMIN_USER: User = {
  id: "admin-movemate",
  name: "Admin MoveMate",
  email: ADMIN_DEMO_EMAIL,
  phone: "081100001234",
  role: "admin",
};

interface AuthContextType {
  user: User | null;
  session: Session | null;
  role: AppRole;
  isAdmin: boolean;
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

function isAdminEmail(email?: string | null): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  return (
    normalized === ADMIN_DEMO_EMAIL || normalized.startsWith("admin@")
  );
}

function toAppUser(user: SupabaseUser | null): User | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const metaRole: AppRole =
    meta.role === "admin" || isAdminEmail(user.email) ? "admin" : "user";
  return {
    id: user.id,
    name: String(
      meta.name ??
        meta.full_name ??
        meta.callsign ??
        user.email?.split("@")[0] ??
        "Pengguna"
    ),
    email: user.email ?? "",
    phone: String(meta.phone ?? ""),
    role: metaRole,
  };
}

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message))
    return "Email atau kata sandi salah.";
  if (/email not confirmed/i.test(message))
    return "Email belum diverifikasi. Cek inbox email atau matikan 'Confirm email' di dashboard Supabase.";
  if (/already registered|user already exists/i.test(message))
    return "Email ini sudah terdaftar. Silakan login.";
  if (/password should be at least/i.test(message))
    return "Kata sandi minimal 6 karakter.";
  if (/unable to validate email/i.test(message))
    return "Format email tidak valid.";
  if (/failed to fetch|network|fetch failed/i.test(message))
    return "Tidak dapat terhubung ke Supabase. Periksa koneksi internet dan URL di .env.";
  return message;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Terjadi kesalahan yang tidak diketahui.";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole>("user");
  const [loading, setLoading] = useState(true);

  const persistRole = async (nextRole: AppRole) => {
    setRole(nextRole);
    try {
      await AsyncStorage.setItem(ROLE_STORAGE_KEY, nextRole);
    } catch {
      // Abaikan error penyimpanan mode
    }
  };

  /* Rehidrasi sesi + langganan perubahan auth (onAuthStateChange). */
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    const bootstrap = async () => {
      try {
        const storedRole = (await AsyncStorage.getItem(ROLE_STORAGE_KEY)) as
          | AppRole
          | null;

        // Periksa sesi lokal/admin di SecureStore lebih dulu
        const savedDemo = await getDemoSession<User>();

        if (isSupabaseConfigured) {
          const client = getSupabase();
          const { data } = await client.auth.getSession();
          if (!active) return;

          if (savedDemo?.role === "admin" && !data.session?.user) {
            setUser(savedDemo);
            setRole("admin");
          } else if (data.session?.user) {
            const appUser = toAppUser(data.session.user);
            const resolvedRole: AppRole = appUser?.role ?? "user";
            setSession(data.session);
            setUser(appUser ? { ...appUser, role: resolvedRole } : null);
            setRole(resolvedRole);
            await persistRole(resolvedRole);
            if (data.session.access_token) {
              await saveAuthToken(data.session.access_token);
            }
          } else if (savedDemo) {
            const resolvedRole: AppRole = savedDemo.role ?? storedRole ?? "user";
            setUser({ ...savedDemo, role: resolvedRole });
            setRole(resolvedRole);
          }
        } else if (savedDemo && active) {
          const resolvedRole: AppRole = savedDemo.role ?? storedRole ?? "user";
          setUser({ ...savedDemo, role: resolvedRole });
          setRole(resolvedRole);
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
        if (nextSession?.user) {
          const appUser = toAppUser(nextSession.user);
          const resolvedRole: AppRole = appUser?.role ?? "user";
          setSession(nextSession);
          setUser(appUser ? { ...appUser, role: resolvedRole } : null);
          setRole(resolvedRole);
          if (nextSession.access_token) {
            void saveAuthToken(nextSession.access_token);
          }
        }
        setLoading(false);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signIn = async (
    email: string,
    password: string
  ): Promise<AuthResponse> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, message: "Format email tidak valid." };
    }
    if (!password) {
      return { success: false, message: "Kata sandi wajib diisi." };
    }

    // 1. Akun Admin MoveMate bawaan (otomatis terdeteksi dari email & sandi admin).
    if (cleanEmail === ADMIN_DEMO_EMAIL) {
      if (password === ADMIN_DEMO_PASSWORD) {
        // Pastikan tidak ada sesi Supabase user lama yang tersisa di perangkat ini
        if (isSupabaseConfigured) {
          await getSupabase()
            .auth.signOut()
            .catch(() => {});
        }
        await saveDemoSession(ADMIN_USER);
        await saveAuthToken("admin-movemate-token");
        await persistRole("admin");
        setSession(null);
        setUser(ADMIN_USER);
        return {
          success: true,
          message: "Login Admin MoveMate berhasil.",
          role: "admin",
        };
      }
      if (!isSupabaseConfigured) {
        return { success: false, message: "Kata sandi Admin salah." };
      }
    }

    // 2. Mode simulasi lokal bila .env Supabase kosong.
    if (!isSupabaseConfigured) {
      if (cleanEmail === DEMO_USER.email && password === DEMO_PASSWORD) {
        const nextUser: User = { ...DEMO_USER, role: "user" };
        await saveDemoSession(nextUser);
        await saveAuthToken("local-demo-token");
        await persistRole("user");
        setUser(nextUser);
        return {
          success: true,
          message: "Login berhasil.",
          role: "user",
        };
      }
      return {
        success: false,
        message: "Email atau kata sandi salah.",
      };
    }

    // 3. Autentikasi cloud Supabase — peran ditentukan otomatis oleh akun (admin vs user).
    try {
      const { data, error } = await getSupabase().auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        return { success: false, message: translateAuthError(error.message) };
      }

      const appUser = toAppUser(data.user);
      const detectedRole: AppRole = appUser?.role === "admin" ? "admin" : "user";

      setSession(data.session);
      setUser(appUser ? { ...appUser, role: detectedRole } : null);
      await persistRole(detectedRole);
      if (data.session?.access_token) {
        await saveAuthToken(data.session.access_token);
      }

      return {
        success: true,
        message:
          detectedRole === "admin"
            ? "Login Admin berhasil!"
            : "Login berhasil!",
        role: detectedRole,
      };
    } catch (error) {
      return {
        success: false,
        message: translateAuthError(errorMessage(error)),
      };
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
        message:
          "Pendaftaran akun asli membutuhkan Supabase. Isi file .env lalu restart Expo.",
      };
    }

    try {
      const { data, error } = await getSupabase().auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { ...metadata, role: "user" } },
      });
      if (error) {
        return { success: false, message: translateAuthError(error.message) };
      }

      if (
        !data.session &&
        data.user &&
        (data.user.identities?.length ?? 0) === 0
      ) {
        return {
          success: false,
          message: "Email ini sudah terdaftar. Silakan login.",
        };
      }

      setSession(data.session ?? null);
      setUser(toAppUser(data.user));
      await persistRole("user");
      if (data.session?.access_token) {
        await saveAuthToken(data.session.access_token);
      }

      return {
        success: true,
        role: "user",
        message: data.session
          ? "Pendaftaran berhasil! Selamat datang di MoveMate."
          : "Akun dibuat. Verifikasi email Anda terlebih dahulu, lalu login.",
      };
    } catch (error) {
      return {
        success: false,
        message: translateAuthError(errorMessage(error)),
      };
    }
  };

  const signOut = async (): Promise<void> => {
    if (isSupabaseConfigured && session) {
      await getSupabase().auth.signOut();
    }
    await deleteAuthToken();
    await deleteDemoSession();
    await persistRole("user");
    setSession(null);
    setUser(null);
  };

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      session,
      role,
      isAdmin: role === "admin",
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
    [user, session, role, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
