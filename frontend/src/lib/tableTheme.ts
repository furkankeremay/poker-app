export type TableThemeId = 'green' | 'blue' | 'red' | 'purple';

export interface TableTheme {
  id: TableThemeId;
  name: string;
  felt: string;
  feltShadow: string;
  dashed: string;
  previewColor: string;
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
];

const STORAGE_KEY = 'tableTheme';

export function getStoredThemeId(): TableThemeId {
  if (typeof window === 'undefined') return 'green';
  const stored = localStorage.getItem(STORAGE_KEY) as TableThemeId | null;
  return stored && TABLE_THEMES.some(t => t.id === stored) ? stored : 'green';
}

export function storeThemeId(id: TableThemeId): void {
  localStorage.setItem(STORAGE_KEY, id);
}

export function getTheme(id: TableThemeId): TableTheme {
  return TABLE_THEMES.find(t => t.id === id) ?? TABLE_THEMES[0];
}
