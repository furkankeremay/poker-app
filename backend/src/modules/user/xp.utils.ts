export const XP_PLAY_HAND = 1;
export const XP_WIN_HAND = 5;
export const XP_WIN_TOURNAMENT = 50;
export const XP_DAILY_LOGIN = 10;

export function getLevelFromXP(xp: number): number {
  if (xp >= 1000) return 5 + Math.floor((xp - 1000) / 500);
  if (xp >= 500) return 4;
  if (xp >= 250) return 3;
  if (xp >= 100) return 2;
  return 1;
}

export function getXPForNextLevel(level: number): number {
  if (level < 1) return 100;
  if (level === 1) return 100;
  if (level === 2) return 250;
  if (level === 3) return 500;
  if (level === 4) return 1000;
  return 1000 + (level - 4) * 500;
}

export function getLevelBadge(level: number): string {
  if (level >= 10) return '💎';
  if (level >= 7) return '🥇';
  if (level >= 4) return '🥈';
  return '🥉';
}

export function getLevelLabel(level: number): string {
  if (level >= 10) return 'Diamond';
  if (level >= 7) return 'Gold';
  if (level >= 4) return 'Silver';
  return 'Bronze';
}
