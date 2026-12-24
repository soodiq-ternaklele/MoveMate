import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, type AppStateStatus, Platform } from "react-native";

import { useAuth } from "@/context/AuthContext";
import {
  ARRIVED_CHANNEL_ID,
  DELIVERY_CHANNEL_ID,
  HEADS_UP_CHANNEL_ID,
  LOADING_CHANNEL_ID,
  PAYMENT_CHANNEL_ID,
  PICKUP_CHANNEL_ID,
  queuePendingUserAlert,
  sendExpoPushMessage,
  showLocalNotification,
} from "@/lib/notifications";
import {
  type CloudOrderStatusSnapshot,
  fetchCloudOrders,
  fetchCloudOrderStatuses,
  isVerifiedOrderStatus,
  sanitizeOrdersForLocalCache,
  subscribeCloudOrders,
  updateCloudOrder,
  upsertCloudOrder,
} from "@/lib/orderService";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase";
import type { MoveOrder, OrderStatus, TransferProof } from "@/types";

// ==========================================
// 1. DEMO ORDERS & SHARED STORAGE KEY
// ==========================================

const GLOBAL_ORDERS_KEY = "movemate_all_orders_v1";

const DEMO_ORDERS: MoveOrder[] = [
  {
    id: "ORD-771",
    date: "Hari ini",
    schedule: "Hari ini • 14:00",
    pickup: "Apartemen Soekarno Hatta Tower B, Kec. Lowokwaru, Kota Malang",
    destination: "Perumahan Araya Cluster Emerald, Kec. Blimbing, Kota Malang",
    route: "Apartemen Soekarno Hatta → Perumahan Araya",
    vehicle: "Van",
    total: 150000,
    price: 150000,
    payment: "QRIS",
    status: "Dalam Perjalanan",
    paymentStatus: "verified",
    customerName: "Demo User",
    userEmail: "demo@movemate.id",
    createdAt: new Date(Date.now() - 3600000).toISOString(),
  },
  {
    id: "MM-001",
    date: "10 Okt 2026",
    schedule: "10 Okt 2026 • 09:00",
    pickup: "Kos Biru, Jl. Soekarno Hatta, Kota Malang",
    destination: "Perumahan Araya, Kota Malang",
    route: "Kos Biru → Perumahan Araya",
    vehicle: "Pickup",
    total: 125000,
    price: 125000,
    payment: "QRIS",
    status: "Driver Menuju Pickup",
    paymentStatus: "verified",
    customerName: "Demo User",
    userEmail: "demo@movemate.id",
    createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
  },
  {
    id: "MM-000",
    date: "28 Sep 2026",
    schedule: "28 Sep 2026 • 13:00",
    pickup: "Kampus Universitas Brawijaya, Kota Malang",
    destination: "Kos Hijau, Dinoyo, Kota Malang",
    route: "Kampus → Kos Hijau",
    vehicle: "Van",
    total: 140000,
    price: 140000,
    payment: "Transfer",
    status: "Selesai",
    paymentStatus: "verified",
    rating: 5,
    customerName: "Demo User",
    userEmail: "demo@movemate.id",
    createdAt: new Date(Date.now() - 86400000 * 24).toISOString(),
  },
];

const DEMO_ORDER_IDS = new Set(DEMO_ORDERS.map((o) => o.id.toLowerCase()));

// ==========================================
// 2. NOTIFICATION & HAPTIC HELPERS
// ==========================================

async function saveUserNotification(
  email: string,
  title: string,
  message: string,
  data?: Record<string, unknown>
) {
  const key = `movemate_notif_${email.trim().toLowerCase()}`;
  try {
    const stored = await AsyncStorage.getItem(key);

    let notifications: any[] = [];
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        notifications = Array.isArray(parsed) ? parsed : [];
      } catch {
        notifications = [];
      }
    }

    const newNotification = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      text: message,
      time: "Baru saja",
      userEmail: email,
      origin: "local",
      lifecycle: "foreground",
      ...(data ? { data } : {}),
    };

    await AsyncStorage.setItem(
      key,
      JSON.stringify([newNotification, ...notifications].slice(0, 50))
    );
  } catch (error) {
    console.warn("Gagal menyimpan riwayat notifikasi lokal:", error);
  }
}

async function successHaptic() {
  if (Platform.OS === "web") return;
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Abaikan jika haptic tidak tersedia
  }
}

async function warningHaptic() {
  if (Platform.OS === "web") return;
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch {
    // Abaikan jika haptic tidak tersedia
  }
}

const LINEAR_COURIER_STAGES: OrderStatus[] = [
  "Pembayaran Berhasil",
  "Driver Menuju Pickup",
  "Barang Diangkut",
  "Dalam Perjalanan",
  "Selesai",
];

function getStatusRank(status: OrderStatus): number {
  switch (status) {
    case "Menunggu Pembayaran":
      return 0;
    case "Menunggu Verifikasi":
      return 1;
    case "Pembayaran Ditolak":
      return 1;
    case "Pembayaran Berhasil":
      return 2;
    case "Driver Menuju Pickup":
      return 3;
    case "Barang Diangkut":
      return 4;
    case "Dalam Perjalanan":
      return 5;
    case "Selesai":
      return 6;
    default:
      return 1;
  }
}

function getChannelIdForStatus(status: OrderStatus): string {
  switch (status) {
    case "Pembayaran Berhasil":
    case "Pembayaran Ditolak":
      return PAYMENT_CHANNEL_ID;
    case "Driver Menuju Pickup":
      return PICKUP_CHANNEL_ID;
    case "Barang Diangkut":
      return LOADING_CHANNEL_ID;
    case "Dalam Perjalanan":
      return DELIVERY_CHANNEL_ID;
    case "Selesai":
      return ARRIVED_CHANNEL_ID;
    default:
      return HEADS_UP_CHANNEL_ID;
  }
}

function getStatusNotificationCopy(
  orderId: string,
  status: OrderStatus,
  rejectionReason?: string,
  vehicle?: string
): { title: string; body: string } {
  const armada = vehicle ? `Armada ${vehicle}` : "Armada Pickup";
  switch (status) {
    case "Menunggu Verifikasi":
      return {
        title: "Pesanan berhasil dibuat.",
        body: `Bukti pembayaran pesanan #${orderId} telah dikirim. Menunggu verifikasi admin.`,
      };
    case "Pembayaran Berhasil":
      return {
        title: "Pembayaran Selesai",
        body: `Pembayaran pesanan #${orderId} sudah dikonfirmasi admin. Pesanan sedang diproses!`,
      };
    case "Pembayaran Ditolak":
      return {
        title: "Pembayaran Ditolak",
        body: `Bukti transfer pesanan #${orderId} belum sesuai${
          rejectionReason ? ` (${rejectionReason})` : ""
        }. Silakan unggah ulang bukti pembayaran.`,
      };
    case "Driver Menuju Pickup":
      return {
        title: `${armada} Menuju Lokasi Jemput`,
        body: `Driver ${armada} MoveMate untuk pesanan #${orderId} sedang menuju lokasi penjemputan Anda!`,
      };
    case "Barang Diangkut":
      return {
        title: "Barang Sudah Diangkut",
        body: `Seluruh barang pindahan pesanan #${orderId} telah diangkut ke dalam ${armada} MoveMate.`,
      };
    case "Dalam Perjalanan":
      return {
        title: `${armada} Dalam Perjalanan`,
        body: `Pesanan #${orderId} sedang dalam perjalanan menuju alamat tujuan! Pantau pengiriman Anda di aplikasi.`,
      };
    case "Selesai":
      return {
        title: "Pesanan Telah Sampai!",
        body: `Barang pesanan #${orderId} telah sampai di lokasi tujuan dengan selamat. Yuk beri ulasan!`,
      };
    default:
      return {
        title: "Status Pesanan Diperbarui",
        body: `Pesanan #${orderId} sekarang berstatus ${status}.`,
      };
  }
}

function mergeOrdersUnique(lists: MoveOrder[][]): MoveOrder[] {
  const map = new Map<string, MoveOrder>();
  for (const list of lists) {
    for (const order of list) {
      if (!order?.id) continue;
      const key = order.id.toLowerCase();
      if (!map.has(key)) {
        map.set(key, order);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || 0).getTime();
    const tb = new Date(b.createdAt || 0).getTime();
    return tb - ta;
  });
}

// ==========================================
// 3. ORDER CONTEXT TYPE
// ==========================================

export type CloudSyncState =
  | "connected"
  | "table_missing"
  | "offline"
  | "not_configured";

export interface AdminIncomingAlert {
  id: string;
  orderId: string;
  title: string;
  body: string;
  createdAt: string;
}

interface OrderContextType {
  /** Daftar pesanan milik pengguna aktif (mode User). */
  orders: MoveOrder[];
  /** Daftar seluruh pesanan lintas pelanggan (mode Admin). */
  allOrders: MoveOrder[];
  loading: boolean;
  cloudSyncState: CloudSyncState;
  cloudSyncWarning: string | null;
  cloudOrdersCount: number;
  cloudHost: string;
  latestAdminAlert: AdminIncomingAlert | null;
  dismissAdminAlert: () => void;

  addOrder: (orderData: {
    pickup: string;
    destination: string;
    vehicle: MoveOrder["vehicle"];
    items?: any;
    schedule: string;
    total: number;
    payment: "QRIS" | "Transfer";
    transferProof?: TransferProof;
    customerPushToken?: string;
  }) => Promise<MoveOrder>;

  verifyOrderPayment: (
    orderId: string,
    approved: boolean,
    rejectionReason?: string
  ) => Promise<void>;

  resubmitTransferProof: (
    orderId: string,
    proof: TransferProof
  ) => Promise<void>;

  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    rating?: number,
    review?: string
  ) => Promise<void>;

  getOrderById: (orderId: string) => MoveOrder | undefined;

  refreshOrders: () => Promise<void>;
}

const OrderContext = createContext<OrderContextType | undefined>(undefined);

// ==========================================
// 4. ORDER PROVIDER (Cloud Supabase Sync + Local Cache)
// ==========================================

export function OrderProvider({ children }: { children: React.ReactNode }) {
  const { user, role } = useAuth();

  const [allOrders, setAllOrders] = useState<MoveOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(
    isSupabaseConfigured ? "offline" : "not_configured"
  );
  const [cloudSyncWarning, setCloudSyncWarning] = useState<string | null>(null);
  const [cloudOrdersCount, setCloudOrdersCount] = useState<number>(0);
  const [latestAdminAlert, setLatestAdminAlert] =
    useState<AdminIncomingAlert | null>(null);

  const cloudHost = useMemo(() => {
    try {
      return supabaseUrl ? new URL(supabaseUrl).host : "";
    } catch {
      return supabaseUrl;
    }
  }, []);

  const knownStatusMapRef = useRef<Map<string, OrderStatus>>(new Map());
  const initializedStatusRef = useRef<boolean>(false);
  const syncInFlightRef = useRef<boolean>(false);
  const statusPollInFlightRef = useRef<boolean>(false);
  const userEmailRef = useRef<string | undefined>(user?.email);
  const roleRef = useRef(role);

  useEffect(() => {
    userEmailRef.current = user?.email;
    roleRef.current = role;
  }, [user?.email, role]);

  /**
   * Memproses satu perubahan status (dari Realtime payload langsung maupun
   * polling ringan 1.5 detik) dan langsung memicu notifikasi sistem HP / Admin
   * pada setiap tahapan tanpa terlewat.
   */
  const processSingleStatusSnapshot = useCallback(
    async (snap: CloudOrderStatusSnapshot) => {
      const key = snap.id.toLowerCase();
      const prevStatus = knownStatusMapRef.current.get(key);

      // Lindungi dari snapshot lama/stale yang mencoba memundurkan tahap kurir
      if (
        prevStatus &&
        prevStatus !== snap.status &&
        snap.status !== "Pembayaran Ditolak" &&
        snap.status !== "Menunggu Verifikasi" &&
        getStatusRank(snap.status) < getStatusRank(prevStatus)
      ) {
        return;
      }

      knownStatusMapRef.current.set(key, snap.status);

      const currentEmail = (userEmailRef.current || "").trim().toLowerCase();
      const isAdmin = roleRef.current === "admin";
      const isRegularUser = roleRef.current === "user" && Boolean(currentEmail);

      // Langsung perbarui state UI & cache lokal di memori (tanpa unduh ulang 800 KB Base64!)
      setAllOrders((prev) => {
        const idx = prev.findIndex((o) => o.id.toLowerCase() === key);
        if (idx === -1) return prev;
        const curr = prev[idx];
        if (
          curr.status === snap.status &&
          curr.paymentStatus === snap.paymentStatus &&
          curr.rejectionReason === snap.rejectionReason
        ) {
          return prev;
        }
        const next = [...prev];
        next[idx] = {
          ...curr,
          status: snap.status,
          paymentStatus: snap.paymentStatus,
          rejectionReason: snap.rejectionReason,
          verifiedAt: snap.verifiedAt ?? curr.verifiedAt,
        };
        void AsyncStorage.setItem(
          GLOBAL_ORDERS_KEY,
          JSON.stringify(sanitizeOrdersForLocalCache(next))
        ).catch(() => {});
        return next;
      });

      if (isAdmin) {
        const isBrandNewOrder = !prevStatus;
        const isProofResubmitted =
          prevStatus === "Pembayaran Ditolak" &&
          snap.status === "Menunggu Verifikasi";

        if (isBrandNewOrder || isProofResubmitted) {
          const title = isBrandNewOrder
            ? "Pesanan Baru Masuk!"
            : "Bukti Transfer Diunggah Ulang";
          const body = isBrandNewOrder
            ? `Pesanan #${snap.id} dari ${snap.customerName || snap.userEmail} (${snap.vehicle}, Rp${snap.total.toLocaleString("id-ID")}) menunggu verifikasi.`
            : `Pelanggan ${snap.customerName || snap.userEmail} mengunggah ulang bukti TF untuk #${snap.id}.`;
          const notifData = {
            type: "ORDER_UPDATE",
            orderId: snap.id,
            status: snap.status,
          };

          setLatestAdminAlert({
            id: `${snap.id}-${Date.now()}`,
            orderId: snap.id,
            title,
            body,
            createdAt: new Date().toISOString(),
          });

          try {
            await showLocalNotification({
              title,
              body,
              data: notifData,
              channelId: HEADS_UP_CHANNEL_ID,
            });
            await successHaptic();
          } catch (error) {
            console.warn("Pop-up pesanan baru admin gagal:", error);
          }
        }
        return;
      }

      // USER HP: status berubah oleh Admin (Verifikasi TF, Menuju Pickup, Diangkut, Dalam Perjalanan, Sampai)!
      if (
        isRegularUser &&
        snap.userEmail === currentEmail &&
        prevStatus !== snap.status &&
        (Boolean(prevStatus) || snap.status !== "Menunggu Verifikasi")
      ) {
        // Jika Admin mengklik 2 tahap berdekatan sehingga poll melompati tahap tengah,
        // tetap kirim notifikasi berurutan untuk setiap tahap yang tercapai agar tidak ada yang terlewat.
        const stagesToNotify: OrderStatus[] = [];
        const prevLinearIdx = prevStatus
          ? LINEAR_COURIER_STAGES.indexOf(prevStatus)
          : -1;
        const nextLinearIdx = LINEAR_COURIER_STAGES.indexOf(snap.status);

        if (nextLinearIdx > 0 && prevLinearIdx >= 0 && nextLinearIdx > prevLinearIdx + 1) {
          for (let i = prevLinearIdx + 1; i <= nextLinearIdx; i++) {
            stagesToNotify.push(LINEAR_COURIER_STAGES[i]);
          }
        } else {
          stagesToNotify.push(snap.status);
        }

        for (let idx = 0; idx < stagesToNotify.length; idx++) {
          const stage = stagesToNotify[idx];
          const { title, body } = getStatusNotificationCopy(
            snap.id,
            stage,
            snap.rejectionReason,
            snap.vehicle
          );
          const notifData = {
            type: "ORDER_UPDATE",
            orderId: snap.id,
            status: stage,
          };

          try {
            await saveUserNotification(currentEmail, title, body, notifData);
            await showLocalNotification({
              title,
              body,
              data: notifData,
              channelId: getChannelIdForStatus(stage),
            });
            if (stage === "Pembayaran Ditolak") {
              await warningHaptic();
            } else {
              await successHaptic();
            }
          } catch (error) {
            console.warn("Pop-up update status cloud gagal:", error);
          }

          if (idx < stagesToNotify.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 900));
          }
        }
      }
    },
    []
  );

  const dismissAdminAlert = useCallback(() => {
    setLatestAdminAlert(null);
  }, []);

  const getUserStorageKey = (email?: string) => {
    if (!email) return null;
    return `movemate_orders_${email.trim().toLowerCase()}`;
  };

  const persistLocalOrders = useCallback(
    async (nextAll: MoveOrder[], affectedEmail?: string) => {
      setAllOrders(nextAll);
      const cacheSafe = sanitizeOrdersForLocalCache(nextAll);
      try {
        await AsyncStorage.setItem(GLOBAL_ORDERS_KEY, JSON.stringify(cacheSafe));
      } catch (error) {
        console.warn("Gagal menyimpan cache global pesanan ke AsyncStorage:", error);
      }

      const targetEmail = (affectedEmail || userEmailRef.current || "")
        .trim()
        .toLowerCase();
      if (targetEmail) {
        const key = getUserStorageKey(targetEmail);
        if (key) {
          const onlyUser = cacheSafe.filter(
            (o) => o.userEmail?.trim().toLowerCase() === targetEmail
          );
          try {
            await AsyncStorage.setItem(key, JSON.stringify(onlyUser));
          } catch (error) {
            console.warn("Gagal menyimpan cache pesanan user ke AsyncStorage:", error);
          }
        }
      }
    },
    []
  );

  /**
   * Mendeteksi perubahan data dari Supabase secara real-time untuk DUA arah:
   * 1) Admin: memunculkan pop-up notifikasi saat ada pesanan baru atau bukti TF ulang dari HP User.
   * 2) User: memunculkan pop-up notifikasi saat Admin memverifikasi TF atau mengubah status kurir
   *    (termasuk perubahan yang terjadi saat HP sempat ditutup/background!).
   */
  const notifyOnCloudChanges = useCallback(
    async (
      freshCloudOrders: MoveOrder[],
      localSnapshot: MoveOrder[]
    ) => {
      const currentEmail = (userEmailRef.current || "").trim().toLowerCase();
      const isAdmin = roleRef.current === "admin";
      const isRegularUser = roleRef.current === "user" && Boolean(currentEmail);

      // Peta status terakhir yang pernah tersimpan di perangkat ini (sebelum boot/sync ini)
      const localStatusMap = new Map<string, OrderStatus>();
      for (const localOrder of localSnapshot) {
        if (localOrder?.id) {
          localStatusMap.set(localOrder.id.toLowerCase(), localOrder.status);
        }
      }

      if (!initializedStatusRef.current) {
        for (const o of freshCloudOrders) {
          const key = o.id.toLowerCase();
          const prevLocalStatus = localStatusMap.get(key);
          knownStatusMapRef.current.set(key, o.status);

          // Jika User baru membuka kembali HP setelah Admin mengubah status di Laptop,
          // langsung munculkan pop-up notifikasi untuk perubahan status tersebut!
          if (
            isRegularUser &&
            o.userEmail?.trim().toLowerCase() === currentEmail &&
            prevLocalStatus &&
            prevLocalStatus !== o.status
          ) {
            const { title, body } = getStatusNotificationCopy(
              o.id,
              o.status,
              o.rejectionReason,
              o.vehicle
            );
            const notifData = {
              type: "ORDER_UPDATE",
              orderId: o.id,
              status: o.status,
            };
            try {
              await saveUserNotification(currentEmail, title, body, notifData);
              await showLocalNotification({
                title,
                body,
                data: notifData,
                channelId: getChannelIdForStatus(o.status),
              });
            } catch (error) {
              console.warn("Pop-up status tertunda gagal tampil:", error);
            }
          }
        }
        initializedStatusRef.current = true;
        return;
      }

      for (const o of freshCloudOrders) {
        await processSingleStatusSnapshot({
          id: o.id,
          userEmail: (o.userEmail || "").trim().toLowerCase(),
          customerName: o.customerName,
          vehicle: o.vehicle,
          total: o.total ?? o.price ?? 0,
          status: o.status,
          paymentStatus: o.paymentStatus ?? "pending",
          rejectionReason: o.rejectionReason,
          verifiedAt: o.verifiedAt,
          createdAt: o.createdAt,
        });
      }
    },
    [processSingleStatusSnapshot]
  );

  const syncOrders = useCallback(
    async (silent = false): Promise<void> => {
      if (silent && syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      if (!silent) setLoading(true);
      try {
        // 1. Baca cache lokal terlebih dulu
        let localGlobal: MoveOrder[] = [];
        try {
          const globalRaw = await AsyncStorage.getItem(GLOBAL_ORDERS_KEY);
          if (globalRaw) {
            const parsed = JSON.parse(globalRaw);
            if (Array.isArray(parsed)) localGlobal = parsed;
          }
        } catch (storageErr) {
          console.warn("Cache lokal pesanan dibersihkan karena rusak/terlalu besar:", storageErr);
        }

        let legacyUserList: MoveOrder[] = [];
        if (user?.email) {
          const legacyKey = getUserStorageKey(user.email);
          if (legacyKey) {
            try {
              const rawLegacy = await AsyncStorage.getItem(legacyKey);
              if (rawLegacy) {
                const parsed = JSON.parse(rawLegacy);
                if (Array.isArray(parsed)) legacyUserList = parsed;
              }
            } catch {
              legacyUserList = [];
            }
          }
        }

        const localCombined = mergeOrdersUnique([localGlobal, legacyUserList]);

        // 2. Ambil data terbaru dari Supabase cloud (HP User <-> Laptop Admin)
        let cloudList: MoveOrder[] = [];
        if (isSupabaseConfigured) {
          const cloudRes = await fetchCloudOrders();
          if (cloudRes.ok) {
            cloudList = cloudRes.data;

            // 2b. Unggah otomatis pesanan lokal milik HP yang belum sempat masuk Supabase
            // (misalnya dibuat sebelum menjalankan SQL / saat koneksi sempat terputus).
            const cloudIds = new Set(cloudList.map((o) => o.id.toLowerCase()));
            const currentEmail = (userEmailRef.current || "").trim().toLowerCase();
            const unsyncedLocal = localCombined
              .filter((o) => {
                const idKey = o.id?.toLowerCase();
                if (!idKey || DEMO_ORDER_IDS.has(idKey) || cloudIds.has(idKey)) {
                  return false;
                }
                if (roleRef.current === "user" && currentEmail) {
                  return o.userEmail?.trim().toLowerCase() === currentEmail;
                }
                return false;
              })
              .slice(0, 10);

            if (unsyncedLocal.length > 0) {
              const pushed: MoveOrder[] = [];
              for (const localOrder of unsyncedLocal) {
                const pushRes = await upsertCloudOrder(localOrder);
                if (pushRes.ok) {
                  pushed.push(pushRes.data);
                }
              }
              if (pushed.length > 0) {
                cloudList = mergeOrdersUnique([pushed, cloudList]);
              }
            }

            setCloudOrdersCount(cloudList.length);
            setCloudSyncState("connected");
            setCloudSyncWarning(null);
            await notifyOnCloudChanges(cloudList, localCombined);
          } else if (cloudRes.code === "TABLE_MISSING") {
            setCloudSyncState("table_missing");
            setCloudSyncWarning(cloudRes.message);
          } else {
            setCloudSyncState("offline");
            setCloudSyncWarning(cloudRes.message);
          }
        } else {
          setCloudSyncState("not_configured");
          setCloudSyncWarning(
            "EXPO_PUBLIC_SUPABASE_URL / ANON_KEY belum terbaca. Pastikan .env terisi lalu restart Expo dengan --clear."
          );
        }

        // Data cloud diprioritaskan di depan agar status terbaru dari Admin selalu menang!
        const merged = mergeOrdersUnique([
          cloudList,
          localCombined,
          DEMO_ORDERS,
        ]);

        // Simpan juga peta status awal bila belum terisi
        if (!initializedStatusRef.current) {
          for (const o of merged) {
            knownStatusMapRef.current.set(o.id.toLowerCase(), o.status);
          }
          initializedStatusRef.current = true;
        }

        setAllOrders(merged);
        try {
          await AsyncStorage.setItem(
            GLOBAL_ORDERS_KEY,
            JSON.stringify(sanitizeOrdersForLocalCache(merged))
          );
        } catch (saveErr) {
          console.warn("Gagal memperbarui cache pesanan lokal:", saveErr);
        }
      } catch (error) {
        console.error("Failed to sync orders:", error);
      } finally {
        syncInFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [user?.email, notifyOnCloudChanges]
  );

  // Reset status detector ketika ganti akun login
  useEffect(() => {
    initializedStatusRef.current = false;
    knownStatusMapRef.current.clear();
    setLatestAdminAlert(null);
    void syncOrders(false);
  }, [user?.email, role, syncOrders]);

  // Polling ringan (~500 byte, tanpa Base64 gambar) tiap 2 detik agar HP User
  // selalu menerima notifikasi verifikasi Admin & kurir dengan cepat tanpa timeout.
  const pollLightweightStatuses = useCallback(async (): Promise<void> => {
    if (!isSupabaseConfigured || !initializedStatusRef.current) return;
    if (statusPollInFlightRef.current) return;
    statusPollInFlightRef.current = true;
    try {
      const currentEmail = (userEmailRef.current || "").trim().toLowerCase();
      const isRegularUser = roleRef.current === "user" && Boolean(currentEmail);
      const res = await fetchCloudOrderStatuses(
        isRegularUser ? currentEmail : undefined
      );
      if (!res.ok) return;

      let hasBrandNewOrder = false;
      for (const snap of res.data) {
        const key = snap.id.toLowerCase();
        const prevStatus = knownStatusMapRef.current.get(key);
        if (!prevStatus) {
          hasBrandNewOrder = true;
        }
        if (prevStatus !== snap.status) {
          await processSingleStatusSnapshot(snap);
        }
      }

      // Hanya tarik penuh (termasuk foto bukti transfer) bila ada pesanan baru yang belum ada di memori!
      // Jangan memanggil syncOrders(true) pada setiap update status kurir agar tidak terjadi race stale data.
      if (hasBrandNewOrder) {
        void syncOrders(true);
      }
    } finally {
      statusPollInFlightRef.current = false;
    }
  }, [processSingleStatusSnapshot, syncOrders]);

  // Supabase Realtime (instan < 200ms via payload.new) + polling ringan tiap 1.5 detik + AppState resume
  useEffect(() => {
    if (!user?.email || !isSupabaseConfigured) return;

    const unsubscribe = subscribeCloudOrders((change) => {
      if (change.order && initializedStatusRef.current) {
        const key = change.order.id.toLowerCase();
        const isUnknownOrder = !knownStatusMapRef.current.has(key);
        void processSingleStatusSnapshot(change.order);
        if (isUnknownOrder || change.eventType === "INSERT") {
          void syncOrders(true);
        }
      } else {
        void syncOrders(true);
      }
    });

    const pollInterval = setInterval(() => {
      void pollLightweightStatuses();
    }, 1500);

    let appStateSub: { remove: () => void } | undefined;
    if (Platform.OS !== "web") {
      appStateSub = AppState.addEventListener(
        "change",
        (nextState: AppStateStatus) => {
          if (nextState === "active") {
            void pollLightweightStatuses();
          }
        }
      );
    }

    return () => {
      unsubscribe();
      clearInterval(pollInterval);
      appStateSub?.remove();
    };
  }, [user?.email, role, pollLightweightStatuses, processSingleStatusSnapshot, syncOrders]);

  // Daftar pesanan khusus untuk pengguna saat ini (di mode User)
  const orders = useMemo(() => {
    if (!user?.email) return [];
    const currentEmail = user.email.trim().toLowerCase();
    return allOrders.filter(
      (order) => order.userEmail?.trim().toLowerCase() === currentEmail
    );
  }, [allOrders, user?.email]);

  // ==========================================
  // 5. ADD NEW ORDER (Kirim Langsung ke Supabase Cloud + Simpan Lokal Aman)
  // ==========================================

  const addOrder = async (orderData: {
    pickup: string;
    destination: string;
    vehicle: MoveOrder["vehicle"];
    items?: any;
    schedule: string;
    total: number;
    payment: "QRIS" | "Transfer";
    transferProof?: TransferProof;
    customerPushToken?: string;
  }): Promise<MoveOrder> => {
    const userEmail = (user?.email || "guest@movemate.id").trim().toLowerCase();
    const randomSuffix = Math.floor(100 + Math.random() * 900);

    const hasProof = Boolean(orderData.transferProof);
    const initialStatus: OrderStatus = hasProof
      ? "Menunggu Verifikasi"
      : "Menunggu Pembayaran";

    const newOrder: MoveOrder = {
      id: `MM-${randomSuffix}`,
      pickup: orderData.pickup,
      destination: orderData.destination,
      route: `${orderData.pickup} → ${orderData.destination}`,
      vehicle: orderData.vehicle,
      items: orderData.items,
      schedule: orderData.schedule,
      date: "Hari ini",
      total: orderData.total,
      price: orderData.total,
      payment: orderData.payment,
      status: initialStatus,
      paymentStatus: "pending",
      transferProof: orderData.transferProof,
      customerName: user?.name || "Pelanggan MoveMate",
      customerPushToken: orderData.customerPushToken,
      userEmail,
      createdAt: new Date().toISOString(),
    };

    knownStatusMapRef.current.set(newOrder.id.toLowerCase(), newOrder.status);

    // 1. Kirim langsung ke Supabase terlebih dahulu (tidak pernah diblokir oleh AsyncStorage!)
    let finalOrder = newOrder;
    if (isSupabaseConfigured) {
      const cloudRes = await upsertCloudOrder(newOrder);
      if (cloudRes.ok) {
        finalOrder = {
          ...cloudRes.data,
          // Pertahankan preview lokal bila cloud fallback menghapus data URI terlalu besar
          transferProof:
            cloudRes.data.transferProof?.uri
              ? cloudRes.data.transferProof
              : newOrder.transferProof,
        };
        setCloudSyncState("connected");
        setCloudSyncWarning(null);
        setCloudOrdersCount((prev) => prev + 1);
      } else if (cloudRes.code === "TABLE_MISSING") {
        setCloudSyncState("table_missing");
        setCloudSyncWarning(cloudRes.message);
        console.warn("Supabase table missing saat buat pesanan:", cloudRes.message);
      } else {
        setCloudSyncState("offline");
        setCloudSyncWarning(cloudRes.message);
        console.warn("Gagal mengirim pesanan ke Supabase:", cloudRes.message);
      }
    } else {
      setCloudSyncState("not_configured");
      setCloudSyncWarning(
        "Supabase .env belum aktif di perangkat ini. Restart Expo dengan --clear."
      );
    }

    // 2. Simpan ke state & AsyncStorage (aman terhadap ukuran gambar besar)
    const nextAll = mergeOrdersUnique([[finalOrder], allOrders]);
    await persistLocalOrders(nextAll, userEmail);

    try {
      const { title, body } = getStatusNotificationCopy(
        finalOrder.id,
        "Menunggu Verifikasi"
      );
      const notifData = {
        type: "ORDER_CREATED",
        orderId: finalOrder.id,
        status: initialStatus,
      };

      await saveUserNotification(userEmail, title, body, notifData);
      await showLocalNotification({
        title,
        body,
        data: notifData,
      });
      await successHaptic();
    } catch (error) {
      console.warn("Notifikasi saat buat pesanan tidak tampil:", error);
    }

    return finalOrder;
  };

  // ==========================================
  // 6. ADMIN VERIFIKASI BUKTI TRANSFER (Masuk / Tidak Masuk)
  // ==========================================

  const verifyOrderPayment = async (
    orderId: string,
    approved: boolean,
    rejectionReason?: string
  ): Promise<void> => {
    const target = allOrders.find(
      (o) => o.id.toLowerCase() === orderId.toLowerCase()
    );
    if (!target) return;

    const nextStatus: OrderStatus = approved
      ? "Pembayaran Berhasil"
      : "Pembayaran Ditolak";
    const verifiedAt = new Date().toISOString();
    const cleanReason = approved
      ? undefined
      : rejectionReason?.trim() || "Dana belum masuk / bukti tidak sesuai";

    const updatedOrder: MoveOrder = {
      ...target,
      status: nextStatus,
      paymentStatus: approved ? "verified" : "rejected",
      verifiedAt,
      rejectionReason: cleanReason,
    };

    knownStatusMapRef.current.set(target.id.toLowerCase(), nextStatus);
    const nextAll = allOrders.map((order) =>
      order.id.toLowerCase() === orderId.toLowerCase() ? updatedOrder : order
    );
    await persistLocalOrders(nextAll, target.userEmail);

    // Sinkronkan ke Supabase agar HP User langsung menerima update & memunculkan pop-up notifikasi!
    if (isSupabaseConfigured) {
      const res = await updateCloudOrder(target.id, {
        status: nextStatus,
        paymentStatus: updatedOrder.paymentStatus,
        verifiedAt,
        rejectionReason: cleanReason,
      });
      if (!res.ok) {
        setCloudSyncState(res.code === "TABLE_MISSING" ? "table_missing" : "offline");
        setCloudSyncWarning(res.message);
      } else if (!res.data) {
        const up = await upsertCloudOrder(updatedOrder);
        if (!up.ok) {
          setCloudSyncState(up.code === "TABLE_MISSING" ? "table_missing" : "offline");
          setCloudSyncWarning(up.message);
        } else {
          setCloudSyncState("connected");
          setCloudSyncWarning(null);
        }
      } else {
        setCloudSyncState("connected");
        setCloudSyncWarning(null);
      }
    }

    const { title, body } = getStatusNotificationCopy(
      target.id,
      nextStatus,
      cleanReason
    );
    const notifData = {
      type: "ORDER_UPDATE",
      orderId: target.id,
      status: nextStatus,
    };

    try {
      await saveUserNotification(target.userEmail, title, body, notifData);
      await queuePendingUserAlert(target.userEmail, {
        title,
        body,
        data: notifData,
      });

      // Pop-up langsung di perangkat (berguna saat diuji pada 1 HP)
      if (Platform.OS !== "web") {
        await showLocalNotification({ title, body, data: notifData });
      }

      // Kirim push jarak jauh bila User HP memiliki Expo Push Token
      if (target.customerPushToken) {
        void sendExpoPushMessage({
          to: target.customerPushToken,
          title,
          body,
          data: notifData,
        });
      }

      if (approved) await successHaptic();
      else await warningHaptic();
    } catch (error) {
      console.warn("Gagal mengirim notifikasi verifikasi pembayaran:", error);
    }
  };

  // ==========================================
  // 7. USER UNGGAH ULANG BUKTI TRANSFER (Jika Ditolak Admin)
  // ==========================================

  const resubmitTransferProof = async (
    orderId: string,
    proof: TransferProof
  ): Promise<void> => {
    const target = allOrders.find(
      (o) => o.id.toLowerCase() === orderId.toLowerCase()
    );
    if (!target) return;

    const updatedOrder: MoveOrder = {
      ...target,
      transferProof: proof,
      status: "Menunggu Verifikasi",
      paymentStatus: "pending",
      rejectionReason: undefined,
    };

    knownStatusMapRef.current.set(target.id.toLowerCase(), "Menunggu Verifikasi");
    const nextAll = allOrders.map((order) =>
      order.id.toLowerCase() === orderId.toLowerCase() ? updatedOrder : order
    );
    await persistLocalOrders(nextAll, target.userEmail);

    if (isSupabaseConfigured) {
      const res = await updateCloudOrder(target.id, {
        transferProof: proof,
        status: "Menunggu Verifikasi",
        paymentStatus: "pending",
        rejectionReason: undefined,
      });
      if (!res.ok) {
        setCloudSyncState(res.code === "TABLE_MISSING" ? "table_missing" : "offline");
        setCloudSyncWarning(res.message);
      } else if (!res.data) {
        const up = await upsertCloudOrder(updatedOrder);
        if (!up.ok) {
          setCloudSyncState(up.code === "TABLE_MISSING" ? "table_missing" : "offline");
          setCloudSyncWarning(up.message);
        } else {
          setCloudSyncState("connected");
          setCloudSyncWarning(null);
        }
      } else {
        setCloudSyncState("connected");
        setCloudSyncWarning(null);
      }
    }

    try {
      const title = "Bukti Transfer Dikirim Ulang";
      const body = `Bukti transfer baru untuk pesanan #${target.id} telah dikirim. Menunggu verifikasi admin.`;
      const notifData = {
        type: "ORDER_UPDATE",
        orderId: target.id,
        status: "Menunggu Verifikasi",
      };
      await saveUserNotification(target.userEmail, title, body, notifData);
      await showLocalNotification({ title, body, data: notifData });
    } catch {
      // Abaikan
    }
  };

  // ==========================================
  // 8. UPDATE ORDER / COURIER STATUS (Admin & Rating)
  // ==========================================

  const updateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    rating?: number,
    review?: string
  ): Promise<void> => {
    const existingOrder = allOrders.find(
      (order) => order.id.toLowerCase() === orderId.toLowerCase()
    );
    const fallbackDemo = !existingOrder
      ? DEMO_ORDERS.find(
          (order) => order.id.toLowerCase() === orderId.toLowerCase()
        )
      : undefined;
    const previousOrder = existingOrder ?? fallbackDemo;
    if (!previousOrder) return;

    const isVerified = isVerifiedOrderStatus(status);

    const updatedOrder: MoveOrder = {
      ...previousOrder,
      status,
      ...(isVerified ? { paymentStatus: "verified" as const } : {}),
      ...(rating !== undefined ? { rating } : {}),
      ...(review !== undefined ? { review } : {}),
    };

    knownStatusMapRef.current.set(previousOrder.id.toLowerCase(), status);

    const updatedAll = existingOrder
      ? allOrders.map((order) =>
          order.id.toLowerCase() === orderId.toLowerCase()
            ? updatedOrder
            : order
        )
      : [updatedOrder, ...allOrders];

    const targetEmail =
      previousOrder.userEmail || user?.email || "demo@movemate.id";
    await persistLocalOrders(updatedAll, targetEmail);

    // Sinkronkan status kurir ke Supabase agar HP User langsung menerima pop-up!
    if (isSupabaseConfigured) {
      const res = await updateCloudOrder(previousOrder.id, {
        status,
        ...(isVerified ? { paymentStatus: "verified" as const } : {}),
        ...(rating !== undefined ? { rating } : {}),
        ...(review !== undefined ? { review } : {}),
      });
      if (!res.ok) {
        setCloudSyncState(res.code === "TABLE_MISSING" ? "table_missing" : "offline");
        setCloudSyncWarning(res.message);
      } else if (!res.data) {
        const up = await upsertCloudOrder(updatedOrder);
        if (!up.ok) {
          setCloudSyncState(up.code === "TABLE_MISSING" ? "table_missing" : "offline");
          setCloudSyncWarning(up.message);
        } else {
          setCloudSyncState("connected");
          setCloudSyncWarning(null);
        }
      } else {
        setCloudSyncState("connected");
        setCloudSyncWarning(null);
      }
    }

    if (previousOrder.status !== status) {
      const { title, body } = getStatusNotificationCopy(
        previousOrder.id,
        status
      );
      const notifData = {
        type: "ORDER_UPDATE",
        orderId: previousOrder.id,
        status,
      };

      try {
        await saveUserNotification(targetEmail, title, body, notifData);
        if (
          !user?.email ||
          user.email.trim().toLowerCase() !== targetEmail.trim().toLowerCase()
        ) {
          await queuePendingUserAlert(targetEmail, {
            title,
            body,
            data: notifData,
          });
        }

        if (Platform.OS !== "web" || role !== "admin") {
          await showLocalNotification({ title, body, data: notifData });
        }

        if (previousOrder.customerPushToken) {
          void sendExpoPushMessage({
            to: previousOrder.customerPushToken,
            title,
            body,
            data: notifData,
          });
        }

        if (status === "Selesai" || status === "Dalam Perjalanan") {
          await successHaptic();
        } else {
          await warningHaptic();
        }
      } catch (error) {
        console.warn("Notifikasi pembaruan status tidak tampil:", error);
      }
    }
  };

  // ==========================================
  // 9. GET ORDER BY ID
  // ==========================================

  const getOrderById = (orderId: string): MoveOrder | undefined => {
    const normalized = orderId.trim().toLowerCase();
    return (
      allOrders.find((order) => order.id.toLowerCase() === normalized) ??
      DEMO_ORDERS.find((order) => order.id.toLowerCase() === normalized)
    );
  };

  return (
    <OrderContext.Provider
      value={{
        orders,
        allOrders,
        loading,
        cloudSyncState,
        cloudSyncWarning,
        cloudOrdersCount,
        cloudHost,
        latestAdminAlert,
        dismissAdminAlert,
        addOrder,
        verifyOrderPayment,
        resubmitTransferProof,
        updateOrderStatus,
        getOrderById,
        refreshOrders: () => syncOrders(false),
      }}
    >
      {children}
    </OrderContext.Provider>
  );
}

export function useOrders() {
  const context = useContext(OrderContext);
  if (!context) {
    throw new Error("useOrders must be used inside OrderProvider");
  }
  return context;
}
