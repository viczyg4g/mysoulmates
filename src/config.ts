/**
 * Global application configuration.
 * Centralized settings for WhatsApp and email concierge support.
 */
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
