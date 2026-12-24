export type VehicleType = "Motor" | "Pickup" | "Van" | "Truk";

export type AppRole = "user" | "admin";

export type PaymentVerificationStatus = "pending" | "verified" | "rejected";

export type OrderStatus =
  | "Menunggu Verifikasi"
  | "Pembayaran Ditolak"
  | "Menunggu Pembayaran"
  | "Pembayaran Berhasil"
  | "Driver Menuju Pickup"
  | "Barang Diangkut"
  | "Dalam Perjalanan"
  | "Selesai";

export interface TransferProof {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
  uploadedAt: string;
}

export interface User {
  id?: string;
  name: string;
  email: string;
  phone: string;
  role?: AppRole;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  createdAt: string;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  role?: AppRole;
}

/* --- Modul 4: cloud mission (tabel Supabase `missions`) ---------------- */
export type MissionStatus = "pending" | "completed";

export interface Mission {
  id: string;
  user_id: string;
  title: string;
  reward_points: number;
  status: MissionStatus;
  created_at: string;
}

export interface Vehicle {
  id: string;
  name: VehicleType;
  capacity: string;
  price: number;
  icon: string;
}

export interface Item {
  id: string;
  name: string;
  quantity: number;
}

export interface MoveOrder {
  id: string;
  pickup: string;
  destination: string;
  route?: string;
  vehicle: VehicleType;
  items?: Item[] | number | string;
  schedule: string;
  date?: string;
  total: number;
  price?: number;
  payment: "QRIS" | "Transfer";
  status: OrderStatus;
  paymentStatus?: PaymentVerificationStatus;
  transferProof?: TransferProof;
  rejectionReason?: string;
  verifiedAt?: string;
  customerName?: string;
  customerPushToken?: string;
  rating?: number;
  review?: string;
  userEmail: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  title: string;
  text: string;
  time: string;
  userEmail?: string;
  data?: Record<string, unknown>;
  origin?: "local" | "remote" | "simulated";
  lifecycle?: "foreground" | "background" | "cold-start";
}
