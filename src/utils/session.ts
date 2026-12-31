import { getSupabase } from '../services/supabase';

/** True when this copy of the site knows its database. The AI key lives on the server only. */
export const hasDatabase = () =>
  Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);

export const saveCredentials = (supabaseUrl: string, supabaseAnonKey: string) => {
  sessionStorage.setItem('SUPABASE_URL', supabaseUrl);
  sessionStorage.setItem('SUPABASE_ANON_KEY', supabaseAnonKey);
};

export const clearCredentials = () => {
  sessionStorage.removeItem('SUPABASE_URL');
  sessionStorage.removeItem('SUPABASE_ANON_KEY');
};

export async function saveSession(
  userId: string,
  module: string,
  question: string,
  answer: string,
  jurisdictions: string[],
  riskRating: string,
  citations: any,
  dualFlag: boolean
) {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('compliance_sessions').insert({
    session_id: crypto.randomUUID(),
    module,
    question,
    answer,
    jurisdiction: jurisdictions,
    risk_rating: riskRating,
    citations,
    dual_flag: dualFlag
  }).select().single();

  if (error) {
    console.error('Error saving session:', error);
    throw error;
  }
  return data;
}

export async function saveReport(
  userId: string,
  sessionId: string,
  module: string,
  reportJson: any
) {
  const supabase = getSupabase();
  const shareToken = crypto.randomUUID();
  
  const { error } = await supabase.from('compliance_reports').insert({
    report_id: crypto.randomUUID(),
    session_id: sessionId,
    module,
    report_json: reportJson,
    share_token: shareToken
  });

  if (error) {
    console.error('Error saving report:', error);
    throw error;
  }
  
  return shareToken;
}
