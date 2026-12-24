
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import * as Haptics from "expo-haptics";

import { common, colors, styles } from "@/constants/styles";
import { itemOptions, vehicles } from "@/data/mock";
import { Item, VehicleType } from "@/types";
import MapPicker, { type MapPoint } from "@/components/mapPicker";
import {
  getCurrentDeviceLocation,
  saveRecentLocation,
} from "@/services/locationService";

type MapTarget = "pickup" | "destination";
type PickerMode = "date" | "time";

const WebInput: any = "input";

function getInitialSchedule() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date;
}

function formatSchedule(date: Date) {
  const dateLabel = date.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${dateLabel} • ${hours}:${minutes}`;
}

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatTimeInput(date: Date) {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${hours}:${minutes}`;
}

function hapticSelection() {
  void Haptics.selectionAsync().catch(() => {});
}

export default function Pesan() {
  const insets = useSafeAreaInsets();
  const [pickup, setPickup] = useState<MapPoint | null>(null);
  const [destination, setDestination] = useState<MapPoint | null>(null);
  const [locatingPickup, setLocatingPickup] = useState(false);

  const [vehicle, setVehicle] = useState<VehicleType>("Pickup");
  const [schedule, setSchedule] = useState<Date>(getInitialSchedule);

  const [items, setItems] = useState<Item[]>(
    itemOptions.map((item) => ({ ...item }))
  );

  const [mapVisible, setMapVisible] = useState(false);
  const [mapTarget, setMapTarget] = useState<MapTarget>("pickup");

  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);

  const totalItems = items.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const selected = vehicles.find((v) => v.name === vehicle)!;

  const total = useMemo(
    () => selected.price + Math.max(0, totalItems - 5) * 5000,
    [selected, totalItems]
  );

  const openingRef = useRef(false);

  const [openingCheckout, setOpeningCheckout] = useState(false);
  const [formError, setFormError] = useState("");

  const openMap = (target: MapTarget) => {
    hapticSelection();
    setMapTarget(target);
    setMapVisible(true);
  };

  const useCurrentPickupLocation = async () => {
    if (locatingPickup) return;
    hapticSelection();
    setLocatingPickup(true);
    setFormError("");
    try {
      const res = await getCurrentDeviceLocation();
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setPickup(res.point);
      await saveRecentLocation(res.point);
    } finally {
      setLocatingPickup(false);
    }
  };

  const swapLocations = () => {
    hapticSelection();
    setPickup(destination);
    setDestination(pickup);
  };

  const confirmMapLocation = (point: MapPoint) => {
    if (mapTarget === "pickup") {
      setPickup(point);
    } else {
      setDestination(point);
    }

    setMapVisible(false);
    setFormError("");
    hapticSelection();
  };

  const changeQty = (id: string, delta: number) => {
    setItems((previous) =>
      previous.map((item) =>
        item.id === id
          ? {
              ...item,
              quantity: Math.max(0, item.quantity + delta),
            }
          : item
      )
    );

    hapticSelection();
  };

  const handleNativePickerChange = (
    event: DateTimePickerEvent,
    selectedDate?: Date
  ) => {
    if (event.type === "dismissed") {
      setPickerMode(null);
      return;
    }

    if (selectedDate && pickerMode) {
      setSchedule((current) => {
        if (pickerMode === "date") {
          return new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            selectedDate.getDate(),
            current.getHours(),
            current.getMinutes()
          );
        }

        return new Date(
          current.getFullYear(),
          current.getMonth(),
          current.getDate(),
          selectedDate.getHours(),
          selectedDate.getMinutes()
        );
      });
    }

    if (Platform.OS === "android") {
      setPickerMode(null);
    }
  };

  const changeWebDate = (value: string) => {
    if (!value) return;

    const [year, month, day] = value.split("-").map(Number);

    if (!year || !month || !day) return;

    setSchedule(
      (current) =>
        new Date(
          year,
          month - 1,
          day,
          current.getHours(),
          current.getMinutes()
        )
    );
  };

  const changeWebTime = (value: string) => {
    if (!value) return;

    const [hours, minutes] = value.split(":").map(Number);

    if (Number.isNaN(hours) || Number.isNaN(minutes)) return;

    setSchedule(
      (current) =>
        new Date(
          current.getFullYear(),
          current.getMonth(),
          current.getDate(),
          hours,
          minutes
        )
    );
  };

  const submit = () => {
    if (openingRef.current) return;

    if (!pickup || !destination || totalItems === 0) {
      setFormError(
        "Pilih lokasi penjemputan, lokasi tujuan, dan minimal 1 barang."
      );

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});

      return;
    }

    if (schedule.getTime() <= Date.now()) {
      setFormError(
        "Jadwal pindahan harus menggunakan tanggal dan waktu mendatang."
      );
      return;
    }

    setFormError("");

    openingRef.current = true;
    setOpeningCheckout(true);

    hapticSelection();

    try {
      router.push({
        pathname: "/checkout",
        params: {
          pickup: pickup.address,
          destination: destination.address,
          vehicle,
          total: String(total),
          date: formatSchedule(schedule),
          items: String(totalItems),
        },
      });
    } catch (error) {
      setFormError("Gagal membuka pembayaran. Silakan coba kembali.");
      Alert.alert(
        "Gagal membuka pembayaran",
        "Silakan coba kembali."
      );
    } finally {
      setTimeout(() => {
        openingRef.current = false;
        setOpeningCheckout(false);
      }, 800);
    }
  };

  return (
    <>
      <ScrollView
        style={common.screen}
        contentContainerStyle={[
          common.content,
          { paddingTop: Math.max(insets.top, 12) + 12 },
        ]}
      >
        <Text style={common.title}>Pesan Pindahan</Text>

        <Text style={common.subtitle}>
          Atur detail pindahanmu dalam satu layar.
        </Text>

        {/* 1. LOKASI (Gaya Grab / Gojek) */}
        <Text style={[styles.sectionTitle, { marginTop: 22 }]}>
          1. Lokasi Penjemputan & Tujuan
        </Text>

        <View style={common.card}>
          <View style={{ flexDirection: "row", alignItems: "stretch" }}>
            {/* Garis rute titik jemput -> tujuan */}
            <View
              style={{
                width: 24,
                alignItems: "center",
                paddingTop: 18,
                paddingBottom: 18,
              }}
            >
              <View
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  backgroundColor: "#10B981",
                  borderWidth: 2,
                  borderColor: "#D1FAE5",
                }}
              />
              <View
                style={{
                  width: 2,
                  flex: 1,
                  backgroundColor: "#CBD5E1",
                  marginVertical: 6,
                }}
              />
              <Ionicons name="location" size={16} color="#EF4444" />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              {/* Input Lokasi Penjemputan */}
              <Pressable
                onPress={() => openMap("pickup")}
                style={{
                  borderWidth: 1,
                  borderColor: pickup ? "#10B981" : colors.border,
                  backgroundColor: pickup ? "#F0FDF4" : "#F8FAFC",
                  borderRadius: 12,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: "#059669" }}>
                    Lokasi Penjemputan
                  </Text>
                  <Text
                    style={{
                      fontWeight: "800",
                      fontSize: 14,
                      color: pickup ? "#0F172A" : "#64748B",
                      marginTop: 2,
                    }}
                    numberOfLines={1}
                  >
                    {pickup?.title || pickup?.address || "Cari lokasi penjemputan..."}
                  </Text>
                  <Text style={[styles.small, { marginTop: 2 }]} numberOfLines={2}>
                    {pickup
                      ? pickup.subtitle || pickup.address
                      : "Ketik nama tempat atau pilih lewat peta"}
                  </Text>
                </View>
                <Ionicons
                  name="search-outline"
                  size={20}
                  color={pickup ? "#059669" : colors.muted}
                />
              </Pressable>

              {/* Tombol Cepat: Lokasi Terkini untuk Lokasi Jemput */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginTop: 8,
                  marginBottom: 10,
                }}
              >
                <Pressable
                  onPress={() => void useCurrentPickupLocation()}
                  disabled={locatingPickup}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    backgroundColor: "#ECFDF5",
                    borderWidth: 1,
                    borderColor: "#A7F3D0",
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    gap: 6,
                  }}
                >
                  {locatingPickup ? (
                    <ActivityIndicator size="small" color="#059669" />
                  ) : (
                    <Ionicons name="locate" size={14} color="#059669" />
                  )}
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "800",
                      color: "#059669",
                    }}
                  >
                    {locatingPickup ? "Mendeteksi lokasi..." : "Lokasi Saat Ini"}
                  </Text>
                </Pressable>

                {(pickup || destination) && (
                  <Pressable
                    onPress={swapLocations}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      gap: 4,
                    }}
                  >
                    <Ionicons name="swap-vertical" size={15} color={colors.primary} />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: colors.primary,
                      }}
                    >
                      Tukar
                    </Text>
                  </Pressable>
                )}
              </View>

              {/* Input Lokasi Tujuan */}
              <Pressable
                onPress={() => openMap("destination")}
                style={{
                  borderWidth: 1,
                  borderColor: destination ? colors.primary : colors.border,
                  backgroundColor: destination ? "#EFF6FF" : "#F8FAFC",
                  borderRadius: 12,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: "#DC2626" }}>
                    Lokasi Tujuan
                  </Text>
                  <Text
                    style={{
                      fontWeight: "800",
                      fontSize: 14,
                      color: destination ? "#0F172A" : "#64748B",
                      marginTop: 2,
                    }}
                    numberOfLines={1}
                  >
                    {destination?.title || destination?.address || "Mau pindahan ke mana?"}
                  </Text>
                  <Text style={[styles.small, { marginTop: 2 }]} numberOfLines={2}>
                    {destination
                      ? destination.subtitle || destination.address
                      : "Ketik nama tempat, jalan, atau pilih di peta"}
                  </Text>
                </View>
                <Ionicons
                  name="search-outline"
                  size={20}
                  color={destination ? colors.primary : colors.muted}
                />
              </Pressable>
            </View>
          </View>
        </View>

        {/* 2. KENDARAAN */}
        <Text style={styles.sectionTitle}>2. Kendaraan</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {vehicles.map((v) => (
            <Pressable
              key={v.id}
              onPress={() => {
                setVehicle(v.name);
                hapticSelection();
              }}
              style={[
                common.card,
                {
                  width: 145,
                  marginRight: 10,
                  borderColor:
                    vehicle === v.name
                      ? colors.primary
                      : colors.border,
                  borderWidth: vehicle === v.name ? 2 : 1,
                },
              ]}
            >
              <Ionicons
                name={v.icon as any}
                size={27}
                color={colors.primary}
              />

              <Text style={{ fontWeight: "900", marginTop: 8 }}>
                {v.name}
              </Text>

              <Text style={styles.small}>{v.capacity}</Text>

              <Text style={{ fontWeight: "800", marginTop: 6 }}>
                Rp{v.price.toLocaleString("id-ID")}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* 3. BARANG */}
        <Text style={styles.sectionTitle}>3. Barang</Text>

        <View style={common.card}>
          {items.map((item) => (
            <View
              key={item.id}
              style={[
                styles.between,
                {
                  paddingVertical: 9,
                  borderBottomWidth: 1,
                  borderBottomColor: "#F1F5F9",
                },
              ]}
            >
              <View>
                <Text style={{ fontWeight: "700" }}>
                  {item.name}
                </Text>

                <Text style={styles.small}>
                  Jumlah: {item.quantity}
                </Text>
              </View>

              <View style={styles.row}>
                <Pressable
                  onPress={() => changeQty(item.id, -1)}
                  style={{ padding: 8 }}
                >
                  <Ionicons
                    name="remove-circle-outline"
                    size={25}
                    color={colors.primary}
                  />
                </Pressable>

                <Text
                  style={{
                    fontWeight: "900",
                    width: 25,
                    textAlign: "center",
                  }}
                >
                  {item.quantity}
                </Text>

                <Pressable
                  onPress={() => changeQty(item.id, 1)}
                  style={{ padding: 8 }}
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={25}
                    color={colors.primary}
                  />
                </Pressable>
              </View>
            </View>
          ))}
        </View>

        {/* 4. JADWAL */}
        <Text style={styles.sectionTitle}>4. Jadwal Pindahan</Text>

        <View style={common.card}>
          <Text style={{ fontWeight: "900", marginBottom: 12 }}>
            Pilih tanggal dan waktu
          </Text>

          {Platform.OS === "web" ? (
            <View style={{ gap: 14 }}>
              <View>
                <Text style={styles.small}>Tanggal pindahan</Text>

                <WebInput
                  type="date"
                  value={formatDateInput(schedule)}
                  min={formatDateInput(new Date())}
                  onChange={(event: any) =>
                    changeWebDate(event.target.value)
                  }
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    border: `1px solid ${colors.border}`,
                    borderRadius: 10,
                    padding: 12,
                    fontSize: 15,
                    marginTop: 6,
                  }}
                />
              </View>

              <View>
                <Text style={styles.small}>Jam pindahan</Text>

                <WebInput
                  type="time"
                  value={formatTimeInput(schedule)}
                  step="900"
                  onChange={(event: any) =>
                    changeWebTime(event.target.value)
                  }
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    border: `1px solid ${colors.border}`,
                    borderRadius: 10,
                    padding: 12,
                    fontSize: 15,
                    marginTop: 6,
                  }}
                />
              </View>
            </View>
          ) : (
            <>
              <View style={styles.row}>
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    setPickerMode("date");
                  }}
                  style={{
                    flex: 1,
                    padding: 13,
                    backgroundColor: colors.softBlue,
                    borderRadius: 12,
                  }}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={22}
                    color={colors.primary}
                  />

                  <Text style={styles.small}>Tanggal</Text>

                  <Text style={{ fontWeight: "900", marginTop: 4 }}>
                    {schedule.toLocaleDateString("id-ID", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    hapticSelection();
                    setPickerMode("time");
                  }}
                  style={{
                    flex: 1,
                    padding: 13,
                    backgroundColor: colors.softBlue,
                    borderRadius: 12,
                  }}
                >
                  <Ionicons
                    name="time-outline"
                    size={22}
                    color={colors.primary}
                  />

                  <Text style={styles.small}>Waktu</Text>

                  <Text style={{ fontWeight: "900", marginTop: 4 }}>
                    {formatTimeInput(schedule)}
                  </Text>
                </Pressable>
              </View>

              {pickerMode && (
                <View style={{ marginTop: 12 }}>
                  <DateTimePicker
                    value={schedule}
                    mode={pickerMode}
                    display={
                      Platform.OS === "ios" ? "spinner" : "default"
                    }
                    minimumDate={
                      pickerMode === "date" ? new Date() : undefined
                    }
                    onChange={handleNativePickerChange}
                  />

                  {Platform.OS === "ios" && (
                    <Pressable
                      onPress={() => setPickerMode(null)}
                      style={[
                        common.button,
                        { marginTop: 10, padding: 12 },
                      ]}
                    >
                      <Text style={common.buttonText}>Selesai</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}

          <View
            style={{
              backgroundColor: colors.softGreen,
              padding: 12,
              borderRadius: 10,
              marginTop: 14,
            }}
          >
            <Text style={{ fontWeight: "800" }}>
              Jadwal terpilih
            </Text>

            <Text style={{ marginTop: 5 }}>
              {formatSchedule(schedule)}
            </Text>
          </View>
        </View>

        {/* 5. ESTIMASI */}
        <View
          style={[
            common.card,
            { backgroundColor: colors.softBlue, marginTop: 18 },
          ]}
        >
          <View style={styles.between}>
            <Text style={{ fontWeight: "700" }}>Total barang</Text>

            <Text style={{ fontWeight: "900" }}>
              {totalItems} item
            </Text>
          </View>

          <View style={[styles.between, { marginTop: 8 }]}>
            <Text style={{ fontWeight: "700" }}>
              Estimasi biaya
            </Text>

            <Text style={[styles.price, { color: colors.primary }]}>
              Rp{total.toLocaleString("id-ID")}
            </Text>
          </View>
        </View>

        {formError !== "" && (
          <View
            style={{
              backgroundColor: "#FEF2F2",
              borderRadius: 12,
              padding: 14,
              marginBottom: 10,
            }}
          >
            <Text style={{ color: colors.danger, fontWeight: "700" }}>
              ⚠️ {formError}
            </Text>
          </View>
        )}

        <Pressable
          style={[
            common.button,
            { opacity: openingCheckout ? 0.6 : 1 },
          ]}
          onPress={submit}
          disabled={openingCheckout}
        >
          <Text style={common.buttonText}>
            {openingCheckout
              ? "Membuka Checkout..."
              : "Lanjut ke Pembayaran"}
          </Text>
        </Pressable>
      </ScrollView>

      <MapPicker
        visible={mapVisible}
        mode={mapTarget}
        title={
          mapTarget === "pickup"
            ? "Pilih Lokasi Penjemputan"
            : "Pilih Lokasi Tujuan"
        }
        initialPoint={
          mapTarget === "pickup" ? pickup : destination
        }
        onClose={() => setMapVisible(false)}
        onConfirm={confirmMapLocation}
      />
    </>
  );
}
