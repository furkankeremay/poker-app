import type { Card } from './deck';
import { evaluateBestHand, evaluateBestHandOmaha } from './hand-evaluator';

/**
 * Monte Carlo equity calculator.
 * Returns win probability [0,1] for each player.
 * Ties are split equally.
 */
export function monteCarloEquity(
  playerHoleCards: Card[][],
  communityCards: Card[],
  remainingDeck: Card[],
  gameType: string,
  numSims = 1000,
): number[] {
  const n = playerHoleCards.length;
  const wins = new Array(n).fill(0);
  const cardsNeeded = 5 - communityCards.length;
  if (cardsNeeded <= 0 || n < 2) {
    // Board already complete — just evaluate once
    const scores = playerHoleCards.map(hole =>
      gameType === 'omaha'
        ? evaluateBestHandOmaha(hole, communityCards).score
        : evaluateBestHand([...hole, ...communityCards]).score
    );
    const best = Math.max(...scores);
    const count = scores.filter(s => s === best).length;
    scores.forEach((s, i) => { if (s === best) wins[i] = 1 / count; });
    return wins;
  }

  const deck = [...remainingDeck];

  for (let sim = 0; sim < numSims; sim++) {
    // Fisher-Yates shuffle
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    const board = [...communityCards, ...deck.slice(0, cardsNeeded)];
    const scores = playerHoleCards.map(hole =>
      gameType === 'omaha'
        ? evaluateBestHandOmaha(hole, board).score
        : evaluateBestHand([...hole, ...board]).score
    );
    const best = Math.max(...scores);
    const winCount = scores.filter(s => s === best).length;
    scores.forEach((s, i) => { if (s === best) wins[i] += 1 / winCount; });
  }

  return wins.map(w => w / numSims);
}

export function insurancePremiumAndPayout(equity: number, pot: number): { premium: number; payout: number } {
  // Player pays their equity share; house returns slightly less than fair value on loss
  const premium = Math.round(pot * equity * 1.05);
  const payout = Math.round(pot * (1 - equity) * 0.92);
  return { premium, payout };
}
