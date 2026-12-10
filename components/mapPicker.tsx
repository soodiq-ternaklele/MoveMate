import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import MapView, {
  Marker,
  PROVIDER_GOOGLE,
  Region,
} from "react-native-maps";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

export type MapPoint = {
  address: string;
  latitude: number;
  longitude: number;
};

export type MapPickerProps = {
  visible: boolean;
  title: string;
  initialPoint?: MapPoint | null;
  onClose: () => void;
  onConfirm: (point: MapPoint) => void;
};

const DEFAULT_REGION: Region = {
  latitude: -7.9666,
  longitude: 112.6326,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};

export default function MapPicker({
  visible,
  title,
  initialPoint,
  onClose,
  onConfirm,
}: MapPickerProps) {
  const [point, setPoint] = useState<MapPoint | null>(null);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    if (!visible) return;

    setPoint(initialPoint ?? null);
    setResolving(false);
  }, [visible, initialPoint]);

  const selectLocation = async (
    coordinate: { latitude: number; longitude: number }
  ) => {
    setResolving(true);

    setPoint({
      ...coordinate,
      address: "",
    });

    try {
      const result = await Location.reverseGeocodeAsync(coordinate);
      const place = result[0];

      const parts = [
        place?.name,
        place?.street,
        place?.district,
        place?.city,
        place?.region,
        place?.country,
      ].filter(Boolean);

      const address =
        [...new Set(parts)].join(", ") ||
        `${coordinate.latitude.toFixed(6)}, ${coordinate.longitude.toFixed(6)}`;

      setPoint({
        ...coordinate,
        address,
      });
    } catch {
      setPoint({
        ...coordinate,
        address: `${coordinate.latitude.toFixed(6)}, ${coordinate.longitude.toFixed(6)}`,
      });
    } finally {
      setResolving(false);
    }
  };

  const initialRegion: Region = point
    ? {
        latitude: point.latitude,
        longitude: point.longitude,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
      }
    : DEFAULT_REGION;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={mapStyles.container}>
        <View style={mapStyles.header}>
          <Pressable onPress={onClose} style={mapStyles.backButton}>
            <Ionicons name="close" size={24} color="#0F172A" />
          </Pressable>

          <View style={{ flex: 1 }}>
            <Text style={mapStyles.title}>{title}</Text>
            <Text style={mapStyles.subtitle}>
              Sentuh peta untuk menentukan lokasi.
            </Text>
          </View>
        </View>

        <View style={{ flex: 1 }}>
          <MapView
            key={visible ? "map-visible" : "map-hidden"}
            style={StyleSheet.absoluteFill}
            provider={
              Platform.OS === "android" ? PROVIDER_GOOGLE : undefined
            }
            initialRegion={initialRegion}
            onPress={(event) =>
              selectLocation(event.nativeEvent.coordinate)
            }
          >
            {point && (
              <Marker
                coordinate={{
                  latitude: point.latitude,
                  longitude: point.longitude,
                }}
                title="Lokasi Pilihan"
                description={point.address}
              />
            )}
          </MapView>

          <View style={mapStyles.instruction}>
            <Ionicons name="location" size={18} color="#2563EB" />
            <Text style={mapStyles.instructionText}>
              Geser peta dan ketuk titik lokasi yang diinginkan.
            </Text>
          </View>
        </View>

        <View style={mapStyles.bottomCard}>
          <Text style={mapStyles.addressTitle}>Lokasi terpilih</Text>

          {resolving ? (
            <View style={mapStyles.loading}>
              <ActivityIndicator color="#2563EB" />
              <Text style={mapStyles.address}>
                Mencari alamat...
              </Text>
            </View>
          ) : (
            <Text style={mapStyles.address}>
              {point?.address || "Belum ada lokasi yang dipilih."}
            </Text>
          )}

          {point && (
            <Text style={mapStyles.coordinates}>
              {point.latitude.toFixed(6)},{" "}
              {point.longitude.toFixed(6)}
            </Text>
          )}

          <Pressable
            disabled={!point || resolving}
            onPress={() => point && onConfirm(point)}
            style={[
              mapStyles.confirmButton,
              (!point || resolving) && { opacity: 0.45 },
            ]}
          >
            <Text style={mapStyles.confirmText}>
              Gunakan Lokasi Ini
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const mapStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    padding: 18,
    paddingTop: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFFFFF",
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 3,
  },
  instruction: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    elevation: 3,
  },
  instructionText: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
    flex: 1,
  },
  bottomCard: {
    padding: 20,
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  addressTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0F172A",
  },
  address: {
    fontSize: 14,
    color: "#334155",
    marginTop: 8,
    lineHeight: 21,
  },
  coordinates: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 6,
  },
  loading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
  },
  confirmButton: {
    backgroundColor: "#2563EB",
    borderRadius: 13,
    padding: 16,
    marginTop: 18,
    alignItems: "center",
  },
  confirmText: {
    color: "#FFFFFF",
    fontWeight: "900",
  },
});