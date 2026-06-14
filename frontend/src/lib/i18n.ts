'use client';

export type Lang = 'tr' | 'en';

export const translations = {
  tr: {
    // Navbar / common
    lobby: 'Lobi',
    profile: 'Profilim',
    leaderboard: 'Sıralama',
    admin: 'Admin',
    logout: 'Çıkış',
    back: '← Geri',
    loading: 'Yükleniyor…',
    save: 'Kaydet',
    cancel: 'İptal',
    confirm: 'Onayla',
    close: 'Kapat',
    // Lobby
    cashGames: 'Cash Oyunlar',
    tournaments: 'Turnuvalar',
    sitAndGo: 'Sit & Go',
    spinGo: 'Spin & Go',
    createRoom: 'Masa Oluştur',
    joinRoom: 'Masaya Katıl',
    roomCode: 'Masa Kodu',
    players: 'oyuncu',
    emptyTable: 'Boş Masa',
    // Game page
    fold: 'Fold',
    check: 'Pas',
    call: 'Call',
    raise: 'Raise',
    allIn: 'Tüm Chips',
    pot: 'Pot',
    yourTurn: 'Sıra Sende',
    waitingForPlayers: 'Oyuncular bekleniyor…',
    hand: 'El',
    dealer: 'Bayı',
    winner: 'Kazanan',
    youWon: 'Kazandın!',
    // Actions
    sitOut: 'Otur Dışarı',
    sitIn: 'Geri Dön',
    leaveTable: 'Masadan Ayrıl',
    addChips: 'Chip Ekle',
    // Pre-actions
    preAction: 'Ön Aksiyon',
    autoCheck: 'Otomatik Pas',
    autoFold: 'Otomatik Fold',
    autoCall: 'Otomatik Call',
    sitOutNextHand: 'Sonraki Elde Oturma',
    sitOutAtBB: "BB'de Oturma",
    // Profile
    stats: 'İstatistikler',
    achievements: 'Başarımlar',
    history: 'El Geçmişi',
    handsPlayed: 'El Sayısı',
    winRate: 'Kazanma Oranı',
    netProfit: 'Net Kâr/Zarar',
    biggestPot: 'En Büyük Pot',
    dailyBonus: 'Günlük Bonus',
    claimBonus: 'Al',
    // Insurance
    insuranceOffer: 'Sigorta Teklifi',
    winChance: 'Kazanma ihtimalin',
    insurancePremium: 'Sigorta primi',
    ifYouLose: 'Kaybedersen geri alırsın',
    accept: 'Kabul Et',
    decline: 'Reddet',
    // Hand strength
    handStrength: 'El Gücü',
    veryWeak: 'Çok Zayıf',
    weak: 'Zayıf',
    medium: 'Orta',
    strong: 'Güçlü',
    veryStrong: 'Çok Güçlü',
    monster: 'Canavar',
    // Settings
    soundOn: 'Sesi Kapat',
    soundOff: 'Sesi Aç',
    handStrengthOn: 'El Gücü Açık',
    handStrengthOff: 'El Gücü Kapalı',
    exit: 'Çıkış',
  },
  en: {
    // Navbar / common
    lobby: 'Lobby',
    profile: 'Profile',
    leaderboard: 'Leaderboard',
    admin: 'Admin',
    logout: 'Logout',
    back: '← Back',
    loading: 'Loading…',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    close: 'Close',
    // Lobby
    cashGames: 'Cash Games',
    tournaments: 'Tournaments',
    sitAndGo: 'Sit & Go',
    spinGo: 'Spin & Go',
    createRoom: 'Create Table',
    joinRoom: 'Join Table',
    roomCode: 'Table Code',
    players: 'players',
    emptyTable: 'Empty Table',
    // Game page
    fold: 'Fold',
    check: 'Check',
    call: 'Call',
    raise: 'Raise',
    allIn: 'All In',
    pot: 'Pot',
    yourTurn: 'Your Turn',
    waitingForPlayers: 'Waiting for players…',
    hand: 'Hand',
    dealer: 'Dealer',
    winner: 'Winner',
    youWon: 'You won!',
    // Actions
    sitOut: 'Sit Out',
    sitIn: 'Sit In',
    leaveTable: 'Leave Table',
    addChips: 'Add Chips',
    // Pre-actions
    preAction: 'Pre-Action',
    autoCheck: 'Auto Check',
    autoFold: 'Auto Fold',
    autoCall: 'Auto Call',
    sitOutNextHand: 'Sit Out Next Hand',
    sitOutAtBB: 'Sit Out at BB',
    // Profile
    stats: 'Statistics',
    achievements: 'Achievements',
    history: 'Hand History',
    handsPlayed: 'Hands Played',
    winRate: 'Win Rate',
    netProfit: 'Net Profit/Loss',
    biggestPot: 'Biggest Pot',
    dailyBonus: 'Daily Bonus',
    claimBonus: 'Claim',
    // Insurance
    insuranceOffer: 'Insurance Offer',
    winChance: 'Your win chance',
    insurancePremium: 'Premium',
    ifYouLose: 'Payout if you lose',
    accept: 'Accept',
    decline: 'Decline',
    // Hand strength
    handStrength: 'Hand Strength',
    veryWeak: 'Very Weak',
    weak: 'Weak',
    medium: 'Medium',
    strong: 'Strong',
    veryStrong: 'Very Strong',
    monster: 'Monster',
    // Settings
    soundOn: 'Mute Sound',
    soundOff: 'Unmute Sound',
    handStrengthOn: 'Hand Strength On',
    handStrengthOff: 'Hand Strength Off',
    exit: 'Exit',
  },
} as const;

export type TranslationKey = keyof typeof translations.tr;

let _lang: Lang = 'tr';
try { _lang = (localStorage.getItem('poker-lang') as Lang) || 'tr'; } catch {}

const listeners = new Set<() => void>();

export function getLang(): Lang { return _lang; }

export function setLang(lang: Lang) {
  _lang = lang;
  try { localStorage.setItem('poker-lang', lang); } catch {}
  listeners.forEach(fn => fn());
}

export function t(key: TranslationKey): string {
  return (translations[_lang] as Record<string, string>)[key] ?? (translations.tr as Record<string, string>)[key] ?? key;
}

export function useLang(): [Lang, (l: Lang) => void] {
  const { useState, useEffect } = require('react') as typeof import('react');
  const [lang, setLangState] = useState<Lang>(_lang);
  useEffect(() => {
    const handler = () => setLangState(_lang);
    listeners.add(handler);
    return () => { listeners.delete(handler); };
  }, []);
  return [lang, (l: Lang) => { setLang(l); setLangState(l); }];
}
