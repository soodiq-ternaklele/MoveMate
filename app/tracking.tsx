import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { colors } from "@/constants/styles";
import { useAuth } from "@/context/AuthContext";
import { useNotificationCenter } from "@/context/NotificationContext";
import { useOrders } from "@/context/OrderContext";
import { prepareTransferProofForCloud } from "@/lib/orderService";
import type { OrderStatus, TransferProof } from "@/types";

const timelineSteps: Array<{
  status: OrderStatus;
  title: string;
  desc: string;
}> = [
  {
    status: "Pembayaran Berhasil",
    title: "Pembayaran Selesai & Diproses",
    desc: "Pembayaran telah diverifikasi admin. Pesanan sedang disiapkan.",
  },
  {
    status: "Driver Menuju Pickup",
    title: "Kurir Menuju Penjemputan",
    desc: "Armada MoveMate sedang menuju titik penjemputan barang Anda.",
  },
  {
    status: "Barang Diangkut",
    title: "Barang Diangkut",
    desc: "Seluruh barang pindahan sudah dimuat dengan aman ke armada.",
  },
  {
    status: "Dalam Perjalanan",
    title: "Dalam Perjalanan",
    desc: "Kurir sedang dalam perjalanan menuju alamat tujuan.",
  },
  {
    status: "Selesai",
    title: "Selesai",
    desc: "Barang telah sampai di tujuan dengan selamat.",
  },
];

const statusToIndex: Record<string, number> = {
  "Menunggu Verifikasi": -1,
  "Menunggu Pembayaran": -1,
  "Pembayaran Ditolak": -1,
  "Pembayaran Berhasil": 0,
  "Driver Menuju Pickup": 1,
  "Barang Diangkut": 2,
  "Dalam Perjalanan": 3,
  Selesai: 4,
};

function firstParam(value?: string | string[]): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function isImageProof(proof?: TransferProof): boolean {
  if (!proof || !proof.uri) return false;
  if (proof.mimeType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|heic)$/i.test(proof.name || proof.uri);
}

export default function Tracking() {
  const insets = useSafeAreaInsets();
  const { isAdmin } = useAuth();
  const params = useLocalSearchParams<{
    id?: string;
    notifDiscount?: string;
  }>();

  const { orders, getOrderById, resubmitTransferProof } = useOrders();
  const {
    scheduledList,
    scheduleReminderNotification,
    cancelScheduledNotification,
  } = useNotificationCenter();

  const requestedId = firstParam(params.id);
  const notifDiscount = firstParam(params.notifDiscount);

  const currentOrder = requestedId ? getOrderById(requestedId) : orders[0];
  const displayId = currentOrder?.id || requestedId || "ORD-771";
  const currentStatus = currentOrder?.status || "Dalam Perjalanan";
  const isWaitingVerification =
    currentStatus === "Menunggu Verifikasi" ||
    currentStatus === "Menunggu Pembayaran";
  const isPaymentRejected = currentStatus === "Pembayaran Ditolak";
  const activeStep = statusToIndex[currentStatus] ?? 3;

  const basePrice = currentOrder?.total ?? currentOrder?.price ?? 150000;
  const parsedDiscount = notifDiscount ? Number(notifDiscount) : 0;
  const hasDiscount =
    Number.isFinite(parsedDiscount) &&
    parsedDiscount > 0 &&
    parsedDiscount <= 100;
  const finalPrice = hasDiscount
    ? Math.max(0, Math.round(basePrice * (1 - parsedDiscount / 100)))
    : basePrice;

  const activeOrderReminder = scheduledList.find(
    (item) =>
      String(item.data?.orderId ?? "").toLowerCase() === displayId.toLowerCase()
  );

  const [showLiveMap, setShowLiveMap] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [resubmitting, setResubmitting] = useState(false);

  // --- Device Access (Modul 5): Expo Location (hanya aktif saat pengguna membuka "Lacak Armada?") ---
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const locationSubRef = useRef<{ remove: () => void } | null>(null);

  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 1400 }), -1, true);
  }, [pulse]);

  const animatedMarkerStyle = useAnimatedStyle(() => ({
    opacity: 1 - pulse.value * 0.4,
    transform: [{ scale: 1 + pulse.value * 1.25 }],
  }));

  const stopLocationTracking = () => {
    if (locationSubRef.current) {
      locationSubRef.current.remove();
      locationSubRef.current = null;
    }
    setTracking(false);
  };

  const startLocationTracking = async () => {
    setError(null);
    stopLocationTracking();
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError(
          "Izin lokasi tidak diaktifkan. Izinkan akses lokasi di pengaturan perangkat."
        );
        return;
      }

      setTracking(true);

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLocation(pos);

      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 5,
          timeInterval: 3000,
        },
        (loc) => setLocation(loc)
      );

      locationSubRef.current = subscription;
    } catch (err: any) {
      setTracking(false);
      setError(err.message || "Gagal mengakses layanan lokasi.");
    }
  };

  useEffect(() => {
    if (showLiveMap) {
      void startLocationTracking();
    } else {
      stopLocationTracking();
    }
    return () => {
      stopLocationTracking();
    };
  }, [showLiveMap]);

  const handleScheduleReminder = async () => {
    setReminderBusy(true);
    setReminderNotice(null);
    try {
      await scheduleReminderNotification({
        title: "Pengingat Jadwal Pindahan",
        body: "Pengingat jadwal pindahan Anda dimulai 10 detik lagi.",
        seconds: 10,
        data: {
          type: "SCHEDULE_REMINDER",
          orderId: displayId,
        },
      });
      setReminderNotice("Pengingat jadwal aktif (10 detik lagi).");
    } catch (err) {
      setReminderNotice(
        err instanceof Error ? err.message : "Gagal mengatur pengingat."
      );
    } finally {
      setReminderBusy(false);
    }
  };

  const handleCancelReminder = async () => {
    if (!activeOrderReminder) return;
    setReminderBusy(true);
    try {
      await cancelScheduledNotification(activeOrderReminder.id);
      setReminderNotice("Pengingat jadwal dibatalkan.");
    } catch (err) {
      setReminderNotice(
        err instanceof Error ? err.message : "Gagal membatalkan pengingat."
      );
    } finally {
      setReminderBusy(false);
    }
  };

  const handleReuploadProof = async () => {
    if (resubmitting) return;
    setResubmitting(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
        base64: true,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const asset = result.assets[0];
      const cloudReadyProof = await prepareTransferProofForCloud({
        uri: asset.uri,
        name: asset.name || "bukti-transfer-baru",
        mimeType: asset.mimeType,
        size: asset.size,
        base64: asset.base64,
      });
      await resubmitTransferProof(displayId, cloudReadyProof);
    } finally {
      setResubmitting(false);
    }
  };

  const lat = location?.coords.latitude;
  const lng = location?.coords.longitude;
  const acc = location?.coords.accuracy;

  return (
    <View style={s.screen}>
      {/* Top Bar minimalis dengan SafeArea */}
      <View style={[s.topBar, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace(isAdmin ? "/admin" : "/(tabs)/home");
            }
          }}
          style={s.backBtn}
          hitSlop={10}
        >
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </Pressable>
        <Text style={s.topTitle}>Detail Pesanan</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 32 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Judul jadwal armada */}
        <View style={s.orderHeadlineWrap}>
          <Text style={s.orderHeadline}>
            <Text style={s.orderHeadlineBold}>
              MoveMate {currentOrder?.vehicle || "Van"}
            </Text>{" "}
            - <Text style={s.orderHeadlineId}>#{displayId}</Text>
          </Text>
        </View>

        {/* Status Pembayaran Menunggu Verifikasi Admin */}
        {isWaitingVerification && (
          <View style={s.pendingBanner}>
            <Ionicons name="time" size={22} color="#D97706" />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={s.pendingBannerTitle}>
                Menunggu Verifikasi Admin
              </Text>
              <Text style={s.pendingBannerSub}>
                Bukti pembayaran Anda sudah diterima dan sedang diperiksa admin.
                Notifikasi akan muncul otomatis setelah pembayaran dikonfirmasi.
              </Text>
            </View>
          </View>
        )}

        {/* Status Pembayaran Ditolak Admin + Tombol Unggah Ulang */}
        {isPaymentRejected && (
          <View style={s.rejectedBanner}>
            <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
              <Ionicons name="alert-circle" size={22} color="#DC2626" />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={s.rejectedBannerTitle}>Pembayaran Ditolak</Text>
                <Text style={s.rejectedBannerSub}>
                  {currentOrder?.rejectionReason ||
                    "Bukti transfer belum sesuai. Silakan unggah ulang file bukti transfer yang benar."}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => void handleReuploadProof()}
              disabled={resubmitting}
              style={s.reuploadBtn}
            >
              <Ionicons name="folder-open-outline" size={16} color="#FFFFFF" />
              <Text style={s.reuploadBtnText}>
                {resubmitting
                  ? "Mengunggah ulang..."
                  : "Unggah Ulang Bukti Transfer"}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Informasi Pesanan */}
        <View style={s.sectionBlock}>
          <Text style={s.sectionTitle}>Informasi Pesanan</Text>

          <View style={s.infoRow}>
            <Text style={s.infoLabel}>No. Pesanan:</Text>
            <Text style={s.infoValue}>{displayId}</Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Status:</Text>
            <Text
              style={[
                s.infoValue,
                {
                  color: isPaymentRejected
                    ? "#DC2626"
                    : isWaitingVerification
                      ? "#B45309"
                      : "#059669",
                },
              ]}
            >
              {currentStatus}
            </Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Jadwal Pindahan:</Text>
            <Text style={s.infoValue}>
              {currentOrder?.schedule || currentOrder?.date || "Hari ini • 14:00"}
            </Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Penjemputan:</Text>
            <Text style={s.infoValue}>
              {currentOrder?.pickup || "Lokasi Penjemputan MoveMate"}
            </Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Tujuan:</Text>
            <Text style={s.infoValue}>
              {currentOrder?.destination || "Lokasi Tujuan MoveMate"}
            </Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Armada:</Text>
            <Text style={s.infoValue}>
              MoveMate {currentOrder?.vehicle || "Van"} •{" "}
              {currentOrder?.payment || "QRIS"}
            </Text>
          </View>

          {currentOrder?.transferProof && (
            <View style={s.proofRowCard}>
              {isImageProof(currentOrder.transferProof) ? (
                <Image
                  source={{ uri: currentOrder.transferProof.uri }}
                  style={s.proofImg}
                  resizeMode="cover"
                />
              ) : (
                <View style={s.proofDocBox}>
                  <Ionicons
                    name="document-text"
                    size={22}
                    color={colors.primary}
                  />
                </View>
              )}
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ fontSize: 11, fontWeight: "800", color: "#64748B" }}>
                  BUKTI PEMBAYARAN TERLAMPIR
                </Text>
                <Text
                  style={{ fontSize: 13, fontWeight: "700", color: "#0F172A", marginTop: 2 }}
                  numberOfLines={1}
                >
                  {currentOrder.transferProof.name}
                </Text>
              </View>
            </View>
          )}

          {hasDiscount && (
            <View style={s.promoPill}>
              <Ionicons name="pricetag" size={15} color="#059669" />
              <Text style={s.promoPillText}>
                Diskon spesial {parsedDiscount}% diterapkan pada pesanan ini
              </Text>
            </View>
          )}
        </View>

        <View style={s.divider} />

        {/* Timeline Status Pesanan */}
        <View style={s.sectionBlock}>
          {timelineSteps.map((step, i) => {
            const isDone = i <= activeStep;
            const isLast = i === timelineSteps.length - 1;
            const isCurrent = i === activeStep;

            return (
              <View key={step.status} style={s.timelineRow}>
                <View style={s.timelineCol}>
                  <View
                    style={[s.dot, isDone ? s.dotDone : s.dotPending]}
                  >
                    {isDone && (
                      <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                    )}
                  </View>
                  {!isLast && (
                    <View
                      style={[
                        s.line,
                        i < activeStep ? s.lineDone : s.linePending,
                      ]}
                    />
                  )}
                </View>

                <View
                  style={[s.timelineContent, !isLast && { paddingBottom: 24 }]}
                >
                  <View style={s.timelineHeaderRow}>
                    <Text
                      style={[s.stepTitle, !isDone && { color: "#94A3B8" }]}
                    >
                      {step.title}
                    </Text>

                    {isCurrent && step.status !== "Selesai" && (
                      <Pressable
                        onPress={() => setShowLiveMap((prev) => !prev)}
                      >
                        <Text style={s.trackLink}>
                          {showLiveMap ? "Sembunyikan Peta" : "Lacak Armada?"}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  <Text
                    style={[s.stepDesc, !isDone && { color: "#CBD5E1" }]}
                  >
                    {step.desc}
                  </Text>
                </View>
              </View>
            );
          })}

          {/* Ringkasan Pembayaran */}
          <View style={s.paymentRow}>
            <Text style={s.paymentLabel}>Total estimasi biaya</Text>
            <View style={{ alignItems: "flex-end" }}>
              {hasDiscount && (
                <Text style={s.strikePrice}>
                  Rp{basePrice.toLocaleString("id-ID")}
                </Text>
              )}
              <Text style={s.paymentValue}>
                Rp{finalPrice.toLocaleString("id-ID")}
              </Text>
            </View>
          </View>
        </View>

        <View style={s.divider} />

        {/* Pengingat Jadwal Pindahan */}
        <View style={s.sectionBlock}>
          {activeOrderReminder ? (
            <Pressable
              onPress={handleCancelReminder}
              disabled={reminderBusy}
              style={[s.cancelReminderBtn, reminderBusy && { opacity: 0.6 }]}
            >
              <Ionicons
                name="close-circle-outline"
                size={18}
                color={colors.danger}
              />
              <Text style={s.cancelReminderText}>
                Batalkan Pengingat Jadwal
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleScheduleReminder}
              disabled={reminderBusy}
              style={[s.reminderBtn, reminderBusy && { opacity: 0.6 }]}
            >
              <Ionicons name="alarm-outline" size={18} color="#059669" />
              <Text style={s.reminderBtnText}>
                {reminderBusy
                  ? "Menjadwalkan pengingat..."
                  : "Ingatkan Jadwal Pindahan"}
              </Text>
            </Pressable>
          )}

          {reminderNotice && (
            <Text style={s.reminderNotice}>{reminderNotice}</Text>
          )}
        </View>

        {/* Pemantauan Lokasi Armada Real-Time */}
        {showLiveMap && (
          <View style={s.mapCard}>
            <View style={s.mapPulseArea}>
              <Animated.View style={[s.marker, animatedMarkerStyle]} />
            </View>
            {error ? (
              <Text style={s.mapError}>{error}</Text>
            ) : location ? (
              <>
                <Text style={s.mapTitle}>Lokasi Armada (Real-Time)</Text>
                <Text style={s.mapCoord}>
                  {lat?.toFixed(6)}, {lng?.toFixed(6)} • Akurasi ±
                  {acc?.toFixed(0)} m
                </Text>
              </>
            ) : (
              <Text style={s.mapCoord}>Mengambil lokasi armada...</Text>
            )}
            <Pressable
              style={[s.mapBtn, tracking && { opacity: 0.7 }]}
              disabled={tracking}
              onPress={startLocationTracking}
            >
              <Text style={s.mapBtnText}>
                {tracking ? "Memantau Lokasi…" : "Perbarui Lokasi"}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Tombol Ulasan (tampil bila pembayaran sudah diverifikasi) */}
        {!isWaitingVerification && !isPaymentRejected && (
          <View style={s.footerWrap}>
            <Pressable
              style={s.primaryCta}
              onPress={() =>
                router.push({
                  pathname: "/rating",
                  params: { id: displayId },
                })
              }
            >
              <Text style={s.primaryCtaText}>
                {currentOrder?.status === "Selesai"
                  ? "Ubah Ulasan"
                  : "Selesaikan & Beri Ulasan"}
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    backgroundColor: "#FFFFFF",
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  topTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  content: {
    paddingBottom: 48,
  },
  orderHeadlineWrap: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 6,
  },
  orderHeadline: {
    fontSize: 17,
    color: "#334155",
  },
  orderHeadlineBold: {
    fontWeight: "800",
    color: "#0F172A",
  },
  orderHeadlineId: {
    fontWeight: "800",
    color: "#10B981",
  },
  pendingBanner: {
    marginHorizontal: 22,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 14,
    padding: 14,
  },
  pendingBannerTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#B45309",
  },
  pendingBannerSub: {
    fontSize: 12,
    color: "#92400E",
    marginTop: 3,
    lineHeight: 17,
  },
  rejectedBanner: {
    marginHorizontal: 22,
    marginTop: 12,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 14,
    padding: 14,
  },
  rejectedBannerTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#DC2626",
  },
  rejectedBannerSub: {
    fontSize: 12,
    color: "#991B1B",
    marginTop: 3,
    lineHeight: 17,
  },
  reuploadBtn: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DC2626",
    borderRadius: 10,
    paddingVertical: 11,
    gap: 6,
  },
  reuploadBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  sectionBlock: {
    paddingHorizontal: 22,
    paddingVertical: 18,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    marginBottom: 14,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  infoLabel: {
    width: 126,
    fontSize: 14,
    color: "#64748B",
  },
  infoValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  proofRowCard: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 10,
  },
  proofImg: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: "#E2E8F0",
  },
  proofDocBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  promoPill: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  promoPillText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#065F46",
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: "#F1F5F9",
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  timelineCol: {
    width: 28,
    alignItems: "center",
  },
  dot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  dotDone: {
    backgroundColor: "#10B981",
  },
  dotPending: {
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#A7F3D0",
  },
  line: {
    width: 2,
    flex: 1,
    marginVertical: 4,
    minHeight: 28,
  },
  lineDone: {
    backgroundColor: "#A7F3D0",
  },
  linePending: {
    backgroundColor: "#E2E8F0",
  },
  timelineContent: {
    flex: 1,
    marginLeft: 14,
  },
  timelineHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
  },
  stepDesc: {
    fontSize: 13,
    color: "#475569",
    marginTop: 4,
    lineHeight: 19,
  },
  trackLink: {
    fontSize: 13,
    fontWeight: "700",
    color: "#10B981",
  },
  paymentRow: {
    marginTop: 22,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  paymentLabel: {
    fontSize: 15,
    color: "#334155",
    fontWeight: "500",
  },
  paymentValue: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0F172A",
  },
  strikePrice: {
    fontSize: 12,
    color: "#94A3B8",
    textDecorationLine: "line-through",
  },
  reminderBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#10B981",
    borderRadius: 12,
    paddingVertical: 13,
    gap: 8,
  },
  reminderBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#059669",
  },
  cancelReminderBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 12,
    paddingVertical: 13,
    gap: 8,
  },
  cancelReminderText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.danger,
  },
  reminderNotice: {
    fontSize: 12,
    color: "#059669",
    fontWeight: "700",
    marginTop: 8,
    textAlign: "center",
  },
  mapCard: {
    marginHorizontal: 22,
    marginBottom: 16,
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  mapPulseArea: {
    height: 46,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  marker: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#10B981",
  },
  mapTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  mapCoord: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
    textAlign: "center",
  },
  mapError: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: "700",
    textAlign: "center",
  },
  mapBtn: {
    marginTop: 12,
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 18,
  },
  mapBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  footerWrap: {
    paddingHorizontal: 22,
    paddingTop: 4,
  },
  primaryCta: {
    backgroundColor: "#10B981",
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryCtaText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
});
