import { Feather } from "@expo/vector-icons";
import { Link, router } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

export default function Login() {
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [focusedInput, setFocusedInput] = useState<"email" | "password" | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);

  // Web 3D tilt (matching template's perspective card hover)
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [cardSize, setCardSize] = useState({ width: 380, height: 500 });

  // Animasi masuk kartu, logo, ambient glow, light beams, dan shimmer tombol
  const cardEnter = useRef(new Animated.Value(0)).current;
  const logoSpring = useRef(new Animated.Value(0)).current;
  const topGlowAnim = useRef(new Animated.Value(0)).current;
  const bottomGlowAnim = useRef(new Animated.Value(0)).current;
  const beamTop = useRef(new Animated.Value(0)).current;
  const beamRight = useRef(new Animated.Value(0)).current;
  const beamBottom = useRef(new Animated.Value(0)).current;
  const beamLeft = useRef(new Animated.Value(0)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  // Sembunyikan ikon mata bawaan Edge/Chrome di Web agar tidak tampil dobel
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const styleId = "movemate-hide-ms-reveal";
    if (document.getElementById(styleId)) return;
    const styleEl = document.createElement("style");
    styleEl.id = styleId;
    styleEl.textContent = `
      input::-ms-reveal,
      input::-ms-clear {
        display: none !important;
      }
      input:focus {
        outline: none !important;
      }
      input:-webkit-autofill,
      input:-webkit-autofill:hover,
      input:-webkit-autofill:focus {
        -webkit-text-fill-color: #ffffff !important;
        -webkit-box-shadow: 0 0 0px 1000px rgba(10, 19, 41, 0.92) inset !important;
        caret-color: #ffffff !important;
        transition: background-color 5000s ease-in-out 0s;
      }
    `;
    document.head.appendChild(styleEl);
  }, []);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(cardEnter, {
        toValue: 1,
        duration: 700,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(logoSpring, {
        toValue: 1,
        stiffness: 220,
        damping: 20,
        delay: 120,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();

    const createBreathLoop = (anim: Animated.Value, duration: number, delay = 0) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: duration / 2,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: duration / 2,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ])
      );

    const createBeamLoop = (anim: Animated.Value, initialDelay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(initialDelay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 2400,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.delay(1100),
        ])
      );

    const loops = [
      createBreathLoop(topGlowAnim, 7600, 0),
      createBreathLoop(bottomGlowAnim, 6200, 900),
      createBeamLoop(beamTop, 0),
      createBeamLoop(beamRight, 600),
      createBeamLoop(beamBottom, 1200),
      createBeamLoop(beamLeft, 1800),
      Animated.loop(
        Animated.sequence([
          Animated.timing(shimmerAnim, {
            toValue: 1,
            duration: 1600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(shimmerAnim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.delay(1800),
        ])
      ),
    ];

    loops.forEach((loop) => loop.start());
    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [
    cardEnter,
    logoSpring,
    topGlowAnim,
    bottomGlowAnim,
    beamTop,
    beamRight,
    beamBottom,
    beamLeft,
    shimmerAnim,
  ]);

  const handleLogin = async () => {
    if (loading) return;

    const cleanEmail = email.trim();
    setErrorMessage("");

    if (!cleanEmail) {
      setErrorMessage("Silakan masukkan alamat email Anda.");
      return;
    }
    if (!cleanEmail.includes("@")) {
      setErrorMessage("Format email tidak valid.");
      return;
    }
    if (!password) {
      setErrorMessage("Silakan masukkan kata sandi.");
      return;
    }

    setLoading(true);
    try {
      const res = await signIn(cleanEmail, password);
      if (!res.success) {
        setErrorMessage(res.message);
        if (Platform.OS !== "web") {
          Alert.alert("Login Gagal", res.message);
        }
        return;
      }

      if (res.role === "admin") {
        router.replace("/admin");
      } else {
        router.replace("/(tabs)/home");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = () => {
    const msg =
      "Hubungi admin MoveMate atau daftar akun baru jika lupa kata sandi Anda.";
    if (Platform.OS === "web") {
      setErrorMessage(msg);
    } else {
      Alert.alert("Lupa Kata Sandi", msg);
    }
  };

  // Interpolasi animasi
  const cardTranslateY = cardEnter.interpolate({
    inputRange: [0, 1],
    outputRange: [24, 0],
  });

  const topGlowOpacity = topGlowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.22, 0.42],
  });
  const topGlowScale = topGlowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.97, 1.04],
  });

  const bottomGlowOpacity = bottomGlowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.18, 0.36],
  });
  const bottomGlowScale = bottomGlowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.98, 1.08],
  });

  const beamW = Math.max(cardSize.width * 0.52, 140);
  const beamH = Math.max(cardSize.height * 0.48, 160);

  const topBeamX = beamTop.interpolate({
    inputRange: [0, 1],
    outputRange: [-beamW, cardSize.width + 20],
  });
  const rightBeamY = beamRight.interpolate({
    inputRange: [0, 1],
    outputRange: [-beamH, cardSize.height + 20],
  });
  const bottomBeamX = beamBottom.interpolate({
    inputRange: [0, 1],
    outputRange: [cardSize.width + 20, -beamW],
  });
  const leftBeamY = beamLeft.interpolate({
    inputRange: [0, 1],
    outputRange: [cardSize.height + 20, -beamH],
  });

  const shimmerX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-140, 420],
  });

  // Web pointer handlers untuk efek 3D tilt halus
  const webCardTiltProps =
    Platform.OS === "web"
      ? ({
          onMouseMove: (e: any) => {
            const rect = e.currentTarget?.getBoundingClientRect?.();
            if (!rect) return;
            const nx = (e.clientX - rect.left - rect.width / 2) / (rect.width / 2);
            const ny = (e.clientY - rect.top - rect.height / 2) / (rect.height / 2);
            setTilt({
              rx: Math.max(-7, Math.min(7, -ny * 7)),
              ry: Math.max(-7, Math.min(7, nx * 7)),
            });
          },
          onMouseLeave: () => setTilt({ rx: 0, ry: 0 }),
        } as Record<string, unknown>)
      : {};

  const webTiltStyle =
    Platform.OS === "web"
      ? ({
          transform: [
            { perspective: 1400 },
            { rotateX: `${tilt.rx.toFixed(2)}deg` },
            { rotateY: `${tilt.ry.toFixed(2)}deg` },
          ],
          transition: "transform 180ms ease-out",
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      {/* Latar Gradasi Biru-Hitam + Radial Ambient Glow */}
      <View pointerEvents="none" style={s.bgLayer}>
        {/* Gradasi dasar vertikal biru -> navy -> hitam */}
        <View style={s.baseGradient} />

        {/* Glow biru bagian atas (pulsing halus) */}
        <Animated.View
          style={[
            s.topRadialGlow,
            {
              opacity: topGlowOpacity,
              transform: [{ scale: topGlowScale }],
            },
          ]}
        />
        <View style={s.topSecondaryGlow} />

        {/* Glow biru elektrik bagian bawah */}
        <Animated.View
          style={[
            s.bottomRadialGlow,
            {
              opacity: bottomGlowOpacity,
              transform: [{ scale: bottomGlowScale }],
            },
          ]}
        />

        {/* Ambient spot kiri & kanan */}
        <View style={s.leftAmbientSpot} />
        <View style={s.rightAmbientSpot} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            s.scrollContent,
            {
              paddingTop: Math.max(insets.top, 20) + 16,
              paddingBottom: Math.max(insets.bottom, 20) + 24,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            style={[
              s.cardOuterWrap,
              {
                opacity: cardEnter,
                transform: [{ translateY: cardTranslateY }],
              },
            ]}
          >
            {/* Wrapper 3D tilt (Web) */}
            <View
              {...webCardTiltProps}
              style={[s.cardFrame, webTiltStyle]}
              onLayout={(e) => {
                const { width, height } = e.nativeEvent.layout;
                if (width > 0 && height > 0) {
                  setCardSize({ width, height });
                }
              }}
            >
              {/* Soft outer blue aura behind card */}
              <View pointerEvents="none" style={s.cardOuterGlow} />

              {/* Traveling Light Beams di 4 sisi bingkai kartu */}
              <View pointerEvents="none" style={s.beamTrack}>
                {/* Top beam */}
                <Animated.View
                  style={[
                    s.beamHorizontal,
                    {
                      top: 0,
                      width: beamW,
                      transform: [{ translateX: topBeamX }],
                    },
                  ]}
                />
                {/* Right beam */}
                <Animated.View
                  style={[
                    s.beamVertical,
                    {
                      right: 0,
                      height: beamH,
                      transform: [{ translateY: rightBeamY }],
                    },
                  ]}
                />
                {/* Bottom beam */}
                <Animated.View
                  style={[
                    s.beamHorizontal,
                    {
                      bottom: 0,
                      width: beamW,
                      transform: [{ translateX: bottomBeamX }],
                    },
                  ]}
                />
                {/* Left beam */}
                <Animated.View
                  style={[
                    s.beamVertical,
                    {
                      left: 0,
                      height: beamH,
                      transform: [{ translateY: leftBeamY }],
                    },
                  ]}
                />

                {/* Corner sparks */}
                <View style={[s.cornerSpark, { top: 0, left: 0 }]} />
                <View style={[s.cornerSpark, { top: 0, right: 0 }]} />
                <View style={[s.cornerSpark, { bottom: 0, right: 0 }]} />
                <View style={[s.cornerSpark, { bottom: 0, left: 0 }]} />
              </View>

              {/* Kartu Glassmorphism Gelap */}
              <View style={s.glassCard}>
                {/* Garis kilau tipis atas kartu */}
                <View pointerEvents="none" style={s.cardTopSheen} />

                {/* Logo & Header */}
                <View style={s.headerBlock}>
                  <Animated.View
                    style={[
                      s.logoBadge,
                      {
                        opacity: logoSpring,
                        transform: [
                          {
                            scale: logoSpring.interpolate({
                              inputRange: [0, 1],
                              outputRange: [0.55, 1],
                            }),
                          },
                        ],
                      },
                    ]}
                  >
                    <View style={s.logoInnerGlow} />
                    <Text style={s.logoMonogram}>MM</Text>
                  </Animated.View>

                  <Text style={s.title}>Selamat Datang</Text>
                  <Text style={s.subtitle}>
                    Masuk untuk melanjutkan ke MoveMate
                  </Text>
                </View>

                {/* Pesan Error */}
                {errorMessage ? (
                  <View style={s.errorBox}>
                    <Feather name="alert-circle" size={16} color="#FCA5A5" />
                    <Text style={s.errorText}>{errorMessage}</Text>
                  </View>
                ) : null}

                {/* Input Email */}
                <View style={s.inputsGroup}>
                  <View
                    style={[
                      s.inputShell,
                      focusedInput === "email" && s.inputShellFocused,
                    ]}
                  >
                    <Feather
                      name="mail"
                      size={17}
                      color={
                        focusedInput === "email"
                          ? "#FFFFFF"
                          : "rgba(255,255,255,0.42)"
                      }
                      style={s.inputIconLeft}
                    />
                    <TextInput
                      style={s.inputField}
                      placeholder="Alamat email"
                      placeholderTextColor="rgba(255,255,255,0.34)"
                      value={email}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!loading}
                      returnKeyType="next"
                      onFocus={() => setFocusedInput("email")}
                      onBlur={() => setFocusedInput(null)}
                      onChangeText={(val) => {
                        setEmail(val);
                        if (errorMessage) setErrorMessage("");
                      }}
                    />
                  </View>

                  {/* Input Password */}
                  <View
                    style={[
                      s.inputShell,
                      focusedInput === "password" && s.inputShellFocused,
                    ]}
                  >
                    <Feather
                      name="lock"
                      size={17}
                      color={
                        focusedInput === "password"
                          ? "#FFFFFF"
                          : "rgba(255,255,255,0.42)"
                      }
                      style={s.inputIconLeft}
                    />
                    <TextInput
                      style={[s.inputField, { paddingRight: 42 }]}
                      placeholder="Kata sandi"
                      placeholderTextColor="rgba(255,255,255,0.34)"
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!loading}
                      returnKeyType="done"
                      onSubmitEditing={() => void handleLogin()}
                      onFocus={() => setFocusedInput("password")}
                      onBlur={() => setFocusedInput(null)}
                      value={password}
                      onChangeText={(val) => {
                        setPassword(val);
                        if (errorMessage) setErrorMessage("");
                      }}
                    />
                    <Pressable
                      onPress={() => setShowPassword((prev) => !prev)}
                      hitSlop={10}
                      style={s.eyeBtn}
                      accessibilityLabel="Tampilkan atau sembunyikan kata sandi"
                    >
                      <Feather
                        name={showPassword ? "eye" : "eye-off"}
                        size={17}
                        color={
                          showPassword
                            ? "#93C5FD"
                            : "rgba(255,255,255,0.45)"
                        }
                      />
                    </Pressable>
                  </View>
                </View>

                {/* Ingat saya & Lupa kata sandi */}
                <View style={s.metaRow}>
                  <Pressable
                    onPress={() => setRememberMe((prev) => !prev)}
                    style={s.rememberRow}
                    hitSlop={6}
                  >
                    <View
                      style={[
                        s.checkbox,
                        rememberMe && s.checkboxChecked,
                      ]}
                    >
                      {rememberMe && (
                        <Feather name="check" size={11} color="#020617" />
                      )}
                    </View>
                    <Text style={s.rememberText}>Ingat saya</Text>
                  </Pressable>

                  <Pressable onPress={handleForgotPassword} hitSlop={6}>
                    <Text style={s.forgotText}>Lupa kata sandi?</Text>
                  </Pressable>
                </View>

                {/* Tombol Utama Masuk (Putih Kontras + Shimmer) */}
                <Animated.View
                  style={{
                    marginTop: 22,
                    transform: [{ scale: buttonScale }],
                  }}
                >
                  <Pressable
                    onPress={() => void handleLogin()}
                    onPressIn={() => {
                      Animated.spring(buttonScale, {
                        toValue: 0.97,
                        stiffness: 400,
                        damping: 26,
                        useNativeDriver: USE_NATIVE_DRIVER,
                      }).start();
                    }}
                    onPressOut={() => {
                      Animated.spring(buttonScale, {
                        toValue: 1,
                        stiffness: 400,
                        damping: 26,
                        useNativeDriver: USE_NATIVE_DRIVER,
                      }).start();
                    }}
                    disabled={loading}
                    style={[
                      s.primaryButton,
                      loading && { opacity: 0.8 },
                    ]}
                  >
                    {/* Shimmer sweep */}
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        s.buttonShimmer,
                        {
                          transform: [
                            { translateX: shimmerX },
                            { skewX: "-20deg" },
                          ],
                        },
                      ]}
                    />

                    {loading ? (
                      <ActivityIndicator size="small" color="#020617" />
                    ) : (
                      <View style={s.buttonContent}>
                        <Text style={s.primaryButtonText}>Masuk</Text>
                        <Feather
                          name="arrow-right"
                          size={15}
                          color="#020617"
                        />
                      </View>
                    )}
                  </Pressable>
                </Animated.View>

                {/* Pembatas Minimal "atau" */}
                <View style={s.dividerRow}>
                  <View style={s.dividerLine} />
                  <Text style={s.dividerText}>atau</Text>
                  <View style={s.dividerLine} />
                </View>

                {/* Tombol Glass Sekunder -> Daftar Akun Baru */}
                <Pressable
                  onPress={() => router.push("/register")}
                  disabled={loading}
                  style={({ pressed }) => [
                    s.secondaryGlassBtn,
                    pressed && { backgroundColor: "rgba(255,255,255,0.10)" },
                  ]}
                >
                  <Feather
                    name="user-plus"
                    size={15}
                    color="rgba(255,255,255,0.85)"
                  />
                  <Text style={s.secondaryGlassBtnText}>
                    Daftar Akun MoveMate
                  </Text>
                </Pressable>

                {/* Footer Link Daftar */}
                <View style={s.footerRow}>
                  <Text style={s.footerMuted}>Belum punya akun? </Text>
                  <Link href="/register" asChild>
                    <Pressable hitSlop={6}>
                      <Text style={s.footerLink}>Daftar</Text>
                    </Pressable>
                  </Link>
                </View>
              </View>
            </View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#020617",
  },
  bgLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
  },
  baseGradient: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#030B1E",
    ...(Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(180deg, rgba(37, 99, 235, 0.44) 0%, rgba(29, 78, 216, 0.34) 42%, #020617 100%)",
        } as unknown as ViewStyle)
      : {}),
  },
  topRadialGlow: {
    position: "absolute",
    top: -170,
    alignSelf: "center",
    width: 620,
    height: 400,
    borderRadius: 310,
    backgroundColor: "rgba(59, 130, 246, 0.32)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(80px)",
        } as unknown as ViewStyle)
      : {}),
  },
  topSecondaryGlow: {
    position: "absolute",
    top: -110,
    alignSelf: "center",
    width: 420,
    height: 260,
    borderRadius: 210,
    backgroundColor: "rgba(96, 165, 250, 0.18)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(60px)",
        } as unknown as ViewStyle)
      : {}),
  },
  bottomRadialGlow: {
    position: "absolute",
    bottom: -240,
    alignSelf: "center",
    width: 560,
    height: 460,
    borderRadius: 280,
    backgroundColor: "rgba(37, 99, 235, 0.28)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(75px)",
        } as unknown as ViewStyle)
      : {}),
  },
  leftAmbientSpot: {
    position: "absolute",
    left: -90,
    top: "24%",
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: "rgba(147, 197, 253, 0.08)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(90px)",
        } as unknown as ViewStyle)
      : {}),
  },
  rightAmbientSpot: {
    position: "absolute",
    right: -90,
    bottom: "20%",
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: "rgba(56, 189, 248, 0.08)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(90px)",
        } as unknown as ViewStyle)
      : {}),
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  cardOuterWrap: {
    width: "100%",
    maxWidth: 396,
  },
  cardFrame: {
    position: "relative",
    borderRadius: 22,
    padding: 1.5,
  },
  cardOuterGlow: {
    position: "absolute",
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderRadius: 26,
    backgroundColor: "rgba(59, 130, 246, 0.14)",
    ...(Platform.OS === "web"
      ? ({
          filter: "blur(18px)",
        } as unknown as ViewStyle)
      : {}),
  },
  beamTrack: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 22,
    overflow: "hidden",
  },
  beamHorizontal: {
    position: "absolute",
    left: 0,
    height: 2.5,
    backgroundColor: "rgba(191, 219, 254, 0.85)",
    borderRadius: 999,
    ...(Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(90deg, transparent, #93C5FD, #FFFFFF, #93C5FD, transparent)",
          backgroundColor: "transparent",
          filter: "blur(1px)",
        } as unknown as ViewStyle)
      : {}),
  },
  beamVertical: {
    position: "absolute",
    top: 0,
    width: 2.5,
    backgroundColor: "rgba(191, 219, 254, 0.85)",
    borderRadius: 999,
    ...(Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(180deg, transparent, #93C5FD, #FFFFFF, #93C5FD, transparent)",
          backgroundColor: "transparent",
          filter: "blur(1px)",
        } as unknown as ViewStyle)
      : {}),
  },
  cornerSpark: {
    position: "absolute",
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(191, 219, 254, 0.45)",
  },
  glassCard: {
    position: "relative",
    backgroundColor: "rgba(5, 11, 26, 0.76)",
    borderRadius: 21,
    paddingHorizontal: 24,
    paddingVertical: 28,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.48,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
    ...(Platform.OS === "web"
      ? ({
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          boxShadow: "0 24px 60px rgba(2, 6, 23, 0.72)",
        } as unknown as ViewStyle)
      : {}),
  },
  cardTopSheen: {
    position: "absolute",
    top: 0,
    left: 24,
    right: 24,
    height: 1,
    backgroundColor: "rgba(191, 219, 254, 0.25)",
  },
  headerBlock: {
    alignItems: "center",
    marginBottom: 22,
  },
  logoBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.28)",
    backgroundColor: "rgba(37, 99, 235, 0.24)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginBottom: 12,
  },
  logoInnerGlow: {
    position: "absolute",
    top: -6,
    left: -6,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  logoMonogram: {
    fontSize: 16,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12.5,
    color: "rgba(255, 255, 255, 0.58)",
    marginTop: 4,
    textAlign: "center",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(248, 113, 113, 0.38)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    color: "#FECACA",
    fontSize: 12.5,
    fontWeight: "600",
    lineHeight: 17,
  },
  inputsGroup: {
    gap: 12,
  },
  inputShell: {
    flexDirection: "row",
    alignItems: "center",
    height: 46,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    paddingHorizontal: 13,
  },
  inputShellFocused: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderColor: "rgba(96, 165, 250, 0.62)",
  },
  inputIconLeft: {
    marginRight: 10,
  },
  inputField: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    height: "100%",
    paddingVertical: 0,
  },
  eyeBtn: {
    position: "absolute",
    right: 12,
    padding: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
  },
  rememberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  checkbox: {
    width: 17,
    height: 17,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.25)",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  rememberText: {
    fontSize: 12,
    color: "rgba(255, 255, 255, 0.62)",
    fontWeight: "500",
  },
  forgotText: {
    fontSize: 12,
    color: "rgba(147, 197, 253, 0.82)",
    fontWeight: "600",
  },
  primaryButton: {
    height: 45,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#60A5FA",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  buttonShimmer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 90,
    backgroundColor: "rgba(59, 130, 246, 0.14)",
  },
  buttonContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  primaryButtonText: {
    color: "#020617",
    fontSize: 14.5,
    fontWeight: "800",
    letterSpacing: 0.1,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 18,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  dividerText: {
    marginHorizontal: 12,
    fontSize: 11.5,
    color: "rgba(255, 255, 255, 0.42)",
    fontWeight: "500",
  },
  secondaryGlassBtn: {
    height: 43,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryGlassBtnText: {
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 13,
    fontWeight: "600",
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 18,
  },
  footerMuted: {
    fontSize: 12.5,
    color: "rgba(255, 255, 255, 0.56)",
  },
  footerLink: {
    fontSize: 12.5,
    color: "#FFFFFF",
    fontWeight: "700",
  },
});
