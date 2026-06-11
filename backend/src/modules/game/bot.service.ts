import { Injectable } from '@nestjs/common';
import type { GameState, GamePlayer, PlayerAction } from './game-engine';

export type BotPersonality = 'TAG' | 'LAG' | 'CALLING_STATION' | 'NIT';

export const PERSONALITY_EMOJI: Record<BotPersonality, string> = {
  TAG: '🦅',
  LAG: '🌊',
  CALLING_STATION: '📞',
  NIT: '🧊',
};

// Assign personalities randomly and cache per bot user ID
const personalityCache = new Map<string, BotPersonality>();

function assignPersonality(userId: string): BotPersonality {
  if (personalityCache.has(userId)) return personalityCache.get(userId)!;
  const r = Math.random();
  let p: BotPersonality;
  if (r < 0.35)      p = 'TAG';
  else if (r < 0.60) p = 'LAG';
  else if (r < 0.80) p = 'CALLING_STATION';
  else               p = 'NIT';
  personalityCache.set(userId, p);
  return p;
}

function computePotOdds(pot: number, toCall: number): number {
  if (toCall <= 0) return 0;
  return toCall / (pot + toCall); // required equity to break even
}

// Returns 0 (early) to 1 (late/button) based on seat relative to dealer
function positionFactor(state: GameState, playerId: string): number {
  const activePlayers = state.players.filter(p => p.isActive);
  const dealerIdx = state.dealerIndex % activePlayers.length;
  const myIdx = activePlayers.findIndex(p => p.userId === playerId);
  if (myIdx < 0) return 0.5;
  const relPos = ((myIdx - dealerIdx + activePlayers.length) % activePlayers.length);
  return relPos / Math.max(activePlayers.length - 1, 1);
}

@Injectable()
export class BotService {
  isBot(username: string): boolean {
    return username.startsWith('Bot_');
  }

  getPersonality(userId: string): BotPersonality {
    return assignPersonality(userId);
  }

  getPersonalityEmoji(userId: string): string {
    return PERSONALITY_EMOJI[this.getPersonality(userId)];
  }

  decideAction(state: GameState, botUserId: string): { action: PlayerAction; amount?: number } {
    const player = state.players.find(p => p.userId === botUserId);
    if (!player) return { action: 'fold' };

    const personality = assignPersonality(botUserId);
    const toCall = state.currentBet - player.currentBet;
    const pot = state.pot + state.players.reduce((s, p) => s + p.currentBet, 0);
    const requiredEquity = computePotOdds(pot, toCall);
    const positionScore = positionFactor(state, botUserId);
    const isLatePosition = positionScore >= 0.6;
    const rand = Math.random();

    // All-in forced call
    if (toCall > 0 && toCall >= player.chips) return { action: 'allin' };

    switch (personality) {
      case 'NIT': {
        // Only continues with very strong situations; folds everything else
        if (toCall > 0) {
          if (toCall > player.chips * 0.15) return { action: 'fold' };
          if (rand < 0.7) return { action: 'fold' };
          return { action: 'call' };
        }
        // Check most of the time; rare bluff raise on river in position
        if (state.phase === 'RIVER' && isLatePosition && rand < 0.05 && this.canRaise(state, player)) {
          return this.buildRaise(state, player, 1.5);
        }
        return { action: 'check' };
      }

      case 'CALLING_STATION': {
        // Calls almost everything, rarely raises, almost never folds
        if (toCall > 0) {
          if (toCall >= player.chips * 0.6) return rand < 0.3 ? { action: 'fold' } : { action: 'allin' };
          if (rand < 0.05) return { action: 'fold' };
          if (rand < 0.12 && this.canRaise(state, player)) return this.buildRaise(state, player, 1.5);
          return { action: 'call' };
        }
        if (rand < 0.10 && this.canRaise(state, player)) return this.buildRaise(state, player, 1.5);
        return { action: 'check' };
      }

      case 'LAG': {
        // Loose aggressive: wide range, frequent raises, re-raises
        if (toCall > 0) {
          if (toCall >= player.chips) return { action: 'allin' };
          if (toCall > player.chips * 0.5) return rand < 0.35 ? { action: 'fold' } : { action: 'allin' };
          // Good pot odds — lean toward continuing with raise
          if (requiredEquity < 0.40) {
            if (rand < 0.05) return { action: 'fold' };
            if (rand < 0.50 && this.canRaise(state, player)) return this.buildRaise(state, player, 2.5 + rand);
            return { action: 'call' };
          }
          if (rand < 0.15) return { action: 'fold' };
          if (rand < 0.45 && this.canRaise(state, player)) return this.buildRaise(state, player, 2 + rand);
          return { action: 'call' };
        }
        // River bluff opportunity
        if (state.phase === 'RIVER' && rand < 0.18 && this.canRaise(state, player)) {
          return this.buildRaise(state, player, 2 + rand * 2);
        }
        if (rand < 0.40 && this.canRaise(state, player)) return this.buildRaise(state, player, 2 + rand);
        return { action: 'check' };
      }

      case 'TAG':
      default: {
        // Tight aggressive: plays fewer hands but bets/raises when in
        if (toCall > 0) {
          if (toCall >= player.chips) return { action: 'allin' };
          if (toCall > player.chips * 0.4) {
            return rand < 0.55 ? { action: 'fold' } : { action: 'call' };
          }
          // Fold more from early position when pot odds aren't great
          const foldThreshold = isLatePosition ? 0.06 : 0.14;
          if (rand < foldThreshold) return { action: 'fold' };
          const raiseThreshold = isLatePosition ? 0.35 : 0.22;
          if (rand < raiseThreshold && this.canRaise(state, player)) {
            return this.buildRaise(state, player, 2 + rand * 2);
          }
          return { action: 'call' };
        }
        // Occasional river bluff (10-15%) when checked to
        if (state.phase === 'RIVER' && rand < 0.12 && this.canRaise(state, player)) {
          return this.buildRaise(state, player, 2 + rand);
        }
        const raiseChance = isLatePosition ? 0.30 : 0.18;
        if (rand < raiseChance && this.canRaise(state, player)) {
          return this.buildRaise(state, player, 2 + rand * 2);
        }
        return { action: 'check' };
      }
    }
  }

  private canRaise(state: GameState, player: GamePlayer): boolean {
    return (player.chips + player.currentBet) > (state.currentBet + state.minRaise);
  }

  private buildRaise(
    state: GameState,
    player: GamePlayer,
    multiplier = 2,
  ): { action: PlayerAction; amount: number } {
    const minTarget = state.currentBet + state.minRaise;
    const maxTarget = player.chips + player.currentBet;
    const target = Math.min(state.currentBet + state.minRaise * multiplier, maxTarget);
    return { action: 'raise', amount: Math.max(minTarget, Math.floor(target)) };
  }
}
