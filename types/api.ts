
// Dokumentasi: https://open-meteo.com/en/docs

export interface GeoResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
}

export interface GeoResponse {
  results?: GeoResult[];
}

export interface CurrentWeather {
  time: string;
  temperature_2m: number;
  relative_humidity_2m: number;
  weather_code: number;
  wind_speed_10m: number;
}

export interface ForecastResponse {
  current?: CurrentWeather;
}

// Object aplikasi: mapping JSON dari External API
export interface WeatherInfo {
  city: string;
  region: string;
  country: string;
  time: string;
  temperature: number;
  humidity: number;
  windSpeed: number;
  code: number;
  condition: string;
  icon: string;
}
