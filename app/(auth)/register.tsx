import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Logo from "@/components/Logo";
import { common, colors } from "@/constants/styles";
import { useAuth } from "@/context/AuthContext";

export default function Register() {
  const { signUp, isConfigured } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return; // cegah submit ganda

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();
    setErrorMessage("");

    if (!cleanName) {
      setErrorMessage("Nama lengkap wajib diisi.");
      return;
    }
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMessage("Format email tidak valid (contoh: nama@domain.com).");
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/\D/g, "").length < 8) {
      setErrorMessage("Nomor HP minimal 8 digit angka.");
      return;
    }
    if (password.length < 6) {
      setErrorMessage("Kata sandi minimal 6 karakter.");
      return;
    }

    setLoading(true);
    try {
      // Nama & nomor HP dikirim sebagai metadata Supabase (user_metadata).
      const res = await signUp(cleanEmail, password, {
        name: cleanName,
        full_name: cleanName,
        phone: cleanPhone,
      });

      if (!res.success) {
        setErrorMessage(res.message);
        Alert.alert("Registrasi Gagal", res.message);
        return;
      }

      if (res.message.includes("Verifikasi email")) {
        Alert.alert("Sukses", res.message, [
          {
            text: "OK",
            onPress: () => router.replace("/login"),
          },
        ]);
      } else {
        router.replace("/(tabs)/home");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60 }} style={common.screen}>
      <Logo />
      <Text style={[common.title, { marginTop: 30 }]}>Buat akun MoveMate</Text>
      <Text style={common.subtitle}>Daftar akun baru untuk mulai memesan jasa pindahan.</Text>

      {!isConfigured && (
        <View
          style={{
            marginTop: 16,
            padding: 12,
            borderRadius: 10,
            backgroundColor: "#FFFBEB",
            borderWidth: 1,
            borderColor: "#FDE68A",
          }}
        >
          <Text style={{ fontSize: 12, color: "#92400E" }}>
            Mode simulasi: pendaftaran akun asli membutuhkan Supabase. Isi file .env lalu restart Expo.
          </Text>
        </View>
      )}

      {errorMessage ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#FEE2E2",
            borderColor: "#EF4444",
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginTop: 18,
          }}
        >
          <Ionicons name="alert-circle" size={22} color="#DC2626" />
          <Text style={{ color: "#DC2626", fontWeight: "700", marginLeft: 8, flex: 1, fontSize: 13 }}>
            {errorMessage}
          </Text>
        </View>
      ) : null}

      <View style={{ marginTop: 20 }}>
        <Text style={{ fontWeight: "700" }}>Nama Lengkap</Text>
        <TextInput
          style={common.input}
          placeholder="Budi Santoso"
          placeholderTextColor="#94A3B8"
          value={name}
          editable={!loading}
          autoCorrect={false}
          onChangeText={(val) => {
            setName(val);
            if (errorMessage) setErrorMessage("");
          }}
        />
      </View>

      <View style={{ marginTop: 16 }}>
        <Text style={{ fontWeight: "700" }}>Email</Text>
        <TextInput
          style={common.input}
          placeholder="budi@email.com"
          placeholderTextColor="#94A3B8"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          editable={!loading}
          value={email}
          onChangeText={(val) => {
            setEmail(val);
            if (errorMessage) setErrorMessage("");
          }}
        />
      </View>

      <View style={{ marginTop: 16 }}>
        <Text style={{ fontWeight: "700" }}>Nomor HP</Text>
        <TextInput
          style={common.input}
          placeholder="081234567890"
          placeholderTextColor="#94A3B8"
          keyboardType="phone-pad"
          editable={!loading}
          value={phone}
          onChangeText={(val) => {
            setPhone(val);
            if (errorMessage) setErrorMessage("");
          }}
        />
      </View>

      <View style={{ marginTop: 16 }}>
        <Text style={{ fontWeight: "700" }}>Password</Text>
        <View style={{ position: "relative", justifyContent: "center" }}>
          <TextInput
            style={[common.input, { paddingRight: 45 }]}
            placeholder="Minimal 6 karakter"
            placeholderTextColor="#94A3B8"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!loading}
            value={password}
            onChangeText={(val) => {
              setPassword(val);
              if (errorMessage) setErrorMessage("");
            }}
          />
          <Pressable
            onPress={() => setShowPassword((prev) => !prev)}
            style={{ position: "absolute", right: 12, top: 12, padding: 4 }}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={colors.muted}
            />
          </Pressable>
        </View>
      </View>

      <Pressable
        style={[common.button, { marginTop: 26, opacity: loading ? 0.7 : 1 }]}
        disabled={loading}
        onPress={submit}
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={common.buttonText}>Daftar sebagai pengguna baru</Text>
        )}
      </Pressable>

      <Pressable onPress={() => router.back()} style={{ alignItems: "center", marginTop: 18 }}>
        <Text style={{ color: "#2563EB", fontWeight: "700" }}>
          Sudah punya akun? Kembali ke Login
        </Text>
      </Pressable>
    </ScrollView>
  );
}
