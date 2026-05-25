import { Injectable } from '@nestjs/common';
import type { GameState, GamePlayer, PlayerAction } from './game-engine';

@Injectable()
export class BotService {
  isBot(username: string): boolean {
    return username.startsWith('Bot_');
  }

  decideAction(state: GameState, botUserId: string): { action: PlayerAction; amount?: number } {
    const player = state.players.find(p => p.userId === botUserId);
    if (!player) return { action: 'fold' };

    const toCall = state.currentBet - player.currentBet;
    const rand = Math.random();

    if (toCall > 0) {
      if (toCall >= player.chips) return { action: 'allin' };

      // Large call (> 40% of stack) — fold half the time
      if (toCall > player.chips * 0.4) {
        return rand < 0.5 ? { action: 'fold' } : { action: 'call' };
      }

      // Standard facing-a-bet: ~8% fold, ~22% raise, rest call
      if (rand < 0.08) return { action: 'fold' };
      if (rand < 0.30 && this.canRaise(state, player)) {
        return this.buildRaise(state, player);
      }
      return { action: 'call' };
    }

    // No bet to match — 25% raise, rest check
    if (rand < 0.25 && this.canRaise(state, player)) {
      return this.buildRaise(state, player);
    }
    return { action: 'check' };
  }

  private canRaise(state: GameState, player: GamePlayer): boolean {
    return (player.chips + player.currentBet) > (state.currentBet + state.minRaise);
  }

  private buildRaise(
    state: GameState,
    player: GamePlayer,
  ): { action: PlayerAction; amount: number } {
    const minTarget = state.currentBet + state.minRaise;
    const maxTarget = player.chips + player.currentBet;
    // Raise to 2–4× the minimum raise increment above current bet
    const multiplier = 2 + Math.floor(Math.random() * 3);
    const target = Math.min(state.currentBet + state.minRaise * multiplier, maxTarget);
    return { action: 'raise', amount: Math.max(minTarget, target) };
  }
}
