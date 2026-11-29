/**
 * Global application configuration.
 * Centralized settings for WhatsApp and email concierge support.
 */
/**
 * "Other locations (all)" — the nationwide Discover view.
 *
 * Left `false` (open to every member, free or paid). The same constant is read
 * by the Discover UI and by the query layer in services/memberProfile.ts, so
 * flipping it to `true` gates both at once.
 */
export const ALL_LOCATIONS_REQUIRES_PAID_PLAN = false;

export const SUPPORT_WHATSAPP = "2348025005145";
export const SUPPORT_EMAIL = "support@mysoulmates.com.ng";
export const TELEGRAM_COMMUNITY_URL = "https://t.me/mysoulmatesng";

export const getWhatsAppSupportUrl = (message?: string): string => {
  const defaultMsg = "Hello MySoulmates Team, I have an inquiry about your matchmaking service.";
  const encoded = encodeURIComponent(message || defaultMsg);
  const cleanNumber = SUPPORT_WHATSAPP.replace(/[^0-9]/g, '');
  const target = cleanNumber.length > 0 ? cleanNumber : SUPPORT_WHATSAPP;
  return `https://wa.me/${target}?text=${encoded}`;
};
