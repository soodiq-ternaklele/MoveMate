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
  title: string;
  rewardPoints: number;
}): Promise<Mission> {
  const supabase = getSupabase();

  // Mengambil pengguna yang sedang login
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    throw new Error(authError.message);
  }

  if (!user) {
    throw new Error("Pengguna belum login.");
  }

  // Menyimpan data ke Supabase
  const { data, error } = await supabase
    .from(TABLE)
    .insert([
      {
        user_id: user.id,
        title: input.title,
        reward_points: input.rewardPoints,
        status: "pending",
      },
    ])
    .select()
    .single();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Data misi gagal disimpan.");
  }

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
