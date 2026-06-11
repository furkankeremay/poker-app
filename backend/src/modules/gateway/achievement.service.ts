import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const ACHIEVEMENT_META: Record<string, { label: string; icon: string; description: string }> = {
  FIRST_WIN:    { label: 'İlk Galibiyet',    icon: '🏆', description: 'İlk elini kazan!' },
  BIG_POT:      { label: 'Büyük Pot',         icon: '💰', description: '500+ çiplik pot kazan.' },
  BLUFF_WIN:    { label: 'Blöfçü',            icon: '🎭', description: 'Rakipler çekilerek el kazan.' },
  ALL_IN_HERO:  { label: 'All-In Kahraman',   icon: '⚡', description: 'All-in showdownu kazan.' },
  FISH:         { label: 'Balık',             icon: '🐟', description: '10 el oyna.' },
  SHARK:        { label: 'Köpekbalığı',       icon: '🦈', description: '50 el oyna.' },
};

@Injectable()
export class AchievementService {
  constructor(private readonly prisma: PrismaService) {}

  async checkAndAward(
    userId: string,
    events: {
      isWinner?: boolean;
      potAmount?: number;
      isBluffWin?: boolean;
      isAllInWin?: boolean;
      handsPlayed?: number;
    },
  ): Promise<string[]> {
    const existing = await this.prisma.achievement.findMany({
      where: { userId },
      select: { type: true },
    });
    const existingTypes = new Set(existing.map(a => a.type));
    const toAward: string[] = [];

    if (events.isWinner && !existingTypes.has('FIRST_WIN')) toAward.push('FIRST_WIN');
    if (events.isWinner && (events.potAmount ?? 0) >= 500 && !existingTypes.has('BIG_POT')) toAward.push('BIG_POT');
    if (events.isBluffWin && !existingTypes.has('BLUFF_WIN')) toAward.push('BLUFF_WIN');
    if (events.isAllInWin && !existingTypes.has('ALL_IN_HERO')) toAward.push('ALL_IN_HERO');
    if ((events.handsPlayed ?? 0) >= 10 && !existingTypes.has('FISH')) toAward.push('FISH');
    if ((events.handsPlayed ?? 0) >= 50 && !existingTypes.has('SHARK')) toAward.push('SHARK');

    if (toAward.length > 0) {
      await this.prisma.achievement.createMany({
        data: toAward.map(type => ({ userId, type })),
        skipDuplicates: true,
      });
    }
    return toAward;
  }

  async getUserAchievements(userId: string) {
    const rows = await this.prisma.achievement.findMany({
      where: { userId },
      orderBy: { awardedAt: 'asc' },
    });
    return rows.map(r => ({
      type: r.type,
      awardedAt: r.awardedAt.toISOString(),
      ...ACHIEVEMENT_META[r.type],
    }));
  }
}
