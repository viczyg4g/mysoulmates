/**
 * Nigerian phone number validator and normalizer.
 *
 * Accepts:
 * - 0803..., 070..., 081..., 090..., 091... (11 digits starting with 0)
 * - +234803... (starts with +234 followed by 10 digits)
 * - 234803... (starts with 234 followed by 10 digits)
 * - Allows spaces, dashes, dots, and parentheses
 *
 * Normalizes to: 234XXXXXXXXXX (13 digits matching ^234[0-9]{10}$)
 */
export function validateAndNormalizeNigerianPhone(input: string): {
  isValid: boolean;
  normalized: string;
  error?: string;
} {
  if (!input || typeof input !== 'string') {
    return { isValid: false, normalized: '', error: 'WhatsApp number is required.' };
  }

  // Strip all spaces, dashes, parentheses, dots
  let cleaned = input.replace(/[\s\-\(\)\.]/g, '');

  // Handle leading +
  if (cleaned.startsWith('+')) {
    cleaned = cleaned.substring(1);
  }

  // Handle leading 0 (e.g. 08031234567 -> 2348031234567)
  if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = '234' + cleaned.substring(1);
  }

  // Must match database schema check: ^234[0-9]{10}$
  const dbRegex = /^234\d{10}$/;

  if (!dbRegex.test(cleaned)) {
    return {
      isValid: false,
      normalized: '',
      error: 'Please enter a valid Nigerian WhatsApp number (e.g. 0803 123 4567 or +234 803 123 4567).'
    };
  }

  return {
    isValid: true,
    normalized: cleaned
  };
}
