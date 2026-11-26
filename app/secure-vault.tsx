import { ScrollView } from "react-native";
import { Stack } from "expo-router";
import { common } from "@/constants/styles";
import SecureVaultDemo from "@/components/SecureVaultDemo";

/** Halaman demo Codelab 1 - diakses dari tab Profil. */
export default function SecureVaultScreen() {
  return (
    <ScrollView style={common.screen} contentContainerStyle={common.content}>
      <Stack.Screen options={{ title: "Brankas Terenkripsi", headerShown: true }} />
      <SecureVaultDemo />
    </ScrollView>
  );
}
