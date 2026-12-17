/**
 * A stable, per-member, per-day shuffle.
 *
 * The suggestions are a seeded shuffle of the member's own Discover feed:
 * everyone sees a different order, the order is identical for the whole day
 * (so paging never reshuffles), and it changes tomorrow. No randomness is
 * stored anywhere, which also means a reload lands on the same suggestions.
 */

function hashSeed(input: string): number {
  let h = 1779033703 ^ input.length;
  for (let index = 0; index < input.length; index += 1) {
    h = Math.imul(h ^ input.charCodeAt(index), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** YYYY-MM-DD in the member's own timezone: the refresh point is local midnight. */
export function dayKey(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function seededShuffle<T>(items: T[], seedText: string): T[] {
  const random = mulberry32(hashSeed(seedText));
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

export function dailySuggestions<T extends { id: string }>(
  items: T[],
  userId: string,
  limit = 10,
  now = new Date()
): T[] {
  if (!userId || items.length === 0) return [];
  const seed = `${userId}:${dayKey(now)}`;
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return seededShuffle(unique, seed).slice(0, limit);
}
