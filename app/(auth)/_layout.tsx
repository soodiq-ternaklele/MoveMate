import { Stack } from "expo-router";

/** Grup rute publik: /login dan /register (URL tetap tanpa "(auth)"). */
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
