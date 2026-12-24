import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { common, colors, styles } from "@/constants/styles";
import { useNotificationCenter } from "@/context/NotificationContext";
import { useOrders } from "@/context/OrderContext";
import { prepareTransferProofForCloud } from "@/lib/orderService";
import type { TransferProof, VehicleType } from "@/types";

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isImageProof(proof?: TransferProof | null): boolean {
  if (!proof) return false;
  if (proof.mimeType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|heic)$/i.test(proof.name || proof.uri);
}

export default function Checkout() {
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{
    pickup: string;
    destination: string;
    vehicle: string;
    total: string;
    date: string;
    items: string;
  }>();

  const { addOrder, cloudSyncState, cloudSyncWarning } = useOrders();
  const { pushToken } = useNotificationCenter();

  const [method, setMethod] = useState<"QRIS" | "Transfer">("Transfer");
  const [submitting, setSubmitting] = useState(false);
  const [createdOrderId, setCreatedOrderId] = useState("");

  // --- Dokumentasi foto barang (Expo Image Picker - Modul 5) ---
  const [itemPhoto, setItemPhoto] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // --- Bukti Transfer / Pembayaran (Expo Document Picker — pilih folder / file / data) ---
  const [transferProof, setTransferProof] = useState<TransferProof | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);

  const pickImage = async () => {
    setPhotoError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.6,
      });
      if (result.canceled) return;
      if (result.assets?.[0]) {
        setItemPhoto(result.assets[0].uri);
      } else {
        setPhotoError("Tidak ada foto yang dipilih.");
      }
    } catch (err: any) {
      setPhotoError(err.message || "Gagal mengakses galeri foto.");
    }
  };

  const pickTransferProofFile = async () => {
    setProofError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
        base64: true,
      });

      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) {
        setProofError("File bukti transfer tidak dapat dibaca.");
        return;
      }

      const cloudReadyProof = await prepareTransferProofForCloud({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
        size: asset.size,
        base64: asset.base64,
      });
      setTransferProof(cloudReadyProof);
    } catch (err: any) {
      setProofError(
        err?.message || "Gagal membuka pemilih file/folder perangkat."
      );
    }
  };

  const pickTransferProofGallery = async () => {
    setProofError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.35,
        base64: true,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) {
        setProofError("Foto bukti transfer tidak dapat dibaca.");
        return;
      }
      const cloudReadyProof = await prepareTransferProofForCloud({
        uri: asset.uri,
        name: asset.fileName || `bukti-transfer-${Date.now()}.jpg`,
        mimeType: asset.mimeType || "image/jpeg",
        size: asset.fileSize,
        base64: asset.base64 ?? undefined,
      });
      setTransferProof(cloudReadyProof);
    } catch (err: any) {
      setProofError(err?.message || "Gagal memilih foto bukti transfer.");
    }
  };

  const submittingRef = useRef(false);
  const total = Number(p.total || 0);

  const pay = async () => {
    if (submittingRef.current || createdOrderId) return;

    if (!transferProof) {
      setProofError(
        "Silakan unggah file bukti transfer / pembayaran terlebih dahulu."
      );
      return;
    }

    setProofError(null);
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const created = await addOrder({
        pickup: p.pickup || "Lokasi Jemput",
        destination: p.destination || "Lokasi Tujuan",
        vehicle: (p.vehicle as VehicleType) || "Pickup",
        items: p.items,
        schedule: p.date || "Hari ini",
        total,
        payment: method,
        transferProof,
        customerPushToken: pushToken ?? undefined,
      });

      if (!created?.id) {
        throw new Error("ID pesanan tidak ditemukan");
      }

      setCreatedOrderId(created.id);
    } catch (error) {
      console.error("Gagal membuat pesanan:", error);
      submittingRef.current = false;
      Alert.alert(
        "Pesanan gagal",
        "Pesanan belum berhasil disimpan. Silakan coba kembali."
      );
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!createdOrderId) return;
    const timer = setTimeout(() => {
      router.replace({
        pathname: "/tracking",
        params: { id: createdOrderId },
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [createdOrderId]);

  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={[
        common.content,
        { paddingTop: Math.max(insets.top, 12) + 8 },
      ]}
    >
      <Pressable
        onPress={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace("/(tabs)/pesan");
          }
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          paddingVertical: 10,
          marginBottom: 8,
        }}
      >
        <Ionicons name="arrow-back" size={22} color={colors.primary} />
        <Text style={{ marginLeft: 8, color: colors.primary, fontWeight: "800" }}>
          Kembali
        </Text>
      </Pressable>

      <Text style={common.title}>Konfirmasi Pesanan</Text>
      <Text style={common.subtitle}>
        Periksa detail, lakukan pembayaran, lalu unggah bukti transfer untuk diverifikasi admin.
      </Text>

      <View style={[common.card, { marginTop: 18 }]}>
        <Text style={styles.sectionTitle}>Detail pindahan</Text>
        <Text style={{ fontWeight: "700" }}>📍 {p.pickup || "-"}</Text>
        <Text style={{ fontWeight: "700", marginTop: 10 }}>
          🎯 {p.destination || "-"}
        </Text>
        <Text style={{ marginTop: 10 }}>
          🚚 {p.vehicle || "Armada"} • {p.items || 0} barang
        </Text>
        <Text style={{ marginTop: 10 }}>🗓 {p.date || "Sesuai Jadwal"}</Text>
      </View>

      {/* Dokumentasi foto barang (Expo Image Picker) */}
      <View style={[common.card, { marginTop: 4 }]}>
        <Text style={styles.sectionTitle}>Foto Dokumen Barang (Opsional)</Text>
        {itemPhoto ? (
          <View style={{ marginTop: 10, alignItems: "center" }}>
            <Image
              source={{ uri: itemPhoto }}
              style={{
                width: 150,
                height: 150,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            />
            <Text style={{ marginTop: 6, ...styles.small }}>
              Foto dokumen barang yang akan dipindahkan.
            </Text>
          </View>
        ) : (
          <Pressable
            style={[
              common.button,
              { marginTop: 6, paddingVertical: 11, backgroundColor: colors.softBlue },
            ]}
            onPress={pickImage}
          >
            <Text style={[common.buttonText, { color: colors.primary }]}>
              Pilih Foto Barang dari Galeri
            </Text>
          </Pressable>
        )}
        {photoError && (
          <Text
            style={{
              marginTop: 6,
              fontSize: 12,
              color: colors.danger,
              textAlign: "center",
            }}
          >
            {photoError}
          </Text>
        )}
      </View>

      <Text style={styles.sectionTitle}>Pilih Pembayaran</Text>

      {(["Transfer", "QRIS"] as const).map((x) => (
        <Pressable
          key={x}
          disabled={submitting || Boolean(createdOrderId)}
          onPress={() => setMethod(x)}
          style={[
            common.card,
            styles.row,
            {
              borderColor: method === x ? colors.primary : colors.border,
              borderWidth: method === x ? 2 : 1,
              opacity: createdOrderId ? 0.7 : 1,
            },
          ]}
        >
          <Ionicons
            name={x === "QRIS" ? "qr-code-outline" : "card-outline"}
            size={28}
            color={colors.primary}
          />
          <View style={{ marginLeft: 13, flex: 1 }}>
            <Text style={{ fontWeight: "900" }}>
              {x === "Transfer" ? "Transfer Bank" : "QRIS"}
            </Text>
            <Text style={styles.small}>
              {x === "QRIS"
                ? "Scan QRIS melalui e-wallet / mobile banking"
                : "Transfer ke rekening bank MoveMate"}
            </Text>
          </View>
          {method === x && (
            <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
          )}
        </Pressable>
      ))}

      {method === "QRIS" && (
        <View style={[common.card, { alignItems: "center" }]}>
          <View
            style={{
              width: 170,
              height: 170,
              borderWidth: 8,
              borderColor: "#0F172A",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="qr-code" size={130} color="#0F172A" />
          </View>
          <Text style={{ marginTop: 12, fontWeight: "800" }}>
            QRIS MOVEMATE INDONESIA
          </Text>
          <Text style={styles.small}>
            Scan kode QR lalu unggah tangkapan layar bukti bayar di bawah.
          </Text>
        </View>
      )}

      {method === "Transfer" && (
        <View style={common.card}>
          <Text style={{ fontWeight: "900" }}>Rekening Tujuan MoveMate</Text>
          <Text style={{ marginTop: 8, fontWeight: "800", fontSize: 15 }}>
            BCA • 1234567890
          </Text>
          <Text style={styles.small}>a.n. PT MoveMate Indonesia</Text>
        </View>
      )}

      {/* BUKTI TRANSFER (Expo Document Picker — Pilih Folder / File / Data) */}
      <View
        style={[
          common.card,
          {
            borderColor: proofError
              ? colors.danger
              : transferProof
                ? "#10B981"
                : colors.border,
            borderWidth: transferProof || proofError ? 1.5 : 1,
          },
        ]}
      >
        <View style={styles.between}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: "900", fontSize: 15, color: colors.text }}>
              Bukti Transfer / Pembayaran
            </Text>
            <Text style={styles.small}>
              Pilih file bukti bayar (JPG, PNG, atau PDF) dari folder/file HP.
            </Text>
          </View>
          <View
            style={[
              styles.chip,
              { backgroundColor: transferProof ? "#ECFDF5" : "#FEF2F2" },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                { color: transferProof ? "#059669" : colors.danger },
              ]}
            >
              {transferProof ? "Siap" : "Wajib"}
            </Text>
          </View>
        </View>

        {transferProof ? (
          <View style={s.proofPreviewBox}>
            {isImageProof(transferProof) && Boolean(transferProof.uri) ? (
              <Image
                source={{ uri: transferProof.uri }}
                style={s.proofImage}
                resizeMode="cover"
              />
            ) : (
              <View style={s.pdfIconBox}>
                <Ionicons name="document-text" size={32} color={colors.primary} />
              </View>
            )}

            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={s.proofName} numberOfLines={2}>
                {transferProof.name}
              </Text>
              <Text style={styles.small}>
                {transferProof.mimeType || "Dokumen"}
                {transferProof.size ? ` • ${formatFileSize(transferProof.size)}` : ""}
              </Text>

              {!createdOrderId && (
                <View style={s.proofActions}>
                  <Pressable
                    onPress={pickTransferProofFile}
                    disabled={submitting}
                    style={s.proofSmallBtn}
                  >
                    <Ionicons
                      name="folder-open-outline"
                      size={14}
                      color={colors.primary}
                    />
                    <Text style={s.proofSmallBtnText}>Ganti File</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setTransferProof(null)}
                    disabled={submitting}
                    style={[s.proofSmallBtn, { backgroundColor: "#FEF2F2" }]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={14}
                      color={colors.danger}
                    />
                    <Text
                      style={[s.proofSmallBtnText, { color: colors.danger }]}
                    >
                      Hapus
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 14, gap: 10 }}>
            <Pressable
              onPress={pickTransferProofFile}
              disabled={submitting || Boolean(createdOrderId)}
              style={[s.uploadDropzone, { marginTop: 0 }]}
            >
              <View style={s.uploadIconCircle}>
                <Ionicons
                  name="folder-open-outline"
                  size={26}
                  color={colors.primary}
                />
              </View>
              <Text style={s.uploadTitle}>Pilih File / Folder Bukti Transfer</Text>
              <Text style={s.uploadSub}>
                Mendukung gambar struk (JPG/PNG) maupun dokumen PDF
              </Text>
            </Pressable>

            <Pressable
              onPress={pickTransferProofGallery}
              disabled={submitting || Boolean(createdOrderId)}
              style={s.galleryProofBtn}
            >
              <Ionicons name="images-outline" size={18} color={colors.primary} />
              <Text style={s.galleryProofBtnText}>
                Pilih Foto dari Galeri (Otomatis Kompres)
              </Text>
            </Pressable>
          </View>
        )}

        {proofError && <Text style={s.proofErrorText}>⚠️ {proofError}</Text>}
      </View>

      {cloudSyncState !== "connected" && Boolean(cloudSyncWarning) && (
        <View
          style={[
            common.card,
            {
              backgroundColor: "#FFFBEB",
              borderColor: "#FDE68A",
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            },
          ]}
        >
          <Ionicons name="cloud-offline-outline" size={20} color="#D97706" />
          <Text style={{ flex: 1, fontSize: 12, color: "#92400E", fontWeight: "700" }}>
            {cloudSyncWarning}
          </Text>
        </View>
      )}

      <View
        style={[
          common.card,
          { backgroundColor: colors.softGreen, marginTop: 4 },
        ]}
      >
        <View style={styles.between}>
          <Text style={{ fontWeight: "700" }}>Total pembayaran</Text>
          <Text style={[styles.price, { color: colors.success }]}>
            Rp{total.toLocaleString("id-ID")}
          </Text>
        </View>
      </View>

      {Boolean(createdOrderId) && (
        <View
          style={[
            common.card,
            {
              backgroundColor: colors.softGreen,
              alignItems: "center",
              padding: 22,
              marginTop: 8,
            },
          ]}
        >
          <Ionicons name="checkmark-circle" size={50} color={colors.success} />
          <Text
            style={{
              fontSize: 19,
              fontWeight: "900",
              marginTop: 10,
              color: colors.success,
              textAlign: "center",
            }}
          >
            Bukti Transfer Terkirim!
          </Text>
          <Text style={{ marginTop: 6, textAlign: "center", fontWeight: "700" }}>
            Nomor pesanan: #{createdOrderId}
          </Text>
          <Text style={{ marginTop: 4, textAlign: "center", color: "#334155", fontSize: 13 }}>
            Pesanan menunggu verifikasi admin. Notifikasi akan muncul begitu pembayaran dikonfirmasi.
          </Text>
          <Pressable
            style={[common.button, { marginTop: 16, width: "100%" }]}
            onPress={() =>
              router.replace({
                pathname: "/tracking",
                params: { id: createdOrderId },
              })
            }
          >
            <Text style={common.buttonText}>Lihat Detail Pesanan</Text>
          </Pressable>
        </View>
      )}

      <Pressable
        style={[
          common.button,
          {
            marginTop: 12,
            backgroundColor: "#10B981",
            opacity: submitting || createdOrderId ? 0.6 : 1,
          },
        ]}
        disabled={submitting || Boolean(createdOrderId)}
        onPress={pay}
      >
        <Text style={common.buttonText}>
          {submitting
            ? "Mengirim Bukti & Pesanan..."
            : "Kirim Bukti Pembayaran & Pesan"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  uploadDropzone: {
    marginTop: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#93C5FD",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  uploadIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.softBlue,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  uploadTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.primary,
  },
  galleryProofBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.softBlue,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  galleryProofBtnText: {
    color: colors.primary,
    fontWeight: "800",
    fontSize: 13,
  },
  uploadSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 3,
    textAlign: "center",
  },
  proofPreviewBox: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 10,
  },
  proofImage: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: "#E2E8F0",
  },
  pdfIconBox: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: colors.softBlue,
    alignItems: "center",
    justifyContent: "center",
  },
  proofName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  proofActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  proofSmallBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.softBlue,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    gap: 4,
  },
  proofSmallBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.primary,
  },
  proofErrorText: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: "700",
    color: colors.danger,
  },
});
