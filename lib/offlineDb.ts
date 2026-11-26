import * as SQLite from "expo-sqlite";
import type { Mission } from "@/types";

/**
 * Penyimpanan offline terstruktur (materi 1.3) - cache misi Supabase.
 * Memakai API ASYNC supaya aman di web: SQLite web worker perlu selesai
 * dimuat sebelum database dibuka (openDatabaseSync akan melempar error di web).
 */
let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync("movemate_offline.db");
  }
  return databasePromise;
}

export async function initLocalDatabase(): Promise<void> {
  const db = await getDatabase();
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS cached_missions (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      reward_points INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

/** Simpan / timpa satu misi ke cache SQLite. */
export async function cacheMission(mission: Mission): Promise<void> {
  const db = await getDatabase();
  await initLocalDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO cached_missions
      (id, user_id, title, reward_points, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    mission.id,
    mission.user_id,
    mission.title,
    mission.reward_points,
    mission.status,
    mission.created_at
  );
}

/** Ganti seluruh cache untuk satu user (isolasi antar akun tetap dijaga). */
export async function cacheMissions(userId: string, missions: Mission[]): Promise<void> {
  const db = await getDatabase();
  await initLocalDatabase();
  await db.runAsync("DELETE FROM cached_missions WHERE user_id = ?", userId);
  for (const mission of missions) {
    await cacheMission(mission);
  }
}

/** Baca cache milik user yang sedang login saja. */
export async function getCachedMissions(userId: string): Promise<Mission[]> {
  const db = await getDatabase();
  await initLocalDatabase();
  return await db.getAllAsync<Mission>(
    "SELECT * FROM cached_missions WHERE user_id = ? ORDER BY created_at DESC",
    userId
  );
}

export async function clearCachedMissions(): Promise<void> {
  const db = await getDatabase();
  await initLocalDatabase();
  await db.runAsync("DELETE FROM cached_missions");
}
