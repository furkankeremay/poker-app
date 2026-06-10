import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisStateService } from '../game/redis-state.service';

export interface HiloCard {
  rank: number; // 2–14 (Ace = 14)
  suit: 'S' | 'H' | 'D' | 'C';
}

interface HiloSession {
  deck: HiloCard[];
  currentCard: HiloCard;
  bet: number;
  multiplier: number;
  streak: number;
}

const SUITS: HiloCard['suit'][] = ['S', 'H', 'D', 'C'];
const HOUSE_EDGE = 0.95;

function buildDeck(): HiloCard[] {
  const deck: HiloCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function calcMultipliers(rank: number): { higher: number; lower: number; same: number } {
  const higherWins = 14 - rank;
  const lowerWins  = rank - 2;
  const higher = higherWins > 0 ? Math.round((13 / higherWins) * HOUSE_EDGE * 100) / 100 : 0;
  const lower  = lowerWins  > 0 ? Math.round((13 / lowerWins)  * HOUSE_EDGE * 100) / 100 : 0;
  const same   = Math.round((13 / 1) * HOUSE_EDGE * 100) / 100; // always 12.35x — rare high reward
  return { higher, lower, same };
}

@Injectable()
export class HiloService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisState: RedisStateService,
  ) {}

  private key(userId: string) { return `hilo:${userId}`; }

  async start(userId: string, bet: number) {
    if (!Number.isInteger(bet) || bet < 1) throw new BadRequestException('Geçersiz bahis miktarı');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < bet) throw new BadRequestException('Yetersiz bakiye');

    await this.redisState.deleteRaw(this.key(userId));

    const deck = shuffle(buildDeck());
    const currentCard = deck.pop()!;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { decrement: bet } },
    });

    const session: HiloSession = { deck, currentCard, bet, multiplier: 1.0, streak: 0 };
    await this.redisState.setRaw(this.key(userId), JSON.stringify(session), 1800);

    console.log(`[hilo/start] userId=${userId} bet=${bet} firstCard=${currentCard.rank}${currentCard.suit}`);

    return {
      card: currentCard,
      bet,
      multiplier: 1.0,
      streak: 0,
      nextMultipliers: calcMultipliers(currentCard.rank),
      balance: updated.chipBalance,
    };
  }

  async guess(userId: string, direction: 'higher' | 'lower' | 'same') {
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) throw new BadRequestException('Aktif oturum yok. Önce bahis koyun.');
    const session = JSON.parse(raw) as HiloSession;

    if (session.deck.length === 0) return this.collect(userId);

    // Server-side guard: reject impossible guesses WITHOUT ending the session
    const currentRank = session.currentCard.rank;
    if (direction === 'higher' && currentRank === 14)
      throw new BadRequestException('As en yüksek kart — yüksek tahmin yapılamaz.');
    if (direction === 'lower' && currentRank === 2)
      throw new BadRequestException('2 en düşük kart — düşük tahmin yapılamaz.');

    const nextCard = session.deck.pop()!;
    const prev = session.currentCard.rank;
    const next = nextCard.rank;
    const won = direction === 'higher' ? next > prev : direction === 'lower' ? next < prev : next === prev;

    if (!won) {
      await this.redisState.deleteRaw(this.key(userId));
      console.log(`[hilo/guess] userId=${userId} LOST direction=${direction} prev=${prev} next=${next} streak=${session.streak}`);
      return {
        won: false as const,
        nextCard,
        prevMultiplier: session.multiplier,
        streak: session.streak,
      };
    }

    const mults = calcMultipliers(prev);
    const roundMult = direction === 'higher' ? mults.higher : direction === 'lower' ? mults.lower : mults.same;
    const newMultiplier = Math.round(session.multiplier * roundMult * 100) / 100;

    const updated: HiloSession = {
      ...session,
      currentCard: nextCard,
      multiplier: newMultiplier,
      streak: session.streak + 1,
    };
    await this.redisState.setRaw(this.key(userId), JSON.stringify(updated), 1800);

    console.log(`[hilo/guess] userId=${userId} WON streak=${updated.streak} mult=${newMultiplier} direction=${direction} prev=${prev} next=${next}`);

    return {
      won: true as const,
      nextCard,
      multiplier: newMultiplier,
      streak: updated.streak,
      winnings: Math.floor(updated.bet * newMultiplier),
      nextMultipliers: calcMultipliers(nextCard.rank),
      deckRemaining: updated.deck.length,
    };
  }

  async collect(userId: string) {
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) throw new BadRequestException('Aktif oturum yok');
    const session = JSON.parse(raw) as HiloSession;
    if (session.streak === 0) throw new BadRequestException('Henüz kazanç yok. Önce bir tahmin yapın.');

    const winnings = Math.floor(session.bet * session.multiplier);
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: winnings } },
    });

    await this.redisState.deleteRaw(this.key(userId));
    console.log(`[hilo/collect] userId=${userId} winnings=${winnings} bet=${session.bet} mult=${session.multiplier} streak=${session.streak}`);

    return {
      winnings,
      bet: session.bet,
      multiplier: session.multiplier,
      streak: session.streak,
      balance: user.chipBalance,
    };
  }

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { chipBalance: true } });
    const balance = user?.chipBalance ?? 0;
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) return { active: false as const, balance };
    const session = JSON.parse(raw) as HiloSession;
    return {
      active: true as const,
      card: session.currentCard,
      bet: session.bet,
      multiplier: session.multiplier,
      streak: session.streak,
      winnings: Math.floor(session.bet * session.multiplier),
      nextMultipliers: calcMultipliers(session.currentCard.rank),
      deckRemaining: session.deck.length,
      balance,
    };
  }
}
