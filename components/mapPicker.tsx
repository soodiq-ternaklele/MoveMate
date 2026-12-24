import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import MapView, {
  type MapType,
  PROVIDER_GOOGLE,
  type Region,
} from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  formatDistanceLabel,
  getCurrentDeviceLocation,
  getRecentLocations,
  type MapPoint,
  type PlaceSearchResult,
  reverseGeocodeDetailed,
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

const DEFAULT_REGION: Region = {
  latitude: -7.9666,
  longitude: 112.6326,
  latitudeDelta: 0.006,
  longitudeDelta: 0.006,
};

export default function MapPicker({
  visible,
  mode = "pickup",
  title,
  initialPoint,
  onClose,
  onConfirm,
}: MapPickerProps) {
  const insets = useSafeAreaInsets();
  const isPickup = mode === "pickup";

  const [viewMode, setViewMode] = useState<"search" | "map">("search");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [recentList, setRecentList] = useState<MapPoint[]>([]);

  const [userCoords, setUserCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [currentPoint, setCurrentPoint] = useState<MapPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [isDraggingMap, setIsDraggingMap] = useState(false);
  const [mapType, setMapType] = useState<MapType>("standard");
  const [region, setRegion] = useState<Region>(DEFAULT_REGION);

  const mapRef = useRef<MapView | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const skipNextRegionGeocodeRef = useRef(false);
  const geocodeSeqRef = useRef(0);

  const flyToPoint = useCallback((point: MapPoint, delta = 0.004) => {
    const nextRegion: Region = {
      latitude: point.latitude,
      longitude: point.longitude,
      latitudeDelta: delta,
      longitudeDelta: delta,
    };
    skipNextRegionGeocodeRef.current = true;
    setRegion(nextRegion);
    setSelectedPoint(point);
    mapRef.current?.animateToRegion(nextRegion, 420);
  }, []);

  const detectCurrentLocation = useCallback(
    async (options?: { moveMap?: boolean; autoSelect?: boolean }) => {
      setLocating(true);
      setLocationError(null);
      try {
        const res = await getCurrentDeviceLocation();
        if (!res.ok) {
          setLocationError(res.message);
          return null;
        }
        setUserCoords({
          latitude: res.point.latitude,
          longitude: res.point.longitude,
        });
        setCurrentPoint(res.point);
        if (options?.moveMap || options?.autoSelect) {
          flyToPoint(res.point, 0.0035);
        }
        return res.point;
      } finally {
        setLocating(false);
      }
    },
    [flyToPoint]
  );

  // Inisialisasi saat modal dibuka: muat riwayat, dan untuk lokasi jemput langsung aktifkan izin + deteksi lokasi terkini.
  useEffect(() => {
    if (!visible) return;

    setQuery("");
    setResults([]);
    setSearchError(null);
    setLocationError(null);
    setViewMode("search");

    void getRecentLocations().then(setRecentList);

    if (initialPoint) {
      setSelectedPoint(initialPoint);
      setRegion({
        latitude: initialPoint.latitude,
        longitude: initialPoint.longitude,
        latitudeDelta: 0.0045,
        longitudeDelta: 0.0045,
      });
    } else {
      setSelectedPoint(null);
    }

    // Pop-up izin lokasi muncul saat pengguna menentukan lokasi penjemputan!
    if (isPickup) {
      void detectCurrentLocation({
        moveMap: !initialPoint,
        autoSelect: !initialPoint,
      });
    }
  }, [visible, initialPoint, isPickup, detectCurrentLocation]);

  // Debounced autocomplete search saat pengguna mengetik nama tempat/jalan/daerah
  useEffect(() => {
    if (!visible) return;

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const timer = setTimeout(() => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearching(true);
      setSearchError(null);

      void searchIndonesianPlaces(trimmed, userCoords, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          if (found.length === 0) {
            setSearchError(
              "Lokasi tidak ditemukan. Coba tambahkan nama kota atau kecamatan, atau pilih langsung di peta."
            );
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          console.warn("Pencarian lokasi gagal:", err);
          setSearchError(
            "Gagal mencari lokasi. Periksa koneksi internet atau pilih langsung lewat peta."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearching(false);
          }
        });
    }, 350);

    return () => clearTimeout(timer);
  }, [query, visible, userCoords]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const resolveCoordinate = useCallback(
    async (latitude: number, longitude: number, forcedTitle?: string) => {
      const seq = ++geocodeSeqRef.current;
      setResolvingAddress(true);
      try {
        const detailed = await reverseGeocodeDetailed(latitude, longitude);
        if (seq !== geocodeSeqRef.current) return;
        if (forcedTitle && forcedTitle.trim()) {
          const cleanTitle = forcedTitle.trim();
          setSelectedPoint({
            ...detailed,
            title: cleanTitle,
            address: detailed.address.toLowerCase().includes(cleanTitle.toLowerCase())
              ? detailed.address
              : `${cleanTitle}, ${detailed.address}`,
          });
        } else {
          setSelectedPoint(detailed);
        }
      } finally {
        if (seq === geocodeSeqRef.current) {
          setResolvingAddress(false);
        }
      }
    },
    []
  );

  const handleRegionChangeComplete = (nextRegion: Region) => {
    setIsDraggingMap(false);
    setRegion(nextRegion);

    if (skipNextRegionGeocodeRef.current) {
      skipNextRegionGeocodeRef.current = false;
      return;
    }

    void resolveCoordinate(nextRegion.latitude, nextRegion.longitude);
  };

  const handlePickFromSearch = (item: MapPoint) => {
    Keyboard.dismiss();
    setViewMode("map");
    setTimeout(() => {
      flyToPoint(item, 0.0035);
    }, 120);
  };

  const handleUseCurrentLocation = async () => {
    Keyboard.dismiss();
    const detected =
      currentPoint ??
      (await detectCurrentLocation({ moveMap: true, autoSelect: true }));
    if (detected) {
      setViewMode("map");
      setTimeout(() => {
        flyToPoint(detected, 0.003);
      }, 120);
    }
  };

  const handleOpenMapDirect = () => {
    Keyboard.dismiss();
    const base = selectedPoint ?? currentPoint;
    setViewMode("map");
    if (base) {
      setTimeout(() => {
        flyToPoint(base, 0.004);
      }, 120);
    } else {
      void resolveCoordinate(region.latitude, region.longitude);
    }
  };

  const handleZoom = (factor: number) => {
    const nextLatDelta = Math.min(
      0.5,
      Math.max(0.001, region.latitudeDelta * factor)
    );
    const nextLonDelta = Math.min(
      0.5,
      Math.max(0.001, region.longitudeDelta * factor)
    );
    const nextRegion: Region = {
      ...region,
      latitudeDelta: nextLatDelta,
      longitudeDelta: nextLonDelta,
    };
    skipNextRegionGeocodeRef.current = true;
    setRegion(nextRegion);
    mapRef.current?.animateToRegion(nextRegion, 250);
  };

  const handleConfirmSelection = async () => {
    if (!selectedPoint || resolvingAddress) return;
    await saveRecentLocation(selectedPoint);
    onConfirm(selectedPoint);
  };

  const pinAccent = isPickup ? "#10B981" : "#EF4444";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={s.container}>
        {viewMode === "search" ? (
          /* ===================== MODE A: PENCARIAN GAYA GRAB / GOJEK ===================== */
          <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
            <View
              style={[
                s.searchHeader,
                { paddingTop: Math.max(insets.top, 14) + 8 },
              ]}
            >
              <View style={s.searchTopRow}>
                <Pressable onPress={onClose} style={s.iconBtn} hitSlop={8}>
                  <Ionicons name="arrow-back" size={24} color="#0F172A" />
                </Pressable>
                <Text style={s.searchHeaderTitle}>{title}</Text>
                <View style={{ width: 36 }} />
              </View>

              {/* Kotak Pencarian Lokasi */}
              <View style={s.searchInputWrap}>
                <View style={[s.inputDot, { backgroundColor: pinAccent }]} />
                <TextInput
                  style={s.searchInput}
                  placeholder={
                    isPickup
                      ? "Cari lokasi penjemputan (jalan, gedung, daerah)..."
                      : "Cari alamat tujuan (jalan, perumahan, kecamatan)..."
                  }
                  placeholderTextColor="#94A3B8"
                  value={query}
                  onChangeText={setQuery}
                  autoFocus
                  returnKeyType="search"
                />
                {searching ? (
                  <ActivityIndicator size="small" color={pinAccent} />
                ) : query.length > 0 ? (
                  <Pressable onPress={() => setQuery("")} hitSlop={8}>
                    <Ionicons name="close-circle" size={20} color="#94A3B8" />
                  </Pressable>
                ) : null}
              </View>

              {/* Tombol Cepat: Lokasi Saat Ini & Pilih Lewat Peta */}
              <View style={s.quickActionRow}>
                <Pressable
                  onPress={() => void handleUseCurrentLocation()}
                  disabled={locating}
                  style={s.quickPillPrimary}
                >
                  {locating ? (
                    <ActivityIndicator size="small" color="#059669" />
                  ) : (
                    <Ionicons name="locate" size={16} color="#059669" />
                  )}
                  <Text style={s.quickPillPrimaryText}>
                    {locating ? "Mendeteksi..." : "Lokasi Saat Ini"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleOpenMapDirect}
                  style={s.quickPillSecondary}
                >
                  <Ionicons name="map-outline" size={16} color="#2563EB" />
                  <Text style={s.quickPillSecondaryText}>Pilih Lewat Peta</Text>
                </Pressable>
              </View>

              {locationError && (
                <Text style={s.locationErrorText}>{locationError}</Text>
              )}
            </View>

            {/* Daftar Saran Lokasi / Lokasi Saat Ini / Riwayat */}
            {query.trim().length >= 2 ? (
              <FlatList
                data={results}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  paddingBottom: Math.max(insets.bottom, 16) + 20,
                }}
                ListEmptyComponent={
                  !searching ? (
                    <View style={s.emptyWrap}>
                      <Ionicons
                        name="search-outline"
                        size={36}
                        color="#CBD5E1"
                      />
                      <Text style={s.emptyTitle}>
                        {searchError || "Ketik nama jalan, tempat, atau kecamatan"}
                      </Text>
                      <Pressable
                        onPress={handleOpenMapDirect}
                        style={s.emptyMapBtn}
                      >
                        <Text style={s.emptyMapBtnText}>
                          Tentukan Titik di Peta
                        </Text>
                      </Pressable>
                    </View>
                  ) : undefined
                }
                renderItem={({ item }) => {
                  const dist = formatDistanceLabel(item.distanceKm);
                  return (
                    <Pressable
                      onPress={() => handlePickFromSearch(item)}
                      style={s.resultRow}
                    >
                      <View style={s.resultIconWrap}>
                        <Ionicons
                          name="location-outline"
                          size={20}
                          color={pinAccent}
                        />
                        {dist && <Text style={s.distanceText}>{dist}</Text>}
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={s.resultTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={s.resultSubtitle} numberOfLines={2}>
                          {item.subtitle}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color="#CBD5E1"
                      />
                    </Pressable>
                  );
                }}
              />
            ) : (
              <FlatList
                data={recentList}
                keyExtractor={(item, idx) => `${item.address}-${idx}`}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  paddingBottom: Math.max(insets.bottom, 16) + 20,
                }}
                ListHeaderComponent={
                  <View>
                    {/* Kartu Lokasi Terkini Otomatis untuk Lokasi Jemput */}
                    {currentPoint && (
                      <Pressable
                        onPress={() => handlePickFromSearch(currentPoint)}
                        style={s.currentLocationCard}
                      >
                        <View style={s.currentLocIcon}>
                          <Ionicons name="navigate" size={20} color="#FFFFFF" />
                        </View>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <Text style={s.currentLocBadge}>
                            LOKASI TERKINI ANDA
                          </Text>
                          <Text style={s.resultTitle} numberOfLines={1}>
                            {currentPoint.title || currentPoint.address}
                          </Text>
                          <Text style={s.resultSubtitle} numberOfLines={2}>
                            {currentPoint.subtitle || currentPoint.address}
                          </Text>
                        </View>
                        <Ionicons
                          name="chevron-forward"
                          size={18}
                          color="#10B981"
                        />
                      </Pressable>
                    )}

                    {recentList.length > 0 && (
                      <Text style={s.listSectionTitle}>Riwayat Lokasi</Text>
                    )}
                  </View>
                }
                ListEmptyComponent={
                  !currentPoint ? (
                    <View style={s.emptyWrap}>
                      <Ionicons
                        name="compass-outline"
                        size={40}
                        color="#CBD5E1"
                      />
                      <Text style={s.emptyTitle}>
                        Ketik nama tempat, jalan, kelurahan, atau kecamatan
                      </Text>
                      <Text style={s.emptySub}>
                        Contoh: &quot;Universitas Brawijaya&quot;, &quot;Stasiun Malang&quot;,
                        atau &quot;Jl. Soekarno Hatta&quot;
                      </Text>
                    </View>
                  ) : undefined
                }
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => handlePickFromSearch(item)}
                    style={s.resultRow}
                  >
                    <View style={s.recentIconWrap}>
                      <Ionicons name="time-outline" size={20} color="#64748B" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={s.resultTitle} numberOfLines={1}>
                        {item.title || item.address.split(",")[0]}
                      </Text>
                      <Text style={s.resultSubtitle} numberOfLines={2}>
                        {item.subtitle || item.address}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color="#CBD5E1"
                    />
                  </Pressable>
                )}
              />
            )}
          </View>
        ) : (
          /* ===================== MODE B: PETA INTERAKTIF RINCI + PIN TENGAH ===================== */
          <View style={{ flex: 1 }}>
            <MapView
              ref={mapRef}
              style={StyleSheet.absoluteFill}
              provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
              googleRenderer="LATEST"
              mapType={mapType}
              initialRegion={region}
              showsUserLocation
              showsMyLocationButton={false}
              showsBuildings
              showsPointsOfInterests
              showsIndoors
              showsCompass
              rotateEnabled={false}
              onPanDrag={() => setIsDraggingMap(true)}
              onRegionChangeComplete={handleRegionChangeComplete}
              onPress={(e) => {
                const { latitude, longitude } = e.nativeEvent.coordinate;
                const nextRegion: Region = {
                  ...region,
                  latitude,
                  longitude,
                };
                skipNextRegionGeocodeRef.current = true;
                setRegion(nextRegion);
                mapRef.current?.animateToRegion(nextRegion, 300);
                void resolveCoordinate(latitude, longitude);
              }}
              onPoiClick={(e) => {
                const { coordinate, name } = e.nativeEvent;
                const nextRegion: Region = {
                  ...region,
                  latitude: coordinate.latitude,
                  longitude: coordinate.longitude,
                };
                skipNextRegionGeocodeRef.current = true;
                setRegion(nextRegion);
                mapRef.current?.animateToRegion(nextRegion, 300);
                void resolveCoordinate(
                  coordinate.latitude,
                  coordinate.longitude,
                  name
                );
              }}
            />

            {/* Pin Tengah Tetap (Gaya Grab/Gojek — geser peta di bawah pin!) */}
            <View pointerEvents="none" style={s.centerPinWrap}>
              <View
                style={[
                  s.pinHead,
                  {
                    backgroundColor: pinAccent,
                    transform: [{ translateY: isDraggingMap ? -8 : 0 }],
                  },
                ]}
              >
                <Ionicons
                  name={isPickup ? "radio-button-on" : "location"}
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <View style={[s.pinStem, { backgroundColor: pinAccent }]} />
              <View style={s.pinShadow} />
            </View>

            {/* Floating Header + Search Bar di atas Peta */}
            <View
              style={[
                s.floatingTop,
                { top: Math.max(insets.top, 12) + 8 },
              ]}
            >
              <Pressable
                onPress={() => setViewMode("search")}
                style={s.floatingCircleBtn}
              >
                <Ionicons name="arrow-back" size={22} color="#0F172A" />
              </Pressable>

              <Pressable
                onPress={() => setViewMode("search")}
                style={s.floatingSearchPill}
              >
                <Ionicons name="search" size={18} color="#64748B" />
                <Text style={s.floatingSearchText} numberOfLines={1}>
                  {selectedPoint?.title || "Cari alamat atau nama tempat..."}
                </Text>
              </Pressable>
            </View>

            {/* Floating Map Controls (Satelit, Zoom +/-, Lokasi Saya) */}
            <View style={s.mapControlsCol}>
              <Pressable
                onPress={() =>
                  setMapType((prev) =>
                    prev === "standard" ? "hybrid" : "standard"
                  )
                }
                style={s.mapControlBtn}
              >
                <Ionicons
                  name={mapType === "hybrid" ? "map" : "layers-outline"}
                  size={20}
                  color="#0F172A"
                />
                <Text style={s.mapControlLabel}>
                  {mapType === "hybrid" ? "Peta" : "Satelit"}
                </Text>
              </Pressable>

              <View style={s.zoomGroup}>
                <Pressable
                  onPress={() => handleZoom(0.5)}
                  style={[s.zoomBtn, { borderBottomWidth: 1, borderBottomColor: "#E2E8F0" }]}
                >
                  <Ionicons name="add" size={22} color="#0F172A" />
                </Pressable>
                <Pressable
                  onPress={() => handleZoom(2)}
                  style={s.zoomBtn}
                >
                  <Ionicons name="remove" size={22} color="#0F172A" />
                </Pressable>
              </View>

              <Pressable
                onPress={() =>
                  void detectCurrentLocation({
                    moveMap: true,
                    autoSelect: true,
                  })
                }
                disabled={locating}
                style={s.mapControlBtn}
              >
                {locating ? (
                  <ActivityIndicator size="small" color="#10B981" />
                ) : (
                  <Ionicons name="locate" size={22} color="#10B981" />
                )}
              </Pressable>
            </View>

            {/* Bottom Sheet Alamat Lengkap + Konfirmasi */}
            <View
              style={[
                s.bottomSheet,
                { paddingBottom: Math.max(insets.bottom, 16) + 8 },
              ]}
            >
              <View style={s.sheetHandle} />

              <View style={s.sheetTagRow}>
                <View style={[s.inputDot, { backgroundColor: pinAccent }]} />
                <Text style={s.sheetTagText}>
                  {isPickup ? "Lokasi Penjemputan" : "Lokasi Tujuan"}
                </Text>
                <Text style={s.sheetHint}>Geser peta untuk menyesuaikan titik</Text>
              </View>

              {resolvingAddress || isDraggingMap ? (
                <View style={s.resolvingRow}>
                  <ActivityIndicator size="small" color={pinAccent} />
                  <Text style={s.resolvingText}>
                    {isDraggingMap
                      ? "Lepaskan peta untuk membaca alamat..."
                      : "Mengambil detail jalan & daerah..."}
                  </Text>
                </View>
              ) : selectedPoint ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={s.selectedTitle} numberOfLines={2}>
                    {selectedPoint.title || selectedPoint.address}
                  </Text>
                  <Text style={s.selectedSubtitle} numberOfLines={3}>
                    {selectedPoint.subtitle || selectedPoint.address}
                  </Text>

                  {(selectedPoint.district ||
                    selectedPoint.city ||
                    selectedPoint.postalCode) && (
                    <View style={s.areaChips}>
                      {selectedPoint.district ? (
                        <View style={s.areaChip}>
                          <Text style={s.areaChipText}>
                            {selectedPoint.district}
                          </Text>
                        </View>
                      ) : null}
                      {selectedPoint.city ? (
                        <View style={s.areaChip}>
                          <Text style={s.areaChipText}>
                            {selectedPoint.city}
                          </Text>
                        </View>
                      ) : null}
                      {selectedPoint.postalCode ? (
                        <View style={s.areaChip}>
                          <Text style={s.areaChipText}>
                            {selectedPoint.postalCode}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  )}
                </View>
              ) : (
                <Text style={[s.selectedSubtitle, { marginTop: 10 }]}>
                  Geser peta atau cari tempat untuk menentukan lokasi.
                </Text>
              )}

              <Pressable
                disabled={!selectedPoint || resolvingAddress || isDraggingMap}
                onPress={() => void handleConfirmSelection()}
                style={[
                  s.confirmBtn,
                  { backgroundColor: pinAccent },
                  (!selectedPoint || resolvingAddress || isDraggingMap) && {
                    opacity: 0.45,
                  },
                ]}
              >
                <Text style={s.confirmBtnText}>
                  {isPickup
                    ? "Pilih Lokasi Penjemputan Ini"
                    : "Pilih Lokasi Tujuan Ini"}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  searchHeader: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  searchTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  searchHeaderTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0F172A",
  },
  searchInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  inputDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: "#0F172A",
    padding: 0,
  },
  quickActionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
  },
  quickPillPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    borderRadius: 12,
    paddingVertical: 10,
    gap: 6,
  },
  quickPillPrimaryText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#059669",
  },
  quickPillSecondary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    paddingVertical: 10,
    gap: 6,
  },
  quickPillSecondaryText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#2563EB",
  },
  locationErrorText: {
    marginTop: 8,
    fontSize: 12,
    color: "#DC2626",
    fontWeight: "600",
  },
  currentLocationCard: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  currentLocIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#10B981",
    alignItems: "center",
    justifyContent: "center",
  },
  currentLocBadge: {
    fontSize: 10,
    fontWeight: "900",
    color: "#059669",
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  listSectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#64748B",
    marginTop: 18,
    marginBottom: 4,
    marginHorizontal: 18,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  resultIconWrap: {
    width: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  recentIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  distanceText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
    marginTop: 2,
  },
  resultTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },
  resultSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
    lineHeight: 17,
  },
  emptyWrap: {
    alignItems: "center",
    paddingHorizontal: 32,
    paddingTop: 54,
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "700",
    color: "#334155",
    textAlign: "center",
  },
  emptySub: {
    marginTop: 6,
    fontSize: 12,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 18,
  },
  emptyMapBtn: {
    marginTop: 16,
    backgroundColor: "#2563EB",
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  emptyMapBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
  centerPinWrap: {
    position: "absolute",
    top: "50%",
    left: "50%",
    marginLeft: -22,
    marginTop: -62,
    alignItems: "center",
  },
  pinHead: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  pinStem: {
    width: 4,
    height: 12,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    marginTop: -2,
  },
  pinShadow: {
    width: 12,
    height: 5,
    borderRadius: 6,
    backgroundColor: "rgba(15, 23, 42, 0.28)",
    marginTop: 2,
  },
  floatingTop: {
    position: "absolute",
    left: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  floatingCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0F172A",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  floatingSearchPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    paddingHorizontal: 16,
    height: 44,
    gap: 8,
    shadowColor: "#0F172A",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  floatingSearchText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
  },
  mapControlsCol: {
    position: "absolute",
    right: 14,
    bottom: 245,
    gap: 10,
    alignItems: "center",
  },
  mapControlBtn: {
    minWidth: 46,
    minHeight: 46,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  mapControlLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#334155",
    marginTop: 1,
  },
  zoomGroup: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  zoomBtn: {
    width: 46,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    shadowColor: "#0F172A",
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#CBD5E1",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetTagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetTagText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  sheetHint: {
    fontSize: 11,
    color: "#94A3B8",
    marginLeft: "auto",
  },
  resolvingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    marginBottom: 6,
  },
  resolvingText: {
    fontSize: 13,
    color: "#64748B",
    fontWeight: "600",
  },
  selectedTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0F172A",
  },
  selectedSubtitle: {
    fontSize: 13,
    color: "#475569",
    marginTop: 4,
    lineHeight: 18,
  },
  areaChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  areaChip: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  areaChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },
  confirmBtn: {
    marginTop: 16,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
});
