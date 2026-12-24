import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { router, Stack, useRootNavigationState, useSegments } from "expo-router";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { NotificationProvider } from "@/context/NotificationContext";
import { OrderProvider } from "@/context/OrderContext";
import NotificationRouter from "@/components/NotificationRouter";
import { colors } from "@/constants/styles";

/**
 * Penjaga Gerbang (RouteGuard):
 * <Stack /> selalu tetap ter-mount di RootLayout agar Expo Router
 * NavigationContainer tidak pernah kehilangan navigator root-nya.
 * Spinner verifikasi ditampilkan sebagai overlay di atas <Stack />.
 */
function RouteGuard({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  const segments = useSegments();
  const navigationState = useRootNavigationState();
  const navigationReady = Boolean(navigationState?.key);

  useEffect(() => {
    if (!navigationReady || loading) return;

    const firstSegment = (segments as string[])[0];
    const inAuthGroup = firstSegment === "(auth)";
    const isRootIndex = !firstSegment || firstSegment === "index";

    if (!user && !inAuthGroup) {
      router.replace("/login");
    } else if (user && (inAuthGroup || isRootIndex)) {
      router.replace(role === "admin" ? "/admin" : "/(tabs)/home");
    } else if (user && role !== "admin" && firstSegment === "admin") {
      // User biasa tidak boleh mengakses panel Admin.
      router.replace("/(tabs)/home");
    } else if (user && role === "admin" && firstSegment === "(tabs)") {
      // Admin khusus berada di panel Admin (tidak masuk tab User).
      router.replace("/admin");
    }
  }, [navigationReady, loading, user, role, segments]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {(!navigationReady || loading) && (
        <View style={guardStyles.overlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={guardStyles.label}>Memverifikasi sesi...</Text>
        </View>
      )}
    </View>
  );
}

const guardStyles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    zIndex: 999,
  },
  label: {
    color: colors.muted,
    fontWeight: "700",
  },
});

export default function RootLayout() {
  return (
    <AuthProvider>
      <OrderProvider>
        <NotificationProvider>
          <RouteGuard>
            <Stack screenOptions={{ headerShown: false }} />
            <NotificationRouter />
          </RouteGuard>
        </NotificationProvider>
      </OrderProvider>
    </AuthProvider>
  );
}
