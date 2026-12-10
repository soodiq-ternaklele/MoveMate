import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useEffect, useState } from "react";
import Animated, { useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { common, colors, styles } from "@/constants/styles";
import { useOrders } from "@/context/OrderContext";

const steps = [
  ["Pembayaran Berhasil", "Pembayaran sudah diterima oleh sistem"],
  ["Driver Menuju Pickup", "Driver sedang menuju ke lokasi penjemputan"],
  ["Barang Diangkut", "Barang sudah dimuat ke dalam armada"],
  ["Dalam Perjalanan", "Driver sedang dalam perjalanan menuju tujuan"],
  ["Selesai", "Barang telah sampai di tujuan dengan selamat"],
];

const statusToIndex: Record<string, number> = {
  "Menunggu Pembayaran": 0,
  "Pembayaran Berhasil": 0,
  "Driver Menuju Pickup": 1,
  "Barang Diangkut": 2,
  "Dalam Perjalanan": 3,
  "Selesai": 4,
};

const trackingStyles = StyleSheet.create({
  mapWrap: {
    marginTop: 20,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 210,
    position: "relative",
  },
  marker: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primary,
    position: "absolute",
    top: "42%",
    left: "50%",
  },
  info: {
    marginTop: 70,
    alignItems: "center",
  },
  label: { fontWeight: "900", fontSize: 16, color: colors.text },
  coord: { fontSize: 13, color: colors.muted, marginTop: 4, textAlign: "center" },
  note: { fontSize: 12, color: colors.muted, marginTop: 4, textAlign: "center" },
});

export default function Tracking() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { orders, getOrderById } = useOrders();

  const currentOrder = id ? getOrderById(id) : orders[0];
  const activeStep = currentOrder ? (statusToIndex[currentOrder.status] ?? 3) : 3;

  // --- Device Access: Expo Location (pemantauan lokasi armada real-time) ---
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);

  // Reanimated: animasi pulse pada penanda lokasi di peta.
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 1400 }), -1, true);
  }, []);

  const startLocationTracking = async () => {
    setError(null);
    try {
      // 1. Minta izin akses lokasi (foreground).
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError(
          "Izin lokasi tidak diaktifkan. Buka pengaturan aplikasi dan izinkan akses lokasi."
        );
        return;
      }

      setTracking(true);

      // 2. Ambil lokasi terbaru sekali saat pertama kali.
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLocation(pos);

      // 3. Pantau lokasi secara berkala (jarak 5 meter atau setiap 3 detik).
      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 5,
          timeInterval: 3000,
        },
        (loc) => setLocation(loc)
      );

      return subscription;
    } catch (err: any) {
      setError(err.message || "Gagal mengakses layanan lokasi.");
    }
  };

  useEffect(() => {
    let subscription: { remove: () => void } | undefined;
    startLocationTracking().then((sub) => {
      if (sub) subscription = sub;
    });
    return () => {
      if (subscription) subscription.remove();
    };
  }, []);

  const lat = location?.coords.latitude;
  const lng = location?.coords.longitude;
  const acc = location?.coords.accuracy;

  return (
    <ScrollView style={common.screen} contentContainerStyle={common.content}>
      <View style={styles.between}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={common.title}>Tracking</Text>
          <Text style={common.subtitle} numberOfLines={1}>
            {currentOrder ? `${currentOrder.id} • ${currentOrder.vehicle}` : "MM-001 • Pickup"}
          </Text>
        </View>
        <Ionicons name="navigate-circle" size={42} color={colors.primary} />
      </View>

      {/* Kartu pemantauan lokasi real-time dengan penanda beranimasi (Reanimated) */}
      <View style={[common.card, trackingStyles.mapWrap]}>
        <Animated.View
          style={[
            trackingStyles.marker,
            {
              opacity: 1 - pulse.value * 0.4,
              transform: [{ scale: 1 + pulse.value * 1.3 }],
            },
          ]}
        />
        <View style={trackingStyles.info}>
          {error ? (
            <Text style={{ color: colors.danger, fontWeight: "700", textAlign: "center" }}>
              {error}
            </Text>
          ) : location ? (
            <>
              <Text style={trackingStyles.label}>Lokasi Armada (Real-Time)</Text>
              <Text style={trackingStyles.coord}>
                {lat?.toFixed(6)}, {lng?.toFixed(6)} • Akurasi ±{acc?.toFixed(0)} m
              </Text>
              <Text style={trackingStyles.note}>
                Driver saat ini dalam perjalanan menuju lokasi tujuan.
              </Text>
            </>
          ) : (
            <Text style={trackingStyles.note}>Mengambil lokasi...</Text>
          )}
        </View>
        <Pressable
          style={[common.button, { marginTop: 14, paddingVertical: 10, width: "75%" }]}
          disabled={tracking}
          onPress={startLocationTracking}
        >
          <Text style={common.buttonText}>
            {tracking ? "Memantau Lokasi…" : "Mulai Pantau Lokasi"}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { marginTop: 22 }]}>Status Pesanan</Text>
      {steps.map((s, i) => {
        const isDone = i <= activeStep;
        return (
          <View key={s[0]} style={styles.row}>
            <View style={{ width: 38, alignItems: "center" }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: isDone ? colors.primary : "#CBD5E1",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Ionicons
                  name={isDone ? "checkmark" : "ellipse-outline"}
                  size={17}
                  color="#FFF"
                />
              </View>
              {i < steps.length - 1 && (
                <View
                  style={{
                    height: 45,
                    width: 2,
                    backgroundColor: i < activeStep ? colors.primary : "#CBD5E1",
                  }}
                />
              )}
            </View>
            <View style={{ marginLeft: 10, paddingBottom: 20, flex: 1 }}>
              <Text style={{ fontWeight: "900", color: isDone ? "#0F172A" : "#94A3B8" }}>
                {s[0]}
              </Text>
              <Text style={styles.small}>{s[1]}</Text>
            </View>
          </View>
        );
      })}

      <Pressable
        style={common.button}
        onPress={() =>
          router.push({
            pathname: "/rating",
            params: { id: currentOrder?.id || "MM-001" },
          })
        }
      >
        <Text style={common.buttonText}>
          {currentOrder?.status === "Selesai" ? "Ubah Ulasan" : "Selesaikan & Beri Ulasan"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
