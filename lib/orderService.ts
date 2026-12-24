import { Platform } from "react-native";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type {
  MoveOrder,
  OrderStatus,
  PaymentVerificationStatus,
  TransferProof,
  VehicleType,
} from "@/types";

const TABLE = "orders";
/**
 * Batas aman data URL Base64 agar selalu lolos upload JSONB Supabase
 * sekaligus tidak melebihi batas 2 MB CursorWindow SQLite AsyncStorage Android.
 */
const MAX_INLINE_PROOF_BYTES = 450_000;
const MAX_INLINE_DATA_URI_CHARS = 650_000;
const MAX_LOCAL_CACHE_DATA_URI_CHARS = 220_000;

interface OrderRow {
  id: string;
  user_email: string;
  customer_name?: string | null;
  pickup: string;
  destination: string;
  route?: string | null;
  vehicle: string;
  items?: string | null;
  schedule: string;
  date?: string | null;
  total: number | string;
  payment: string;
  status: string;
  payment_status?: string | null;
  transfer_proof?: TransferProof | null;
  rejection_reason?: string | null;
  verified_at?: string | null;
  customer_push_token?: string | null;
  rating?: number | null;
  review?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export type CloudSyncResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: "NOT_CONFIGURED" | "TABLE_MISSING" | "ERROR";
      message: string;
    };

function isTableMissingError(message: string): boolean {
  return (
    /relation ["']?public\.orders["']? does not exist/i.test(message) ||
    /could not find the table ['"]?public\.orders['"]?/i.test(message) ||
    /PGRST205/i.test(message)
  );
}

export function isVerifiedOrderStatus(status: OrderStatus): boolean {
  return (
    status === "Pembayaran Berhasil" ||
    status === "Driver Menuju Pickup" ||
    status === "Barang Diangkut" ||
    status === "Dalam Perjalanan" ||
    status === "Selesai"
  );
}

function inferPaymentStatus(
  status: OrderStatus,
  rawPaymentStatus?: string | null
): PaymentVerificationStatus {
  if (status === "Pembayaran Ditolak") return "rejected";
  if (isVerifiedOrderStatus(status)) return "verified";
  if (rawPaymentStatus === "verified" || rawPaymentStatus === "rejected") {
    return rawPaymentStatus;
  }
  return "pending";
}

function rowToOrder(row: OrderRow): MoveOrder {
  const numericTotal = Number(row.total) || 0;
  const status = (row.status as OrderStatus) || "Menunggu Verifikasi";
  return {
    id: row.id,
    userEmail: row.user_email,
    customerName: row.customer_name ?? undefined,
    pickup: row.pickup,
    destination: row.destination,
    route: row.route ?? `${row.pickup} → ${row.destination}`,
    vehicle: (row.vehicle as VehicleType) || "Pickup",
    items: row.items ?? undefined,
    schedule: row.schedule,
    date: row.date ?? "Hari ini",
    total: numericTotal,
    price: numericTotal,
    payment: row.payment === "QRIS" ? "QRIS" : "Transfer",
    status,
    paymentStatus: inferPaymentStatus(status, row.payment_status),
    transferProof: row.transfer_proof ?? undefined,
    rejectionReason: row.rejection_reason ?? undefined,
    verifiedAt: row.verified_at ?? undefined,
    customerPushToken: row.customer_push_token ?? undefined,
    rating: row.rating ?? undefined,
    review: row.review ?? undefined,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function sanitizeProofForCloud(
  proof?: TransferProof | null,
  stripInlineData = false
): TransferProof | null {
  if (!proof) return null;
  const uri = proof.uri || "";
  const isDataUri = uri.startsWith("data:");
  if (stripInlineData && isDataUri) {
    return {
      ...proof,
      uri: "",
    };
  }
  if (isDataUri && uri.length > MAX_INLINE_DATA_URI_CHARS) {
    return {
      ...proof,
      uri: "",
    };
  }
  return proof;
}

/**
 * Membersihkan data URL Base64 raksasa sebelum disimpan ke AsyncStorage Android
 * agar tidak memicu batas 2 MB SQLite CursorWindow.
 */
export function sanitizeOrdersForLocalCache(orders: MoveOrder[]): MoveOrder[] {
  return orders.slice(0, 60).map((order) => {
    const proof = order.transferProof;
    if (
      proof?.uri &&
      proof.uri.startsWith("data:") &&
      proof.uri.length > MAX_LOCAL_CACHE_DATA_URI_CHARS
    ) {
      return {
        ...order,
        transferProof: {
          ...proof,
          uri: "",
        },
      };
    }
    return order;
  });
}

function orderToRow(order: MoveOrder, stripInlineProof = false): OrderRow {
  const safeStatus = order.status || "Menunggu Verifikasi";
  return {
    id: order.id,
    user_email: (order.userEmail || "guest@movemate.id").trim().toLowerCase(),
    customer_name: order.customerName ?? null,
    pickup: order.pickup || "Lokasi Jemput",
    destination: order.destination || "Lokasi Tujuan",
    route: order.route ?? `${order.pickup} → ${order.destination}`,
    vehicle: order.vehicle || "Pickup",
    items:
      order.items === undefined || order.items === null
        ? null
        : typeof order.items === "string"
          ? order.items
          : String(order.items),
    schedule: order.schedule || "Hari ini",
    date: order.date ?? "Hari ini",
    total: Number(order.total ?? order.price ?? 0),
    payment: order.payment === "QRIS" ? "QRIS" : "Transfer",
    status: safeStatus,
    payment_status: inferPaymentStatus(safeStatus, order.paymentStatus),
    transfer_proof: sanitizeProofForCloud(order.transferProof, stripInlineProof),
    rejection_reason: order.rejectionReason ?? null,
    verified_at: order.verifiedAt ?? null,
    customer_push_token: order.customerPushToken ?? null,
    rating: order.rating ?? null,
    review: order.review ?? null,
    created_at: order.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

/** Kompresi gambar di Web dengan HTML5 Canvas agar Base64 tetap kecil & cepat diunggah. */
async function compressImageDataUriOnWeb(dataUri: string): Promise<string> {
  if (Platform.OS !== "web" || typeof document === "undefined") return dataUri;
  if (!dataUri.startsWith("data:image/")) return dataUri;

  return new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.onload = () => {
        try {
          const maxDim = 960;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(dataUri);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL("image/jpeg", 0.6);
          resolve(
            compressed.length < dataUri.length ? compressed : dataUri
          );
        } catch {
          resolve(dataUri);
        }
      };
      img.onerror = () => resolve(dataUri);
      img.src = dataUri;
    } catch {
      resolve(dataUri);
    }
  });
}

/**
 * Mengonversi file bukti transfer (gambar/PDF dari HP) menjadi data URL Base64
 * berukuran aman agar bisa dilihat langsung oleh Admin di laptop melalui Supabase
 * tanpa membuat payload JSONB gagal terkirim.
 */
export async function prepareTransferProofForCloud(asset: {
  uri: string;
  name?: string;
  mimeType?: string;
  size?: number;
  base64?: string;
}): Promise<TransferProof> {
  const mimeType = asset.mimeType || "image/jpeg";
  const name = asset.name || "bukti-transfer";
  const uploadedAt = new Date().toISOString();

  // 1. Sudah berupa data URL (misalnya dari DocumentPicker Web)
  if (asset.uri.startsWith("data:")) {
    let dataUri = asset.uri;
    if (dataUri.length > MAX_INLINE_DATA_URI_CHARS && mimeType.startsWith("image/")) {
      dataUri = await compressImageDataUriOnWeb(dataUri);
    }
    return {
      uri: dataUri.length <= MAX_INLINE_DATA_URI_CHARS ? dataUri : "",
      name,
      mimeType,
      size: asset.size,
      uploadedAt,
    };
  }

  // 2. Tersedia base64 langsung (misalnya dari ImagePicker quality 0.35 atau DocumentPicker Web)
  if (asset.base64) {
    let dataUri = `data:${mimeType};base64,${asset.base64}`;
    if (dataUri.length > MAX_INLINE_DATA_URI_CHARS && mimeType.startsWith("image/")) {
      dataUri = await compressImageDataUriOnWeb(dataUri);
    }
    if (dataUri.length <= MAX_INLINE_DATA_URI_CHARS) {
      return {
        uri: dataUri,
        name,
        mimeType: dataUri.startsWith("data:image/jpeg") ? "image/jpeg" : mimeType,
        size: asset.size,
        uploadedAt,
      };
    }
    // Jika masih terlalu besar, tetap simpan file lokal agar pesanan tidak gagal upload
    return {
      uri: asset.uri,
      name,
      mimeType,
      size: asset.size,
      uploadedAt,
    };
  }

  // 3. File lokal HP (file:// atau content://) -> ubah ke data URL jika ukurannya <= 450 KB
  const canInline = !asset.size || asset.size <= MAX_INLINE_PROOF_BYTES;
  if (canInline && typeof FileReader !== "undefined") {
    try {
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      if (blob.size <= MAX_INLINE_PROOF_BYTES) {
        const dataUri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === "string") resolve(reader.result);
            else reject(new Error("Hasil FileReader kosong"));
          };
          reader.onerror = () => reject(new Error("FileReader gagal membaca file"));
          reader.readAsDataURL(blob);
        });
        if (dataUri.length <= MAX_INLINE_DATA_URI_CHARS) {
          return {
            uri: dataUri,
            name,
            mimeType: blob.type || mimeType,
            size: blob.size || asset.size,
            uploadedAt,
          };
        }
      }
    } catch (error) {
      console.warn("Konversi bukti transfer ke Base64 dilewati:", error);
    }
  }

  return {
    uri: asset.uri,
    name,
    mimeType,
    size: asset.size,
    uploadedAt,
  };
}

/** Mengambil seluruh pesanan dari tabel Supabase `orders`. */
export async function fetchCloudOrders(): Promise<CloudSyncResult<MoveOrder[]>> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Supabase belum dikonfigurasi di .env.",
    };
  }

  try {
    const { data, error } = await getSupabase()
      .from(TABLE)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      const msg = error.message || "Gagal mengambil pesanan cloud.";
      if (isTableMissingError(msg)) {
        return {
          ok: false,
          code: "TABLE_MISSING",
          message:
            "Tabel 'orders' belum dibuat di Supabase. Jalankan file supabase/orders_table.sql di Supabase SQL Editor agar HP User & Laptop Admin tersinkron.",
        };
      }
      return { ok: false, code: "ERROR", message: msg };
    }

    return {
      ok: true,
      data: ((data ?? []) as OrderRow[]).map(rowToOrder),
    };
  } catch (error) {
    return {
      ok: false,
      code: "ERROR",
      message: error instanceof Error ? error.message : "Gagal menghubungi Supabase.",
    };
  }
}

/**
 * Menyimpan pesanan baru (atau upsert) ke Supabase `orders`.
 * Jika unggahan awal gagal karena lampiran Base64 terlalu besar,
 * otomatis mencoba ulang dengan metadata bukti transfer agar pesanan
 * tetap pasti masuk ke Panel Admin!
 */
export async function upsertCloudOrder(
  order: MoveOrder
): Promise<CloudSyncResult<MoveOrder>> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Supabase belum dikonfigurasi.",
    };
  }

  const attemptUpsert = async (stripInlineProof: boolean) => {
    const { data, error } = await getSupabase()
      .from(TABLE)
      .upsert(orderToRow(order, stripInlineProof), { onConflict: "id" })
      .select("*")
      .single();
    return { data, error };
  };

  try {
    let { data, error } = await attemptUpsert(false);

    // Fallback: jika gagal padahal membawa inline data URL, coba lagi tanpa payload data URL besar
    if (
      error &&
      !isTableMissingError(error.message || "") &&
      order.transferProof?.uri?.startsWith("data:")
    ) {
      console.warn(
        "Upsert pesanan dengan gambar Base64 gagal, mencoba ulang dengan metadata:",
        error.message
      );
      const retry = await attemptUpsert(true);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      const msg = error.message || "Gagal menyimpan pesanan ke cloud.";
      if (isTableMissingError(msg)) {
        return {
          ok: false,
          code: "TABLE_MISSING",
          message:
            "Tabel 'orders' belum ada di Supabase. Jalankan supabase/orders_table.sql di SQL Editor Supabase.",
        };
      }
      return { ok: false, code: "ERROR", message: msg };
    }

    return { ok: true, data: rowToOrder(data as OrderRow) };
  } catch (error) {
    // Fallback terakhir bila fetch melempar error jaringan karena ukuran payload besar
    if (order.transferProof?.uri?.startsWith("data:")) {
      try {
        const retry = await attemptUpsert(true);
        if (!retry.error && retry.data) {
          return { ok: true, data: rowToOrder(retry.data as OrderRow) };
        }
      } catch {
        // Lanjut kembalikan error asli
      }
    }
    return {
      ok: false,
      code: "ERROR",
      message: error instanceof Error ? error.message : "Gagal menyimpan pesanan.",
    };
  }
}

/** Memperbarui sebagian field pesanan di Supabase `orders` (status, verifikasi, kurir, bukti transfer, ulasan). */
export async function updateCloudOrder(
  orderId: string,
  patch: Partial<MoveOrder>
): Promise<CloudSyncResult<MoveOrder | null>> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Supabase belum dikonfigurasi.",
    };
  }

  const buildPatch = (stripInlineProof: boolean) => {
    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (patch.status !== undefined) dbPatch.status = patch.status;
    if (patch.paymentStatus !== undefined)
      dbPatch.payment_status = patch.paymentStatus;
    if ("rejectionReason" in patch)
      dbPatch.rejection_reason = patch.rejectionReason ?? null;
    if (patch.verifiedAt !== undefined) dbPatch.verified_at = patch.verifiedAt;
    if (patch.transferProof !== undefined)
      dbPatch.transfer_proof = sanitizeProofForCloud(
        patch.transferProof,
        stripInlineProof
      );
    if (patch.rating !== undefined) dbPatch.rating = patch.rating;
    if (patch.review !== undefined) dbPatch.review = patch.review;
    return dbPatch;
  };

  try {
    let { data, error } = await getSupabase()
      .from(TABLE)
      .update(buildPatch(false))
      .eq("id", orderId)
      .select("*")
      .maybeSingle();

    if (
      error &&
      !isTableMissingError(error.message || "") &&
      patch.transferProof?.uri?.startsWith("data:")
    ) {
      const retry = await getSupabase()
        .from(TABLE)
        .update(buildPatch(true))
        .eq("id", orderId)
        .select("*")
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      const msg = error.message || "Gagal memperbarui pesanan cloud.";
      if (isTableMissingError(msg)) {
        return {
          ok: false,
          code: "TABLE_MISSING",
          message:
            "Tabel 'orders' belum ada di Supabase. Jalankan supabase/orders_table.sql di SQL Editor Supabase.",
        };
      }
      return { ok: false, code: "ERROR", message: msg };
    }

    return { ok: true, data: data ? rowToOrder(data as OrderRow) : null };
  } catch (error) {
    return {
      ok: false,
      code: "ERROR",
      message: error instanceof Error ? error.message : "Gagal memperbarui pesanan.",
    };
  }
}

/**
 * Versi super ringan (tanpa kolom Base64 `transfer_proof`) untuk polling status
 * tiap 2 detik di HP User agar notifikasi verifikasi Admin & update kurir
 * masuk instan (~500 byte, bukan ratusan KB).
 */
export interface CloudOrderStatusSnapshot {
  id: string;
  userEmail: string;
  customerName?: string;
  vehicle: VehicleType;
  total: number;
  status: OrderStatus;
  paymentStatus: PaymentVerificationStatus;
  rejectionReason?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

const LIGHTWEIGHT_STATUS_COLUMNS =
  "id, user_email, customer_name, vehicle, total, status, payment_status, rejection_reason, verified_at, created_at, updated_at";

export async function fetchCloudOrderStatuses(
  filterUserEmail?: string
): Promise<CloudSyncResult<CloudOrderStatusSnapshot[]>> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Supabase belum dikonfigurasi di .env.",
    };
  }

  try {
    let query = getSupabase()
      .from(TABLE)
      .select(LIGHTWEIGHT_STATUS_COLUMNS)
      .order("updated_at", { ascending: false })
      .limit(50);

    if (filterUserEmail) {
      query = query.eq("user_email", filterUserEmail.trim().toLowerCase());
    }

    const { data, error } = await query;

    if (error) {
      const msg = error.message || "Gagal memeriksa status pesanan cloud.";
      if (isTableMissingError(msg)) {
        return {
          ok: false,
          code: "TABLE_MISSING",
          message:
            "Tabel 'orders' belum dibuat di Supabase. Jalankan supabase/orders_table.sql di Supabase SQL Editor.",
        };
      }
      return { ok: false, code: "ERROR", message: msg };
    }

    const rows = (data ?? []) as Array<Partial<OrderRow>>;
    const snapshots: CloudOrderStatusSnapshot[] = rows
      .filter((r) => Boolean(r?.id))
      .map((r) => {
        const status = (r.status as OrderStatus) || "Menunggu Verifikasi";
        return {
          id: String(r.id),
          userEmail: String(r.user_email || "").trim().toLowerCase(),
          customerName: r.customer_name ?? undefined,
          vehicle: (r.vehicle as VehicleType) || "Pickup",
          total: Number(r.total) || 0,
          status,
          paymentStatus: inferPaymentStatus(status, r.payment_status),
          rejectionReason: r.rejection_reason ?? undefined,
          verifiedAt: r.verified_at ?? undefined,
          createdAt: r.created_at || new Date().toISOString(),
          updatedAt: r.updated_at ?? undefined,
        };
      });

    return { ok: true, data: snapshots };
  } catch (error) {
    return {
      ok: false,
      code: "ERROR",
      message:
        error instanceof Error ? error.message : "Gagal memeriksa status cloud.",
    };
  }
}

export interface RealtimeOrderChange {
  eventType: "INSERT" | "UPDATE" | "DELETE" | string;
  order?: CloudOrderStatusSnapshot;
}

/**
 * Berlangganan perubahan tabel `orders` secara real-time via Supabase Realtime
 * dan langsung mengirimkan snapshot baris yang berubah (`payload.new`) agar
 * HP User langsung memunculkan notifikasi verifikasi Admin dalam < 200 ms!
 */
export function subscribeCloudOrders(
  onChange: (change: RealtimeOrderChange) => void
): () => void {
  if (!isSupabaseConfigured) return () => {};

  const client = getSupabase();
  const channel = client
    .channel(`movemate-orders-sync-${Date.now()}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: TABLE },
      (payload: { eventType?: string; new?: Record<string, unknown> }) => {
        const row = payload?.new as Partial<OrderRow> | undefined;
        let snapshot: CloudOrderStatusSnapshot | undefined;
        if (row && row.id) {
          const status = (row.status as OrderStatus) || "Menunggu Verifikasi";
          snapshot = {
            id: String(row.id),
            userEmail: String(row.user_email || "").trim().toLowerCase(),
            customerName: row.customer_name ?? undefined,
            vehicle: (row.vehicle as VehicleType) || "Pickup",
            total: Number(row.total) || 0,
            status,
            paymentStatus: inferPaymentStatus(status, row.payment_status),
            rejectionReason: row.rejection_reason ?? undefined,
            verifiedAt: row.verified_at ?? undefined,
            createdAt: row.created_at || new Date().toISOString(),
            updatedAt: row.updated_at ?? undefined,
          };
        }
        onChange({
          eventType: payload?.eventType || "UPDATE",
          order: snapshot,
        });
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
