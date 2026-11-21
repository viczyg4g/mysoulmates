/**
 * Standard choices and constants for the Confidential Profile Form.
 */

export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno",
  "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT Abuja", "Gombe",
  "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos",
  "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto",
  "Taraba", "Yobe", "Zamfara"
] as const;

export const RESIDENCE_OPTIONS = [
  ...NIGERIAN_STATES,
  "Outside Nigeria"
] as const;

export const GENOTYPE_OPTIONS = [
  "AA",
  "AS",
  "SS",
  "AC",
  "SC",
  "Not sure yet"
] as const;

export const RELIGION_OPTIONS = [
  "Christian",
  "Muslim",
  "Other"
] as const;

export const EDUCATION_OPTIONS = [
  "Secondary",
  "OND-NCE",
  "HND-Bachelor's",
  "Master's",
  "Doctorate"
] as const;

export const LOCATION_PREFERENCES = [
  { value: "anywhere in Nigeria", label: "Anywhere in Nigeria" },
  { value: "same state", label: "Within my current state" },
  { value: "abroad is fine", label: "Open to diaspora / abroad" }
] as const;

export const RELIGION_PREFERENCES = [
  { value: "same", label: "Must share my faith / denomination" },
  { value: "any", label: "Open to other faiths / traditions" }
] as const;
