/**
 * Core type definitions for MySoulmates matchmaking platform.
 */

export type SeekingGender = 'husband' | 'wife';

export interface QuizAnswers {
  age_range?: string;
  marital_status?: string;
  timeline?: string;
  tried?: string[];
  hardest?: string;
  partner_priorities?: string[];
  readiness?: string;
  [key: string]: any;
}

export interface UtmParams {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  fbclid?: string;
  [key: string]: string | undefined;
}

export interface LeadData {
  id: string; // client-generated UUID
  full_name: string;
  whatsapp: string; // normalized 234XXXXXXXXXX
  email?: string | null;
  consent: boolean;
  consented_at: string;
  status: string;
  created_at: string;
}

export interface SummaryData {
  timeline: string;
  hardest: string;
}

export interface Plan {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  badge: string | null;
  headline: string;
  price_ngn: number;
  features: string[];
  fine_print: string | null;
  duration_days: number | null; // null = no fixed end date
  match_limit: number | null; // null = unlimited
  sort_order: number;
  is_featured: boolean;
  is_active: boolean;
  is_paid?: boolean;
  badge_color?: string | null;
  badge_check_color?: string | null;
  badge_name?: string | null;
  created_at?: string;
}

export interface UserFunnelState {
  schemaVersion: number;
  seekingGender: SeekingGender | null;
  quizAnswers: QuizAnswers;
  currentStep?: string;
  leadSaved?: boolean;
  lead?: LeadData;
  firstName?: string;
  summaryData?: SummaryData;
  utm?: UtmParams;
  selectedPlanId?: string;
  paymentReference?: string;
  paymentStatus?: 'pending' | 'verified' | 'failed';
  accessToken?: string;
  completedAt?: string;
}

export interface Testimonial {
  id: string;
  coupleNames: string;
  location: string;
  timeline: string;
  quote: string;
  isPlaceholder?: boolean;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface PartnerPreferences {
  age_min: number | '';
  age_max: number | '';
  religion_pref: 'same' | 'any';
  genotype_compatibility_required: boolean;
  location_pref: 'anywhere in Nigeria' | 'same state' | 'abroad is fine';
  notes: string;
}

export interface ProfileFormData {
  full_name: string;
  gender: 'woman' | 'man' | '';
  age: number | '';
  state_of_origin: string;
  state_of_residence: string;
  country_of_residence: string;
  genotype: string;
  religion: string;
  denomination: string;
  education: string;
  occupation: string;
  bio: string;
  partner_preferences: PartnerPreferences;
  consent_truthful: boolean;
  consent_sharing: boolean;
}
