import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  formatDistanceLabel,
  getCurrentDeviceLocation,
  getRecentLocations,
  type MapPoint,
  type PlaceSearchResult,
  saveRecentLocation,
  searchIndonesianPlaces,
} from "@/services/locationService";

export type { MapPoint };

export type MapPickerProps = {
  visible: boolean;
  mode?: "pickup" | "destination";
  title: string;
  initialPoint?: MapPoint | null;
  onClose: () => void;
  onConfirm: (point: MapPoint) => void;
};

const WebIframe: any = "iframe";

function buildOsmEmbedUrl(lat: number, lon: number, delta = 0.0045): string {
  const minLon = (lon - delta).toFixed(6);
  const minLat = (lat - delta).toFixed(6);
  const maxLon = (lon + delta).toFixed(6);
  const maxLat = (lat + delta).toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLon}%2C${minLat}%2C${maxLon}%2C${maxLat}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lon.toFixed(6)}`;
}

export default function MapPicker({
  visible,
  mode = "pickup",
  title,
  initialPoint,
  onClose,
  onConfirm,
}: MapPickerProps) {
  const isPickup = mode === "pickup";
  const pinAccent = isPickup ? "#10B981" : "#EF4444";

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [recentList, setRecentList] = useState<MapPoint[]>([]);
  const [currentPoint, setCurrentPoint] = useState<MapPoint | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const detectCurrent = useCallback(async () => {
    setLocating(true);
    setLocationError(null);
    try {
      const res = await getCurrentDeviceLocation();
      if (!res.ok) {
        setLocationError(res.message);
        return null;
      }
      setCurrentPoint(res.point);
      setSelectedPoint(res.point);
      return res.point;
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setQuery("");
    setResults([]);
    setSearchError(null);
    setLocationError(null);
    setSelectedPoint(initialPoint ?? null);
    void getRecentLocations().then(setRecentList);

    if (isPickup && !initialPoint) {
      void detectCurrent();
    }
  }, [visible, initialPoint, isPickup, detectCurrent]);

  useEffect(() => {
    if (!visible) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSearching(true);
      setSearchError(null);

      void searchIndonesianPlaces(
        trimmed,
        currentPoint
          ? {
              latitude: currentPoint.latitude,
              longitude: currentPoint.longitude,
            }
          : null,
        controller.signal
      )
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          if (found.length === 0) {
            setSearchError(
              "Lokasi tidak ditemukan. Coba tambahkan nama kota atau kecamatan."
            );
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSearchError("Gagal memuat hasil pencarian lokasi.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 350);

    return () => clearTimeout(timer);
  }, [query, visible, currentPoint]);

  const handleConfirm = async () => {
    if (!selectedPoint) return;
    await saveRecentLocation(selectedPoint);
    onConfirm(selectedPoint);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.container}>
        <View style={s.header}>
          <View style={s.topRow}>
            <Pressable onPress={onClose} style={s.iconBtn}>
              <Ionicons name="arrow-back" size={22} color="#0F172A" />
            </Pressable>
            <Text style={s.headerTitle}>{title}</Text>
            <View style={{ width: 36 }} />
          </View>

          <View style={s.searchBox}>
            <View style={[s.dot, { backgroundColor: pinAccent }]} />
            <TextInput
              style={s.input}
              placeholder="Ketik nama tempat, jalan, kelurahan, atau kecamatan..."
              placeholderTextColor="#94A3B8"
              value={query}
              onChangeText={setQuery}
            />
            {searching ? (
              <ActivityIndicator size="small" color={pinAccent} />
            ) : query.length > 0 ? (
              <Pressable onPress={() => setQuery("")}>
                <Ionicons name="close-circle" size={20} color="#94A3B8" />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            onPress={() => void detectCurrent()}
            disabled={locating}
            style={s.gpsBtn}
          >
            {locating ? (
              <ActivityIndicator size="small" color="#059669" />
            ) : (
              <Ionicons name="locate" size={16} color="#059669" />
            )}
            <Text style={s.gpsBtnText}>
              {locating ? "Mendeteksi lokasi terkini..." : "Gunakan Lokasi Saat Ini"}
            </Text>
          </Pressable>

          {locationError && <Text style={s.errText}>{locationError}</Text>}
        </View>

        <View style={s.body}>
          {/* Daftar hasil pencarian / riwayat */}
          <View style={s.listCol}>
            {query.trim().length >= 2 ? (
              <FlatList
                data={results}
                keyExtractor={(item) => item.id}
                ListEmptyComponent={
                  !searching ? (
                    <Text style={s.emptyText}>
                      {searchError || "Ketik minimal 2 huruf untuk mencari tempat."}
                    </Text>
                  ) : undefined
                }
                renderItem={({ item }) => {
                  const active =
                    selectedPoint?.latitude === item.latitude &&
                    selectedPoint?.longitude === item.longitude;
                  const dist = formatDistanceLabel(item.distanceKm);
                  return (
                    <Pressable
                      onPress={() => setSelectedPoint(item)}
                      style={[s.row, active && s.rowActive]}
                    >
                      <View style={s.iconCol}>
                        <Ionicons
                          name="location-outline"
                          size={20}
                          color={pinAccent}
                        />
                        {dist && <Text style={s.distText}>{dist}</Text>}
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={s.rowTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={s.rowSub} numberOfLines={2}>
                          {item.subtitle}
                        </Text>
                      </View>
                    </Pressable>
                  );
                }}
              />
            ) : (
              <FlatList
                data={recentList}
                keyExtractor={(item, idx) => `${item.address}-${idx}`}
                ListHeaderComponent={
                  currentPoint ? (
                    <Pressable
                      onPress={() => setSelectedPoint(currentPoint)}
                      style={s.currentCard}
                    >
                      <Ionicons name="navigate" size={18} color="#059669" />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={s.currentLabel}>LOKASI TERKINI</Text>
                        <Text style={s.rowTitle} numberOfLines={1}>
                          {currentPoint.title || currentPoint.address}
                        </Text>
                        <Text style={s.rowSub} numberOfLines={2}>
                          {currentPoint.subtitle || currentPoint.address}
                        </Text>
                      </View>
                    </Pressable>
                  ) : undefined
                }
                ListEmptyComponent={
                  !currentPoint ? (
                    <Text style={s.emptyText}>
                      Ketik nama tempat, jalan, atau daerah di kotak pencarian atas.
                    </Text>
                  ) : undefined
                }
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => setSelectedPoint(item)}
                    style={s.row}
                  >
                    <Ionicons name="time-outline" size={20} color="#64748B" />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={s.rowTitle} numberOfLines={1}>
                        {item.title || item.address}
                      </Text>
                      <Text style={s.rowSub} numberOfLines={2}>
                        {item.subtitle || item.address}
                      </Text>
                    </View>
                  </Pressable>
                )}
              />
            )}
          </View>

          {/* Pratinjau Peta Daerah Rinci (OpenStreetMap) */}
          {selectedPoint && (
            <View style={s.previewBox}>
              <WebIframe
                title="Peta Lokasi MoveMate"
                src={buildOsmEmbedUrl(
                  selectedPoint.latitude,
                  selectedPoint.longitude
                )}
                style={{
                  width: "100%",
                  height: 210,
                  border: "none",
                  borderRadius: 12,
                }}
              />
              <Text style={s.previewTitle}>
                {selectedPoint.title || selectedPoint.address}
              </Text>
              <Text style={s.previewSub}>
                {selectedPoint.subtitle || selectedPoint.address}
              </Text>
              <Pressable
                onPress={() => void handleConfirm()}
                style={[s.confirmBtn, { backgroundColor: pinAccent }]}
              >
                <Text style={s.confirmText}>
                  {isPickup
                    ? "Pilih Lokasi Penjemputan Ini"
                    : "Pilih Lokasi Tujuan Ini"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 17, fontWeight: "800", color: "#0F172A" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  input: { flex: 1, fontSize: 14, color: "#0F172A" },
  gpsBtn: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ECFDF5",
    borderRadius: 10,
    paddingVertical: 10,
    gap: 6,
  },
  gpsBtnText: { fontSize: 13, fontWeight: "800", color: "#059669" },
  errText: { marginTop: 8, fontSize: 12, color: "#DC2626", fontWeight: "600" },
  body: { flex: 1, padding: 16, gap: 12 },
  listCol: { flex: 1 },
  currentCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  currentLabel: { fontSize: 10, fontWeight: "900", color: "#059669" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    borderRadius: 10,
  },
  rowActive: { backgroundColor: "#EFF6FF" },
  iconCol: { width: 42, alignItems: "center" },
  distText: { fontSize: 10, color: "#64748B", marginTop: 2 },
  rowTitle: { fontSize: 14, fontWeight: "800", color: "#0F172A" },
  rowSub: { fontSize: 12, color: "#64748B", marginTop: 2 },
  emptyText: {
    textAlign: "center",
    color: "#64748B",
    marginTop: 28,
    fontSize: 13,
  },
  previewBox: {
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 12,
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0F172A",
    marginTop: 10,
  },
  previewSub: { fontSize: 12, color: "#475569", marginTop: 3 },
  confirmBtn: {
    marginTop: 12,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  confirmText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
});
