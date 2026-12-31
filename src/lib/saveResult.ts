import { getSupabase, getUserId } from '../services/supabase';

/** Save a finished result under this browser's anonymous id. A failed save never hides the result. */
export async function saveResult(table: string, row: Record<string, unknown>): Promise<string | undefined> {
  try {
    const user_id = await getUserId();
    const { data, error } = await getSupabase().from(table)
      .insert({ user_id, ...row, created_at: new Date().toISOString() }).select().single();
    if (error) throw error;
    return data?.id;
  } catch (err: any) {
    console.error(`Could not save to ${table}:`, err?.message ?? err);
  }
}
