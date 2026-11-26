import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { common, colors, styles } from "@/constants/styles";
import { useAuth } from "@/context/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabase";
import { cacheMission, cacheMissions, getCachedMissions } from "@/lib/offlineDb";
import {
  createMission,
  deleteMission,
  fetchMissions,
  updateMissionStatus,
} from "@/lib/missionService";
import type { Mission, MissionStatus } from "@/types";

/** CODELAB 5 - Papan Misi Taktis (SELECT / INSERT / UPDATE / DELETE cloud). */
export default function MissionsScreen() {
  const { user } = useAuth();
  const userId = user?.id ?? ""; // id pengguna Supabase (dari sesi)
  const [missions, setMissions] = useState<Mission[]>([]);
  const [title, setTitle] = useState("");
  const [reward, setReward] = useState("150");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const message = (e: unknown) => (e instanceof Error ? e.message : "Kesalahan tidak diketahui");

  const load = useCallback(
    async (pullToRefresh = false) => {
      if (!user) return;
      if (pullToRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");

      try {
        if (!isSupabaseConfigured) {
          setMissions(await getCachedMissions(userId));
          setError("Mode simulasi: Supabase belum diisi. Menampilkan cache offline SQLite (jika ada).");
          return;
        }

        const remote = await fetchMissions();
        setMissions(remote);
        await cacheMissions(userId, remote);
      } catch (e) {
        // Fallback offline: data terakhir tetap bisa dibaca dari SQLite.
        setMissions(await getCachedMissions(userId));
        setError(`${message(e)} — menampilkan misi dari cache offline.`);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const addMission = async () => {
    if (!user || saving) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Judul misi wajib diisi.");
      return;
    }
    const points = Number(reward) || 0;

    if (!isSupabaseConfigured) {
      const local: Mission = {
        id: `offline-${Date.now()}`,
        user_id: userId,
        title: cleanTitle,
        reward_points: points,
        status: "pending",
        created_at: new Date().toISOString(),
      };
      setMissions((prev) => [local, ...prev]);
      await cacheMission(local);
      setTitle("");
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: Mission = {
      id: tempId,
      user_id: userId,
      title: cleanTitle,
      reward_points: points,
      status: "pending",
      created_at: new Date().toISOString(),
    };

    // OPTIMISTIC UI: tampilkan dulu, baru kirim ke cloud.
    setMissions((prev) => [optimistic, ...prev]);
    setTitle("");
    setSaving(true);
    setError("");

    try {
      const created = await createMission({
        userId: userId,
        title: cleanTitle,
        rewardPoints: points,
      });
      setMissions((prev) => prev.map((m) => (m.id === tempId ? created : m)));
    } catch (e) {
      setMissions((prev) => prev.filter((m) => m.id !== tempId));
      setTitle(cleanTitle);
      setError(`Gagal membuat misi: ${message(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (mission: Mission) => {
    if (!isSupabaseConfigured) {
      const next: MissionStatus = mission.status === "pending" ? "completed" : "pending";
      setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, status: next } : m)));
      await cacheMission({ ...mission, status: next });
      return;
    }

    const next: MissionStatus = mission.status === "pending" ? "completed" : "pending";
    setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, status: next } : m)));
    try {
      const saved = await updateMissionStatus(mission.id, next);
      setMissions((prev) => prev.map((m) => (m.id === mission.id ? saved : m)));
    } catch (e) {
      setMissions((prev) => prev.map((m) => (m.id === mission.id ? mission : m))); // rollback
      setError(`Gagal memperbarui misi: ${message(e)}`);
    }
  };

  const removeMission = async (mission: Mission) => {
    const index = missions.findIndex((m) => m.id === mission.id);
    if (mission.id.startsWith("temp-")) return;
    setMissions((prev) => prev.filter((m) => m.id !== mission.id));

    if (!isSupabaseConfigured) {
      void load();
      return;
    }

    try {
      await deleteMission(mission.id);
    } catch (e) {
      setMissions((prev) => {
        const copy = [...prev];
        copy.splice(index >= 0 ? index : 0, 0, mission); // rollback posisi
        return copy;
      });
      setError(`Gagal menghapus misi: ${message(e)}`);
    }
  };

  const confirmRemove = (mission: Mission) => {
    Alert.alert("Hapus misi?", mission.title, [
      { text: "Batal", style: "cancel" },
      { text: "Hapus", style: "destructive", onPress: () => void removeMission(mission) },
    ]);
  };

  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
    >
      <Stack.Screen options={{ title: "Papan Misi Cloud", headerShown: true }} />
      <Text style={common.title}>Papan Misi Taktis</Text>
      <Text style={common.subtitle}>
        Data tersimpan di PostgreSQL Supabase + RLS. Hanya misi akun Anda yang tampil.
      </Text>

      {error ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#FEF2F2",
            borderColor: "#FECACA",
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginTop: 14,
          }}
        >
          <Ionicons name="warning-outline" size={20} color={colors.danger} />
          <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "700", flex: 1, marginLeft: 8 }}>
            {error}
          </Text>
        </View>
      ) : null}

      {/* CREATE */}
      <View style={[common.card, { marginTop: 18 }]}>
        <Text style={{ fontWeight: "900", fontSize: 16 }}>Buat Misi Baru</Text>
        <TextInput
          style={common.input}
          placeholder="Contoh: Pindahkan barang ke Araya"
          placeholderTextColor="#94A3B8"
          value={title}
          editable={!saving}
          autoCorrect={false}
          onChangeText={setTitle}
        />
        <TextInput
          style={common.input}
          placeholder="Reward poin"
          placeholderTextColor="#94A3B8"
          value={reward}
          keyboardType="numeric"
          editable={!saving}
          onChangeText={setReward}
        />
        <Pressable
          style={[common.button, { marginTop: 12, opacity: saving ? 0.6 : 1 }]}
          disabled={saving}
          onPress={() => void addMission()}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={common.buttonText}>+ Tambah Misi ke Cloud</Text>
          )}
        </Pressable>
      </View>

      {/* READ */}
      <View style={styles.between}>
        <Text style={[styles.sectionTitle, { marginTop: 10, marginBottom: 0 }]}>
          Misi Saya ({missions.length})
        </Text>
        <Pressable onPress={() => void load(true)} style={styles.row}>
          <Ionicons name="refresh" size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: "800", marginLeft: 4 }}>Refresh</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary} />
      ) : missions.length === 0 ? (
        <View style={[common.card, { marginTop: 14, alignItems: "center" }]}>
          <Ionicons name="clipboard-outline" size={38} color={colors.muted} />
          <Text style={{ fontWeight: "800", marginTop: 10 }}>Belum ada misi</Text>
          <Text style={[styles.small, { textAlign: "center", marginTop: 4 }]}>
            Buat misi pertama Anda. Coba login dengan akun lain untuk membuktikan RLS mengisolasi data.
          </Text>
        </View>
      ) : (
        missions.map((mission) => (
          <View key={mission.id} style={[common.card, { marginTop: 12 }]}>
            <View style={styles.between}>
              <Text style={{ fontWeight: "800", flex: 1, marginRight: 8 }}>{mission.title}</Text>
              <View
                style={[
                  styles.chip,
                  { backgroundColor: mission.status === "completed" ? colors.softGreen : "#FFFBEB" },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: mission.status === "completed" ? colors.success : colors.warning },
                  ]}
                >
                  {mission.status === "completed" ? "✓ Selesai" : "⏳ Pending"}
                </Text>
              </View>
            </View>
            <Text style={[styles.small, { marginTop: 8 }]}>
              {mission.reward_points} poin • {mission.id.slice(0, 8)} • user {mission.user_id.slice(0, 8)}
            </Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
              <Pressable
                onPress={() => void toggleStatus(mission)}
                style={[common.button, { flex: 1, paddingVertical: 10, backgroundColor: colors.success }]}
              >
                <Text style={common.buttonText}>
                  {mission.status === "pending" ? "Tandai Selesai" : "Buka Kembali"}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => confirmRemove(mission)}
                style={[common.button, { flex: 1, paddingVertical: 10, backgroundColor: colors.danger }]}
              >
                <Text style={common.buttonText}>Hapus</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}
