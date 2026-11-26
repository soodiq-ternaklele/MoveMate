import { useEffect } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { router, Stack, useRootNavigationState, useSegments } from "expo-router";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { OrderProvider } from "@/context/OrderContext";
import { colors } from "@/constants/styles";

/**
 * CODELAB 4 - Penjaga Gerbang
 * useSegments() memeriksa segmen rute aktif. Grup "(auth)" = rute publik,
 * sisanya = area terlindung. Spinner dipakai saat sesi/div navigasi masih
 * diverifikasi supaya tidak terjadi flicker login -> home.
 */
function RouteGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const navigationState = useRootNavigationState();
  const navigationReady = Boolean(navigationState?.key);

  useEffect(() => {
    if (!navigationReady || loading) return;

    const inAuthGroup = segments[0] === "(auth)";

    if (!user && !inAuthGroup) {
      router.replace("/login");
    } else if (user && inAuthGroup) {
      router.replace("/");
    }
  }, [navigationReady, loading, user, segments]);

  if (!navigationReady || loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14 }}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.muted, fontWeight: "700" }}>Memverifikasi sesi...</Text>
      </View>
    );
  }

  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <OrderProvider>
        <RouteGuard>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="checkout" />
            <Stack.Screen name="tracking" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="rating" />
            <Stack.Screen name="orders" />
            <Stack.Screen name="missions" />
            <Stack.Screen name="secure-vault" />
            <Stack.Screen name="docs" />
          </Stack>
        </RouteGuard>
      </OrderProvider>
    </AuthProvider>
  );
}
