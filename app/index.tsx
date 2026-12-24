import { ActivityIndicator, View } from "react-native";
import { colors } from "@/constants/styles";
import { supabaseUrl } from "@/lib/supabase";

export default function Index() {
  // Verifikasi Codelab 2: URL cloud tampil di console tanpa error.
  console.log("Supabase URL:", supabaseUrl || "MODE SIMULASI (.env belum diisi)");

  // Pengalihan awal ditangani satu pintu oleh RouteGuard di app/_layout.tsx
  // agar tidak terjadi double-redirect saat boot di Web maupun Native.
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#F8FAFC",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}
