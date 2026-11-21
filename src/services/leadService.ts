import { supabase, supabaseConfigError } from '../lib/supabase';
import { storageService } from './storage';
import { LeadData, SeekingGender, QuizAnswers, UtmParams, SummaryData } from '../types';

export interface SubmitLeadParams {
  fullName: string;
  whatsapp: string; // Already normalized 234XXXXXXXXXX
  email?: string | null;
  consent: boolean;
  seekingGender: SeekingGender;
  quizAnswers: QuizAnswers;
  utm?: UtmParams;
}

export async function submitLead(
  params: SubmitLeadParams
): Promise<{ success: boolean; leadId: string; error?: string }> {
  // Requirement 4: If lead was already saved for this run, do not insert again
  if (storageService.isLeadSaved()) {
    const existing = storageService.getLead();
    return {
      success: true,
      leadId: existing?.id || crypto.randomUUID()
    };
  }

  const leadId = crypto.randomUUID();
  const now = new Date().toISOString();

  // Extract real first name
  const trimmedName = params.fullName.trim();
  const firstName = trimmedName.split(' ')[0] || trimmedName;

  const leadRecord: LeadData = {
    id: leadId,
    full_name: trimmedName,
    whatsapp: params.whatsapp,
    email: params.email ? params.email.trim() : null,
    consent: params.consent,
    consented_at: now,
    status: 'lead',
    created_at: now
  };

  const summaryData: SummaryData = {
    timeline: params.quizAnswers.timeline || 'Within 6 to 18 months',
    hardest: params.quizAnswers.hardest || 'Finding serious individuals'
  };

  // If Supabase has configuration errors, notify
  if (supabaseConfigError || !supabase) {
    console.error('[MySoulmates] Supabase configuration error:', supabaseConfigError);
    return {
      success: false,
      leadId,
      error: supabaseConfigError || 'Database configuration missing. Please verify environment settings.'
    };
  }

  // Insert to Supabase strictly WITHOUT .select() (anon has insert-only permission)
  try {
    const payload = {
      id: leadId,
      created_at: now,
      seeking_gender: params.seekingGender,
      quiz_answers: params.quizAnswers,
      full_name: trimmedName,
      whatsapp: params.whatsapp,
      email: params.email ? params.email.trim() : null,
      consent: params.consent,
      consented_at: now,
      utm: params.utm && Object.keys(params.utm).length > 0 ? params.utm : null,
      status: 'lead'
    };

    const { error } = await supabase.from('leads').insert(payload);

    if (error) {
      console.error('Supabase lead insertion error:', error);
      return {
        success: false,
        leadId,
        error: error.message || 'Unable to save your details securely. Please try again.'
      };
    }

    // Requirement 5: After a successful save, clear quiz answers but keep lead id, first name, and summary
    storageService.saveLead(leadRecord, firstName, summaryData);

    return { success: true, leadId };
  } catch (err: any) {
    console.error('Network error during lead insertion:', err);
    return {
      success: false,
      leadId,
      error: 'Network connection issue. Your answers are saved here—please tap to retry.'
    };
  }
}
