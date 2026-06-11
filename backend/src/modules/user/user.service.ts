import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async checkDailyBonus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lastDailyBonus: true, loginStreak: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    const todayMidnight = new Date(now); todayMidnight.setHours(0, 0, 0, 0);

    const alreadyClaimed = user.lastDailyBonus && user.lastDailyBonus >= todayMidnight;
    return {
      available: !alreadyClaimed,
      streak: user.loginStreak,
    };
  }

  async claimDailyBonus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lastDailyBonus: true, loginStreak: true, chipBalance: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    const todayMidnight = new Date(now); todayMidnight.setHours(0, 0, 0, 0);
    const yesterdayMidnight = new Date(todayMidnight); yesterdayMidnight.setDate(yesterdayMidnight.getDate() - 1);

    if (user.lastDailyBonus && user.lastDailyBonus >= todayMidnight) {
      throw new BadRequestException('Bugün zaten bonus aldınız');
    }

    // Streak: consecutive if last claim was yesterday
    const wasYesterday = user.lastDailyBonus && user.lastDailyBonus >= yesterdayMidnight;
    const newStreak = wasYesterday ? user.loginStreak + 1 : 1;

    // Bonus amount: base 500, 7-day streak = 2000, 30-day streak = 10000
    let bonus = 500;
    if (newStreak >= 30) bonus = 10000;
    else if (newStreak >= 7) bonus = 2000;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: bonus }, lastDailyBonus: now, loginStreak: newStreak },
      select: { chipBalance: true },
    });

    return { bonus, streak: newStreak, chipBalance: updated.chipBalance };
  }

  async getLeaderboard() {
    const users = await this.prisma.user.findMany({
      where: { username: { not: { startsWith: 'Bot_' } } },
      select: {
        id: true,
        username: true,
        avatar: true,
        chipBalance: true,
        playerStats: { select: { winCount: true, handsPlayed: true, biggestPot: true } },
        _count: { select: { achievements: true } },
      },
    });

    const byChips = [...users]
      .sort((a, b) => b.chipBalance - a.chipBalance)
      .slice(0, 20)
      .map((u, i) => ({
        rank: i + 1,
        userId: u.id,
        username: u.username,
        avatar: u.avatar,
        value: u.chipBalance,
        achievementCount: u._count.achievements,
      }));

    const byWins = [...users]
      .sort((a, b) => (b.playerStats?.winCount ?? 0) - (a.playerStats?.winCount ?? 0))
      .slice(0, 20)
      .map((u, i) => ({
        rank: i + 1,
        userId: u.id,
        username: u.username,
        avatar: u.avatar,
        value: u.playerStats?.winCount ?? 0,
        achievementCount: u._count.achievements,
      }));

    const byBiggestPot = [...users]
      .sort((a, b) => (b.playerStats?.biggestPot ?? 0) - (a.playerStats?.biggestPot ?? 0))
      .slice(0, 20)
      .map((u, i) => ({
        rank: i + 1,
        userId: u.id,
        username: u.username,
        avatar: u.avatar,
        value: u.playerStats?.biggestPot ?? 0,
        achievementCount: u._count.achievements,
      }));

    return { byChips, byWins, byBiggestPot };
  }

  async getAchievements(userId: string) {
    const ACHIEVEMENT_META: Record<string, { label: string; icon: string; description: string }> = {
      FIRST_WIN:    { label: 'İlk Galibiyet',    icon: '🏆', description: 'İlk elini kazan!' },
      BIG_POT:      { label: 'Büyük Pot',         icon: '💰', description: '500+ çiplik pot kazan.' },
      BLUFF_WIN:    { label: 'Blöfçü',            icon: '🎭', description: 'Rakipler çekilerek el kazan.' },
      ALL_IN_HERO:  { label: 'All-In Kahraman',   icon: '⚡', description: 'All-in showdownu kazan.' },
      FISH:         { label: 'Balık',             icon: '🐟', description: '10 el oyna.' },
      SHARK:        { label: 'Köpekbalığı',       icon: '🦈', description: '50 el oyna.' },
    };
    const rows = await this.prisma.achievement.findMany({
      where: { userId },
      orderBy: { awardedAt: 'asc' },
    });
    return rows.map(r => ({
      type: r.type,
      awardedAt: r.awardedAt.toISOString(),
      ...(ACHIEVEMENT_META[r.type] ?? { label: r.type, icon: '🎖', description: '' }),
    }));
  }

  async getStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, chipBalance: true, playerStats: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const ps = user.playerStats;
    return {
      username: user.username,
      chipBalance: user.chipBalance,
      handsPlayed: ps?.handsPlayed ?? 0,
      vpip: ps && ps.handsPlayed > 0 ? Math.round((ps.vpipCount / ps.handsPlayed) * 100) : 0,
      pfr: ps && ps.handsPlayed > 0 ? Math.round((ps.pfrCount / ps.handsPlayed) * 100) : 0,
      winRate: ps && ps.handsPlayed > 0 ? Math.round((ps.winCount / ps.handsPlayed) * 100) : 0,
      totalWon: ps?.totalWon ?? 0,
      totalLost: ps?.totalLost ?? 0,
      biggestPot: ps?.biggestPot ?? 0,
    };
  }

  async buyChips(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chipBalance: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.chipBalance >= 500) throw new BadRequestException('You have enough chips');

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: 1000 } },
      select: { chipBalance: true },
    });
    return { chipBalance: updated.chipBalance };
  }

  async bonusChips(userId: string, phrase: string) {
    const SECRET = 'furkanın taşşaklarını yalıyayım';
    if (phrase.trim().toLowerCase() !== SECRET) {
      throw new BadRequestException('WRONG_PHRASE');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chipBalance: true, lastBonusClaim: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    if (user.lastBonusClaim) {
      const lastMidnight = new Date(now);
      lastMidnight.setHours(0, 0, 0, 0);
      if (user.lastBonusClaim >= lastMidnight) {
        throw new BadRequestException('ALREADY_CLAIMED');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: 1000 }, lastBonusClaim: now },
      select: { chipBalance: true },
    });
    return { chipBalance: updated.chipBalance };
  }
}
