import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { Platform } from "react-native";

/* ------------------------------------------------------------------ */
/* Layanan Pencarian Lokasi & Reverse Geocoding Rinci (Gaya Grab/Gojek) */
/* ------------------------------------------------------------------ */

export type MapPoint = {
  address: string;
  title?: string;
  subtitle?: string;
  district?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  latitude: number;
  longitude: number;
};

export interface PlaceSearchResult extends MapPoint {
  id: string;
  title: string;
  subtitle: string;
  distanceKm?: number;
  category?: string;
}

export type CurrentLocationResult =
  | { ok: true; point: MapPoint }
  | { ok: false; code: "PERMISSION_DENIED" | "UNAVAILABLE"; message: string };

const RECENT_LOCATIONS_KEY = "movemate_recent_locations_v1";
const HEADERS = {
  Accept: "application/json",
  "Accept-Language": "id,en;q=0.8",
  "User-Agent": "MoveMateApp/1.0 (mobile-app)",
};

function isInIndonesia(lat: number, lon: number): boolean {
  return lat >= -11.5 && lat <= 6.5 && lon >= 94.5 && lon <= 141.5;
}

export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceLabel(km?: number): string | undefined {
  if (km === undefined || !Number.isFinite(km)) return undefined;
  if (km < 1) return `${Math.max(50, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

function uniqueParts(parts: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = (part ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function formatNominatimPlace(
  item: any,
  near?: { latitude: number; longitude: number } | null
): PlaceSearchResult | null {
  const lat = Number(item?.lat);
  const lon = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const addr = item?.address ?? {};
  const roadWithNo = [addr.road, addr.house_number].filter(Boolean).join(" ");
  const landmark =
    item?.name ||
    addr.amenity ||
    addr.building ||
    addr.shop ||
    addr.tourism ||
    addr.leisure ||
    addr.office ||
    addr.railway ||
    addr.aeroway ||
    addr.residential ||
    addr.neighbourhood;

  const village =
    addr.village ||
    addr.suburb ||
    addr.quarter ||
    addr.hamlet ||
    addr.neighbourhood;
  const district = addr.city_district || addr.municipality;
  const city = addr.city || addr.town || addr.county || addr.regency;
  const region = addr.state || addr.region;
  const postalCode = addr.postcode;

  const title =
    (landmark && landmark.trim()) ||
    roadWithNo ||
    village ||
    district ||
    city ||
    String(item?.display_name ?? "").split(",")[0]?.trim() ||
    "Lokasi Terpilih";

  const subtitleParts = uniqueParts([
    roadWithNo && roadWithNo.toLowerCase() !== title.toLowerCase()
      ? roadWithNo
      : undefined,
    village && village.toLowerCase() !== title.toLowerCase()
      ? village
      : undefined,
    district ? (district.toLowerCase().startsWith("kec") ? district : `Kec. ${district}`) : undefined,
    city,
    region,
    postalCode,
  ]);

  const subtitle =
    subtitleParts.join(", ") ||
    String(item?.display_name ?? `${lat.toFixed(5)}, ${lon.toFixed(5)}`);

  const address = uniqueParts([title, ...subtitleParts]).join(", ");

  return {
    id: `nom-${item.place_id ?? `${lat.toFixed(5)}-${lon.toFixed(5)}`}`,
    title,
    subtitle,
    address,
    district: district || village,
    city,
    region,
    postalCode,
    latitude: lat,
    longitude: lon,
    distanceKm: near
      ? calculateDistanceKm(near.latitude, near.longitude, lat, lon)
      : undefined,
    category: item?.type || item?.category,
  };
}

function formatPhotonFeature(
  feature: any,
  near?: { latitude: number; longitude: number } | null
): PlaceSearchResult | null {
  const coords = feature?.geometry?.coordinates;
  const props = feature?.properties ?? {};
  const lon = Number(coords?.[0]);
  const lat = Number(coords?.[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const isId =
    String(props.countrycode ?? "").toUpperCase() === "ID" ||
    isInIndonesia(lat, lon);
  if (!isId) return null;

  const streetLine = [props.street, props.housenumber]
    .filter(Boolean)
    .join(" ");
  const title =
    (props.name && String(props.name).trim()) ||
    streetLine ||
    props.district ||
    props.locality ||
    props.city ||
    "Lokasi";

  const subtitleParts = uniqueParts([
    streetLine && streetLine.toLowerCase() !== title.toLowerCase()
      ? streetLine
      : undefined,
    props.locality && String(props.locality).toLowerCase() !== title.toLowerCase()
      ? props.locality
      : undefined,
    props.district && String(props.district).toLowerCase() !== title.toLowerCase()
      ? props.district
      : undefined,
    props.city || props.county,
    props.state,
    props.postcode,
  ]);

  const subtitle =
    subtitleParts.join(", ") || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const address = uniqueParts([title, ...subtitleParts]).join(", ");

  return {
    id: `ph-${props.osm_id ?? `${lat.toFixed(5)}-${lon.toFixed(5)}`}-${title}`,
    title,
    subtitle,
    address,
    district: props.district || props.locality,
    city: props.city || props.county,
    region: props.state,
    postalCode: props.postcode,
    latitude: lat,
    longitude: lon,
    distanceKm: near
      ? calculateDistanceKm(near.latitude, near.longitude, lat, lon)
      : undefined,
    category: props.osm_value || props.osm_key,
  };
}

/**
 * Pencarian tempat gaya Grab/Gojek (autocomplete cepat + hasil administratif Indonesia yang rinci).
 * Menggabungkan Photon (cepat & bias lokasi terdekat) dan Nominatim (rinci hingga kelurahan/kecamatan).
 */
export async function searchIndonesianPlaces(
  rawQuery: string,
  near?: { latitude: number; longitude: number } | null,
  signal?: AbortSignal
): Promise<PlaceSearchResult[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];

  const photonParams = new URLSearchParams({
    q: query,
    limit: "10",
  });
  if (near) {
    photonParams.set("lat", String(near.latitude));
    photonParams.set("lon", String(near.longitude));
  }

  const nominatimParams = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "id",
    limit: "8",
    "accept-language": "id",
  });

  const [photonRes, nomRes] = await Promise.allSettled([
    fetch(`https://photon.komoot.io/api/?${photonParams.toString()}`, {
      headers: HEADERS,
      signal,
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://nominatim.openstreetmap.org/search?${nominatimParams.toString()}`,
      {
        headers: HEADERS,
        signal,
      }
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  const combined: PlaceSearchResult[] = [];

  // Utamakan Nominatim karena detail kelurahan/kecamatan/kota Indonesia lebih rinci,
  // lalu lengkapi dengan Photon yang lebih kuat untuk nama tempat & autocomplete parsial.
  if (nomRes.status === "fulfilled" && Array.isArray(nomRes.value)) {
    for (const item of nomRes.value) {
      const parsed = formatNominatimPlace(item, near);
      if (parsed) combined.push(parsed);
    }
  }

  if (
    photonRes.status === "fulfilled" &&
    Array.isArray(photonRes.value?.features)
  ) {
    for (const feature of photonRes.value.features) {
      const parsed = formatPhotonFeature(feature, near);
      if (parsed) combined.push(parsed);
    }
  }

  // Deduplikasi berdasarkan kedekatan koordinat (~100m) + judul
  const deduped: PlaceSearchResult[] = [];
  const seenKeys = new Set<string>();
  for (const item of combined) {
    const key = `${item.title.toLowerCase()}|${item.latitude.toFixed(3)}|${item.longitude.toFixed(3)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(item);
  }

  // Urutkan sedikit lebih dekat jika user punya GPS dan jarak tersedia
  if (near) {
    deduped.sort((a, b) => {
      const da = a.distanceKm ?? 99999;
      const db = b.distanceKm ?? 99999;
      // Tempat dalam radius 40 km diprioritaskan di atas tempat luar kota
      const aLocal = da <= 40 ? 0 : 1;
      const bLocal = db <= 40 ? 0 : 1;
      if (aLocal !== bLocal) return aLocal - bLocal;
      return da - db;
    });
  }

  return deduped.slice(0, 10);
}

/**
 * Reverse geocoding rinci (Nama Tempat / Jalan, Kelurahan/Desa, Kecamatan, Kota/Kabupaten, Provinsi, Kode Pos).
 * Memakai Nominatim zoom=18 terlebih dulu agar alamat selalu lengkap & tidak mentah koordinat,
 * dengan fallback ke expo-location native jika offline.
 */
export async function reverseGeocodeDetailed(
  latitude: number,
  longitude: number
): Promise<MapPoint> {
  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      addressdetails: "1",
      zoom: "18",
      lat: String(latitude),
      lon: String(longitude),
      "accept-language": "id",
    });

    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
      { headers: HEADERS }
    );

    if (response.ok) {
      const json = await response.json();
      const parsed = formatNominatimPlace(json);
      if (parsed) {
        return {
          title: parsed.title,
          subtitle: parsed.subtitle,
          address: parsed.address,
          district: parsed.district,
          city: parsed.city,
          region: parsed.region,
          postalCode: parsed.postalCode,
          latitude,
          longitude,
        };
      }
    }
  } catch (error) {
    console.warn("Reverse geocode Nominatim gagal, mencoba fallback native:", error);
  }

  if (Platform.OS !== "web") {
    try {
      const nativeResults = await Location.reverseGeocodeAsync({
        latitude,
        longitude,
      });
      const place = nativeResults[0];
      if (place) {
        const streetLine = [place.street, place.streetNumber]
          .filter(Boolean)
          .join(" ");
        const title =
          place.name || streetLine || place.district || place.city || "Lokasi Terpilih";
        const subtitleParts = uniqueParts([
          streetLine && streetLine !== title ? streetLine : undefined,
          place.subregion,
          place.district,
          place.city,
          place.region,
          place.postalCode,
        ]);
        const address = uniqueParts([title, ...subtitleParts]).join(", ");
        if (address) {
          return {
            title,
            subtitle: subtitleParts.join(", "),
            address,
            district: place.district ?? undefined,
            city: place.city ?? undefined,
            region: place.region ?? undefined,
            postalCode: place.postalCode ?? undefined,
            latitude,
            longitude,
          };
        }
      }
    } catch {
      // Lanjut ke fallback koordinat
    }
  }

  const fallbackCoord = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
  return {
    title: "Titik Lokasi",
    subtitle: fallbackCoord,
    address: fallbackCoord,
    latitude,
    longitude,
  };
}

/**
 * Meminta izin lokasi (pop-up sistem muncul saat pengguna menentukan lokasi!)
 * lalu mengambil koordinat GPS terkini beserta alamat lengkapnya.
 */
export async function getCurrentDeviceLocation(): Promise<CurrentLocationResult> {
  if (Platform.OS === "web") {
    const geo = (globalThis as { navigator?: { geolocation?: any } }).navigator
      ?.geolocation;
    if (!geo) {
      return {
        ok: false,
        code: "UNAVAILABLE",
        message: "Browser ini tidak mendukung fitur deteksi lokasi GPS.",
      };
    }

    return new Promise((resolve) => {
      geo.getCurrentPosition(
        async (pos: { coords: { latitude: number; longitude: number } }) => {
          const point = await reverseGeocodeDetailed(
            pos.coords.latitude,
            pos.coords.longitude
          );
          resolve({ ok: true, point });
        },
        (err: { code?: number }) => {
          resolve({
            ok: false,
            code: err?.code === 1 ? "PERMISSION_DENIED" : "UNAVAILABLE",
            message:
              err?.code === 1
                ? "Izin lokasi ditolak di browser. Izinkan akses lokasi atau ketik nama tempat secara manual."
                : "Gagal mendeteksi lokasi saat ini. Coba ketik nama tempat di kolom pencarian.",
          });
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      return {
        ok: false,
        code: "PERMISSION_DENIED",
        message:
          "Izin lokasi belum diberikan. Izinkan akses lokasi agar MoveMate bisa mendeteksi titik jemput Anda.",
      };
    }

    let coords: { latitude: number; longitude: number } | null = null;
    try {
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      coords = current.coords;
    } catch {
      const lastKnown = await Location.getLastKnownPositionAsync();
      if (lastKnown) coords = lastKnown.coords;
    }

    if (!coords) {
      return {
        ok: false,
        code: "UNAVAILABLE",
        message:
          "Sinyal GPS belum ditemukan. Pastikan layanan lokasi (GPS) aktif di perangkat Anda.",
      };
    }

    const point = await reverseGeocodeDetailed(
      coords.latitude,
      coords.longitude
    );
    return { ok: true, point };
  } catch (error) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message:
        error instanceof Error
          ? error.message
          : "Gagal mengambil lokasi perangkat.",
    };
  }
}

export async function getRecentLocations(): Promise<MapPoint[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_LOCATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveRecentLocation(point: MapPoint): Promise<void> {
  try {
    const existing = await getRecentLocations();
    const filtered = existing.filter(
      (item) => item.address.toLowerCase() !== point.address.toLowerCase()
    );
    const next = [point, ...filtered].slice(0, 6);
    await AsyncStorage.setItem(RECENT_LOCATIONS_KEY, JSON.stringify(next));
  } catch {
    // Abaikan error penyimpanan riwayat
  }
}
