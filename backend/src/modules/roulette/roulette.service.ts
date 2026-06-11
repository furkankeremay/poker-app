import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface RouletteBet {
  type: 'number' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'
      | 'dozen1' | 'dozen2' | 'dozen3' | 'col1' | 'col2' | 'col3';
  number?: number;
  amount: number;
}

const RED_NUMS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

const VALID_TYPES = new Set([
  'number','red','black','odd','even','low','high',
  'dozen1','dozen2','dozen3','col1','col2','col3',
]);

function calcPayout(bet: RouletteBet, result: number): number {
  switch (bet.type) {
    case 'number':  return bet.number === result ? bet.amount * 36 : 0;
    case 'red':     return RED_NUMS.has(result)                    ? bet.amount * 2 : 0;
    case 'black':   return (result > 0 && !RED_NUMS.has(result))   ? bet.amount * 2 : 0;
    case 'odd':     return (result > 0 && result % 2 === 1)        ? bet.amount * 2 : 0;
    case 'even':    return (result > 0 && result % 2 === 0)        ? bet.amount * 2 : 0;
    case 'low':     return (result >= 1 && result <= 18)           ? bet.amount * 2 : 0;
    case 'high':    return (result >= 19 && result <= 36)          ? bet.amount * 2 : 0;
    case 'dozen1':  return (result >= 1  && result <= 12)          ? bet.amount * 3 : 0;
    case 'dozen2':  return (result >= 13 && result <= 24)          ? bet.amount * 3 : 0;
    case 'dozen3':  return (result >= 25 && result <= 36)          ? bet.amount * 3 : 0;
    case 'col1':    return (result > 0 && result % 3 === 1)        ? bet.amount * 3 : 0;
    case 'col2':    return (result > 0 && result % 3 === 2)        ? bet.amount * 3 : 0;
    case 'col3':    return (result > 0 && result % 3 === 0)        ? bet.amount * 3 : 0;
    default:        return 0;
  }
}

@Injectable()
export class RouletteService {
  constructor(private readonly prisma: PrismaService) {}

  async spin(userId: string, bets: RouletteBet[]) {
    if (!bets?.length) throw new BadRequestException('En az bir bahis gerekli');

    for (const b of bets) {
      if (!VALID_TYPES.has(b.type)) throw new BadRequestException(`Geçersiz bahis tipi: ${b.type}`);
      if (!Number.isInteger(b.amount) || b.amount < 1) throw new BadRequestException('Bahis miktarı geçersiz');
      if (b.type === 'number') {
        if (b.number === undefined || b.number < 0 || b.number > 36) throw new BadRequestException('Geçersiz numara');
      }
    }

    const totalBet = bets.reduce((s, b) => s + b.amount, 0);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException();
    if (user.chipBalance < totalBet) throw new BadRequestException('Yetersiz bakiye');

    await this.prisma.user.update({ where: { id: userId }, data: { chipBalance: { decrement: totalBet } } });

    const result = Math.floor(Math.random() * 37); // 0–36

    let totalPayout = 0;
    const betResults = bets.map(bet => {
      const payout = calcPayout(bet, result);
      totalPayout += payout;
      return { type: bet.type, number: bet.number, amount: bet.amount, won: payout > 0, payout };
    });

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: totalPayout } },
    });

    console.log(`[roulette/spin] userId=${userId} result=${result} totalBet=${totalBet} totalPayout=${totalPayout}`);
    return {
      result,
      totalBet,
      totalPayout,
      netWinnings: totalPayout - totalBet,
      betResults,
      balance: updated.chipBalance,
    };
  }
}
