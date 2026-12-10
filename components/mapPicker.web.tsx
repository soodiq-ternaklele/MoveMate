import { Ionicons } from "@expo/vector-icons";
import {
  Linking,
  Modal,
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

export default function MapPicker({
  visible,
  title,
  onClose,
}: MapPickerProps) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Ionicons
            name="map-outline"
            size={44}
            color="#2563EB"
          />

          <Text style={styles.title}>{title}</Text>

          <Text style={styles.description}>
            Pemilihan titik peta langsung saat ini tersedia
            melalui aplikasi Android/iOS. Versi Web memerlukan
            integrasi Google Maps JavaScript API.
          </Text>

          <Pressable
            style={styles.button}
            onPress={() =>
              Linking.openURL("https://www.google.com/maps")
            }
          >
            <Text style={styles.buttonText}>
              Buka Google Maps
            </Text>
          </Pressable>

          <Pressable onPress={onClose} style={{ padding: 12 }}>
            <Text style={{ color: "#64748B", fontWeight: "700" }}>
              Tutup
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "900",
    marginTop: 14,
    color: "#0F172A",
  },
  description: {
    textAlign: "center",
    color: "#64748B",
    lineHeight: 21,
    marginTop: 10,
  },
  button: {
    backgroundColor: "#2563EB",
    borderRadius: 12,
    padding: 14,
    width: "100%",
    alignItems: "center",
    marginTop: 20,
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "900",
  },
});