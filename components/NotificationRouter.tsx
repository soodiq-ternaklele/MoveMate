import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import { router, useRootNavigationState, useSegments } from "expo-router";
import { useEffect, useRef } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/context/AuthContext";
import { useNotificationCenter } from "@/context/NotificationContext";

/**
 * 1) Memunculkan dialog izin notifikasi sistem (native popup) secara otomatis
 *    setelah pengguna berhasil Login / Daftar dan masuk ke aplikasi.
 * 2) Menangani perutean saat notifikasi diketuk (Foreground, Background, Cold-start).
 * 3) Menampilkan banner notifikasi bersih saat aplikasi sedang dibuka.
 */
export default function NotificationRouter() {
  const {
    pendingNavigation,
    consumePendingNavigation,
    foregroundBanner,
    dismissForegroundBanner,
    openNotificationRecord,
    requestPermission,
    registerPushToken,
    pushToken,
  } = useNotificationCenter();
  const { user, loading } = useAuth();
  const segments = useSegments();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const insets = useSafeAreaInsets();

  const lastExecutedKeyRef = useRef<string | null>(null);
  const promptedSessionRef = useRef<string | null>(null);

  // Reset tracker saat logout agar login/daftar berikutnya tetap memunculkan izin notifikasi.
  useEffect(() => {
    if (!user) {
      promptedSessionRef.current = null;
    }
  }, [user]);

  // Munculkan pop-up izin notifikasi sistem otomatis setelah login/daftar masuk ke Beranda.
  useEffect(() => {
    if (!user || loading || !navigationReady) return;

    const segmentList = segments as string[];
    const inMainApp =
      segmentList[0] === "(tabs)" || segmentList[0] === "admin";
    if (!inMainApp) return;

    const sessionKey = user.id || user.email || "authenticated";
    if (promptedSessionRef.current === sessionKey) return;
    promptedSessionRef.current = sessionKey;

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const status = await requestPermission();
          if (status === "granted" && Platform.OS !== "web" && !pushToken) {
            await registerPushToken();
          }
        } catch (error) {
          console.warn("Gagal meminta izin notifikasi setelah login:", error);
        }
      })();
    }, 400);

    return () => clearTimeout(timer);
  }, [
    user,
    loading,
    navigationReady,
    segments,
    requestPermission,
    registerPushToken,
    pushToken,
  ]);

  // Eksekusi perutean notifikasi tanpa bentrok dengan RouteGuard / redirect awal.
  useEffect(() => {
    if (!pendingNavigation || !navigationReady || loading || !user) return;

    const segmentList = segments as string[];
    const firstSegment = segmentList[0];
    const secondSegment = segmentList[1];
    const isSettledInApp =
      Boolean(firstSegment) &&
      firstSegment !== "(auth)" &&
      firstSegment !== "index";

    if (!isSettledInApp) return;
    if (lastExecutedKeyRef.current === pendingNavigation.key) return;

    lastExecutedKeyRef.current = pendingNavigation.key;
    const { route, needsNativeClear } = pendingNavigation;

    const clearNativeResponse = () => {
      if (!needsNativeClear || Platform.OS === "web") return;
      try {
        Notifications.clearLastNotificationResponse();
      } catch (error) {
        console.warn("Gagal membersihkan last notification response:", error);
      }
    };

    if (firstSegment === "tracking" && route.pathname === "/tracking") {
      router.replace(route);
    } else if (
      firstSegment === "(tabs)" &&
      secondSegment === "push" &&
      route.pathname === "/(tabs)/push"
    ) {
      router.replace(route);
    } else {
      router.push(route);
    }

    clearNativeResponse();
    consumePendingNavigation();
  }, [
    pendingNavigation,
    navigationReady,
    loading,
    user,
    segments,
    consumePendingNavigation,
  ]);

  if (!foregroundBanner || !user) return null;

  return (
    <View
      style={[
        s.bannerWrap,
        { top: Math.max(insets.top, Platform.OS === "web" ? 12 : 24) + 8 },
      ]}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={() => openNotificationRecord(foregroundBanner, "foreground")}
        style={s.bannerCard}
      >
        <View style={s.appIcon}>
          <Ionicons name="cube" size={22} color="#FFFFFF" />
        </View>

        <View style={s.textWrap}>
          <View style={s.headerRow}>
            <Text style={s.title} numberOfLines={1}>
              {foregroundBanner.title}
            </Text>
            <Text style={s.time}>Baru saja</Text>
          </View>
          {Boolean(foregroundBanner.body) && (
            <Text style={s.body} numberOfLines={2}>
              {foregroundBanner.body}
            </Text>
          )}
          {Platform.OS !== "web" && Boolean(foregroundBanner.nativeFallbackReason) && (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                void Linking.openSettings();
              }}
              style={s.settingsLinkRow}
            >
              <Ionicons name="settings-outline" size={12} color="#B45309" />
              <Text style={s.settingsLinkText} numberOfLines={2}>
                {foregroundBanner.nativeFallbackReason}
              </Text>
            </Pressable>
          )}
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            dismissForegroundBanner();
          }}
          hitSlop={10}
          style={s.closeBtn}
        >
          <Ionicons name="close" size={16} color="#94A3B8" />
        </Pressable>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  bannerWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 9999,
  },
  bannerCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  appIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#10B981",
    alignItems: "center",
    justifyContent: "center",
  },
  textWrap: {
    flex: 1,
    marginLeft: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
  },
  time: {
    fontSize: 12,
    color: "#94A3B8",
    fontWeight: "600",
  },
  body: {
    fontSize: 13,
    color: "#475569",
    marginTop: 2,
    lineHeight: 18,
  },
  closeBtn: {
    padding: 4,
    marginLeft: 4,
    alignSelf: "flex-start",
  },
  settingsLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: "flex-start",
  },
  settingsLinkText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#B45309",
  },
});
