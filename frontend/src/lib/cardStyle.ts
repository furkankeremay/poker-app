export type CardFaceStyleId = 'classic' | 'fourcolor' | 'large' | 'minimalist';
export type CardBackStyleId = 'blue' | 'red' | 'black' | 'gold' | 'green' | 'purple';

export interface CardFaceStyle {
  id: CardFaceStyleId;
  name: string;
  suitColors: Record<string, string>;
  largePip: boolean;
  minimal: boolean;
}

export interface CardBackStyle {
  id: CardBackStyleId;
  name: string;
  bg: string;
  border: string;
  patternColor: string;
  accentColor: string;
  textColor: string;
}

export const CARD_FACE_STYLES: CardFaceStyle[] = [
  {
    id: 'classic',
    name: 'Klasik',
    suitColors: { S: '#111827', H: '#dc2626', D: '#dc2626', C: '#111827' },
    largePip: false,
    minimal: false,
  },
  {
    id: 'fourcolor',
    name: '4 Renk',
    suitColors: { S: '#111827', H: '#dc2626', D: '#1d4ed8', C: '#15803d' },
    largePip: false,
    minimal: false,
  },
  {
    id: 'large',
    name: 'Büyük',
    suitColors: { S: '#111827', H: '#dc2626', D: '#1d4ed8', C: '#15803d' },
    largePip: true,
    minimal: false,
  },
  {
    id: 'minimalist',
    name: 'Minimal',
    suitColors: { S: '#1e293b', H: '#b91c1c', D: '#1e40af', C: '#166534' },
    largePip: false,
    minimal: true,
  },
];

export const CARD_BACK_STYLES: CardBackStyle[] = [
  {
    id: 'blue',
    name: 'Mavi',
    bg: 'linear-gradient(145deg, #0f172a 0%, #0a1020 55%, #060c18 100%)',
    border: 'rgba(59,82,160,0.7)',
    patternColor: 'rgba(200,170,50,0.06)',
    accentColor: 'rgba(180,150,40,0.2)',
    textColor: 'rgba(180,150,40,0.25)',
  },
  {
    id: 'red',
    name: 'Kırmızı',
    bg: 'linear-gradient(145deg, #1a0808 0%, #120505 55%, #0a0303 100%)',
    border: 'rgba(160,30,30,0.7)',
    patternColor: 'rgba(220,80,80,0.06)',
    accentColor: 'rgba(180,60,60,0.2)',
    textColor: 'rgba(180,60,60,0.25)',
  },
  {
    id: 'black',
    name: 'Siyah',
    bg: 'linear-gradient(145deg, #0a0a0a 0%, #060606 55%, #030303 100%)',
    border: 'rgba(200,160,40,0.6)',
    patternColor: 'rgba(200,160,40,0.05)',
    accentColor: 'rgba(200,160,40,0.2)',
    textColor: 'rgba(200,160,40,0.3)',
  },
  {
    id: 'gold',
    name: 'Altın',
    bg: 'linear-gradient(145deg, #1a1200 0%, #100c00 55%, #0a0800 100%)',
    border: 'rgba(220,180,40,0.75)',
    patternColor: 'rgba(220,180,40,0.08)',
    accentColor: 'rgba(220,180,40,0.3)',
    textColor: 'rgba(220,180,40,0.35)',
  },
  {
    id: 'green',
    name: 'Yeşil',
    bg: 'linear-gradient(145deg, #081408 0%, #050e05 55%, #030803 100%)',
    border: 'rgba(40,160,70,0.65)',
    patternColor: 'rgba(40,160,70,0.06)',
    accentColor: 'rgba(40,160,70,0.2)',
    textColor: 'rgba(40,160,70,0.25)',
  },
  {
    id: 'purple',
    name: 'Mor',
    bg: 'linear-gradient(145deg, #0f0818 0%, #0a0512 55%, #06030c 100%)',
    border: 'rgba(120,60,200,0.65)',
    patternColor: 'rgba(120,60,200,0.06)',
    accentColor: 'rgba(120,60,200,0.2)',
    textColor: 'rgba(120,60,200,0.25)',
  },
];

const FACE_KEY = 'cardFaceStyle';
const BACK_KEY = 'cardBackStyle';

export function getStoredFaceStyleId(): CardFaceStyleId {
  if (typeof window === 'undefined') return 'fourcolor';
  const s = localStorage.getItem(FACE_KEY) as CardFaceStyleId | null;
  return s && CARD_FACE_STYLES.some(x => x.id === s) ? s : 'fourcolor';
}

export function storeFaceStyleId(id: CardFaceStyleId): void {
  localStorage.setItem(FACE_KEY, id);
}

export function getStoredBackStyleId(): CardBackStyleId {
  if (typeof window === 'undefined') return 'blue';
  const s = localStorage.getItem(BACK_KEY) as CardBackStyleId | null;
  return s && CARD_BACK_STYLES.some(x => x.id === s) ? s : 'blue';
}

export function storeBackStyleId(id: CardBackStyleId): void {
  localStorage.setItem(BACK_KEY, id);
}
