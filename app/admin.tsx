import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, common, styles } from "@/constants/styles";
import { useAuth } from "@/context/AuthContext";
import { useNotificationCenter } from "@/context/NotificationContext";
import { useOrders } from "@/context/OrderContext";
import { isVerifiedOrderStatus } from "@/lib/orderService";
import type { MoveOrder, OrderStatus, TransferProof } from "@/types";

type AdminFilter =
  | "all"
  | "pending"
  | "processing"
  | "on_the_way"
  | "done"
  | "rejected";

const COURIER_FLOW: Array<{
  status: OrderStatus;
  shortLabel: string;
  nextCta?: string;
  nextStatus?: OrderStatus;
}> = [
  {
    status: "Pembayaran Berhasil",
    shortLabel: "Diproses",
    nextCta: "Tugaskan Kurir Menuju Pickup",
    nextStatus: "Driver Menuju Pickup",
  },
  {
    status: "Driver Menuju Pickup",
    shortLabel: "Menuju Pickup",
    nextCta: "Konfirmasi Barang Diangkut",
    nextStatus: "Barang Diangkut",
  },
  {
    status: "Barang Diangkut",
    shortLabel: "Diangkut",
    nextCta: "Mulai Kurir Dalam Perjalanan",
    nextStatus: "Dalam Perjalanan",
  },
  {
    status: "Dalam Perjalanan",
    shortLabel: "Dalam Perjalanan",
    nextCta: "Tandai Pesanan Selesai",
    nextStatus: "Selesai",
  },
  {
    status: "Selesai",
    shortLabel: "Selesai",
  },
];

const REJECTION_REASONS = [
  "Dana transfer belum masuk ke rekening",
  "Nominal transfer tidak sesuai total pesanan",
  "Bukti transfer buram atau tidak terbaca",
];

function isImageProof(proof?: TransferProof): boolean {
  if (!proof || !proof.uri) return false;
  if (proof.mimeType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|heic)$/i.test(proof.name || proof.uri);
}

function isOrderPendingPayment(order: MoveOrder): boolean {
  if (isVerifiedOrderStatus(order.status)) return false;
  if (order.status === "Pembayaran Ditolak") return false;
  return (
    order.status === "Menunggu Verifikasi" ||
    order.status === "Menunggu Pembayaran" ||
    order.paymentStatus === "pending"
  );
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getStatusBadgeStyle(status: OrderStatus): {
  bg: string;
  fg: string;
} {
  switch (status) {
    case "Menunggu Verifikasi":
    case "Menunggu Pembayaran":
      return { bg: "#FEF3C7", fg: "#B45309" };
    case "Pembayaran Ditolak":
      return { bg: "#FEE2E2", fg: "#DC2626" };
    case "Pembayaran Berhasil":
      return { bg: "#DBEAFE", fg: "#1D4ED8" };
    case "Driver Menuju Pickup":
    case "Barang Diangkut":
      return { bg: "#E0E7FF", fg: "#4338CA" };
    case "Dalam Perjalanan":
      return { bg: "#D1FAE5", fg: "#047857" };
    case "Selesai":
      return { bg: "#DCFCE7", fg: "#15803D" };
    default:
      return { bg: "#F1F5F9", fg: "#475569" };
  }
}

export default function AdminPanel() {
  const insets = useSafeAreaInsets();
  const { user, signOut } = useAuth();
  const { permission, requestPermission } = useNotificationCenter();
  const {
    allOrders,
    loading,
    cloudSyncState,
    cloudSyncWarning,
    cloudOrdersCount,
    cloudHost,
    latestAdminAlert,
    dismissAdminAlert,
    verifyOrderPayment,
    updateOrderStatus,
    refreshOrders,
  } = useOrders();

  const [filter, setFilter] = useState<AdminFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewProof, setPreviewProof] = useState<TransferProof | null>(null);
  const [rejectTarget, setRejectTarget] = useState<MoveOrder | null>(null);
  const [rejectReason, setRejectReason] = useState(REJECTION_REASONS[0]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const stats = useMemo(() => {
    let pending = 0;
    let processing = 0;
    let onTheWay = 0;
    let done = 0;
    let rejected = 0;

    for (const o of allOrders) {
      if (isOrderPendingPayment(o)) {
        pending++;
      } else if (
        o.status === "Pembayaran Ditolak" ||
        o.paymentStatus === "rejected"
      ) {
        rejected++;
      } else if (o.status === "Dalam Perjalanan") {
        onTheWay++;
      } else if (o.status === "Selesai") {
        done++;
      } else {
        processing++;
      }
    }
    return { pending, processing, onTheWay, done, rejected };
  }, [allOrders]);

  const filteredOrders = useMemo(() => {
    return allOrders.filter((o) => {
      const isPending = isOrderPendingPayment(o);
      const isRejected =
        o.status === "Pembayaran Ditolak" || o.paymentStatus === "rejected";

      if (filter === "pending") return isPending;
      if (filter === "rejected") return isRejected;
      if (filter === "on_the_way") return o.status === "Dalam Perjalanan";
      if (filter === "done") return o.status === "Selesai";
      if (filter === "processing") {
        return (
          !isPending &&
          !isRejected &&
          o.status !== "Dalam Perjalanan" &&
          o.status !== "Selesai"
        );
      }
      return true;
    });
  }, [allOrders, filter]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshOrders();
    } finally {
      setRefreshing(false);
    }
  };

  const handleApprove = async (order: MoveOrder) => {
    setBusyId(order.id);
    try {
      await verifyOrderPayment(order.id, true);
      showToast(
        `Pembayaran #${order.id} diterima! Notifikasi terkirim ke user.`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    const targetId = rejectTarget.id;
    setBusyId(targetId);
    setRejectTarget(null);
    try {
      await verifyOrderPayment(targetId, false, rejectReason);
      showToast(`Pembayaran #${targetId} ditolak. User telah diberi notifikasi.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateCourier = async (order: MoveOrder, status: OrderStatus) => {
    setBusyId(order.id);
    try {
      await updateOrderStatus(order.id, status);
      showToast(
        `Status #${order.id} diubah ke "${status}". Notifikasi terkirim ke user!`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleLogout = async () => {
    if (Platform.OS === "web") {
      if (window.confirm("Keluar dari Panel Admin?")) {
        await signOut();
        router.replace("/login");
      }
      return;
    }
    Alert.alert("Logout Admin", "Yakin ingin keluar dari Panel Admin?", [
      { text: "Batal", style: "cancel" },
      {
        text: "Logout",
        style: "destructive",
        onPress: async () => {
          await signOut();
          router.replace("/login");
        },
      },
    ]);
  };

  return (
    <View style={s.screen}>
      {/* Header Admin */}
      <View style={[s.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <View style={styles.row}>
            <View style={s.adminBadge}>
              <Ionicons name="shield-checkmark" size={14} color="#FFFFFF" />
              <Text style={s.adminBadgeText}>ADMIN</Text>
            </View>
            <Text style={s.adminUser} numberOfLines={1}>
              {user?.name || "Admin MoveMate"}
            </Text>
          </View>
          <Text style={s.headerTitle}>Panel Admin MoveMate</Text>
          <Text style={s.headerSub}>
            Verifikasi bukti transfer & atur status pengiriman kurir
          </Text>
        </View>

        <View style={s.headerActions}>
          {Platform.OS === "web" &&
            permission !== "granted" &&
            permission !== "unsupported" && (
              <Pressable
                onPress={() => {
                  void requestPermission().then((st) => {
                    if (st === "granted") {
                      showToast(
                        "Notifikasi browser aktif! Pesanan baru akan langsung muncul."
                      );
                    } else {
                      showToast(
                        "Izinkan notifikasi browser melalui ikon gembok di kolom alamat."
                      );
                    }
                  });
                }}
                style={s.notifEnableBtn}
                hitSlop={6}
              >
                <Ionicons
                  name="notifications-outline"
                  size={16}
                  color="#047857"
                />
                <Text style={s.notifEnableBtnText}>Aktifkan Notif</Text>
              </Pressable>
            )}
          <Pressable
            onPress={() => void handleLogout()}
            style={s.logoutBtn}
            hitSlop={8}
          >
            <Ionicons name="log-out-outline" size={18} color="#DC2626" />
            <Text style={s.logoutBtnText}>Logout</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
        {/* Status Sinkronisasi Cloud Supabase (HP User <-> Laptop Admin) */}
        <View
          style={[
            s.syncBanner,
            cloudSyncState === "connected"
              ? { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }
              : { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },
          ]}
        >
          <Ionicons
            name={
              cloudSyncState === "connected"
                ? "cloud-done"
                : "cloud-offline-outline"
            }
            size={18}
            color={cloudSyncState === "connected" ? "#059669" : "#D97706"}
          />
          <Text
            style={{
              flex: 1,
              fontSize: 12,
              fontWeight: "700",
              color: cloudSyncState === "connected" ? "#065F46" : "#92400E",
            }}
          >
            {cloudSyncState === "connected"
              ? `Cloud Sync Aktif (${cloudOrdersCount} pesanan cloud${
                  cloudHost ? ` • ${cloudHost}` : ""
                })`
              : cloudSyncWarning ||
                "Sinkronisasi cloud belum aktif. Jalankan supabase/orders_table.sql di Supabase SQL Editor."}
          </Text>
          <Pressable onPress={() => void handleRefresh()} hitSlop={8}>
            <Ionicons
              name="refresh"
              size={18}
              color={cloudSyncState === "connected" ? "#059669" : "#B45309"}
            />
          </Pressable>
        </View>

        {/* Notifikasi Pesanan Baru Masuk Real-time */}
        {latestAdminAlert && (
          <View style={s.incomingAlertCard}>
            <View style={s.incomingIconBox}>
              <Ionicons name="notifications" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.incomingTitle}>{latestAdminAlert.title}</Text>
              <Text style={s.incomingBody}>{latestAdminAlert.body}</Text>
            </View>
            <Pressable
              onPress={() => {
                setFilter("pending");
                dismissAdminAlert();
              }}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color="#065F46" />
            </Pressable>
          </View>
        )}

        {/* Toast Notifikasi Aksi Admin */}
        {toast && (
          <View style={s.toast}>
            <Ionicons name="checkmark-circle" size={18} color="#059669" />
            <Text style={s.toastText}>{toast}</Text>
          </View>
        )}

        {/* Ringkasan KPI Pesanan */}
        <View style={s.statsGrid}>
          <Pressable
            onPress={() => setFilter("pending")}
            style={[s.statCard, { borderColor: "#FCD34D", backgroundColor: "#FFFBEB" }]}
          >
            <Text style={[s.statNum, { color: "#B45309" }]}>{stats.pending}</Text>
            <Text style={s.statLabel}>Verifikasi TF</Text>
          </Pressable>

          <Pressable
            onPress={() => setFilter("processing")}
            style={[s.statCard, { borderColor: "#BFDBFE", backgroundColor: "#EFF6FF" }]}
          >
            <Text style={[s.statNum, { color: "#1D4ED8" }]}>{stats.processing}</Text>
            <Text style={s.statLabel}>Diproses</Text>
          </Pressable>

          <Pressable
            onPress={() => setFilter("on_the_way")}
            style={[s.statCard, { borderColor: "#A7F3D0", backgroundColor: "#ECFDF5" }]}
          >
            <Text style={[s.statNum, { color: "#047857" }]}>{stats.onTheWay}</Text>
            <Text style={s.statLabel}>Di Jalan</Text>
          </Pressable>

          <Pressable
            onPress={() => setFilter("done")}
            style={[s.statCard, { borderColor: "#BBF7D0", backgroundColor: "#F0FDF4" }]}
          >
            <Text style={[s.statNum, { color: "#15803D" }]}>{stats.done}</Text>
            <Text style={s.statLabel}>Selesai</Text>
          </Pressable>
        </View>

        {/* Tab Filter Pesanan */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 14, marginBottom: 14 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {(
            [
              ["all", `Semua (${allOrders.length})`],
              ["pending", `Verifikasi TF (${stats.pending})`],
              ["processing", `Diproses (${stats.processing})`],
              ["on_the_way", `Dalam Perjalanan (${stats.onTheWay})`],
              ["done", `Selesai (${stats.done})`],
              ["rejected", `Ditolak (${stats.rejected})`],
            ] as Array<[AdminFilter, string]>
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                style={[s.filterPill, active && s.filterPillActive]}
              >
                <Text
                  style={[s.filterPillText, active && s.filterPillTextActive]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Daftar Pesanan Masuk */}
        {loading ? (
          <View style={s.emptyBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={s.emptySub}>Memuat pesanan...</Text>
          </View>
        ) : filteredOrders.length === 0 ? (
          <View style={s.emptyBox}>
            <Ionicons name="receipt-outline" size={40} color="#94A3B8" />
            <Text style={s.emptyTitle}>Tidak ada pesanan di kategori ini</Text>
            <Text style={s.emptySub}>
              Pesanan baru yang dikirim pelanggan akan tampil otomatis di sini.
            </Text>
          </View>
        ) : (
          filteredOrders.map((order) => {
            const badge = getStatusBadgeStyle(order.status);
            const isPendingPayment = isOrderPendingPayment(order);
            const isRejected =
              order.status === "Pembayaran Ditolak" ||
              order.paymentStatus === "rejected";
            const isBusy = busyId === order.id;

            const currentFlowStep = COURIER_FLOW.find(
              (f) => f.status === order.status
            );

            return (
              <View key={order.id} style={s.orderCard}>
                {/* Header Order */}
                <View style={styles.between}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={s.orderId}>#{order.id}</Text>
                    <Text style={s.orderCustomer}>
                      {order.customerName || "Pelanggan"} • {order.userEmail}
                    </Text>
                  </View>
                  <View style={[s.statusPill, { backgroundColor: badge.bg }]}>
                    <Text style={[s.statusPillText, { color: badge.fg }]}>
                      {order.status}
                    </Text>
                  </View>
                </View>

                {/* Ringkasan Rute & Biaya */}
                <View style={s.orderMeta}>
                  <Text style={s.routeLine} numberOfLines={2}>
                    📍 {order.pickup}
                  </Text>
                  <Text style={s.routeLine} numberOfLines={2}>
                    🎯 {order.destination}
                  </Text>
                  <View style={[styles.between, { marginTop: 8 }]}>
                    <Text style={styles.small}>
                      🚚 {order.vehicle} • {order.payment} • {order.schedule}
                    </Text>
                    <Text style={s.priceText}>
                      Rp{(order.total || order.price || 0).toLocaleString("id-ID")}
                    </Text>
                  </View>
                </View>

                {/* Bukti Transfer yang Diunggah User */}
                {order.transferProof ? (
                  <Pressable
                    onPress={() => {
                      if (isImageProof(order.transferProof)) {
                        setPreviewProof(order.transferProof!);
                      }
                    }}
                    style={s.proofCard}
                  >
                    {isImageProof(order.transferProof) ? (
                      <Image
                        source={{ uri: order.transferProof.uri }}
                        style={s.proofThumb}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={s.proofPdfThumb}>
                        <Ionicons
                          name="document-text"
                          size={24}
                          color={colors.primary}
                        />
                      </View>
                    )}
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={s.proofLabel}>Bukti Transfer Pelanggan</Text>
                      <Text style={s.proofName} numberOfLines={1}>
                        {order.transferProof.name}
                      </Text>
                      <Text style={styles.small}>
                        {order.transferProof.mimeType || "File"}
                        {order.transferProof.size
                          ? ` • ${formatFileSize(order.transferProof.size)}`
                          : ""}
                        {isImageProof(order.transferProof)
                          ? " • Ketuk untuk perbesar"
                          : ""}
                      </Text>
                    </View>
                    {isImageProof(order.transferProof) && (
                      <Ionicons
                        name="expand-outline"
                        size={18}
                        color={colors.primary}
                      />
                    )}
                  </Pressable>
                ) : (
                  <View style={s.noProofRow}>
                    <Ionicons
                      name="document-outline"
                      size={16}
                      color="#64748B"
                    />
                    <Text style={[styles.small, { marginLeft: 6 }]}>
                      {isPendingPayment
                        ? "Belum ada file bukti transfer dilampirkan."
                        : "Pembayaran terverifikasi."}
                    </Text>
                  </View>
                )}

                {isRejected && order.rejectionReason && (
                  <View style={s.rejectedBox}>
                    <Ionicons name="alert-circle" size={16} color="#DC2626" />
                    <Text style={s.rejectedText}>
                      Ditolak: {order.rejectionReason}
                    </Text>
                  </View>
                )}

                {/* AKSI 1: VERIFIKASI BUKTI TRANSFER (Terima / Tolak) */}
                {isPendingPayment && (
                  <View style={s.verifySection}>
                    <Text style={s.controlTitle}>
                      Verifikasi Pembayaran (Apakah TF sudah masuk?)
                    </Text>
                    <View style={s.verifyBtnRow}>
                      <Pressable
                        onPress={() => void handleApprove(order)}
                        disabled={isBusy}
                        style={[
                          s.approveBtn,
                          isBusy && { opacity: 0.6 },
                        ]}
                      >
                        <Ionicons
                          name="checkmark-circle"
                          size={18}
                          color="#FFFFFF"
                        />
                        <Text style={s.approveBtnText}>
                          {isBusy ? "Memproses..." : "TF Masuk (Terima)"}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          setRejectReason(REJECTION_REASONS[0]);
                          setRejectTarget(order);
                        }}
                        disabled={isBusy}
                        style={[s.rejectBtn, isBusy && { opacity: 0.6 }]}
                      >
                        <Ionicons
                          name="close-circle"
                          size={18}
                          color="#DC2626"
                        />
                        <Text style={s.rejectBtnText}>Tolak</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* AKSI 2: KONTROL KURIR ALA GRAB / SHOPEE */}
                {!isPendingPayment && !isRejected && (
                  <View style={s.courierSection}>
                    <Text style={s.controlTitle}>
                      Kontrol Pengiriman Kurir (Kirim Notif ke HP User)
                    </Text>

                    {/* Tombol langkah berikutnya (1 klik) */}
                    {currentFlowStep?.nextStatus && currentFlowStep.nextCta && (
                      <Pressable
                        onPress={() =>
                          void handleUpdateCourier(
                            order,
                            currentFlowStep.nextStatus!
                          )
                        }
                        disabled={isBusy}
                        style={[
                          s.nextStageBtn,
                          isBusy && { opacity: 0.6 },
                        ]}
                      >
                        <Ionicons
                          name={
                            currentFlowStep.nextStatus === "Dalam Perjalanan"
                              ? "navigate"
                              : currentFlowStep.nextStatus === "Selesai"
                                ? "checkmark-done-circle"
                                : "car-outline"
                          }
                          size={18}
                          color="#FFFFFF"
                        />
                        <Text style={s.nextStageBtnText}>
                          {isBusy
                            ? "Mengirim pembaruan..."
                            : currentFlowStep.nextCta}
                        </Text>
                      </Pressable>
                    )}

                    {/* Pill cepat semua tahap kurir */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginTop: 10 }}
                      contentContainerStyle={{ gap: 6 }}
                    >
                      {COURIER_FLOW.map((stage) => {
                        const isCurrent = order.status === stage.status;
                        return (
                          <Pressable
                            key={stage.status}
                            disabled={isBusy || isCurrent}
                            onPress={() =>
                              void handleUpdateCourier(order, stage.status)
                            }
                            style={[
                              s.stageChip,
                              isCurrent && s.stageChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                s.stageChipText,
                                isCurrent && s.stageChipTextActive,
                              ]}
                            >
                              {isCurrent ? `✓ ${stage.shortLabel}` : stage.shortLabel}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}

                {/* Footer Order: Lihat Detail */}
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: "/tracking",
                      params: { id: order.id },
                    })
                  }
                  style={s.detailLinkRow}
                >
                  <Text style={s.detailLinkText}>Lihat Detail Pesanan</Text>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.primary}
                  />
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Modal Preview Gambar Bukti Transfer */}
      <Modal
        visible={Boolean(previewProof)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewProof(null)}
      >
        <View style={s.previewOverlay}>
          <View style={s.previewCard}>
            <View style={styles.between}>
              <Text style={s.previewTitle} numberOfLines={1}>
                {previewProof?.name || "Bukti Transfer"}
              </Text>
              <Pressable onPress={() => setPreviewProof(null)} hitSlop={10}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </Pressable>
            </View>
            {previewProof?.uri && (
              <Image
                source={{ uri: previewProof.uri }}
                style={s.previewFullImg}
                resizeMode="contain"
              />
            )}
          </View>
        </View>
      </Modal>

      {/* Modal Alasan Penolakan Pembayaran */}
      <Modal
        visible={Boolean(rejectTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setRejectTarget(null)}
      >
        <View style={s.previewOverlay}>
          <View style={s.rejectModalCard}>
            <Text style={s.previewTitle}>
              Tolak Pembayaran #{rejectTarget?.id}
            </Text>
            <Text style={[styles.small, { marginTop: 4 }]}>
              Pilih atau tulis alasan penolakan agar pelanggan dapat mengirim ulang bukti transfer.
            </Text>

            <View style={{ marginTop: 12, gap: 8 }}>
              {REJECTION_REASONS.map((reason) => {
                const selected = rejectReason === reason;
                return (
                  <Pressable
                    key={reason}
                    onPress={() => setRejectReason(reason)}
                    style={[
                      s.reasonOption,
                      selected && s.reasonOptionActive,
                    ]}
                  >
                    <Ionicons
                      name={
                        selected ? "radio-button-on" : "radio-button-off"
                      }
                      size={18}
                      color={selected ? "#DC2626" : "#94A3B8"}
                    />
                    <Text style={s.reasonText}>{reason}</Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              style={[common.input, { marginTop: 12 }]}
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="Alasan lainnya..."
              placeholderTextColor="#94A3B8"
            />

            <View style={[styles.row, { gap: 10, marginTop: 16 }]}>
              <Pressable
                onPress={() => setRejectTarget(null)}
                style={[s.modalCancelBtn, { flex: 1 }]}
              >
                <Text style={s.modalCancelText}>Batal</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmReject()}
                style={[s.modalRejectBtn, { flex: 1 }]}
              >
                <Text style={s.modalRejectText}>Tolak & Beri Notif</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  header: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  adminBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F172A",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 4,
  },
  adminBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  adminUser: {
    marginLeft: 8,
    fontSize: 12,
    fontWeight: "700",
    color: "#64748B",
    flex: 1,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: "900",
    color: "#0F172A",
    marginTop: 6,
  },
  headerSub: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    gap: 5,
  },
  logoutBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#DC2626",
  },
  notifEnableBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  notifEnableBtnText: {
    color: "#047857",
    fontWeight: "800",
    fontSize: 12,
  },
  incomingAlertCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#DCFCE7",
    borderColor: "#86EFAC",
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  incomingIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
  },
  incomingTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#065F46",
  },
  incomingBody: {
    fontSize: 12,
    color: "#047857",
    marginTop: 2,
    lineHeight: 17,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  syncBanner: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 8,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  toastText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#065F46",
    flex: 1,
  },
  statsGrid: {
    flexDirection: "row",
    gap: 8,
  },
  statCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  statNum: {
    fontSize: 20,
    fontWeight: "900",
  },
  statLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#475569",
    marginTop: 2,
    textAlign: "center",
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  filterPillActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  filterPillTextActive: {
    color: "#FFFFFF",
  },
  emptyBox: {
    ...common.card,
    alignItems: "center",
    paddingVertical: 38,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 4,
    textAlign: "center",
  },
  orderCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  orderId: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0F172A",
  },
  orderCustomer: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "800",
  },
  orderMeta: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    gap: 4,
  },
  routeLine: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  priceText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0F172A",
  },
  proofCard: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    padding: 10,
  },
  proofThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: "#E2E8F0",
  },
  proofPdfThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  proofLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: colors.primary,
    textTransform: "uppercase",
  },
  proofName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 1,
  },
  noProofRow: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 9,
  },
  rejectedBox: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  rejectedText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#DC2626",
    flex: 1,
  },
  verifySection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  controlTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#334155",
    marginBottom: 8,
  },
  verifyBtnRow: {
    flexDirection: "row",
    gap: 10,
  },
  approveBtn: {
    flex: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#10B981",
    borderRadius: 12,
    paddingVertical: 12,
    gap: 6,
  },
  approveBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  rejectBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 12,
    paddingVertical: 12,
    gap: 6,
  },
  rejectBtnText: {
    color: "#DC2626",
    fontSize: 13,
    fontWeight: "800",
  },
  courierSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  nextStageBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    gap: 8,
  },
  nextStageBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  stageChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  stageChipActive: {
    backgroundColor: "#ECFDF5",
    borderColor: "#10B981",
  },
  stageChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
  },
  stageChipTextActive: {
    color: "#059669",
    fontWeight: "900",
  },
  detailLinkRow: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  detailLinkText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.primary,
  },
  previewOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    justifyContent: "center",
    padding: 20,
  },
  previewCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 16,
    maxHeight: "82%",
  },
  previewTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0F172A",
    flex: 1,
    marginRight: 10,
  },
  previewFullImg: {
    width: "100%",
    height: 380,
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
  },
  rejectModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
  },
  reasonOption: {
    flexDirection: "row",
    alignItems: "center",
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  reasonOptionActive: {
    borderColor: "#FCA5A5",
    backgroundColor: "#FEF2F2",
  },
  reasonText: {
    fontSize: 13,
    color: "#0F172A",
    fontWeight: "600",
    flex: 1,
  },
  modalCancelBtn: {
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  modalCancelText: {
    color: "#334155",
    fontWeight: "800",
  },
  modalRejectBtn: {
    backgroundColor: "#DC2626",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  modalRejectText: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
});
