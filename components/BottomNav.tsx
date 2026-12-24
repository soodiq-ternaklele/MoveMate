import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Tabs } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@/constants/styles";

type FeatherIconName = React.ComponentProps<typeof Feather>["name"];

export interface NavBarItemConfig {
  name: string;
  label: string;
  icon: FeatherIconName;
  labelWidth: number;
}

const MOVEMATE_NAV_ITEMS: NavBarItemConfig[] = [
  { name: "home", label: "Beranda", icon: "home", labelWidth: 58 },
  { name: "pesan", label: "Pesan", icon: "package", labelWidth: 46 },
  { name: "orders", label: "Pesanan", icon: "file-text", labelWidth: 58 },
  { name: "push", label: "Notifikasi", icon: "bell", labelWidth: 64 },
  { name: "profile", label: "Profil", icon: "user", labelWidth: 42 },
];

interface NavPillButtonProps {
  item: NavBarItemConfig;
  isActive: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

function NavPillButton({
  item,
  isActive,
  onPress,
  onLongPress,
}: NavPillButtonProps) {
  const expandAnim = useRef(new Animated.Value(isActive ? 1 : 0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(expandAnim, {
      toValue: isActive ? 1 : 0,
      stiffness: 350,
      damping: 32,
      mass: 1,
      useNativeDriver: false,
    }).start();
  }, [isActive, expandAnim]);

  const animatedWidth = expandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, item.labelWidth],
  });

  const animatedMarginLeft = expandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 7],
  });

  const animatedOpacity = expandAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, 1],
  });

  const animatedBg = expandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(37, 99, 235, 0)", "rgba(37, 99, 235, 0.11)"],
  });

  const handlePressIn = () => {
    Animated.spring(pressScale, {
      toValue: 0.95,
      stiffness: 420,
      damping: 26,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressScale, {
      toValue: 1,
      stiffness: 420,
      damping: 26,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  };

  const handlePress = () => {
    if (Platform.OS !== "web" && !isActive) {
      void Haptics.selectionAsync().catch(() => {});
    }
    onPress();
  };

  return (
    <Animated.View style={{ transform: [{ scale: pressScale }] }}>
      <Pressable
        onPress={handlePress}
        onLongPress={onLongPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={item.label}
      >
        <Animated.View style={[s.tabBtn, { backgroundColor: animatedBg }]}>
          <Feather
            name={item.icon}
            size={20}
            color={isActive ? colors.primary : "#64748B"}
          />

          <Animated.View
            style={[
              s.labelWrap,
              {
                width: animatedWidth,
                marginLeft: animatedMarginLeft,
                opacity: animatedOpacity,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="clip"
              style={[
                s.labelText,
                { color: isActive ? colors.primary : "#64748B" },
              ]}
            >
              {item.label}
            </Text>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

export interface BottomNavBarProps {
  items?: NavBarItemConfig[];
  activeIndex: number;
  onSelect: (index: number, item: NavBarItemConfig) => void;
  onLongSelect?: (index: number, item: NavBarItemConfig) => void;
  stickyBottom?: boolean;
  style?: ViewStyle;
}

/**
 * Reusable floating pill BottomNavBar (adaptasi template Framer Motion ke React Native).
 * Aktif: pill berlatar primary/10 dengan label yang membuka halus memakai spring.
 */
export function BottomNavBar({
  items = MOVEMATE_NAV_ITEMS,
  activeIndex,
  onSelect,
  onLongSelect,
  stickyBottom = true,
  style,
}: BottomNavBarProps) {
  const insets = useSafeAreaInsets();
  const mountAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(mountAnim, {
      toValue: 1,
      stiffness: 300,
      damping: 26,
      mass: 1,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [mountAnim]);

  const containerScale = mountAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  const bottomOffset = Math.max(insets.bottom, 10) + 10;

  const pill = (
    <Animated.View
      accessibilityRole="tablist"
      style={[
        s.navPill,
        {
          opacity: mountAnim,
          transform: [{ scale: containerScale }],
        },
        style,
      ]}
    >
      {items.map((item, idx) => (
        <NavPillButton
          key={item.name}
          item={item}
          isActive={activeIndex === idx}
          onPress={() => onSelect(idx, item)}
          onLongPress={() => onLongSelect?.(idx, item)}
        />
      ))}
    </Animated.View>
  );

  if (!stickyBottom) {
    return pill;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[s.floatingAnchor, { bottom: bottomOffset }]}
    >
      {pill}
    </View>
  );
}

/**
 * Integrasi Expo Router Tabs dengan BottomNavBar floating pill kustom.
 */
export default function BottomNav() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
      }}
      tabBar={({ state, emitter, navigateToTab }) => {
        const currentRouteName = state.routes[state.index]?.name;
        const activeIndex = Math.max(
          0,
          MOVEMATE_NAV_ITEMS.findIndex((item) => item.name === currentRouteName)
        );

        return (
          <BottomNavBar
            items={MOVEMATE_NAV_ITEMS}
            activeIndex={activeIndex}
            stickyBottom
            onSelect={(_idx, item) => {
              const targetRoute = state.routes.find(
                (r) => r.name === item.name
              );
              if (!targetRoute) return;

              const isFocused =
                state.routes[state.index]?.key === targetRoute.key;
              const event = emitter.emit({
                type: "tabPress",
                target: targetRoute.key,
                canPreventDefault: true,
              });

              if (!isFocused && !event.defaultPrevented) {
                navigateToTab(targetRoute.key);
              }
            }}
            onLongSelect={(_idx, item) => {
              const targetRoute = state.routes.find(
                (r) => r.name === item.name
              );
              if (!targetRoute) return;
              emitter.emit({
                type: "tabLongPress",
                target: targetRoute.key,
              });
            }}
          />
        );
      }}
    >
      {/* Urutan sesuai sortRoutesWithInitial Expo Router 58 (panjang nama rute) agar tidak memicu ROUTE_NAMES_CHANGED;
          urutan tampilan tombol navbar tetap mengikuti MOVEMATE_NAV_ITEMS di atas. */}
      <Tabs.Screen name="home" options={{ title: "Beranda" }} />
      <Tabs.Screen name="push" options={{ title: "Notifikasi" }} />
      <Tabs.Screen name="pesan" options={{ title: "Pesan" }} />
      <Tabs.Screen name="orders" options={{ title: "Pesanan" }} />
      <Tabs.Screen name="profile" options={{ title: "Profil" }} />
    </Tabs>
  );
}

const s = StyleSheet.create({
  floatingAnchor: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 50,
  },
  navPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 6,
    height: 54,
    gap: 3,
    minWidth: 306,
    maxWidth: "94%",
    shadowColor: "#0F172A",
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
    ...(Platform.OS === "web"
      ? ({
          boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12)",
        } as unknown as ViewStyle)
      : {}),
  },
  tabBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    height: 40,
    minWidth: 42,
    paddingHorizontal: 11,
  },
  labelWrap: {
    overflow: "hidden",
    justifyContent: "center",
  },
  labelText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
});
