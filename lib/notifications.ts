import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

/* ------------------------------------------------------------------ */
/* Modul 6 - Layanan Notifikasi Lokal, Push Token, & Perutean MoveMate */
/* ------------------------------------------------------------------ */

/**
 * Channel "default" wajib dikonfigurasi dengan importance MAX pada Android 8+
 * karena:
 * 1) notifikasi lokal langsung (trigger: null) memakai channel default, dan
 * 2) layanan push jarak jauh Expo mengirim ke channel "default" secara bawaan.
 */
export const HEADS_UP_CHANNEL_ID = "movemate-heads-up-v3";
export const DEFAULT_CHANNEL_ID = "default";
export const ORDERS_CHANNEL_ID = "movemate-orders-v3";
export const PAYMENT_CHANNEL_ID = "movemate-payment-v4";
export const PICKUP_CHANNEL_ID = "movemate-pickup-v4";
export const LOADING_CHANNEL_ID = "movemate-loading-v4";
export const DELIVERY_CHANNEL_ID = "movemate-delivery-v4";
export const ARRIVED_CHANNEL_ID = "movemate-arrived-v4";
export const NOTIFICATION_CHANNEL_ID = HEADS_UP_CHANNEL_ID;
//Tambah
export const DAILY_REMINDER_CHANNEL_ID = "movemate-daily-reminder";
export const DAILY_REMINDER_ID = "movemate-daily-reminder-fixed";

export type NotificationData = Record<string, unknown>;
export type NotificationLifecycle = "foreground" | "background" | "cold-start";
export type NotificationOrigin = "local" | "remote" | "simulated";
export type PermissionState =
  | "granted"
  | "denied"
  | "undetermined"
  | "unsupported";

export interface NotificationPayloadRecord {
  id: string;
  title: string;
  body: string;
  data: NotificationData;
  receivedAt: string;
  lifecycle: NotificationLifecycle;
  origin: NotificationOrigin;
  tapped: boolean;
  /** Diisi hanya saat notifikasi OS native gagal/diblokir sehingga tampil sebagai fallback in-app. */
  nativeFallbackReason?: string;
}

export interface ScheduledNotificationSummary {
  id: string;
  title: string;
  body: string;
  seconds?: number;
  triggerAt?: number;
  data: NotificationData;
}

export type NotificationRoute =
  | {
      pathname: "/tracking";
      params: {
        id: string;
        notifType?: string;
        notifTitle?: string;
        notifBody?: string;
        notifLifecycle?: NotificationLifecycle;
        notifDiscount?: string;
        notifData?: string;
      };
    }
  | {
      pathname: "/(tabs)/orders";
      params?: {
        notifType?: string;
        notifLifecycle?: NotificationLifecycle;
      };
    }
  | {
      pathname: "/(tabs)/push";
      params?: {
        notifType?: string;
        notifTitle?: string;
        notifBody?: string;
        notifLifecycle?: NotificationLifecycle;
        notifDiscount?: string;
        notifData?: string;
      };
    };

export type PushRegistrationResult =
  | {
      ok: true;
      token: string;
      projectId: string;
      channelId: string;
    }
  | {
      ok: false;
      code:
        | "WEB"
        | "SIMULATOR"
        | "PERMISSION_DENIED"
        | "NO_PROJECT_ID"
        | "EXPO_GO_ANDROID"
        | "UNKNOWN";
      message: string;
    };

export interface PushEnvironmentInfo {
  platform: typeof Platform.OS;
  isPhysicalDevice: boolean;
  deviceName: string;
  projectId: string | undefined;
  isExpoGo: boolean;
}

let handlerConfigured = false;
let androidChannelsReady = false;

/* ---------------- Bridge khusus Web (Browser Notification API) ---------------- */

interface WebNotificationBridge {
  onReceive?: (record: NotificationPayloadRecord) => void;
  onTap?: (record: NotificationPayloadRecord) => void;
  onScheduleChange?: () => void;
}

interface WebScheduledEntry {
  summary: ScheduledNotificationSummary;
  timer: ReturnType<typeof setTimeout>;
}

const webScheduledMap = new Map<string, WebScheduledEntry>();
let webBridge: WebNotificationBridge = {};
const localBannerListeners = new Set<
  (record: NotificationPayloadRecord) => void
>();

export function subscribeLocalBannerFallback(
  listener: (record: NotificationPayloadRecord) => void
): () => void {
  localBannerListeners.add(listener);
  return () => {
    localBannerListeners.delete(listener);
  };
}

function emitLocalBannerFallback(record: NotificationPayloadRecord): void {
  localBannerListeners.forEach((fn) => {
    try {
      fn(record);
    } catch {
      // Abaikan error listener
    }
  });
}

export interface PendingUserAlert {
  id: string;
  title: string;
  body: string;
  data: NotificationData;
  createdAt: string;
}

function getPendingAlertsKey(email: string): string {
  return `movemate_pending_alerts_${email.trim().toLowerCase()}`;
}

/**
 * Menyimpan antrean notifikasi dari Admin untuk akun User tertentu,
 * sehingga begitu User login kembali di HP, pop-up notifikasi langsung muncul.
 */
export async function queuePendingUserAlert(
  userEmail: string,
  alert: { title: string; body: string; data?: NotificationData }
): Promise<void> {
  if (!userEmail) return;
  const key = getPendingAlertsKey(userEmail);
  try {
    const raw = await AsyncStorage.getItem(key);
    const existing: PendingUserAlert[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(existing) ? existing : [];
    const nextItem: PendingUserAlert = {
      id: createLocalId("alert"),
      title: alert.title,
      body: alert.body,
      data: { ...(alert.data ?? {}) },
      createdAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(
      key,
      JSON.stringify([...safeList, nextItem].slice(-10))
    );
  } catch (error) {
    console.warn("Gagal menyimpan antrean notifikasi user:", error);
  }
}

export async function consumePendingUserAlerts(
  userEmail: string
): Promise<PendingUserAlert[]> {
  if (!userEmail) return [];
  const key = getPendingAlertsKey(userEmail);
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    await AsyncStorage.removeItem(key);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function registerWebNotificationBridge(
  bridge: WebNotificationBridge
): () => void {
  webBridge = bridge;
  return () => {
    webBridge = {};
  };
}

function getBrowserNotificationCtor():
  | (typeof globalThis & { Notification?: any })["Notification"]
  | undefined {
  if (Platform.OS !== "web") return undefined;
  return (globalThis as { Notification?: any }).Notification;
}

function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function dispatchWebNotification(input: {
  id: string;
  title: string;
  body: string;
  data?: NotificationData;
  origin?: NotificationOrigin;
}): void {
  const record: NotificationPayloadRecord = {
    id: input.id,
    title: input.title,
    body: input.body,
    data: { ...(input.data ?? {}) },
    receivedAt: new Date().toISOString(),
    lifecycle: "foreground",
    origin: input.origin ?? "local",
    tapped: false,
  };

  webBridge.onReceive?.(record);

  const BrowserNotification = getBrowserNotificationCtor();
  if (BrowserNotification && BrowserNotification.permission === "granted") {
    try {
      const notif = new BrowserNotification(input.title, {
        body: input.body,
      });
      notif.onclick = () => {
        try {
          (globalThis as { focus?: () => void }).focus?.();
        } catch {
          // Abaikan jika browser membatasi window.focus()
        }
        notif.close?.();
        webBridge.onTap?.({ ...record, tapped: true });
      };
    } catch (error) {
      console.warn("Gagal menampilkan browser notification:", error);
    }
  }
}

/* ---------------- Konfigurasi Handler & Channel ---------------- */

/**
 * Handler foreground: notifikasi yang masuk saat aplikasi terbuka tetap
 * ditampilkan sebagai banner + daftar notifikasi + suara.
 */
export function configureNotificationHandler(): void {
  if (handlerConfigured || Platform.OS === "web") return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      priority: Notifications.AndroidNotificationPriority.MAX,
    }),
  });
}

// Dijalankan sekali saat modul pertama kali diimpor.
configureNotificationHandler();

/**
 * Mengatur saluran notifikasi Android dengan importance MAX + lockscreenVisibility PUBLIC
 * agar notifikasi benar-benar tampil sebagai pop-up heads-up di atas layar HP Android 8-15.
 */
export async function ensureAndroidChannels(): Promise<boolean> {
  if (Platform.OS !== "android") return true;

  // PENTING: Jangan isi `sound: "default"` di setNotificationChannelAsync!
  // Di expo-notifications Android, string pada `sound` dianggap nama file custom di res/raw
  // dan memanggil channel.setSound(uri, null) yang bisa membisukan pop-up heads-up Samsung/One UI.
  // Mengosongkan `sound` membuat Android memakai suara notifikasi default + AudioAttributes resmi.
  const highPriorityConfig = {
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#10B981",
    enableVibrate: true,
    enableLights: true,
    showBadge: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  };

  await Notifications.setNotificationChannelAsync(HEADS_UP_CHANNEL_ID, {
    name: "Notifikasi Penting MoveMate",
    description:
      "Pop-up langsung untuk verifikasi pembayaran, status kurir, dan pengingat jadwal.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: "Notifikasi MoveMate",
    description:
      "Saluran utama untuk notifikasi lokal, pengingat jadwal, dan remote push MoveMate.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(ORDERS_CHANNEL_ID, {
    name: "Pembaruan Pesanan MoveMate",
    description:
      "Notifikasi status pesanan, pengingat jadwal pindahan, dan pembaruan armada.",
    ...highPriorityConfig,
  });

  // Barang Diangkut, Dalam Perjalanan, Sampai) selalu memicu heads-up pop-up tanpa cooldown.
  await Notifications.setNotificationChannelAsync(PAYMENT_CHANNEL_ID, {
    name: "Verifikasi Pembayaran",
    description: "Notifikasi konfirmasi atau penolakan bukti transfer oleh admin.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(PICKUP_CHANNEL_ID, {
    name: "Armada Menuju Penjemputan",
    description: "Notifikasi saat armada pickup menuju lokasi penjemputan Anda.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(LOADING_CHANNEL_ID, {
    name: "Barang Diangkut",
    description: "Notifikasi saat barang pindahan telah dimuat ke armada.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(DELIVERY_CHANNEL_ID, {
    name: "Dalam Perjalanan",
    description: "Notifikasi saat armada sedang dalam perjalanan menuju lokasi tujuan.",
    ...highPriorityConfig,
  });

  await Notifications.setNotificationChannelAsync(ARRIVED_CHANNEL_ID, {
    name: "Pesanan Sampai Tujuan",
    description: "Notifikasi saat barang pindahan telah sampai di lokasi tujuan.",
    ...highPriorityConfig,
  });
  //Tambah 
  androidChannelsReady = true;
  return true;
}

/** Alias kompatibilitas dengan pemanggil sebelumnya. */
export const ensureAndroidChannel = ensureAndroidChannels;

export function isAndroidChannelConfigured(): boolean {
  return Platform.OS !== "android" || androidChannelsReady;
}

/* ---------------- Izin Notifikasi ---------------- */

function isNativeNotificationAllowed(
  settings: Notifications.NotificationPermissionsStatus
): boolean {
  if (settings.granted || settings.status === "granted") {
    return true;
  }
  // Pada Android 13+ di Expo Go, scoped permission kadang tetap mengembalikan
  // status "denied" walau sakelar Notifikasi Expo Go di Pengaturan Android sudah NYALA.
  // NotificationManagerCompat.getImportance() mengembalikan 0 (IMPORTANCE_NONE) bila mati,
  // dan != 0 (-1000 / 1..5) bila izin OS Android benar-benar aktif.
  if (Platform.OS === "android") {
    const importance = (settings as { android?: { importance?: number } })
      .android?.importance;
    if (typeof importance === "number" && importance !== 0) {
      return true;
    }
  }
  return false;
}

function sanitizeNotificationData(data?: NotificationData): NotificationData {
  const clean: NotificationData = {};
  if (!data) return clean;
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function getNotificationPermission(): Promise<PermissionState> {
  if (Platform.OS === "web") {
    const BrowserNotification = getBrowserNotificationCtor();
    if (!BrowserNotification) return "unsupported";
    if (BrowserNotification.permission === "granted") return "granted";
    if (BrowserNotification.permission === "denied") return "denied";
    return "undetermined";
  }

  const settings = await Notifications.getPermissionsAsync();
  if (isNativeNotificationAllowed(settings)) return "granted";
  return settings.status as PermissionState;
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  if (Platform.OS === "web") {
    const BrowserNotification = getBrowserNotificationCtor();
    if (!BrowserNotification) return "unsupported";
    if (BrowserNotification.permission === "granted") return "granted";
    const result = await BrowserNotification.requestPermission();
    if (result === "granted") return "granted";
    if (result === "denied") return "denied";
    return "undetermined";
  }

  // Pada Android 13+, buat channel lebih dulu agar prompt izin sistem muncul.
  try {
    await ensureAndroidChannels();
  } catch (err) {
    console.warn("ensureAndroidChannels saat request izin dilewati:", err);
  }

  const current = await Notifications.getPermissionsAsync();
  if (isNativeNotificationAllowed(current)) return "granted";

  const requested = await Notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowBadge: true,
      allowSound: true,
    },
  });

  if (isNativeNotificationAllowed(requested)) return "granted";
  return requested.status as PermissionState;
}

async function requireNativePermission(): Promise<void> {
  const status = await requestNotificationPermission();
  if (status !== "granted") {
    throw new Error(
      "Izin notifikasi belum diberikan. Izinkan notifikasi untuk MoveMate di pengaturan perangkat."
    );
  }
}

/* ---------------- A. Notifikasi Lokal & Terjadwal ---------------- */

/**
 * A. Notifikasi lokal langsung (tanpa server):
 * Memanggil Notifications.scheduleNotificationAsync() dengan trigger: null.
 */
export async function showLocalNotification(input: {
  title: string;
  body: string;
  data?: NotificationData;
  channelId?: string;
}): Promise<string> {
  if (Platform.OS === "web") {
    const BrowserNotification = getBrowserNotificationCtor();
    if (BrowserNotification && BrowserNotification.permission === "default") {
      try {
        await BrowserNotification.requestPermission();
      } catch {
        // Fallback ke banner in-app bila prompt browser gagal/diblokir
      }
    }
    const id = createLocalId("web-local");
    dispatchWebNotification({
      id,
      title: input.title,
      body: input.body,
      data: input.data,
      origin: "local",
    });
    return id;
  }

  try {
    // Minta izin secara best-effort tanpa memblokir scheduleNotificationAsync di Android,
    // karena di Expo Go Android scoped permission bisa melaporkan "denied" walau
    // notifikasi OS Android untuk Expo Go sudah aktif (nyala).
    const status = await requestNotificationPermission().catch(
      () => "undetermined" as PermissionState
    );
    if (Platform.OS === "ios" && status !== "granted") {
      throw new Error(
        "Izin notifikasi iOS belum diberikan. Izinkan notifikasi di Pengaturan."
      );
    }

    await ensureAndroidChannels().catch((err) => {
      console.warn("ensureAndroidChannels gagal, lanjut kirim notifikasi:", err);
    });

    const cleanData = sanitizeNotificationData(input.data);
    const content: Notifications.NotificationContentInput = {
      title: input.title,
      body: input.body,
      sound: true,
      color: "#10B981",
      priority: Notifications.AndroidNotificationPriority.MAX,
      interruptionLevel: "timeSensitive",
      data: cleanData,
    };

    const targetChannelId = input.channelId || HEADS_UP_CHANNEL_ID;
    const uniqueIdentifier = createLocalId("mm-notif");
    let id: string;
    try {
      id = await Notifications.scheduleNotificationAsync({
        identifier: uniqueIdentifier,
        content,
        // Pada Android, ChannelAwareTriggerInput ({ channelId }) langsung menampilkan
        // notifikasi SEGERA melalui channel MAX (heads-up pop-up).
        trigger:
          Platform.OS === "android" ? { channelId: targetChannelId } : null,
      });
    } catch (channelScheduleErr) {
      // Fallback aman ke payload minimal + trigger: null
      console.warn(
        "Schedule via channelId gagal, fallback ke trigger: null:",
        channelScheduleErr
      );
      id = await Notifications.scheduleNotificationAsync({
        identifier: createLocalId("mm-notif-fb"),
        content: {
          title: input.title,
          body: input.body,
          sound: true,
          data: cleanData,
        },
        trigger: null,
      });
    }

    return id;
  } catch (error) {
    const fallbackId = createLocalId("inapp-local");
    const reason =
      error instanceof Error
        ? error.message
        : "Notifikasi sistem gagal dikirim.";
    emitLocalBannerFallback({
      id: fallbackId,
      title: input.title,
      body: input.body,
      data: { ...(input.data ?? {}) },
      receivedAt: new Date().toISOString(),
      lifecycle: "foreground",
      origin: "local",
      tapped: false,
      nativeFallbackReason: reason,
    });
    throw error;
  }
}

/**
 * A. Notifikasi lokal terjadwal beberapa detik kemudian.
 * Menggunakan TIME_INTERVAL trigger (setara `trigger: { seconds: 5 }` di modul;
 * properti `type` wajib pada expo-notifications SDK 53+).
 * Mengembalikan `notificationId` yang dapat dipakai untuk pembatalan.
 */
export async function scheduleLocalNotification(input: {
  title: string;
  body: string;
  seconds: number;
  data?: NotificationData;
}): Promise<string> {
  const safeSeconds = Math.max(1, Math.round(input.seconds));
  const triggerAt = Date.now() + safeSeconds * 1000;

  if (Platform.OS === "web") {
    const BrowserNotification = getBrowserNotificationCtor();
    if (BrowserNotification && BrowserNotification.permission === "default") {
      try {
        await BrowserNotification.requestPermission();
      } catch {
        // Fallback ke banner in-app
      }
    }
    const id = createLocalId("web-sched");
    const payloadData: NotificationData = {
      ...(input.data ?? {}),
      scheduledSeconds: safeSeconds,
      triggerAt,
    };

    const summary: ScheduledNotificationSummary = {
      id,
      title: input.title,
      body: input.body,
      seconds: safeSeconds,
      triggerAt,
      data: payloadData,
    };

    const timer = setTimeout(() => {
      webScheduledMap.delete(id);
      webBridge.onScheduleChange?.();
      dispatchWebNotification({
        id,
        title: input.title,
        body: input.body,
        data: payloadData,
        origin: "local",
      });
    }, safeSeconds * 1000);

    webScheduledMap.set(id, { summary, timer });
    webBridge.onScheduleChange?.();
    return id;
  }

  const status = await requestNotificationPermission().catch(
    () => "undetermined" as PermissionState
  );
  if (Platform.OS === "ios" && status !== "granted") {
    throw new Error(
      "Izin notifikasi belum diberikan. Izinkan notifikasi di Pengaturan."
    );
  }
  await ensureAndroidChannels().catch(() => {});

  const cleanData = sanitizeNotificationData({
    ...(input.data ?? {}),
    scheduledSeconds: safeSeconds,
    triggerAt,
  });

  return Notifications.scheduleNotificationAsync({
    content: {
      title: input.title,
      body: input.body,
      sound: true,
      color: "#10B981",
      priority: Notifications.AndroidNotificationPriority.MAX,
      interruptionLevel: "timeSensitive",
      data: cleanData,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: safeSeconds,
      repeats: false,
      ...(Platform.OS === "android"
        ? { channelId: HEADS_UP_CHANNEL_ID }
        : {}),
    },
  });
}

/** A. Mengambil seluruh notifikasi terjadwal yang masih aktif di perangkat. */
export async function getScheduledLocalNotifications(): Promise<
  ScheduledNotificationSummary[]
> {
  if (Platform.OS === "web") {
    return Array.from(webScheduledMap.values())
      .map((entry) => entry.summary)
      .sort((a, b) => (a.triggerAt ?? 0) - (b.triggerAt ?? 0));
  }

  const pending = await Notifications.getAllScheduledNotificationsAsync();
  return pending
    .map((req) => {
      const data = extractNotificationData(req.content);
      const triggerObj = req.trigger as Record<string, unknown> | null;
      const triggerSeconds =
        typeof triggerObj?.seconds === "number"
          ? triggerObj.seconds
          : typeof data.scheduledSeconds === "number"
            ? data.scheduledSeconds
            : undefined;
      const triggerAt =
        typeof data.triggerAt === "number" ? data.triggerAt : undefined;

      return {
        id: req.identifier,
        title: req.content.title ?? "Pengingat MoveMate",
        body: req.content.body ?? "",
        seconds: triggerSeconds,
        triggerAt,
        data,
      };
    })
    .sort((a, b) => (a.triggerAt ?? 0) - (b.triggerAt ?? 0));
}

/** A. Membatalkan satu notifikasi terjadwal berdasarkan notificationId. */
export async function cancelScheduledLocalNotification(
  notificationId: string
): Promise<void> {
  if (Platform.OS === "web") {
    const entry = webScheduledMap.get(notificationId);
    if (entry) {
      clearTimeout(entry.timer);
      webScheduledMap.delete(notificationId);
      webBridge.onScheduleChange?.();
    }
    return;
  }

  await Notifications.cancelScheduledNotificationAsync(notificationId);
}

/** A. Membatalkan semua notifikasi terjadwal aktif. */
export async function cancelAllScheduledLocalNotifications(): Promise<void> {
  if (Platform.OS === "web") {
    webScheduledMap.forEach((entry) => clearTimeout(entry.timer));
    webScheduledMap.clear();
    webBridge.onScheduleChange?.();
    return;
  }

  await Notifications.cancelAllScheduledNotificationsAsync();
}

/* ---------------- B. Pendaftaran Token Push ---------------- */

/** Mengambil konfigurasi projectId EAS melalui expo-constants / .env. */
export function getEasProjectId(): string | undefined {
  const fromEnv = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  const fromEasConfig = Constants.easConfig?.projectId;
  const extra = Constants.expoConfig?.extra as
    | { eas?: { projectId?: string } }
    | undefined;
  const fromAppConfig = extra?.eas?.projectId;

  return (fromEnv || fromEasConfig || fromAppConfig || "").trim() || undefined;
}

export function getPushEnvironmentInfo(): PushEnvironmentInfo {
  const isExpoGo =
    Constants.executionEnvironment === "storeClient" ||
    Constants.appOwnership === "expo";

  return {
    platform: Platform.OS,
    isPhysicalDevice: Platform.OS !== "web" && Boolean(Device.isDevice),
    deviceName:
      Platform.OS === "web"
        ? "Web Browser"
        : Device.modelName || Device.deviceName || Platform.OS.toUpperCase(),
    projectId: getEasProjectId(),
    isExpoGo,
  };
}

/**
 * B. Memeriksa perangkat fisik (Device.isDevice), menyiapkan channel Android
 * (setNotificationChannelAsync), meminta izin (requestPermissionsAsync),
 * membaca projectId (expo-constants), lalu mengambil ExponentPushToken
 * (getExpoPushTokenAsync).
 */
export async function registerForPushNotificationsAsync(): Promise<PushRegistrationResult> {
  if (Platform.OS === "web") {
    return {
      ok: false,
      code: "WEB",
      message:
        "ExponentPushToken[...] hanya bisa diambil pada HP fisik Android/iOS (bukan browser). Jalankan aplikasi di HP fisik lewat Expo Go (iOS) atau Development Build (Android/iOS).",
    };
  }

  try {
    if (!Device.isDevice) {
      return {
        ok: false,
        code: "SIMULATOR",
        message:
          "Device.isDevice bernilai false. Push token hanya tersedia pada perangkat fisik (emulator/simulator tidak mendukung push notification).",
      };
    }

    // 1. Atur saluran notifikasi Android sebelum meminta izin (wajib Android 13+).
    await ensureAndroidChannels();

    // 2. Minta izin notifikasi dari pengguna.
    const permission = await requestNotificationPermission();
    if (permission !== "granted") {
      return {
        ok: false,
        code: "PERMISSION_DENIED",
        message:
          "Izin notifikasi ditolak. Aktifkan izin notifikasi untuk MoveMate melalui Pengaturan perangkat lalu coba lagi.",
      };
    }

    // 3. Ambil projectId melalui expo-constants.
    const projectId = getEasProjectId();
    if (!projectId) {
      return {
        ok: false,
        code: "NO_PROJECT_ID",
        message:
          "projectId EAS belum ditemukan pada expo-constants. Isi extra.eas.projectId di app.json atau EXPO_PUBLIC_EAS_PROJECT_ID di .env.",
      };
    }

    // 4. Ambil token push Expo unik perangkat.
    const tokenResponse = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    return {
      ok: true,
      token: tokenResponse.data,
      projectId,
      channelId: DEFAULT_CHANNEL_ID,
    };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);

    if (/Expo Go/i.test(raw) || /removed from Expo Go/i.test(raw)) {
      return {
        ok: false,
        code: "EXPO_GO_ANDROID",
        message:
          "Expo Go Android sudah menghapus remote push notification sejak SDK 53. Notifikasi lokal tetap berjalan; untuk mengambil ExponentPushToken di Android gunakan Development Build (eas build --profile development --platform android atau npx expo run:android), atau uji di iOS fisik.",
      };
    }

    return { ok: false, code: "UNKNOWN", message: raw };
  }
}

/* ---------------- D. Ekstraksi Data & Perutean Notifikasi ---------------- */

/** Normalisasi payload data notifikasi (aman terhadap nilai objek maupun JSON string). */
export function extractNotificationData(
  content?: Pick<Notifications.NotificationContent, "data"> | null
): NotificationData {
  const raw = content?.data;
  if (!raw) return {};

  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object"
        ? (parsed as NotificationData)
        : {};
    } catch {
      return {};
    }
  }

  if (typeof raw === "object") {
    return { ...(raw as NotificationData) };
  }

  return {};
}

export function detectNotificationOrigin(
  trigger?: Notifications.NotificationTrigger | null
): NotificationOrigin {
  if (
    trigger &&
    typeof trigger === "object" &&
    "type" in trigger &&
    trigger.type === "push"
  ) {
    return "remote";
  }
  return "local";
}

function normalizeIdValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function normalizeDiscountValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

/**
 * D. Membaca data notifikasi, memeriksa jenis notifikasi (`type`), lalu
 * mengembalikan tujuan perutean yang sesuai.
 *
 * Contoh:
 * - { "type": "ORDER_UPDATE", "orderId": "ORD-771" }  => /tracking?id=ORD-771
 * - { "orderId": "ORD-771", "discount": 99 }          => /tracking?id=ORD-771&notifDiscount=99
 * - { "type": "ORDER_CREATED", "orderId": "MM-123" }  => /tracking?id=MM-123
 * - { "type": "SCHEDULE_REMINDER", "orderId": "MM-001" } => /tracking?id=MM-001
 * - { "type": "ORDERS" }                              => /(tabs)/orders
 * - { "type": "PROMO", "discount": 99 }               => /(tabs)/push
 */
export function resolveNotificationRoute(
  data?: NotificationData | null,
  meta?: {
    title?: string | null;
    body?: string | null;
    lifecycle?: NotificationLifecycle;
  }
): NotificationRoute {
  const safeData = data ?? {};
  const rawType =
    typeof safeData.type === "string" ? safeData.type.trim().toUpperCase() : "";
  const orderId = normalizeIdValue(
    safeData.orderId ?? safeData.order_id ?? safeData.id
  );
  const discount = normalizeDiscountValue(safeData.discount);

  let serializedData: string | undefined;
  try {
    if (Object.keys(safeData).length > 0) {
      serializedData = JSON.stringify(safeData);
    }
  } catch {
    serializedData = undefined;
  }

  const commonParams = {
    ...(rawType ? { notifType: rawType } : {}),
    ...(meta?.title ? { notifTitle: meta.title } : {}),
    ...(meta?.body ? { notifBody: meta.body } : {}),
    ...(meta?.lifecycle ? { notifLifecycle: meta.lifecycle } : {}),
    ...(discount ? { notifDiscount: discount } : {}),
    ...(serializedData ? { notifData: serializedData } : {}),
  };

  if (rawType === "ORDERS" || rawType === "ORDER_LIST") {
    return {
      pathname: "/(tabs)/orders",
      params: {
        ...(rawType ? { notifType: rawType } : {}),
        ...(meta?.lifecycle ? { notifLifecycle: meta.lifecycle } : {}),
      },
    };
  }

  const isOrderDetailType =
    rawType === "ORDER_UPDATE" ||
    rawType === "ORDER_CREATED" ||
    rawType === "ORDER_STATUS" ||
    rawType === "ORDER_DETAIL" ||
    rawType === "SCHEDULE_REMINDER" ||
    rawType === "TRACKING" ||
    rawType === "";

  const isPushInfoOnlyType =
    rawType === "PROMO" ||
    rawType === "CHAT" ||
    rawType === "MESSAGE" ||
    rawType === "INFO";

  if (orderId && (isOrderDetailType || !isPushInfoOnlyType)) {
    return {
      pathname: "/tracking",
      params: {
        id: orderId,
        ...commonParams,
      },
    };
  }

  // Jika tipe PROMO tetapi tetap membawa orderId (mis. promo khusus pesanan),
  // arahkan tetap ke detail pesanan agar discount bisa diterapkan.
  if (orderId && rawType === "PROMO") {
    return {
      pathname: "/tracking",
      params: {
        id: orderId,
        ...commonParams,
      },
    };
  }

  return {
    pathname: "/(tabs)/push",
    params: commonParams,
  };
}

/**
 * Mengirim push notification jarak jauh via Expo Push API jika pelanggan memiliki
 * ExponentPushToken[...] (best-effort untuk pengujian 2 perangkat berbeda).
 */
export async function sendExpoPushMessage(input: {
  to: string;
  title: string;
  body: string;
  data?: NotificationData;
}): Promise<boolean> {
  if (!input.to || !input.to.startsWith("ExponentPushToken[")) {
    return false;
  }
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: input.to,
        sound: "default",
        priority: "high",
        channelId: HEADS_UP_CHANNEL_ID,
        title: input.title,
        body: input.body,
        data: input.data ?? {},
      }),
    });
    return res.ok;
  } catch (error) {
    console.warn("Expo Push API best-effort gagal:", error);
    return false;
  }
}
