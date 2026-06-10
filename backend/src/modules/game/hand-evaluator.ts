import type { Card, Rank } from './deck';

export type HandRank =
  | 'ROYAL_FLUSH' | 'STRAIGHT_FLUSH' | 'FOUR_OF_A_KIND' | 'FULL_HOUSE'
  | 'FLUSH' | 'STRAIGHT' | 'THREE_OF_A_KIND' | 'TWO_PAIR' | 'ONE_PAIR' | 'HIGH_CARD';

export interface HandResult {
  rank: HandRank;
  score: number;
  description: string;
}

const RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
};

const RANK_NAME: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
  10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};

// score = rankTier * 15^5 + k1*15^4 + k2*15^3 + k3*15^2 + k4*15 + k5
function encode(tier: number, k1 = 0, k2 = 0, k3 = 0, k4 = 0, k5 = 0): number {
  return tier * 759375 + k1 * 50625 + k2 * 3375 + k3 * 225 + k4 * 15 + k5;
}

function evaluate5(cards: Card[]): HandResult {
  const values = cards.map(c => RANK_VALUE[c.rank]).sort((a, b) => b - a);
  const suits = cards.map(c => c.suit);
  const isFlush = new Set(suits).size === 1;

  const unique = [...new Set(values)].sort((a, b) => b - a);
  const isStraight5 = unique.length === 5 && unique[0] - unique[4] === 4;
  const isWheel = values[0] === 14 && values[1] === 5 && values[2] === 4 && values[3] === 3 && values[4] === 2;
  const isStraight = isStraight5 || isWheel;
  const straightHigh = isWheel ? 5 : values[0];

  const countMap = new Map<number, number>();
  for (const v of values) countMap.set(v, (countMap.get(v) || 0) + 1);
  const groups = [...countMap.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [g0, g1] = groups;

  if (isFlush && isStraight) {
    if (!isWheel && values[0] === 14)
      return { rank: 'ROYAL_FLUSH', score: encode(9, 14), description: 'Royal Flush' };
    return { rank: 'STRAIGHT_FLUSH', score: encode(8, straightHigh), description: `Straight Flush, ${RANK_NAME[straightHigh]} high` };
  }
  if (g0[1] === 4)
    return { rank: 'FOUR_OF_A_KIND', score: encode(7, g0[0], g1[0]), description: `Four ${RANK_NAME[g0[0]]}s` };
  if (g0[1] === 3 && g1[1] === 2)
    return { rank: 'FULL_HOUSE', score: encode(6, g0[0], g1[0]), description: `Full House, ${RANK_NAME[g0[0]]}s full of ${RANK_NAME[g1[0]]}s` };
  if (isFlush)
    return { rank: 'FLUSH', score: encode(5, values[0], values[1], values[2], values[3], values[4]), description: `Flush, ${RANK_NAME[values[0]]} high` };
  if (isStraight)
    return { rank: 'STRAIGHT', score: encode(4, straightHigh), description: `Straight, ${RANK_NAME[straightHigh]} high` };
  if (g0[1] === 3) {
    const [k1, k2] = groups.slice(1).map(g => g[0]);
    return { rank: 'THREE_OF_A_KIND', score: encode(3, g0[0], k1, k2), description: `Three ${RANK_NAME[g0[0]]}s` };
  }
  if (g0[1] === 2 && g1[1] === 2) {
    const hi = Math.max(g0[0], g1[0]);
    const lo = Math.min(g0[0], g1[0]);
    const kicker = groups[2]?.[0] ?? 0;
    return { rank: 'TWO_PAIR', score: encode(2, hi, lo, kicker), description: `Two Pair, ${RANK_NAME[hi]}s and ${RANK_NAME[lo]}s` };
  }
  if (g0[1] === 2) {
    const kickers = groups.slice(1).map(g => g[0]);
    return { rank: 'ONE_PAIR', score: encode(1, g0[0], kickers[0] ?? 0, kickers[1] ?? 0, kickers[2] ?? 0), description: `Pair of ${RANK_NAME[g0[0]]}s` };
  }
  return { rank: 'HIGH_CARD', score: encode(0, values[0], values[1], values[2], values[3], values[4]), description: `${RANK_NAME[values[0]]} high` };
}

function combinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [
    ...combinations(rest, k - 1).map(c => [first, ...c]),
    ...combinations(rest, k),
  ];
}

export function evaluateBestHand(cards: Card[]): HandResult {
  if (cards.length < 5) throw new Error('Need at least 5 cards');
  const combos = cards.length === 5 ? [cards] : combinations(cards, 5);
  return combos.map(c => evaluate5(c)).reduce((best, curr) => curr.score > best.score ? curr : best);
}

// Omaha: must use exactly 2 of 4 hole cards + exactly 3 of 5 community cards
export function evaluateBestHandOmaha(holeCards: Card[], communityCards: Card[]): HandResult {
  const holeCombos = combinations(holeCards, 2);
  const boardCombos = combinations(communityCards, 3);
  let best: HandResult | null = null;
  for (const h of holeCombos) {
    for (const b of boardCombos) {
      const result = evaluate5([...h, ...b]);
      if (!best || result.score > best.score) best = result;
    }
  }
  if (!best) throw new Error('Could not evaluate Omaha hand');
  return best;
}
