/**
 * Turns a plain sentence into mate-search filters.
 *
 * Members type things like "a woman living in Abuja, 23-year-old that is AS"
 * and we read the age, location, genotype and faith out of it. Anything left
 * over that looks meaningful (an occupation, a name) becomes a keyword.
 */

import { NIGERIAN_STATES } from '../constants/profileOptions';

export interface MateSearchValues {
  minAge: string;
  maxAge: string;
  state: string;
  genotype: string;
  keywords: string;
  verified: boolean;
}

export const EMPTY_MATE_SEARCH: MateSearchValues = {
  minAge: '',
  maxAge: '',
  state: '',
  genotype: '',
  keywords: '',
  verified: false,
};

const STATE_ALIASES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const state of NIGERIAN_STATES) map[state.toLowerCase()] = state;
  map.abuja = 'FCT Abuja';
  map.fct = 'FCT Abuja';
  map['akwa-ibom'] = 'Akwa Ibom';
  map['cross-river'] = 'Cross River';
  // Cities members actually type, mapped to the state they live in.
  map['port harcourt'] = 'Rivers';
  map['benin city'] = 'Edo';
  map.ikeja = 'Lagos';
  map.lekki = 'Lagos';
  map.ibadan = 'Oyo';
  map.jos = 'Plateau';
  map.uyo = 'Akwa Ibom';
  map.warri = 'Delta';
  map.asaba = 'Delta';
  map.owerri = 'Imo';
  map.calabar = 'Cross River';
  map.makurdi = 'Benue';
  map.minna = 'Niger';
  map.ilorin = 'Kwara';
  map.abeokuta = 'Ogun';
  map.akure = 'Ondo';
  map.osogbo = 'Osun';
  map['outside nigeria'] = 'Outside Nigeria';
  map.abroad = 'Outside Nigeria';
  map.diaspora = 'Outside Nigeria';
  map.overseas = 'Outside Nigeria';
  return map;
})();

const STATE_PHRASES = Object.keys(STATE_ALIASES).sort((a, b) => b.length - a.length);

const STOPWORDS = new Set([
  'i', 'im', 'a', 'an', 'the', 'am', 'is', 'are', 'be', 'was', 'looking', 'look', 'for',
  'find', 'want', 'wants', 'need', 'needs', 'seeking', 'seek', 'search', 'searching',
  'someone', 'somebody', 'person', 'people', 'mate', 'mates', 'match', 'matches',
  'girl', 'girls', 'woman', 'women', 'lady', 'ladies', 'female', 'females',
  'guy', 'guys', 'man', 'men', 'male', 'males', 'boy', 'boys', 'gentleman', 'gentlemen',
  'that', 'who', 'which', 'and', 'or', 'with', 'without', 'has', 'have', 'having',
  'living', 'lives', 'live', 'based', 'located', 'residing', 'resides', 'reside',
  'in', 'at', 'from', 'near', 'around', 'within', 'of', 'to', 'on',
  'age', 'aged', 'old', 'year', 'years', 'yrs', 'yr', 'between',
  'above', 'over', 'below', 'under', 'atleast', 'least', 'most', 'up', 'than',
  'genotype', 'religion', 'faith', 'state', 'country', 'location', 'anywhere',
  'please', 'any', 'some', 'me', 'my', 'would', 'like', 'prefer', 'preferably',
  'christian', 'christians', 'muslim', 'muslims', 'catholic', 'islam',
  'aa', 'as', 'ss', 'ac', 'sc',
]);

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface ParsedQuery {
  values: MateSearchValues;
  summary: string[];
}

export function parseMateQuery(raw: string): ParsedQuery {
  const summary: string[] = [];
  const values: MateSearchValues = { ...EMPTY_MATE_SEARCH };

  // Genotype first, on the original casing: a lowercase "as" is almost always
  // the English word, so only an explicitly stated or UPPERCASE genotype counts.
  const explicitGenotype = raw.match(/genotype\s*(?:is|of|should\s+be|:|-)?\s*(aa|as|ss|ac|sc)\b/i);
  const genotype = explicitGenotype
    ? explicitGenotype[1].toUpperCase()
    : (raw.match(/\b(AA|AS|SS|AC|SC)\b/)?.[1] ?? null);

  let text = ` ${raw.toLowerCase().replace(/[’']/g, ' ')} `;

  const consume = (pattern: RegExp): RegExpMatchArray | null => {
    const match = text.match(pattern);
    if (!match) return null;
    text = text.replace(new RegExp(pattern.source, 'g'), ' ');
    return match;
  };

  // Location: longest phrase first so "cross river" wins over "rivers".
  for (const phrase of STATE_PHRASES) {
    const pattern = new RegExp(`(^|[^a-z])${escapeRegExp(phrase)}([^a-z]|$)`);
    if (pattern.test(text)) {
      values.state = STATE_ALIASES[phrase];
      text = text.replace(
        new RegExp(`(^|[^a-z])${escapeRegExp(phrase)}([^a-z]|$)`, 'g'),
        ' '
      );
      summary.push(values.state);
      break;
    }
  }

  // Age. Ranges first so "between 25 and 30" or "25-30" is not read as exact.
  const range =
    consume(/(\d{2})\s*(?:-|–|—|to|and)\s*(\d{2})(?!\d)/) ??
    consume(/between\s+(\d{2})\s*(?:and|-|to)\s*(\d{2})/);

  const decade = consume(
    /\b(?:in\s+(?:her|his|their)\s+)?(twenties|20s|thirties|30s|forties|40s|fifties|50s|sixties|60s)\b/
  );

  const atLeast =
    consume(/(?:above|over|older\s+than|at\s+least|minimum(?:\s+age)?(?:\s+of)?)\s+(\d{2})(?!\d)/) ??
    consume(/(\d{2})\s*(?:\+|plus\b)/);

  const atMost =
    consume(/(?:below|under|younger\s+than|at\s+most|maximum(?:\s+age)?(?:\s+of)?|up\s+to)\s+(\d{2})(?!\d)/) ??
    consume(/(?:not\s+more\s+than)\s+(\d{2})(?!\d)/);

  const exact =
    consume(/(\d{2})\s*(?:-|–)?\s*(?:years?|yrs?)\s*(?:-|–)?\s*(?:old)?(?!\d)/) ??
    consume(/aged?\s*(\d{2})(?!\d)/) ??
    null;

  const decadeRange: Record<string, [number, number]> = {
    twenties: [20, 29], '20s': [20, 29],
    thirties: [30, 39], '30s': [30, 39],
    forties: [40, 49], '40s': [40, 49],
    fifties: [50, 59], '50s': [50, 59],
    sixties: [60, 69], '60s': [60, 69],
  };

  if (range) {
    values.minAge = range[1];
    values.maxAge = range[2];
    summary.push(`Age ${range[1]}–${range[2]}`);
  } else if (decade && decadeRange[decade[1]]) {
    const [from, to] = decadeRange[decade[1]];
    values.minAge = String(from);
    values.maxAge = String(to);
    summary.push(`Age ${from}–${to}`);
  } else if (atLeast || atMost) {
    if (atLeast) {
      values.minAge = atLeast[1];
      summary.push(`Age ${atLeast[1]}+`);
    }
    if (atMost) {
      values.maxAge = atMost[1];
      summary.push(`Age up to ${atMost[1]}`);
    }
  } else if (exact) {
    values.minAge = exact[1];
    values.maxAge = exact[1];
    summary.push(`Age ${exact[1]}`);
  } else {
    // A bare "28" is an age when it sits in a sensible range.
    const bare = consume(/(?:^|[^\d])(\d{2})(?!\d)/);
    const age = bare ? Number(bare[1]) : NaN;
    if (age >= 18 && age <= 70) {
      values.minAge = bare![1];
      values.maxAge = bare![1];
      summary.push(`Age ${bare![1]}`);
    }
  }

  if (genotype) {
    values.genotype = genotype;
    summary.push(`Genotype ${genotype}`);
  }

  if (/\b(muslim|muslims|islam)\b/.test(text)) summary.push('Muslim');
  else if (/\b(christian|christians|catholic)\b/.test(text)) summary.push('Christian');

  const keywords = text
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .filter((token) => !STATE_ALIASES[token])
    .slice(0, 3);

  if (keywords.length > 0) {
    values.keywords = keywords.join(' ');
    summary.push(`“${values.keywords}”`);
  }

  return { values, summary };
}
