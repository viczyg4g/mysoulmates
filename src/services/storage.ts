/**
 * Storage Abstraction Layer (Version 2)
 *
 * Uses sessionStorage (tab-scoped) with schema versioning.
 * Ensures a fresh start on every new quiz from landing, eliminates stale state,
 * and validates data structures on load.
 */

import {
  UserFunnelState,
  SeekingGender,
  QuizAnswers,
  LeadData,
  UtmParams,
  SummaryData
} from '../types';
import { captureUtmFromUrl } from '../utils/tracking';

export const SCHEMA_VERSION = 2;
const STORAGE_KEY = 'mysoulmates_funnel_v2';
const LEGACY_STORAGE_KEYS = ['mysoulmates_funnel_state', 'mysoulmates_funnel_v1'];

export interface IStorageService {
  getFunnelState(): UserFunnelState;
  saveFunnelState(state: Partial<UserFunnelState>): void;
  startFreshQuiz(gender: SeekingGender): void;
  setSeekingGender(gender: SeekingGender): void;
  getSeekingGender(): SeekingGender | null;
  saveQuizAnswers(answers: Partial<QuizAnswers>): void;
  getQuizAnswers(): QuizAnswers;
  saveCurrentStep(step: string): void;
  getCurrentStep(): string | undefined;
  saveLead(lead: LeadData, firstName: string, summaryData: SummaryData): void;
  getLead(): LeadData | undefined;
  getFirstName(): string | undefined;
  getSummaryData(): SummaryData | undefined;
  isLeadSaved(): boolean;
  saveUtm(utm: UtmParams): void;
  getUtm(): UtmParams;
  clearState(): void;
}

class SessionStorageService implements IStorageService {
  constructor() {
    this.cleanLegacyStorage();
    this.initUtmCapture();
  }

  /**
   * Purge any stale localStorage or sessionStorage keys from earlier versions
   */
  private cleanLegacyStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      for (const key of LEGACY_STORAGE_KEYS) {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      }
    } catch (e) {
      // Ignore in restricted environments
    }
  }

  private initUtmCapture(): void {
    try {
      const urlUtm = captureUtmFromUrl();
      if (Object.keys(urlUtm).length > 0) {
        const current = this.getFunnelState();
        const mergedUtm = { ...(current.utm || {}), ...urlUtm };
        this.saveFunnelState({ utm: mergedUtm });
      }
    } catch (e) {
      console.warn('Could not capture UTM params:', e);
    }
  }

  private getDefaultState(): UserFunnelState {
    return {
      schemaVersion: SCHEMA_VERSION,
      seekingGender: null,
      quizAnswers: {},
      currentStep: 'q1_age',
      leadSaved: false,
      utm: {}
    };
  }

  getFunnelState(): UserFunnelState {
    if (typeof window === 'undefined') return this.getDefaultState();

    try {
      const data = sessionStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);

        // Schema validation: version check and shape validation
        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.schemaVersion === SCHEMA_VERSION &&
          (parsed.seekingGender === 'husband' ||
            parsed.seekingGender === 'wife' ||
            parsed.seekingGender === null) &&
          parsed.quizAnswers &&
          typeof parsed.quizAnswers === 'object'
        ) {
          return {
            schemaVersion: SCHEMA_VERSION,
            seekingGender: parsed.seekingGender || null,
            quizAnswers: parsed.quizAnswers || {},
            currentStep: typeof parsed.currentStep === 'string' ? parsed.currentStep : 'q1_age',
            leadSaved: Boolean(parsed.leadSaved && parsed.lead?.id && parsed.firstName),
            lead: parsed.lead,
            firstName: parsed.firstName,
            summaryData: parsed.summaryData,
            utm: parsed.utm || {},
            selectedPlanId: parsed.selectedPlanId,
            paymentReference: parsed.paymentReference,
            paymentStatus: parsed.paymentStatus,
            accessToken: parsed.accessToken,
            completedAt: parsed.completedAt
          };
        }
      }
    } catch (e) {
      console.warn('Invalid sessionStorage state, resetting:', e);
    }

    // Fallback if missing or invalid
    const fallback = this.getDefaultState();
    this.saveFunnelState(fallback);
    return fallback;
  }

  saveFunnelState(updates: Partial<UserFunnelState>): void {
    if (typeof window === 'undefined') return;

    try {
      const current = this.getFunnelState();
      const updated: UserFunnelState = {
        ...current,
        ...updates,
        schemaVersion: SCHEMA_VERSION,
        quizAnswers: {
          ...current.quizAnswers,
          ...(updates.quizAnswers || {})
        },
        utm: {
          ...current.utm,
          ...(updates.utm || {})
        }
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Unable to write to sessionStorage:', e);
    }
  }

  /**
   * Requirement 1: Fresh start on landing.
   * Clears all quiz answers, current step, lead records, and leadSaved flag.
   * Saves ONLY seeking_gender and resets step to Q1.
   */
  startFreshQuiz(gender: SeekingGender): void {
    if (typeof window === 'undefined') return;

    try {
      const current = this.getFunnelState();
      const freshState: UserFunnelState = {
        schemaVersion: SCHEMA_VERSION,
        seekingGender: gender,
        quizAnswers: {},
        currentStep: 'q1_age',
        leadSaved: false,
        lead: undefined,
        firstName: undefined,
        summaryData: undefined,
        utm: current.utm || {}
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(freshState));
    } catch (e) {
      console.warn('Unable to start fresh quiz:', e);
    }
  }

  setSeekingGender(gender: SeekingGender): void {
    this.saveFunnelState({ seekingGender: gender });
  }

  getSeekingGender(): SeekingGender | null {
    return this.getFunnelState().seekingGender;
  }

  saveQuizAnswers(answers: Partial<QuizAnswers>): void {
    const current = this.getFunnelState();
    this.saveFunnelState({
      quizAnswers: { ...current.quizAnswers, ...answers }
    });
  }

  getQuizAnswers(): QuizAnswers {
    return this.getFunnelState().quizAnswers;
  }

  saveCurrentStep(step: string): void {
    this.saveFunnelState({ currentStep: step });
  }

  getCurrentStep(): string | undefined {
    return this.getFunnelState().currentStep;
  }

  /**
   * Requirement 5: After a successful save, clear quiz answers
   * but keep lead id, first name, summary data, and seeking_gender.
   */
  saveLead(lead: LeadData, firstName: string, summaryData: SummaryData): void {
    this.saveFunnelState({
      lead,
      firstName,
      summaryData,
      leadSaved: true,
      quizAnswers: {}, // Clear answers as required
      currentStep: 'summary'
    });
  }

  getLead(): LeadData | undefined {
    return this.getFunnelState().lead;
  }

  getFirstName(): string | undefined {
    return this.getFunnelState().firstName;
  }

  getSummaryData(): SummaryData | undefined {
    return this.getFunnelState().summaryData;
  }

  isLeadSaved(): boolean {
    const state = this.getFunnelState();
    return Boolean(state.leadSaved && state.lead?.id && state.firstName);
  }

  saveUtm(utm: UtmParams): void {
    const current = this.getFunnelState();
    this.saveFunnelState({
      utm: { ...current.utm, ...utm }
    });
  }

  getUtm(): UtmParams {
    return this.getFunnelState().utm || {};
  }

  clearState(): void {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.warn('Unable to clear sessionStorage:', e);
    }
  }
}

export const storageService: IStorageService = new SessionStorageService();
