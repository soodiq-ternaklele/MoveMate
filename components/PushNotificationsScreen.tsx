import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, common, styles } from "@/constants/styles";
import { useNotificationCenter } from "@/context/NotificationContext";
import { useOrders } from "@/context/OrderContext";
import { resolveNotificationRoute } from "@/lib/notifications";

export default function PushNotificationsScreen({
  showBackButton = false,
}: {
  showBackButton?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { orders } = useOrders();
  const routeParams = useLocalSearchParams<{
    notifTitle?: string;
    notifBody?: string;
    notifDiscount?: string;
  }>();

  const {
    permission,
    pushToken,
    scheduledList,
    inbox,
    requestPermission,
    registerPushToken,
    refreshScheduled,
    sendImmediateNotification,
    scheduleReminderNotification,
    cancelScheduledNotification,
    cancelAllScheduled,
  } = useNotificationCenter();

  const [delaySeconds, setDelaySeconds] = useState<5 | 10>(10);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [tokenNote, setTokenNote] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeOrder =
    orders.find((o) => o.status !== "Selesai") ?? orders[0];
  const targetOrderId = activeOrder?.id ?? "ORD-771";

  useEffect(() => {
    if (scheduledList.length === 0) return;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [scheduledList.length]);

  useEffect(() => {
    if (scheduledList.length === 0) return;
    const hasExpired = scheduledList.some(
      (item) => item.triggerAt && item.triggerAt <= nowMs - 800
    );
    if (hasExpired) {
      void refreshScheduled();
    }
  }, [nowMs, scheduledList, refreshScheduled]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const showNotice = (type: "success" | "error" | "info", text: string) => {
    setFeedback({ type, text });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 4000);
  };

  // Langsung memicu pop-up izin sistem perangkat (tanpa kartu/modal manual).
  const handleSystemPermissionTap = async () => {
    if (permission === "granted") return;
    setBusy("permission");
    setTokenNote(null);
    try {
      const status = await requestPermission();
      if (status === "granted") {
        showNotice("success", "Notifikasi berhasil diaktifkan.");
        if (Platform.OS !== "web") {
          const result = await registerPushToken();
          if (!result.ok) setTokenNote(result.message);
        }
      } else if (status === "denied" && Platform.OS !== "web") {
        void Linking.openSettings();
      }
    } catch (error) {
      showNotice(
        "error",
        error instanceof Error ? error.message : "Gagal meminta izin notifikasi."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSendOrderNotification = async () => {
    setBusy("immediate");
    try {
      await sendImmediateNotification({
        title: "Pesanan berhasil dibuat.",
        body: `Pesanan #${targetOrderId} berhasil dibuat dan sedang diproses. Ketuk untuk melihat detail pesanan.`,
        data: {
          type: "ORDER_CREATED",
          orderId: targetOrderId,
        },
      });
      showNotice("success", "Notifikasi pesanan dikirim ke perangkat.");
    } catch (error) {
      showNotice(
        "error",
        error instanceof Error ? error.message : "Gagal menampilkan notifikasi."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleScheduleReminder = async () => {
    setBusy("schedule");
    try {
      await scheduleReminderNotification({
        title: "Pengingat Jadwal Pindahan",
        body: `Pengingat jadwal pindahan Anda dimulai ${delaySeconds} detik lagi.`,
        seconds: delaySeconds,
        data: {
          type: "SCHEDULE_REMINDER",
          orderId: targetOrderId,
        },
      });
      setNowMs(Date.now());
      showNotice(
        "info",
        `Pengingat jadwal aktif untuk ${delaySeconds} detik lagi.`
      );
    } catch (error) {
      showNotice(
        "error",
        error instanceof Error ? error.message : "Gagal menjadwalkan pengingat."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCancelReminder = async (id: string) => {
    setBusy(`cancel-${id}`);
    try {
      await cancelScheduledNotification(id);
      showNotice("info", "Pengingat jadwal pindahan dibatalkan.");
    } catch (error) {
      showNotice(
        "error",
        error instanceof Error ? error.message : "Gagal membatalkan pengingat."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleFetchPushToken = async () => {
    setBusy("token");
    setTokenNote(null);
    try {
      const result = await registerPushToken();
      if (result.ok) {
        showNotice("success", "Perangkat berhasil terdaftar untuk push notification.");
      } else {
        setTokenNote(result.message);
      }
    } catch (error) {
      setTokenNote(
        error instanceof Error ? error.message : "Gagal mendaftarkan perangkat."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCopyToken = async () => {
    if (!pushToken) return;
    try {
      await Clipboard.setStringAsync(pushToken);
      setCopiedToken(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedToken(false), 1800);
    } catch (error) {
      console.warn("Gagal menyalin token:", error);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#F8FAFC" }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          s.content,
          { paddingTop: Math.max(insets.top, 12) + 12 },
        ]}
      >
        {/* Header Bersih dengan SafeArea */}
        <View style={s.header}>
          <View style={[styles.row, { flex: 1, marginRight: 10 }]}>
            {showBackButton && (
              <Pressable
                onPress={() => {
                  if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.replace("/(tabs)/home");
                  }
                }}
                style={s.backIconBtn}
              >
                <Ionicons name="arrow-back" size={24} color="#0F172A" />
              </Pressable>
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.headerTitle}>Notifikasi</Text>
              <Text style={s.headerSubtitle}>
                Pembaruan pesanan & pengingat jadwal pindahan
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => void handleSystemPermissionTap()}
            disabled={busy !== null}
            style={[
              s.statusBadge,
              permission === "granted"
                ? { backgroundColor: "#ECFDF5" }
                : { backgroundColor: "#FEF3C7" },
            ]}
          >
            <View
              style={[
                s.statusDot,
                {
                  backgroundColor:
                    permission === "granted" ? "#10B981" : "#F59E0B",
                },
              ]}
            />
            <Text
              style={[
                s.statusBadgeText,
                { color: permission === "granted" ? "#059669" : "#B45309" },
              ]}
            >
              {permission === "granted" ? "Aktif" : "Izinkan"}
            </Text>
          </Pressable>
        </View>

        {/* Promo Banner bila dibuka dari notifikasi promo tanpa orderId */}
        {Boolean(routeParams.notifTitle || routeParams.notifDiscount) && (
          <View style={s.promoCard}>
            <View style={s.promoIcon}>
              <Ionicons name="pricetag" size={20} color="#059669" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={s.promoTitle}>
                {routeParams.notifTitle || "Promo Spesial MoveMate"}
              </Text>
              {Boolean(routeParams.notifBody) && (
                <Text style={s.promoBody}>{routeParams.notifBody}</Text>
              )}
              {Boolean(routeParams.notifDiscount) && (
                <Text style={s.promoDiscount}>
                  Potongan {routeParams.notifDiscount}% tersedia untuk pindahan Anda
                </Text>
              )}
            </View>
          </View>
        )}

        {/* Toast Feedback Ringkas */}
        {feedback && (
          <View
            style={[
              s.toast,
              feedback.type === "error"
                ? { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }
                : feedback.type === "success"
                  ? { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }
                  : { backgroundColor: "#EFF6FF", borderColor: "#BFDBFE" },
            ]}
          >
            <Ionicons
              name={
                feedback.type === "error"
                  ? "alert-circle"
                  : feedback.type === "success"
                    ? "checkmark-circle"
                    : "information-circle"
              }
              size={18}
              color={
                feedback.type === "error"
                  ? colors.danger
                  : feedback.type === "success"
                    ? "#059669"
                    : colors.primary
              }
            />
            <Text
              style={[
                s.toastText,
                {
                  color:
                    feedback.type === "error"
                      ? colors.danger
                      : feedback.type === "success"
                        ? "#065F46"
                        : "#1E40AF",
                },
              ]}
            >
              {feedback.text}
            </Text>
          </View>
        )}

        {/* Pengingat & Notifikasi Pesanan */}
        <View style={s.card}>
          <View style={styles.between}>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Pengingat Jadwal Pindahan</Text>
              <Text style={s.cardSubtitle}>
                Pesanan #{targetOrderId} •{" "}
                {activeOrder?.vehicle || "Van"}
              </Text>
            </View>
            <View style={s.delaySwitch}>
              {([5, 10] as const).map((sec) => {
                const selected = delaySeconds === sec;
                return (
                  <Pressable
                    key={sec}
                    onPress={() => setDelaySeconds(sec)}
                    style={[
                      s.delayPill,
                      selected && s.delayPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        s.delayPillText,
                        selected && s.delayPillTextActive,
                      ]}
                    >
                      {sec} dtk
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={s.actionRow}>
            <Pressable
              onPress={handleSendOrderNotification}
              disabled={busy !== null}
              style={[
                s.primaryBtn,
                { flex: 1, opacity: busy !== null ? 0.6 : 1 },
              ]}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
              <Text style={s.primaryBtnText}>
                {busy === "immediate" ? "Mengirim..." : "Notifikasi Pesanan"}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleScheduleReminder}
              disabled={busy !== null}
              style={[
                s.outlineBtn,
                { flex: 1, opacity: busy !== null ? 0.6 : 1 },
              ]}
            >
              <Ionicons name="alarm-outline" size={18} color="#10B981" />
              <Text style={s.outlineBtnText}>
                {busy === "schedule"
                  ? "Menjadwalkan..."
                  : `Ingatkan (${delaySeconds} dtk)`}
              </Text>
            </Pressable>
          </View>

          {scheduledList.length > 0 && (
            <View style={s.scheduledBox}>
              <View style={styles.between}>
                <Text style={s.scheduledHeader}>
                  Pengingat Aktif ({scheduledList.length})
                </Text>
                {scheduledList.length > 1 && (
                  <Pressable
                    onPress={() => void cancelAllScheduled()}
                    disabled={busy !== null}
                  >
                    <Text style={s.cancelAllText}>Batalkan Semua</Text>
                  </Pressable>
                )}
              </View>

              {scheduledList.map((item) => {
                const remaining = item.triggerAt
                  ? Math.max(0, Math.ceil((item.triggerAt - nowMs) / 1000))
                  : item.seconds;

                return (
                  <View key={item.id} style={s.scheduledRow}>
                    <View style={s.scheduledDot} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={styles.between}>
                        <Text style={s.scheduledTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        {remaining !== undefined && (
                          <Text style={s.countdownText}>
                            {remaining > 0 ? `${remaining} dtk lagi` : "Terkirim"}
                          </Text>
                        )}
                      </View>
                      {Boolean(item.body) && (
                        <Text style={s.scheduledBody}>{item.body}</Text>
                      )}
                      <View style={[styles.between, { marginTop: 6 }]}>
                        <Text style={s.idMuted} numberOfLines={1}>
                          ID: {item.id.slice(0, 14)}
                        </Text>
                        <Pressable
                          onPress={() => handleCancelReminder(item.id)}
                          disabled={busy !== null}
                        >
                          <Text style={s.cancelText}>
                            {busy === `cancel-${item.id}`
                              ? "Membatalkan..."
                              : "Batalkan"}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Daftar Notifikasi Masuk */}
        <View style={[styles.between, { marginTop: 6, marginBottom: 10 }]}>
          <Text style={s.sectionHeading}>Terbaru</Text>
          <Text style={s.sectionMeta}>{inbox.length} pesan</Text>
        </View>

        {inbox.map((item) => {
          const itemOrderId =
            item.data?.orderId ?? item.data?.order_id ?? item.data?.id;
          const canOpenOrder = Boolean(itemOrderId);

          return (
            <Pressable
              key={item.id}
              onPress={() => {
                if (!canOpenOrder) return;
                const route = resolveNotificationRoute(item.data, {
                  title: item.title,
                  body: item.text,
                  lifecycle: item.lifecycle ?? "foreground",
                });
                router.push(route);
              }}
              style={s.notifCard}
            >
              <View
                style={[
                  s.notifIconBox,
                  item.origin === "remote"
                    ? { backgroundColor: "#ECFDF5" }
                    : { backgroundColor: "#EFF6FF" },
                ]}
              >
                <Ionicons
                  name={
                    canOpenOrder
                      ? "cube-outline"
                      : item.origin === "remote"
                        ? "megaphone-outline"
                        : "notifications-outline"
                  }
                  size={22}
                  color={item.origin === "remote" ? "#10B981" : colors.primary}
                />
              </View>

              <View style={{ flex: 1, marginLeft: 12 }}>
                <View style={styles.between}>
                  <Text style={s.notifTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={s.notifTime}>{item.time}</Text>
                </View>
                <Text style={s.notifBody} numberOfLines={2}>
                  {item.text}
                </Text>
                {canOpenOrder && (
                  <Text style={s.notifLink}>
                    Lihat pesanan #{String(itemOrderId)} ›
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}

        {/* Token Perangkat untuk Push Notification */}
        <View style={[s.card, { marginTop: 10 }]}>
          <View style={styles.between}>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Perangkat Push Notification</Text>
              <Text style={s.cardSubtitle}>
                Token perangkat unik untuk menerima pembaruan jarak jauh
              </Text>
            </View>
            <Ionicons name="phone-portrait-outline" size={20} color="#64748B" />
          </View>

          {pushToken ? (
            <View style={s.tokenBox}>
              <Text selectable style={s.tokenValue}>
                {pushToken}
              </Text>
              <Pressable onPress={handleCopyToken} style={s.copyBtn}>
                <Ionicons
                  name={copiedToken ? "checkmark" : "copy-outline"}
                  size={16}
                  color="#10B981"
                />
                <Text style={s.copyBtnText}>
                  {copiedToken ? "Tersalin" : "Salin"}
                </Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={handleFetchPushToken}
              disabled={busy !== null}
              style={[
                s.tokenRegisterBtn,
                busy !== null && { opacity: 0.6 },
              ]}
            >
              {busy === "token" ? (
                <View style={styles.row}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={[s.primaryBtnText, { marginLeft: 8 }]}>
                    Mendaftarkan perangkat...
                  </Text>
                </View>
              ) : (
                <>
                  <Ionicons name="key-outline" size={17} color="#FFFFFF" />
                  <Text style={s.primaryBtnText}>
                    Daftarkan & Tampilkan Token
                  </Text>
                </>
              )}
            </Pressable>
          )}

          {pushToken && (
            <Pressable
              onPress={handleFetchPushToken}
              disabled={busy !== null}
              style={s.refreshTokenLink}
            >
              <Text style={s.refreshTokenText}>
                {busy === "token" ? "Memperbarui..." : "Perbarui token perangkat"}
              </Text>
            </Pressable>
          )}

          {!pushToken && permission === "denied" && Platform.OS !== "web" && (
            <Pressable
              onPress={() => void Linking.openSettings()}
              style={s.refreshTokenLink}
            >
              <Text style={s.refreshTokenText}>Buka Pengaturan Perangkat</Text>
            </Pressable>
          )}

          {tokenNote && <Text style={s.tokenNote}>{tokenNote}</Text>}
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    paddingBottom: 124,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  backIconBtn: {
    marginRight: 10,
    paddingVertical: 4,
    paddingRight: 4,
  },
  headerTitle: {
    fontSize: 25,
    fontWeight: "900",
    color: "#0F172A",
  },
  headerSubtitle: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: "800",
  },
  promoCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#A7F3D0",
    marginBottom: 14,
  },
  promoIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  promoTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#065F46",
  },
  promoBody: {
    fontSize: 13,
    color: "#047857",
    marginTop: 2,
  },
  promoDiscount: {
    fontSize: 12,
    fontWeight: "800",
    color: "#059669",
    marginTop: 4,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
    gap: 8,
  },
  toastText: {
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
  card: {
    ...common.card,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
  },
  cardSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  delaySwitch: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 3,
    gap: 2,
  },
  delayPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  delayPillActive: {
    backgroundColor: "#FFFFFF",
  },
  delayPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  delayPillTextActive: {
    color: "#0F172A",
    fontWeight: "800",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#10B981",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 6,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
  outlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#10B981",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 6,
  },
  outlineBtnText: {
    color: "#059669",
    fontWeight: "800",
    fontSize: 13,
  },
  scheduledBox: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  scheduledHeader: {
    fontSize: 12,
    fontWeight: "800",
    color: "#059669",
  },
  cancelAllText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.danger,
  },
  scheduledRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  scheduledDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#10B981",
    marginTop: 4,
  },
  scheduledTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
    marginRight: 8,
  },
  countdownText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#059669",
  },
  scheduledBody: {
    fontSize: 12,
    color: "#475569",
    marginTop: 3,
  },
  idMuted: {
    fontSize: 11,
    color: "#94A3B8",
    maxWidth: "60%",
  },
  cancelText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.danger,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0F172A",
  },
  sectionMeta: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "600",
  },
  notifCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  notifIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  notifTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
    flex: 1,
    marginRight: 8,
  },
  notifTime: {
    fontSize: 11,
    color: "#94A3B8",
    fontWeight: "600",
  },
  notifBody: {
    fontSize: 13,
    color: "#475569",
    marginTop: 3,
    lineHeight: 18,
  },
  notifLink: {
    fontSize: 12,
    fontWeight: "800",
    color: "#10B981",
    marginTop: 6,
  },
  tokenBox: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 10,
    gap: 10,
  },
  tokenValue: {
    flex: 1,
    fontSize: 12,
    color: "#0F172A",
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "monospace",
    }),
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 4,
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#059669",
  },
  tokenRegisterBtn: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0F172A",
    borderRadius: 12,
    paddingVertical: 12,
    gap: 8,
  },
  refreshTokenLink: {
    marginTop: 10,
    alignSelf: "flex-start",
  },
  refreshTokenText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primary,
  },
  tokenNote: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 10,
    lineHeight: 17,
  },
});
