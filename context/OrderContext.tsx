
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import * as Notifications from "expo-notifications";
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

import { MoveOrder, OrderStatus } from "@/types";
import { useAuth } from "@/context/AuthContext";

// ==========================================
// 1. DEMO ORDERS
// ==========================================

const DEMO_ORDERS: MoveOrder[] = [
  {
    id: "MM-001",
    date: "10 Okt 2026",
    schedule: "10 Okt 2026 • 09:00",
    pickup: "Kos Biru, Jl. Soekarno Hatta",
    destination: "Perumahan Araya",
    route: "Kos Biru → Perumahan Araya",
    vehicle: "Pickup",
    total: 125000,
    price: 125000,
    payment: "QRIS",
    status: "Dalam Perjalanan",
    userEmail: "demo@movemate.id",
    createdAt: new Date(
      Date.now() - 3600000 * 2
    ).toISOString(),
  },
  {
    id: "MM-000",
    date: "28 Sep 2026",
    schedule: "28 Sep 2026 • 13:00",
    pickup: "Kampus",
    destination: "Kos Hijau",
    route: "Kampus → Kos Hijau",
    vehicle: "Van",
    total: 140000,
    price: 140000,
    payment: "Transfer",
    status: "Selesai",
    rating: 5,
    userEmail: "demo@movemate.id",
    createdAt: new Date(
      Date.now() - 86400000 * 24
    ).toISOString(),
  },
];

// ==========================================
// 2. NOTIFICATION FUNCTIONS
// ==========================================

async function saveUserNotification(
  email: string,
  title: string,
  message: string
) {
  const key = `movemate_notif_${email
    .trim()
    .toLowerCase()}`;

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
    id: String(Date.now()),
    title,
    text: message,
    time: "Baru saja",
    userEmail: email,
  };

  await AsyncStorage.setItem(
    key,
    JSON.stringify(
      [newNotification, ...notifications].slice(0, 50)
    )
  );
}

async function showDeviceNotification(
  title: string,
  body: string,
  orderId: string
): Promise<void> {
  // Notifikasi perangkat tidak dijalankan di Web.
  if (Platform.OS === "web") return;

  try {
    const currentPermission =
      await Notifications.getPermissionsAsync();

    let status = currentPermission.status;

    if (status !== "granted") {
      const requested =
        await Notifications.requestPermissionsAsync();

      status = requested.status;
    }

    if (status !== "granted") {
      console.warn("Izin notifikasi tidak diberikan.");
      return;
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        data: { orderId },
      },
      trigger: null,
    });
  } catch (error) {
    // Kegagalan notifikasi tidak boleh membatalkan pesanan.
    console.error(
      "Device notification error:",
      error
    );
  }
}

async function successHaptic() {
  if (Platform.OS === "web") return;

  try {
    await Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    );
  } catch (error) {
    console.warn("Haptic feedback gagal:", error);
  }
}

async function warningHaptic() {
  if (Platform.OS === "web") return;

  try {
    await Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Warning
    );
  } catch (error) {
    console.warn("Haptic feedback gagal:", error);
  }
}

// ==========================================
// 3. ORDER CONTEXT TYPE
// ==========================================

interface OrderContextType {
  orders: MoveOrder[];
  loading: boolean;

  addOrder: (orderData: {
    pickup: string;
    destination: string;
    vehicle: MoveOrder["vehicle"];
    items?: any;
    schedule: string;
    total: number;
    payment: "QRIS" | "Transfer";
  }) => Promise<MoveOrder>;

  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    rating?: number,
    review?: string
  ) => Promise<void>;

  getOrderById: (
    orderId: string
  ) => MoveOrder | undefined;

  refreshOrders: () => Promise<void>;
}

// ==========================================
// 4. CREATE CONTEXT
// ==========================================

const OrderContext = createContext<
  OrderContextType | undefined
>(undefined);

// ==========================================
// 5. ORDER PROVIDER
// ==========================================

export function OrderProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();

  const [orders, setOrders] = useState<MoveOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // 5.1 STORAGE KEY

  const getStorageKey = (email?: string) => {
    if (!email) return null;

    return `movemate_orders_${email
      .trim()
      .toLowerCase()}`;
  };

  // 5.2 LOAD ORDERS

  const loadOrders = async (): Promise<void> => {
    if (!user?.email) {
      setOrders([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    try {
      const key = getStorageKey(user.email);

      if (!key) return;

      const stored = await AsyncStorage.getItem(key);

      if (stored) {
        const parsed = JSON.parse(stored);

        setOrders(
          Array.isArray(parsed) ? parsed : []
        );
      } else if (
        user.email.toLowerCase() === "demo@movemate.id"
      ) {
        await AsyncStorage.setItem(
          key,
          JSON.stringify(DEMO_ORDERS)
        );

        setOrders(DEMO_ORDERS);
      } else {
        setOrders([]);

        await AsyncStorage.setItem(
          key,
          JSON.stringify([])
        );
      }
    } catch (error) {
      console.error("Failed to load orders:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [user?.email]);

  // ==========================================
  // 6. ADD NEW ORDER
  // ==========================================

  const addOrder = async (orderData: {
    pickup: string;
    destination: string;
    vehicle: MoveOrder["vehicle"];
    items?: any;
    schedule: string;
    total: number;
    payment: "QRIS" | "Transfer";
  }): Promise<MoveOrder> => {
    const userEmail =
      user?.email || "guest@movemate.id";

    const key = getStorageKey(userEmail);

    const randomSuffix = Math.floor(
      100 + Math.random() * 900
    );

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
      status: "Dalam Perjalanan",
      userEmail,
      createdAt: new Date().toISOString(),
    };

    const updatedOrders = [
      newOrder,
      ...orders,
    ];

    // Simpan pesanan.
    setOrders(updatedOrders);

    if (key) {
      await AsyncStorage.setItem(
        key,
        JSON.stringify(updatedOrders)
      );
    }

    // Simpan notifikasi di aplikasi.
    try {
      const title = "Pesanan Berhasil Dibuat";

      const message =
        `Pesanan ${newOrder.id} (${newOrder.vehicle}) berhasil dibuat dan sedang diproses.`;

      await saveUserNotification(
        userEmail,
        title,
        message
      );

      // Tampilkan notifikasi perangkat.
      await showDeviceNotification(
        title,
        message,
        newOrder.id
      );

      // Getaran sukses.
      await successHaptic();
    } catch (error) {
      console.error(
        "Failed to create notification:",
        error
      );
    }

    return newOrder;
  };

  const updateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    rating?: number,
    review?: string
  ): Promise<void> => {
    const key = getStorageKey(user?.email);

    const previousOrder = orders.find(
      (order) => order.id === orderId
    );

    const updatedOrders = orders.map((order) => {
      if (order.id === orderId) {
        return {
          ...order,
          status,
          ...(rating !== undefined ? { rating } : {}),
          ...(review !== undefined ? { review } : {}),
        };
      }

      return order;
    });

    // Simpan perubahan pesanan.
    setOrders(updatedOrders);

    if (key) {
      await AsyncStorage.setItem(
        key,
        JSON.stringify(updatedOrders)
      );
    }

    // Kirim notifikasi jika status benar-benar berubah.
    if (
      previousOrder &&
      previousOrder.status !== status &&
      user?.email
    ) {
      const title =
        status === "Selesai"
          ? "Pindahan Selesai"
          : "Status Pesanan Diperbarui";

      const message =
        `Pesanan ${orderId} sekarang berstatus ${status}.`;

      try {
        await saveUserNotification(
          user.email,
          title,
          message
        );

        await showDeviceNotification(
          title,
          message,
          orderId
        );

        if (status === "Selesai") {
          await successHaptic();
        } else {
          await warningHaptic();
        }
      } catch (error) {
        console.error(
          "Failed to update notification:",
          error
        );
      }
    }
  };

  // ==========================================
  // 8. GET ORDER BY ID
  // ==========================================

  const getOrderById = (
    orderId: string
  ): MoveOrder | undefined => {
    return orders.find(
      (order) => order.id === orderId
    );
  };

  return (
    <OrderContext.Provider
      value={{
        orders,
        loading,
        addOrder,
        updateOrderStatus,
        getOrderById,
        refreshOrders: loadOrders,
      }}
    >
      {children}
    </OrderContext.Provider>
  );
}

export function useOrders() {
  const context = useContext(OrderContext);

  if (!context) {
    throw new Error(
      "useOrders must be used inside OrderProvider"
    );
  }

  return context;
}
