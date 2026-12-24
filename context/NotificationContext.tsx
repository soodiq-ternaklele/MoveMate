import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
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
import { notifications as defaultMockNotifs } from "@/data/mock";
import {
  cancelAllScheduledLocalNotifications,
  cancelScheduledLocalNotification,
  configureNotificationHandler,
  consumePendingUserAlerts,
  detectNotificationOrigin,
  ensureAndroidChannels,
  extractNotificationData,
  getNotificationPermission,
  getScheduledLocalNotifications,
  type NotificationData,
  type NotificationLifecycle,
  type NotificationOrigin,
  type NotificationPayloadRecord,
  type NotificationRoute,
  type PermissionState,
  type PushRegistrationResult,
  registerForPushNotificationsAsync,
  registerWebNotificationBridge,
  requestNotificationPermission,
  resolveNotificationRoute,
  scheduleLocalNotification,
  type ScheduledNotificationSummary,
  showLocalNotification,
  subscribeLocalBannerFallback,
} from "@/lib/notifications";
import type { AppNotification } from "@/types";

/* ------------------------------------------------------------------ */
/* Modul 6 - NotificationContext                                       */
/* Menangani izin, push token, jadwal, inbox riwayat, banner foreground*/
/* serta siklus hidup Foreground, Background, dan Cold-start.          */
/* ------------------------------------------------------------------ */

export interface PendingNotificationNavigation {
  key: string;
  route: NotificationRoute;
  record: NotificationPayloadRecord;
  needsNativeClear: boolean;
}

export interface LifecycleStatusMap {
  foreground: boolean;
  background: boolean;
  "cold-start": boolean;
}

interface NotificationContextValue {
  permission: PermissionState;
  pushToken: string | null;
  channelReady: boolean;
  scheduledList: ScheduledNotificationSummary[];
  inbox: AppNotification[];
  lastReceived: NotificationPayloadRecord | null;
  lastTapped: NotificationPayloadRecord | null;
  foregroundBanner: NotificationPayloadRecord | null;
  pendingNavigation: PendingNotificationNavigation | null;
  testedLifecycles: LifecycleStatusMap;
  refreshPermission: () => Promise<PermissionState>;
  requestPermission: () => Promise<PermissionState>;
  registerPushToken: () => Promise<PushRegistrationResult>;
  refreshScheduled: () => Promise<void>;
  sendImmediateNotification: (input: {
    title: string;
    body: string;
    data?: NotificationData;
  }) => Promise<string>;
  scheduleReminderNotification: (input: {
    title: string;
    body: string;
    seconds: number;
    data?: NotificationData;
  }) => Promise<string>;
  cancelScheduledNotification: (notificationId: string) => Promise<void>;
  cancelAllScheduled: () => Promise<void>;
  dismissForegroundBanner: () => void;
  openNotificationRecord: (
    record: NotificationPayloadRecord,
    overrideLifecycle?: NotificationLifecycle
  ) => void;
  consumePendingNavigation: () => void;
  recordInboxItem: (item: {
    title: string;
    text: string;
    data?: NotificationData;
    origin?: NotificationOrigin;
    lifecycle?: NotificationLifecycle;
  }) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(
  undefined
);

function getInboxStorageKey(email?: string): string {
  const normalized = (email || "guest@movemate.id").trim().toLowerCase();
  return `movemate_notif_${normalized}`;
}

function formatTimeLabel(iso?: string): string {
  if (!iso) return "Baru saja";
  try {
    const date = new Date(iso);
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    const ss = String(date.getSeconds()).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  } catch {
    return "Baru saja";
  }
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, role } = useAuth();

  const [permission, setPermission] = useState<PermissionState>("undetermined");
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [channelReady, setChannelReady] = useState<boolean>(
    Platform.OS !== "android"
  );
  const [scheduledList, setScheduledList] = useState<
    ScheduledNotificationSummary[]
  >([]);
  const [inbox, setInbox] = useState<AppNotification[]>(defaultMockNotifs);
  const [lastReceived, setLastReceived] =
    useState<NotificationPayloadRecord | null>(null);
  const [lastTapped, setLastTapped] =
    useState<NotificationPayloadRecord | null>(null);
  const [foregroundBanner, setForegroundBanner] =
    useState<NotificationPayloadRecord | null>(null);
  const [pendingNavigation, setPendingNavigation] =
    useState<PendingNotificationNavigation | null>(null);
  const [testedLifecycles, setTestedLifecycles] = useState<LifecycleStatusMap>({
    foreground: false,
    background: false,
    "cold-start": false,
  });

  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || "active"
  );
  const returnedFromBackgroundAtRef = useRef<number>(0);
  const handledResponseKeysRef = useRef<Set<string>>(new Set());
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userEmailRef = useRef<string | undefined>(user?.email);

  useEffect(() => {
    userEmailRef.current = user?.email;
  }, [user?.email]);

  const markLifecycle = useCallback((lifecycle: NotificationLifecycle) => {
    setTestedLifecycles((prev) =>
      prev[lifecycle] ? prev : { ...prev, [lifecycle]: true }
    );
  }, []);

  const showBannerBriefly = useCallback((record: NotificationPayloadRecord) => {
    setForegroundBanner(record);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setForegroundBanner((current) =>
        current?.id === record.id ? null : current
      );
    }, 6500);
  }, []);

  const dismissForegroundBanner = useCallback(() => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setForegroundBanner(null);
  }, []);

  const recordInboxItem = useCallback(
    async (item: {
      title: string;
      text: string;
      data?: NotificationData;
      origin?: NotificationOrigin;
      lifecycle?: NotificationLifecycle;
    }) => {
      const email = userEmailRef.current;
      const newEntry: AppNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: item.title || "Notifikasi MoveMate",
        text: item.text || "",
        time: formatTimeLabel(new Date().toISOString()),
        userEmail: email,
        data: item.data,
        origin: item.origin,
        lifecycle: item.lifecycle,
      };

      setInbox((prev) => {
        const isDuplicateTop =
          prev[0] &&
          prev[0].title === newEntry.title &&
          prev[0].text === newEntry.text;
        const next = isDuplicateTop
          ? prev
          : [newEntry, ...prev].slice(0, 50);
        if (email) {
          void AsyncStorage.setItem(
            getInboxStorageKey(email),
            JSON.stringify(next)
          ).catch((err) => console.warn("Gagal menyimpan inbox notifikasi:", err));
        }
        return next;
      });
    },
    []
  );

  const refreshPermission = useCallback(async () => {
    try {
      const status = await getNotificationPermission();
      setPermission(status);
      return status;
    } catch (error) {
      console.warn("Gagal membaca izin notifikasi:", error);
      return "undetermined" as PermissionState;
    }
  }, []);

  const refreshScheduled = useCallback(async () => {
    try {
      const list = await getScheduledLocalNotifications();
      setScheduledList(list);
    } catch (error) {
      console.warn("Gagal memuat notifikasi terjadwal:", error);
    }
  }, []);

  // Muat riwayat inbox per akun.
  useEffect(() => {
    let active = true;
    const loadInbox = async () => {
      if (!user?.email) {
        if (active) setInbox(defaultMockNotifs);
        return;
      }
      try {
        const stored = await AsyncStorage.getItem(
          getInboxStorageKey(user.email)
        );
        if (!active) return;
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setInbox(parsed);
            return;
          }
        }
        setInbox(defaultMockNotifs);
      } catch (error) {
        console.warn("Gagal memuat riwayat notifikasi:", error);
      }
    };
    void loadInbox();
    return () => {
      active = false;
    };
  }, [user?.email]);

  // Saat akun User login kembali (dan izin notifikasi siap), kirimkan pop-up notifikasi
  // yang tertunda dari Admin (mis. Pembayaran Selesai / Kurir Dalam Perjalanan).
  useEffect(() => {
    if (!user?.email || role !== "user") return;
    if (Platform.OS !== "web" && permission !== "granted") return;
    let cancelled = false;

    const deliverPending = async () => {
      const pending = await consumePendingUserAlerts(user.email);
      if (cancelled || pending.length === 0) return;

      for (let i = 0; i < pending.length; i++) {
        if (cancelled) return;
        const alert = pending[i];
        try {
          await showLocalNotification({
            title: alert.title,
            body: alert.body,
            data: alert.data,
          });
        } catch {
          // Banner in-app sudah dipicu oleh emitLocalBannerFallback
        }
        if (i < pending.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1400));
        }
      }
    };

    const timer = setTimeout(() => {
      void deliverPending();
    }, 650);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user?.email, role, permission]);

  // Pastikan setiap showLocalNotification juga selalu memunculkan banner pop-up in-app (deduplicated).
  useEffect(() => {
    return subscribeLocalBannerFallback((record) => {
      setLastReceived((prev) => (prev?.id === record.id ? prev : record));
      showBannerBriefly(record);
      void recordInboxItem({
        title: record.title,
        text: record.body,
        data: record.data,
        origin: record.origin,
        lifecycle: "foreground",
      });
    });
  }, [recordInboxItem, showBannerBriefly]);

  const queueNavigationFromRecord = useCallback(
    (record: NotificationPayloadRecord, needsNativeClear: boolean) => {
      const route = resolveNotificationRoute(record.data, {
        title: record.title,
        body: record.body,
        lifecycle: record.lifecycle,
      });

      console.log(
        `[Notifikasi] diketuk (${record.lifecycle}) ->`,
        route.pathname,
        "params:",
        route.params
      );

      markLifecycle(record.lifecycle);
      setLastTapped(record);
      setPendingNavigation({
        key: `${record.id}-${Date.now()}`,
        route,
        record,
        needsNativeClear,
      });
    },
    [markLifecycle]
  );

  const openNotificationRecord = useCallback(
    (
      record: NotificationPayloadRecord,
      overrideLifecycle?: NotificationLifecycle
    ) => {
      dismissForegroundBanner();
      const finalRecord: NotificationPayloadRecord = {
        ...record,
        lifecycle: overrideLifecycle ?? record.lifecycle,
        tapped: true,
      };
      queueNavigationFromRecord(finalRecord, false);
    },
    [dismissForegroundBanner, queueNavigationFromRecord]
  );

  const consumePendingNavigation = useCallback(() => {
    setPendingNavigation(null);
  }, []);

  // Boot: konfigurasi handler, channel Android, izin, daftar jadwal, dan listener lifecycle.
  useEffect(() => {
    configureNotificationHandler();
    void refreshPermission();
    void refreshScheduled();

    if (Platform.OS === "android") {
      void ensureAndroidChannels()
        .then(() => setChannelReady(true))
        .catch((err) => console.warn("Gagal membuat channel Android:", err));
    }

    if (Platform.OS === "web") {
      const cleanupWeb = registerWebNotificationBridge({
        onReceive: (record) => {
          markLifecycle("foreground");
          setLastReceived(record);
          showBannerBriefly(record);
          void recordInboxItem({
            title: record.title,
            text: record.body,
            data: record.data,
            origin: record.origin,
            lifecycle: "foreground",
          });
        },
        onTap: (record) => {
          queueNavigationFromRecord(record, false);
        },
        onScheduleChange: () => {
          void refreshScheduled();
        },
      });

      return () => {
        cleanupWeb();
        if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      };
    }

    // Lacak transisi AppState agar bisa membedakan Foreground vs Background secara akurat.
    const appStateSub = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      if (
        (prevState === "background" || prevState === "inactive") &&
        nextState === "active"
      ) {
        returnedFromBackgroundAtRef.current = Date.now();
        void refreshPermission();
        void refreshScheduled();
      }
      appStateRef.current = nextState;
    });

    const handleNativeResponse = (
      response: Notifications.NotificationResponse,
      lifecycle: NotificationLifecycle
    ) => {
      const request = response.notification.request;
      const dedupeKey = `${request.identifier}:${response.actionIdentifier}`;
      if (handledResponseKeysRef.current.has(dedupeKey)) return;
      handledResponseKeysRef.current.add(dedupeKey);

      const data = extractNotificationData(request.content);
      const record: NotificationPayloadRecord = {
        id: request.identifier,
        title: request.content.title ?? "Notifikasi MoveMate",
        body: request.content.body ?? "",
        data,
        receivedAt: new Date(
          response.notification.date || Date.now()
        ).toISOString(),
        lifecycle,
        origin: detectNotificationOrigin(request.trigger),
        tapped: true,
      };

      setLastReceived((prev) => (prev?.id === record.id ? prev : record));
      void recordInboxItem({
        title: record.title,
        text: record.body,
        data: record.data,
        origin: record.origin,
        lifecycle,
      });
      void refreshScheduled();

      queueNavigationFromRecord(record, true);
    };

    // 1. COLD-START: periksa apakah aplikasi dibuka oleh ketukan notifikasi saat sebelumnya mati.
    try {
      const initialResponse = Notifications.getLastNotificationResponse();
      if (initialResponse) {
        handleNativeResponse(initialResponse, "cold-start");
      }
    } catch (error) {
      console.warn("getLastNotificationResponse tidak tersedia:", error);
    }

    // 2. FOREGROUND RECEIVE: tangkap setiap notifikasi lokal/remote saat aplikasi terbuka.
    const receivedSub = Notifications.addNotificationReceivedListener(
      (notification) => {
        const request = notification.request;
        const data = extractNotificationData(request.content);
        const record: NotificationPayloadRecord = {
          id: request.identifier,
          title: request.content.title ?? "Notifikasi MoveMate",
          body: request.content.body ?? "",
          data,
          receivedAt: new Date(notification.date || Date.now()).toISOString(),
          lifecycle: "foreground",
          origin: detectNotificationOrigin(request.trigger),
          tapped: false,
        };

        console.log(
          `[Notifikasi] diterima di foreground (${record.origin}):`,
          record.title,
          "| data:",
          record.data
        );

        markLifecycle("foreground");
        setLastReceived(record);
        // Pada Android/iOS, biarkan notifikasi heads-up sistem HP tampil di status bar
        // tanpa ditutupi banner duplikat di posisi yang sama.
        if (Platform.OS === "web") {
          showBannerBriefly(record);
        }
        void recordInboxItem({
          title: record.title,
          text: record.body,
          data: record.data,
          origin: record.origin,
          lifecycle: "foreground",
        });
        void refreshScheduled();
      }
    );

    // 3. FOREGROUND / BACKGROUND TAP: tangkap saat pengguna mengetuk notifikasi.
    const responseSub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const justResumedFromBg =
          appStateRef.current !== "active" ||
          Date.now() - returnedFromBackgroundAtRef.current < 3000;
        const lifecycle: NotificationLifecycle = justResumedFromBg
          ? "background"
          : "foreground";
        handleNativeResponse(response, lifecycle);
      }
    );

    return () => {
      appStateSub.remove();
      receivedSub.remove();
      responseSub.remove();
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, [
    markLifecycle,
    queueNavigationFromRecord,
    recordInboxItem,
    refreshPermission,
    refreshScheduled,
    showBannerBriefly,
  ]);

  /* ---------------- Aksi untuk UI ---------------- */

  const requestPermission = useCallback(async () => {
    const status = await requestNotificationPermission();
    setPermission(status);
    if (Platform.OS === "android") {
      setChannelReady(true);
    }
    return status;
  }, []);

  const registerPushToken = useCallback(async () => {
    const result = await registerForPushNotificationsAsync();
    await refreshPermission();
    if (Platform.OS === "android") {
      setChannelReady(true);
    }
    if (result.ok) {
      setPushToken(result.token);
    }
    return result;
  }, [refreshPermission]);

  const sendImmediateNotification = useCallback(
    async (input: { title: string; body: string; data?: NotificationData }) => {
      const id = await showLocalNotification(input);
      await refreshPermission();
      return id;
    },
    [refreshPermission]
  );

  const scheduleReminderNotification = useCallback(
    async (input: {
      title: string;
      body: string;
      seconds: number;
      data?: NotificationData;
    }) => {
      const id = await scheduleLocalNotification(input);
      await refreshPermission();
      await refreshScheduled();
      return id;
    },
    [refreshPermission, refreshScheduled]
  );

  const cancelScheduledNotification = useCallback(
    async (notificationId: string) => {
      await cancelScheduledLocalNotification(notificationId);
      await refreshScheduled();
    },
    [refreshScheduled]
  );

  const cancelAllScheduled = useCallback(async () => {
    await cancelAllScheduledLocalNotifications();
    await refreshScheduled();
  }, [refreshScheduled]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      permission,
      pushToken,
      channelReady,
      scheduledList,
      inbox,
      lastReceived,
      lastTapped,
      foregroundBanner,
      pendingNavigation,
      testedLifecycles,
      refreshPermission,
      requestPermission,
      registerPushToken,
      refreshScheduled,
      sendImmediateNotification,
      scheduleReminderNotification,
      cancelScheduledNotification,
      cancelAllScheduled,
      dismissForegroundBanner,
      openNotificationRecord,
      consumePendingNavigation,
      recordInboxItem,
    }),
    [
      permission,
      pushToken,
      channelReady,
      scheduledList,
      inbox,
      lastReceived,
      lastTapped,
      foregroundBanner,
      pendingNavigation,
      testedLifecycles,
      refreshPermission,
      requestPermission,
      registerPushToken,
      refreshScheduled,
      sendImmediateNotification,
      scheduleReminderNotification,
      cancelScheduledNotification,
      cancelAllScheduled,
      dismissForegroundBanner,
      openNotificationRecord,
      consumePendingNavigation,
      recordInboxItem,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotificationCenter() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error(
      "useNotificationCenter must be used inside NotificationProvider"
    );
  }
  return ctx;
}
