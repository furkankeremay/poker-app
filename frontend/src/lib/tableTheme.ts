export type TableThemeId = 'green' | 'blue' | 'red' | 'purple' | 'black' | 'teal';
export type RailStyleId = 'gold' | 'silver' | 'dark' | 'rosewood';
export type TableBgId = 'dark' | 'navy' | 'midnight';

export interface TableTheme {
  id: TableThemeId;
  name: string;
  felt: string;
  feltShadow: string;
  dashed: string;
  previewColor: string;
}

export interface RailStyle {
  id: RailStyleId;
  name: string;
  gradient: string;
  glow: string;
}

export interface TableBg {
  id: TableBgId;
  name: string;
  background: string;
}

export const TABLE_THEMES: TableTheme[] = [
  {
    id: 'green',
    name: 'Klasik Yeşil',
    felt: 'radial-gradient(ellipse at 50% 42%, #21663a 0%, #1a7a2e 28%, #166328 55%, #0f4d1e 78%, #0a3d18 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.45), inset 0 0 120px rgba(0,0,0,0.25)',
    dashed: '#2a5a30',
    previewColor: '#166328',
  },
  {
    id: 'blue',
    name: 'Gece Mavisi',
    felt: 'radial-gradient(ellipse at 50% 42%, #1e4fa0 0%, #1a4490 28%, #143878 55%, #0f2c60 78%, #09204a 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.50), inset 0 0 120px rgba(0,0,0,0.30)',
    dashed: '#1a3878',
    previewColor: '#143878',
  },
  {
    id: 'red',
    name: 'Kırmızı Kadife',
    felt: 'radial-gradient(ellipse at 50% 42%, #8a1e1e 0%, #7a1818 28%, #661414 55%, #4d0f0f 78%, #3a0a0a 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.50), inset 0 0 120px rgba(0,0,0,0.30)',
    dashed: '#5a1414',
    previewColor: '#661414',
  },
  {
    id: 'purple',
    name: 'Mor Kadife',
    felt: 'radial-gradient(ellipse at 50% 42%, #5a1e8a 0%, #4e1878 28%, #401263 55%, #320d4d 78%, #240938 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.50), inset 0 0 120px rgba(0,0,0,0.30)',
    dashed: '#3a1260',
    previewColor: '#401263',
  },
  {
    id: 'black',
    name: 'Obsidyen',
    felt: 'radial-gradient(ellipse at 50% 42%, #1c1c1c 0%, #141414 28%, #0e0e0e 55%, #080808 78%, #040404 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.70), inset 0 0 120px rgba(0,0,0,0.50)',
    dashed: '#2a2a2a',
    previewColor: '#1c1c1c',
  },
  {
    id: 'teal',
    name: 'Okyanus',
    felt: 'radial-gradient(ellipse at 50% 42%, #0f6b6b 0%, #0c5e5e 28%, #0a4f4f 55%, #073c3c 78%, #052d2d 100%)',
    feltShadow: 'inset 0 0 60px rgba(0,0,0,0.50), inset 0 0 120px rgba(0,0,0,0.30)',
    dashed: '#0a5050',
    previewColor: '#0a4f4f',
  },
];

export const RAIL_STYLES: RailStyle[] = [
  {
    id: 'gold',
    name: 'Altın',
    gradient: 'linear-gradient(150deg, #f0d060 0%, #c9922a 12%, #f5d050 28%, #a86010 48%, #e8b830 65%, #b87020 80%, #8B6914 100%)',
    glow: '0 0 30px rgba(180,120,20,0.4), inset 0 2px 0 rgba(255,255,255,0.35), inset 0 -2px 0 rgba(0,0,0,0.5), 0 6px 24px rgba(0,0,0,0.8)',
  },
  {
    id: 'silver',
    name: 'Gümüş',
    gradient: 'linear-gradient(150deg, #e8e8e8 0%, #a0a0a0 12%, #d8d8d8 28%, #888888 48%, #c8c8c8 65%, #909090 80%, #686868 100%)',
    glow: '0 0 30px rgba(160,160,160,0.35), inset 0 2px 0 rgba(255,255,255,0.4), inset 0 -2px 0 rgba(0,0,0,0.4), 0 6px 24px rgba(0,0,0,0.8)',
  },
  {
    id: 'dark',
    name: 'Siyah',
    gradient: 'linear-gradient(150deg, #3a3a3a 0%, #1a1a1a 12%, #2e2e2e 28%, #141414 48%, #262626 65%, #181818 80%, #101010 100%)',
    glow: '0 0 20px rgba(0,0,0,0.6), inset 0 2px 0 rgba(255,255,255,0.08), inset 0 -2px 0 rgba(0,0,0,0.6), 0 6px 24px rgba(0,0,0,0.9)',
  },
  {
    id: 'rosewood',
    name: 'Gülağacı',
    gradient: 'linear-gradient(150deg, #8B4513 0%, #5C2A0A 12%, #7A3B12 28%, #4A2008 48%, #6B3010 65%, #4A1E08 80%, #3A1506 100%)',
    glow: '0 0 30px rgba(100,50,10,0.4), inset 0 2px 0 rgba(255,200,150,0.2), inset 0 -2px 0 rgba(0,0,0,0.5), 0 6px 24px rgba(0,0,0,0.8)',
  },
];

export const TABLE_BACKGROUNDS: TableBg[] = [
  {
    id: 'dark',
    name: 'Koyu',
    background: 'radial-gradient(ellipse at 50% 20%, #0d1520 0%, #060c14 60%, #020609 100%)',
  },
  {
    id: 'navy',
    name: 'Lacivert',
    background: 'radial-gradient(ellipse at 50% 20%, #050e1f 0%, #030810 60%, #010409 100%)',
  },
  {
    id: 'midnight',
    name: 'Gece',
    background: 'radial-gradient(ellipse at 50% 20%, #0a0a0f 0%, #050508 60%, #020203 100%)',
  },
];

const FELT_KEY = 'tableTheme';
const RAIL_KEY = 'tableRail';
const BG_KEY = 'tableBg';

export function getStoredThemeId(): TableThemeId {
  if (typeof window === 'undefined') return 'green';
  const stored = localStorage.getItem(FELT_KEY) as TableThemeId | null;
  return stored && TABLE_THEMES.some(t => t.id === stored) ? stored : 'green';
}

export function storeThemeId(id: TableThemeId): void {
  localStorage.setItem(FELT_KEY, id);
}

export function getStoredRailId(): RailStyleId {
  if (typeof window === 'undefined') return 'gold';
  const stored = localStorage.getItem(RAIL_KEY) as RailStyleId | null;
  return stored && RAIL_STYLES.some(r => r.id === stored) ? stored : 'gold';
}

export function storeRailId(id: RailStyleId): void {
  localStorage.setItem(RAIL_KEY, id);
}

export function getStoredBgId(): TableBgId {
  if (typeof window === 'undefined') return 'dark';
  const stored = localStorage.getItem(BG_KEY) as TableBgId | null;
  return stored && TABLE_BACKGROUNDS.some(b => b.id === stored) ? stored : 'dark';
}

export function storeBgId(id: TableBgId): void {
  localStorage.setItem(BG_KEY, id);
}

export function getTheme(id: TableThemeId): TableTheme {
  return TABLE_THEMES.find(t => t.id === id) ?? TABLE_THEMES[0];
}
