import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisStateService } from '../game/redis-state.service';

export interface BJCard { rank: number; suit: 'S' | 'H' | 'D' | 'C' }

interface BJSession {
  deck: BJCard[];
  playerHand: BJCard[];
  dealerHand: BJCard[];
  bet: number;
  status: 'playing' | 'done';
}

const SUITS: BJCard['suit'][] = ['S', 'H', 'D', 'C'];

function buildDeck(): BJCard[] {
  const deck: BJCard[] = [];
  for (const suit of SUITS)
    for (let rank = 1; rank <= 13; rank++)
      deck.push({ rank, suit });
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

export function handValue(cards: BJCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 1) { aces++; total += 11; }
    else total += Math.min(c.rank, 10);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

function isBlackjack(cards: BJCard[]): boolean {
  return cards.length === 2 && handValue(cards) === 21;
}

@Injectable()
export class BlackjackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisState: RedisStateService,
  ) {}

  private key(userId: string) { return `blackjack:${userId}`; }

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { chipBalance: true } });
    const balance = user?.chipBalance ?? 0;
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) return { active: false as const, balance };
    const session = JSON.parse(raw) as BJSession;
    if (session.status === 'done') {
      await this.redisState.deleteRaw(this.key(userId));
      return { active: false as const, balance };
    }
    return {
      active: true as const,
      playerHand: session.playerHand,
      dealerVisible: session.dealerHand[0],
      playerValue: handValue(session.playerHand),
      dealerVisibleValue: handValue([session.dealerHand[0]]),
      bet: session.bet,
      balance,
      canDouble: session.playerHand.length === 2 && balance >= session.bet,
    };
  }

  async start(userId: string, bet: number) {
    if (!Number.isInteger(bet) || bet < 1) throw new BadRequestException('Geçersiz bahis miktarı');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < bet) throw new BadRequestException('Yetersiz bakiye');

    await this.redisState.deleteRaw(this.key(userId));
    const deck = shuffle(buildDeck());
    const playerHand: BJCard[] = [deck.pop()!, deck.pop()!];
    const dealerHand: BJCard[] = [deck.pop()!, deck.pop()!];

    const afterBet = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { decrement: bet } },
    });

    const playerBJ = isBlackjack(playerHand);
    const dealerBJ = isBlackjack(dealerHand);

    if (playerBJ || dealerBJ) {
      let result: string;
      let toReturn: number;
      if (playerBJ && dealerBJ) { result = 'push'; toReturn = bet; }
      else if (playerBJ)        { result = 'blackjack'; toReturn = bet + Math.floor(bet * 1.5); }
      else                      { result = 'lose'; toReturn = 0; }

      const final = await this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { increment: toReturn } },
      });
      console.log(`[blackjack/start] userId=${userId} bet=${bet} result=${result} toReturn=${toReturn}`);
      return {
        status: 'done' as const,
        playerHand, dealerHand,
        playerValue: handValue(playerHand), dealerValue: handValue(dealerHand),
        result, winnings: toReturn - bet, balance: final.chipBalance,
      };
    }

    const session: BJSession = { deck, playerHand, dealerHand, bet, status: 'playing' };
    await this.redisState.setRaw(this.key(userId), JSON.stringify(session), 1800);
    console.log(`[blackjack/start] userId=${userId} bet=${bet} player=${handValue(playerHand)} dealerUp=${dealerHand[0].rank}`);
    return {
      status: 'playing' as const,
      playerHand, dealerVisible: dealerHand[0],
      playerValue: handValue(playerHand),
      dealerVisibleValue: handValue([dealerHand[0]]),
      bet, balance: afterBet.chipBalance,
      canDouble: afterBet.chipBalance >= bet,
    };
  }

  async hit(userId: string) {
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) throw new BadRequestException('Aktif oyun yok');
    const session = JSON.parse(raw) as BJSession;
    if (session.status !== 'playing') throw new BadRequestException('Oyun devam etmiyor');

    session.playerHand.push(session.deck.pop()!);
    const pv = handValue(session.playerHand);

    if (pv > 21) {
      session.status = 'done';
      await this.redisState.setRaw(this.key(userId), JSON.stringify(session), 300);
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { chipBalance: true } });
      console.log(`[blackjack/hit] userId=${userId} BUST value=${pv}`);
      return {
        status: 'done' as const, result: 'bust' as const,
        playerHand: session.playerHand, dealerHand: session.dealerHand,
        playerValue: pv, dealerValue: handValue(session.dealerHand),
        winnings: -session.bet, balance: user?.chipBalance ?? 0,
      };
    }

    await this.redisState.setRaw(this.key(userId), JSON.stringify(session), 1800);
    return { status: 'playing' as const, playerHand: session.playerHand, playerValue: pv };
  }

  async stand(userId: string) {
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) throw new BadRequestException('Aktif oyun yok');
    const session = JSON.parse(raw) as BJSession;
    if (session.status !== 'playing') throw new BadRequestException('Oyun devam etmiyor');
    return this.resolve(userId, session);
  }

  async double(userId: string) {
    const raw = await this.redisState.getRaw(this.key(userId));
    if (!raw) throw new BadRequestException('Aktif oyun yok');
    const session = JSON.parse(raw) as BJSession;
    if (session.status !== 'playing') throw new BadRequestException('Oyun devam etmiyor');
    if (session.playerHand.length !== 2) throw new BadRequestException('Sadece ilk turda ikiye katlayabilirsiniz');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.chipBalance < session.bet) throw new BadRequestException('Yetersiz bakiye');

    await this.prisma.user.update({ where: { id: userId }, data: { chipBalance: { decrement: session.bet } } });
    session.bet *= 2;
    session.playerHand.push(session.deck.pop()!);
    return this.resolve(userId, session);
  }

  private async resolve(userId: string, session: BJSession) {
    while (handValue(session.dealerHand) < 17) {
      session.dealerHand.push(session.deck.pop()!);
    }
    session.status = 'done';

    const pv = handValue(session.playerHand);
    const dv = handValue(session.dealerHand);
    const playerBust = pv > 21;
    const dealerBust = dv > 21;

    let result: 'win' | 'lose' | 'push';
    let toReturn: number;
    if (playerBust)        { result = 'lose'; toReturn = 0; }
    else if (dealerBust)   { result = 'win';  toReturn = session.bet * 2; }
    else if (pv > dv)      { result = 'win';  toReturn = session.bet * 2; }
    else if (pv < dv)      { result = 'lose'; toReturn = 0; }
    else                   { result = 'push'; toReturn = session.bet; }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: toReturn } },
    });
    await this.redisState.deleteRaw(this.key(userId));
    console.log(`[blackjack/resolve] userId=${userId} result=${result} pv=${pv} dv=${dv} bet=${session.bet}`);
    return {
      status: 'done' as const,
      playerHand: session.playerHand, dealerHand: session.dealerHand,
      playerValue: pv, dealerValue: dv,
      result, winnings: toReturn - session.bet, balance: updated.chipBalance,
    };
  }
}
