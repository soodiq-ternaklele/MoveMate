import { getSupabase } from "@/lib/supabase";
import type { Mission, MissionStatus } from "@/types";

const TABLE = "missions";

/** SELECT - RLS otomatis membatasi hasil hanya untuk user yang login. */
export async function fetchMissions(): Promise<Mission[]> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as Mission[];
}

/** INSERT - user_id diambil dari sesi Auth, bukan dari input pengguna. */
export async function createMission(input: {
  userId: string;
  title: string;
  rewardPoints: number;
}): Promise<Mission> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .insert([
      {
        user_id: input.userId,
        title: input.title,
        reward_points: input.rewardPoints,
        status: "pending",
      },
    ])
    .select()
    .single();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("Server tidak mengembalikan data misi baru.");
  return data as Mission;
}

/** UPDATE - RLS with check memastikan user hanya mengubah barisnya sendiri. */
export async function updateMissionStatus(id: string, status: MissionStatus): Promise<Mission> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .update({ status })
    .eq("id", id)
    .select()
    .single();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("Misi tidak ditemukan atau bukan milik akun ini.");
  return data as Mission;
}

/** DELETE - RLS using memastikan user hanya menghapus barisnya sendiri. */
export async function deleteMission(id: string): Promise<void> {
  const { error } = await getSupabase().from(TABLE).delete().eq("id", id);
  if (error) throw new Error(error.message);
}
