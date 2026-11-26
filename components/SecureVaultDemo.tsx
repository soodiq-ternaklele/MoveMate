import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { common, colors, styles } from "@/constants/styles";
import { deleteAuthToken, getAuthToken, saveAuthToken } from "@/lib/secureStore";

/**
 * CODELAB 1 - Brankas Terenkripsi
 * Demo interaktif: Simpan ->Muat ulang-> Hapus Token Lisensi Hero.
 * Token disimpan via expo-secure-store (Keychain / Keystore), bukan AsyncStorage.
 */
export default function SecureVaultDemo() {
  const [tokenInput, setTokenInput] = useState("");
  const [storedToken, setStoredToken] = useState<string | null>(null);
  const [status, setStatus] = useState("Brankas siap. Belum ada token tersimpan.");
  const [loading, setLoading] = useState(false);

  const run = async (action: "save" | "load" | "wipe") => {
    if (loading) return;
    setLoading(true);
    try {
      if (action === "save") {
        const clean = tokenInput.trim();
        if (!clean) {
          setStatus("Masukkan token terlebih dahulu.");
          return;
        }
        await saveAuthToken(clean);
        setStoredToken(clean);
        setStatus("Token berhasil disimpan di brankas terenkripsi ✅");
      } else if (action === "load") {
        const token = await getAuthToken();
        setStoredToken(token);
        setStatus(token ? "Token berhasil dimuat dari penyimpanan ✅" : "Brankas kosong, tidak ada token.");
      } else {
        await deleteAuthToken();
        setStoredToken(null);
        setStatus("Token berhasil dihapus (Wipe Token) 🗑️");
      }
    } catch (error) {
      setStatus(`Gagal mengakses brankas: ${error instanceof Error ? error.message : "unknown"}`);
    } finally {
      setLoading(false);
    }
  };

  const masked = storedToken
    ? storedToken.length > 8
      ? `${storedToken.slice(0, 4)}••••${storedToken.slice(-4)}`
      : "••••••••"
    : "-";

  return (
    <View style={[common.card, { marginTop: 16 }]}>
      <View style={styles.row}>
        <Ionicons name="lock-closed" size={22} color={colors.primary} />
        <Text style={{ fontSize: 17, fontWeight: "900", marginLeft: 10 }}>Encrypted Vault Demo</Text>
      </View>
      <Text style={[styles.small, { marginTop: 6, lineHeight: 18 }]}>
        Token Lisensi Hero disimpan di expo-secure-store (iOS Keychain / Android Keystore).
        Tutup aplikasi lalu buka lagi dan tekan "Muat Token" untuk membuktikan persistensinya.
      </Text>

      <Text style={{ marginTop: 16, fontWeight: "700" }}>Token Lisensi Hero</Text>
      <TextInput
        style={common.input}
        placeholder="MASUKKAN-TOKEN-RAHASIA"
        placeholderTextColor="#94A3B8"
        value={tokenInput}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!loading}
        onChangeText={setTokenInput}
      />

      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
        <Pressable
          style={[common.button, { flex: 1, paddingVertical: 12, opacity: loading ? 0.6 : 1 }]}
          disabled={loading}
          onPress={() => run("save")}
        >
          <Text style={common.buttonText}>Simpan Token</Text>
        </Pressable>
        <Pressable
          style={[
            common.button,
            { flex: 1, paddingVertical: 12, backgroundColor: colors.secondary, opacity: loading ? 0.6 : 1 },
          ]}
          disabled={loading}
          onPress={() => run("load")}
        >
          <Text style={common.buttonText}>Muat Token</Text>
        </Pressable>
        <Pressable
          style={[
            common.button,
            { flex: 1, paddingVertical: 12, backgroundColor: colors.danger, opacity: loading ? 0.6 : 1 },
          ]}
          disabled={loading}
          onPress={() => run("wipe")}
        >
          <Text style={common.buttonText}>Wipe Token</Text>
        </Pressable>
      </View>

      <View style={{ marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: colors.softBlue }}>
        <Text style={styles.small}>Status brankas</Text>
        <Text style={{ fontWeight: "800", marginTop: 2 }}>{status}</Text>
        <Text style={[styles.small, { marginTop: 6 }]}>Token tersimpan: {masked}</Text>
      </View>

      {loading && <ActivityIndicator style={{ marginTop: 12 }} color={colors.primary} />}
    </View>
  );
}
