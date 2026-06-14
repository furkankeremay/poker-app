import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { getLevelFromXP, getXPForNextLevel, XP_DAILY_LOGIN } from './xp.utils';

@Injectable()
export class UserService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationService: NotificationService,
  ) {}

  onModuleInit() {
    // Take a snapshot immediately (catches the case where the server restarts after midnight)
    void this.takeDailySnapshot();
    // Schedule at midnight
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    const msUntilMidnight = tomorrow.getTime() - now.getTime();
    setTimeout(() => {
      void this.takeDailySnapshot();
      setInterval(() => void this.takeDailySnapshot(), 24 * 60 * 60 * 1000);
    }, msUntilMidnight);
  }

  async takeDailySnapshot() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const users = await this.prisma.user.findMany({ select: { id: true, chipBalance: true } });
    for (const u of users) {
      await this.prisma.dailyBalance.upsert({
        where: { userId_date: { userId: u.id, date: today } },
        update: {},
        create: { userId: u.id, date: today, balance: u.chipBalance },
      });
    }
  }

  async getBalanceHistory(userId: string) {
    const since = new Date();
    since.setDate(since.getDate() - 29);
    since.setHours(0, 0, 0, 0);
    const rows = await this.prisma.dailyBalance.findMany({
      where: { userId, date: { gte: since } },
      orderBy: { date: 'asc' },
      select: { date: true, balance: true },
    });
    return rows.map(r => ({
      date: r.date.toISOString().slice(0, 10),
      balance: r.balance,
    }));
  }

  async getPlayerOfDay() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const todayRows = await this.prisma.dailyBalance.findMany({
      where: { date: { gte: today } },
      select: { userId: true, balance: true },
    });
    const yesterdayRows = await this.prisma.dailyBalance.findMany({
      where: { date: { gte: yesterday, lt: today } },
      select: { userId: true, balance: true },
    });
    const yMap = new Map(yesterdayRows.map(r => [r.userId, r.balance]));
    let best: { userId: string; gain: number } | null = null;
    for (const r of todayRows) {
      const gain = r.balance - (yMap.get(r.userId) ?? r.balance);
      if (!best || gain > best.gain) best = { userId: r.userId, gain };
    }
    if (!best || best.gain <= 0) {
      const top = await this.prisma.user.findFirst({
        where: { username: { not: { startsWith: 'Bot_' } } },
        orderBy: { chipBalance: 'desc' },
        select: { id: true, username: true, avatar: true, chipBalance: true, level: true },
      });
      if (!top) return null;
      return { userId: top.id, username: top.username, avatar: top.avatar, chipBalance: top.chipBalance, level: top.level, gain: 0 };
    }
    const u = await this.prisma.user.findUnique({
      where: { id: best.userId },
      select: { id: true, username: true, avatar: true, chipBalance: true, level: true },
    });
    if (!u) return null;
    return { userId: u.id, username: u.username, avatar: u.avatar, chipBalance: u.chipBalance, level: u.level, gain: best.gain };
  }

  async getBigHands() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const hands = await this.prisma.handHistory.findMany({
      where: { pot: { gte: 5000 }, createdAt: { gte: since } },
      orderBy: { pot: 'desc' },
      take: 8,
      select: { id: true, roomCode: true, handNumber: true, pot: true, winnerNames: true, communityCards: true, createdAt: true, bigBlind: true },
    });
    return hands.map(h => ({
      id: h.id,
      roomCode: h.roomCode,
      handNumber: h.handNumber,
      pot: h.pot,
      winnerNames: JSON.parse(h.winnerNames) as string[],
      communityCards: JSON.parse(h.communityCards) as { rank: string; suit: string }[],
      createdAt: h.createdAt,
      bigBlind: h.bigBlind,
    }));
  }

  async addXP(userId: string, amount: number): Promise<{ xp: number; level: number; leveledUp: boolean }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { xp: true, level: true } });
    if (!user) return { xp: 0, level: 1, leveledUp: false };
    const newXP = user.xp + amount;
    const newLevel = getLevelFromXP(newXP);
    const leveledUp = newLevel > user.level;
    await this.prisma.user.update({ where: { id: userId }, data: { xp: newXP, level: newLevel } });
    return { xp: newXP, level: newLevel, leveledUp };
  }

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

    await this.addXP(userId, XP_DAILY_LOGIN);
    await this.notificationService.create(userId, 'daily_bonus', `Günlük bonus alındı: +${bonus.toLocaleString()} 🪙 (${newStreak} günlük seri)`);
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

  private generateReferralCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  async ensureReferralCode(userId: string): Promise<string> {
    let user = await this.prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
    if (!user) throw new NotFoundException('User not found');
    if (user.referralCode) return user.referralCode;
    for (;;) {
      const code = this.generateReferralCode();
      const clash = await this.prisma.user.findUnique({ where: { referralCode: code } });
      if (!clash) {
        await this.prisma.user.update({ where: { id: userId }, data: { referralCode: code } });
        return code;
      }
    }
  }

  async getProfile(userId: string) {
    const referralCode = await this.ensureReferralCode(userId);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        avatar: true,
        chipBalance: true,
        loginStreak: true,
        lastDailyBonus: true,
        createdAt: true,
        xp: true,
        level: true,
        playerStats: true,
        achievements: { orderBy: { awardedAt: 'asc' } },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const ACHIEVEMENT_META: Record<string, { label: string; icon: string; description: string }> = {
      FIRST_WIN:    { label: 'İlk Galibiyet',    icon: '🏆', description: 'İlk elini kazan!' },
      BIG_POT:      { label: 'Büyük Pot',         icon: '💰', description: '500+ çiplik pot kazan.' },
      BLUFF_WIN:    { label: 'Blöfçü',            icon: '🎭', description: 'Rakipler çekilerek el kazan.' },
      ALL_IN_HERO:  { label: 'All-In Kahraman',   icon: '⚡', description: 'All-in showdownu kazan.' },
      FISH:         { label: 'Balık',             icon: '🐟', description: '10 el oyna.' },
      SHARK:        { label: 'Köpekbalığı',       icon: '🦈', description: '50 el oyna.' },
    };

    const ps = user.playerStats;
    const now = new Date();
    const todayMidnight = new Date(now); todayMidnight.setHours(0, 0, 0, 0);
    const dailyBonusAvailable = !user.lastDailyBonus || user.lastDailyBonus < todayMidnight;

    // Last 10 hand histories the user participated in
    const handHistories = await this.prisma.handHistory.findMany({
      where: { players: { some: { userId } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { players: { where: { userId } } },
    });

    const xp = user.xp ?? 0;
    const level = user.level ?? 1;
    const nextLevelXP = getXPForNextLevel(level);
    const prevLevelXP = getXPForNextLevel(level - 1);
    const xpProgress = nextLevelXP > prevLevelXP ? (xp - prevLevelXP) / (nextLevelXP - prevLevelXP) : 1;

    return {
      id: user.id,
      username: user.username,
      avatar: user.avatar,
      chipBalance: user.chipBalance,
      loginStreak: user.loginStreak,
      dailyBonusAvailable,
      referralCode,
      createdAt: user.createdAt.toISOString(),
      xp,
      level,
      xpToNextLevel: nextLevelXP - xp,
      xpProgress: Math.min(1, Math.max(0, xpProgress)),
      stats: {
        handsPlayed: ps?.handsPlayed ?? 0,
        winCount: ps?.winCount ?? 0,
        totalWon: ps?.totalWon ?? 0,
        totalLost: ps?.totalLost ?? 0,
        biggestPot: ps?.biggestPot ?? 0,
        vpip: ps && ps.handsPlayed > 0 ? Math.round((ps.vpipCount / ps.handsPlayed) * 100) : 0,
        pfr: ps && ps.handsPlayed > 0 ? Math.round((ps.pfrCount / ps.handsPlayed) * 100) : 0,
        winRate: ps && ps.handsPlayed > 0 ? Math.round((ps.winCount / ps.handsPlayed) * 100) : 0,
      },
      achievements: user.achievements.map(a => ({
        type: a.type,
        awardedAt: a.awardedAt.toISOString(),
        ...(ACHIEVEMENT_META[a.type] ?? { label: a.type, icon: '🎖', description: '' }),
      })),
      handHistory: handHistories.map(h => ({
        id: h.id,
        handNumber: h.handNumber,
        roomCode: h.roomCode,
        pot: h.pot,
        winnerNames: JSON.parse(h.winnerNames) as string[],
        communityCards: JSON.parse(h.communityCards) as string[],
        createdAt: h.createdAt.toISOString(),
        chipDelta: h.players[0]?.chipDelta ?? 0,
      })),
    };
  }

  async getHandDetail(handId: string, userId: string) {
    const hand = await this.prisma.handHistory.findUnique({
      where: { id: handId },
      include: { players: true },
    });
    if (!hand) throw new NotFoundException('El geçmişi bulunamadı');
    // Only allow players who participated to view full details
    const participated = hand.players.some(p => p.userId === userId);
    return {
      id: hand.id,
      roomCode: hand.roomCode,
      handNumber: hand.handNumber,
      pot: hand.pot,
      winnerIds: JSON.parse(hand.winnerIds) as string[],
      winnerNames: JSON.parse(hand.winnerNames) as string[],
      communityCards: JSON.parse(hand.communityCards) as { suit: string; rank: string }[],
      createdAt: hand.createdAt.toISOString(),
      players: hand.players.map(p => ({
        userId: p.userId,
        username: p.username,
        holeCards: participated ? (JSON.parse(p.holeCards) as { suit: string; rank: string }[]) : [],
        chipDelta: p.chipDelta,
      })),
    };
  }

  async getReferralStats(userId: string) {
    const referralCode = await this.ensureReferralCode(userId);
    const referredCount = await this.prisma.user.count({ where: { referredBy: userId } });
    return {
      referralCode,
      referredCount,
      totalEarned: referredCount * 500,
    };
  }

  async updateUsername(userId: string, username: string) {
    if (username.length < 3 || username.length > 20) {
      throw new BadRequestException('Kullanıcı adı 3-20 karakter arasında olmalı');
    }
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      throw new BadRequestException('Kullanıcı adı sadece harf, rakam ve alt çizgi içerebilir');
    }
    const existing = await this.prisma.user.findUnique({ where: { username } });
    if (existing && existing.id !== userId) throw new ConflictException('Bu kullanıcı adı zaten alınmış');
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { username },
      select: { username: true },
    });
    return { username: updated.username };
  }

  async getStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, chipBalance: true, playerStats: true, xp: true, level: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const ps = user.playerStats;
    return {
      username: user.username,
      chipBalance: user.chipBalance,
      xp: user.xp ?? 0,
      level: user.level ?? 1,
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

  async getTournamentHistory(userId: string) {
    const entries = await this.prisma.tournamentPlayer.findMany({
      where: { userId },
      include: {
        tournament: {
          select: { id: true, name: true, tournamentType: true, buyIn: true, maxPlayers: true, registeredCount: true, startTime: true, status: true },
        },
      },
      orderBy: { tournament: { startTime: 'desc' } },
    });

    const totalBuyIn = entries.reduce((s, e) => s + e.tournament.buyIn * (1 + e.rebuyCount), 0);
    const totalPrize = entries.reduce((s, e) => s + e.prizeWon, 0);
    const roi = totalBuyIn > 0 ? Math.round(((totalPrize - totalBuyIn) / totalBuyIn) * 100) : 0;
    const itm = entries.length > 0
      ? Math.round((entries.filter(e => e.prizeWon > 0).length / entries.length) * 100)
      : 0;

    return {
      entries: entries.map(e => ({
        tournamentId: e.tournament.id,
        name: e.tournament.name,
        type: e.tournament.tournamentType,
        buyIn: e.tournament.buyIn,
        players: e.tournament.registeredCount,
        finishPosition: e.finishPosition,
        prizeWon: e.prizeWon,
        status: e.status,
        date: e.tournament.startTime.toISOString(),
        rebuyCount: e.rebuyCount,
      })),
      stats: { totalBuyIn, totalPrize, roi, itm, played: entries.length },
    };
  }
}
