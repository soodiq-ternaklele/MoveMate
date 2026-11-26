import { Redirect } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { ActivityIndicator, View } from "react-native";
import { supabaseUrl } from "@/lib/supabase";

export default function Index() {
  const { user, loading } = useAuth();

  // Verifikasi Codelab 2: URL cloud tampil di console tanpa error.
  console.log("Supabase URL:", supabaseUrl || "MODE SIMULASI (.env belum diisi)");

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  return <Redirect href={user ? "/home" : "/login"} />;
}
