/**
 * Discover countries. Nigeria is live for every state; the rest are listed so
 * international countries can be switched on later without a new picker.
 */
export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  /** True when members from this country can be browsed now. */
  active: boolean;
  /** Small line under the country name. */
  detail: string;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬', active: true, detail: 'All states' },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭', active: false, detail: 'Coming soon' },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪', active: false, detail: 'Coming soon' },
  { code: 'Diaspora', name: 'Diaspora', flag: '🌍', active: false, detail: 'Coming soon' },
];

/** The country that is live today. */
export const ACTIVE_COUNTRY = COUNTRIES[0];
