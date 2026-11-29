/**
 * Checkout Service (Stage 4: Real Bachs Payments Connection)
 *
 * IMPORTANT SECURITY RULES:
 * 1. Only planId is passed from the client; authoritative prices are read from the database server-side.
 * 2. Supabase publishable key is passed in the "apikey" header, NEVER as an Authorization Bearer header.
 */

import { storageService } from './storage';
import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';

export interface StartCheckoutParams {
  planId: string;
}

export interface StartCheckoutForLeadParams {
  planId: string;
  leadId: string;
}

export interface CheckoutResult {
  status: 'redirect' | 'error';
  redirectUrl?: string;
  message?: string;
}

export async function startCheckout(
  params: StartCheckoutParams
): Promise<CheckoutResult> {
  if (!params.planId || typeof params.planId !== 'string') {
    return {
      status: 'error',
      message: 'Invalid plan selection. Please choose a membership plan.',
    };
  }

  // Retrieve lead from storage
  const lead = storageService.getLead();
  if (!lead || !lead.id) {
    return {
      status: 'error',
      message: 'Your registration was not found. Please complete the readiness quiz first.',
      redirectUrl: '/quiz',
    };
  }

  return requestCheckout(lead.id, params.planId);
}

/**
 * Start checkout for a member whose registration reference lives on their
 * account rather than in this browser session.
 */
export async function startCheckoutForLead(
  params: StartCheckoutForLeadParams
): Promise<CheckoutResult> {
  if (!params.planId || !params.leadId) {
    return {
      status: 'error',
      message: 'Missing plan or registration reference. Please refresh and try again.',
    };
  }

  return requestCheckout(params.leadId, params.planId);
}

async function requestCheckout(leadId: string, planId: string): Promise<CheckoutResult> {

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY');
    return {
      status: 'error',
      message: 'Configuration error: database connection not configured.',
    };
  }

  const endpoint = `${supabaseUrl}/functions/v1/create-checkout`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': supabaseAnonKey,
      },
      body: JSON.stringify({
        lead_id: leadId,
        plan_id: planId,
      }),
    });

    const data = await response.json().catch(() => null);

    if (response.status === 429) {
      return {
        status: 'error',
        message: 'Too many payment requests in a short time. Please wait a few minutes before trying again.',
      };
    }

    if (response.status === 502) {
      return {
        status: 'error',
        message: 'The payment gateway is temporarily unreachable. Please try again in a moment or chat with us on WhatsApp.',
      };
    }

    if (!response.ok || !data?.checkout_url) {
      return {
        status: 'error',
        message: data?.error || 'Unable to initialize checkout. Please check your internet connection and try again.',
      };
    }

    // Save payment ID for session tracking and reference
    try {
      sessionStorage.setItem('mysoulmates_last_payment_id', data.payment_id);
    } catch {
      // Non-fatal if storage quota exceeded
    }

    // Redirect user to Bachs hosted checkout page
    window.location.assign(data.checkout_url);

    return {
      status: 'redirect',
      redirectUrl: data.checkout_url,
    };
  } catch (err: any) {
    console.error('Network error during checkout initiation:', err);
    return {
      status: 'error',
      message: 'Network connection issue. Please check your internet and try again.',
    };
  }
}
