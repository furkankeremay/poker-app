'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

function getLevelBadge(level: number): string {
  if (level >= 10) return '💎';
  if (level >= 7) return '🥇';
  if (level >= 4) return '🥈';
  return '🥉';
}
function getLevelLabel(level: number): string {
  if (level >= 10) return 'Diamond';
  if (level >= 7) return 'Gold';
  if (level >= 4) return 'Silver';
  return 'Bronze';
}

interface TournamentEntry {
  tournamentId: string;
  name: string;
  type: string;
  buyIn: number;
  players: number;
  finishPosition: number | null;
  prizeWon: number;
  status: string;
  date: string;
  rebuyCount: number;
}

interface TournamentHistoryData {
  entries: TournamentEntry[];
  stats: { totalBuyIn: number; totalPrize: number; roi: number; itm: number; played: number };
}

interface ProfileData {
  id: string;
  username: string;
  avatar: string;
  chipBalance: number;
  loginStreak: number;
  dailyBonusAvailable: boolean;
  referralCode: string;
  createdAt: string;
  xp: number;
  level: number;
  xpToNextLevel: number;
  xpProgress: number;
  stats: {
    handsPlayed: number;
    winCount: number;
    totalWon: number;
    totalLost: number;
    biggestPot: number;
    vpip: number;
    pfr: number;
    winRate: number;
  };
  achievements: { type: string; awardedAt: string; label: string; icon: string; description: string }[];
  handHistory: {
    id: string;
    handNumber: number;
    roomCode: string;
    pot: number;
    winnerNames: string[];
    communityCards: string[];
    createdAt: string;
    chipDelta: number;
  }[];
}

interface HandDetail {
  id: string;
  roomCode: string;
  handNumber: number;
  pot: number;
  winnerIds: string[];
  winnerNames: string[];
  communityCards: { suit: string; rank: string }[];
  createdAt: string;
  players: { userId: string; username: string; holeCards: { suit: string; rank: string }[]; chipDelta: number }[];
}

const SUIT_COLOR: Record<string, string> = { s: '#1f2937', h: '#dc2626', d: '#1d4ed8', c: '#15803d' };
function MiniCard({ code }: { code: string }) {
  const rank = code.slice(0, -1).toUpperCase().replace('T', '10');
  const suitChar = code.slice(-1).toLowerCase();
  const color = SUIT_COLOR[suitChar] ?? '#1f2937';
  const suit = { s: '♠', h: '♥', d: '♦', c: '♣' }[suitChar] ?? suitChar;
  return (
    <span
      className="inline-flex items-center gap-0.5 font-bold text-[10px] px-1 py-0.5 rounded bg-white/5 border border-white/10"
      style={{ color }}
    >
      {rank}{suit}
    </span>
  );
}

function PlayingCard({ card, small = false }: { card: { suit: string; rank: string }; small?: boolean }) {
  const suitChar = card.suit.toLowerCase()[0];
  const color = SUIT_COLOR[suitChar] ?? '#1f2937';
  const suitSymbol = ({ s: '♠', h: '♥', d: '♦', c: '♣' } as Record<string, string>)[suitChar] ?? suitChar;
  const rank = card.rank === 'T' ? '10' : card.rank;
  return (
    <div
      className={['rounded-lg bg-white flex flex-col items-center justify-center shadow border border-gray-200', small ? 'w-10 h-14' : 'w-14 h-20'].join(' ')}
      style={{ color }}
    >
      <span className={`font-bold leading-none ${small ? 'text-sm' : 'text-xl'}`}>{rank}</span>
      <span className={`leading-none mt-0.5 ${small ? 'text-base' : 'text-2xl'}`}>{suitSymbol}</span>
    </div>
  );
}
function CardBack({ small = false }: { small?: boolean }) {
  return (
    <div className={['rounded-lg bg-linear-to-br from-green-900 to-green-700 flex items-center justify-center shadow border border-green-600/50', small ? 'w-10 h-14' : 'w-14 h-20'].join(' ')}>
      <span className={`opacity-40 ${small ? 'text-lg' : 'text-2xl'}`}>🂠</span>
    </div>
  );
}

const AVATARS = ['🦁','🐯','🦊','🐺','🦝','🐸','🦅','🐙','🦈','🐲','🎩','👑','🤖','👾','🎭','🃏'];

function BalanceChart({ data }: { data: { date: string; balance: number }[] }) {
  if (data.length < 2) {
    return (
      <div className="bg-[#0d1117] border border-[#1a3320] rounded-xl p-4 flex items-center justify-center h-32">
        <p className="text-slate-600 text-xs">Grafik için en az 2 günlük veri gerekli</p>
      </div>
    );
  }

  const W = 400, H = 120, PAD = { top: 12, right: 8, bottom: 24, left: 56 };
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top - PAD.bottom;

  const balances = data.map(d => d.balance);
  const minB = Math.min(...balances);
  const maxB = Math.max(...balances);
  const range = maxB - minB || 1;

  const xScale = (i: number) => PAD.left + (i / (data.length - 1)) * chartW;
  const yScale = (b: number) => PAD.top + chartH - ((b - minB) / range) * chartH;

  const points = data.map((d, i) => ({ x: xScale(i), y: yScale(d.balance) }));
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(PAD.top + chartH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(PAD.top + chartH).toFixed(1)} Z`;

  // X-axis labels: show first, middle, last
  const labelIndices = [0, Math.floor((data.length - 1) / 2), data.length - 1];
  const formatDate = (s: string) => {
    const d = new Date(s);
    return `${d.getDate()}/${d.getMonth() + 1}`;
  };

  // Y-axis labels: min, max
  const formatK = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(0)}k` : `${n}`;

  const changeColor = data[data.length - 1].balance >= data[0].balance ? '#f59e0b' : '#ef4444';

  return (
    <div className="bg-[#0d1117] border border-[#1a3320] rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-slate-400 text-xs font-semibold">30 Günlük Çip Geçmişi</p>
        <div className="text-right">
          <span className={`text-xs font-mono font-semibold ${changeColor === '#f59e0b' ? 'text-amber-400' : 'text-red-400'}`}>
            {data[data.length - 1].balance >= data[0].balance ? '+' : ''}
            {(data[data.length - 1].balance - data[0].balance).toLocaleString()} 🪙
          </span>
          <span className="text-slate-600 text-[10px] ml-1">30g</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 120 }}>
        <defs>
          <linearGradient id="balanceArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={changeColor} stopOpacity="0.3" />
            <stop offset="100%" stopColor={changeColor} stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Grid lines */}
        {[0, 0.5, 1].map(t => (
          <line key={t} x1={PAD.left} x2={W - PAD.right} y1={PAD.top + chartH * (1 - t)} y2={PAD.top + chartH * (1 - t)}
            stroke="#1a3320" strokeWidth="1" />
        ))}
        {/* Area fill */}
        <path d={areaPath} fill="url(#balanceArea)" />
        {/* Line */}
        <path d={linePath} fill="none" stroke={changeColor} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        {/* Current value dot */}
        <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="3" fill={changeColor} />
        {/* Y-axis labels */}
        {[{ b: maxB, y: PAD.top }, { b: minB, y: PAD.top + chartH }].map(({ b, y }) => (
          <text key={b} x={PAD.left - 4} y={y + 4} textAnchor="end" fill="#64748b" fontSize="9">{formatK(b)}</text>
        ))}
        {/* X-axis labels */}
        {labelIndices.map(i => (
          <text key={i} x={xScale(i)} y={H - 4} textAnchor="middle" fill="#64748b" fontSize="9">{formatDate(data[i].date)}</text>
        ))}
      </svg>
    </div>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [nameError, setNameError] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [claimingBonus, setClaimingBonus] = useState(false);
  const [bonusResult, setBonusResult] = useState<{ bonus: number; streak: number } | null>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [pendingAvatar, setPendingAvatar] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<'stats' | 'achievements' | 'history' | 'tournaments'>('stats');
  const [tournamentHistory, setTournamentHistory] = useState<TournamentHistoryData | null>(null);
  const [replayHandId, setReplayHandId] = useState<string | null>(null);
  const [balanceHistory, setBalanceHistory] = useState<{ date: string; balance: number }[]>([]);
  const [referralCopied, setReferralCopied] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); document.title = 'Profilim | 91 Poker'; }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  const fetchProfile = useCallback(async () => {
    try {
      const { data } = await api.get<ProfileData>('/user/profile');
      setProfile(data);
    } catch { /* ignore */ } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (token) void fetchProfile();
  }, [token, fetchProfile]);

  useEffect(() => {
    if (!token) return;
    api.get<{ date: string; balance: number }[]>('/user/balance-history')
      .then(r => setBalanceHistory(r.data))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (activeTab === 'tournaments' && token && !tournamentHistory) {
      api.get<TournamentHistoryData>('/user/tournaments')
        .then(r => setTournamentHistory(r.data))
        .catch(() => {});
    }
  }, [activeTab, token, tournamentHistory]);

  async function handleSaveUsername() {
    if (!newUsername.trim()) return;
    setNameSaving(true); setNameError('');
    try {
      const { data } = await api.patch<{ username: string }>('/user/username', { username: newUsername.trim() });
      if (user && token) setAuth({ ...user, username: data.username }, token);
      setProfile(p => p ? { ...p, username: data.username } : p);
      setEditingName(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setNameError(msg ?? 'Değiştirilemedi');
    } finally { setNameSaving(false); }
  }

  async function handleClaimBonus() {
    setClaimingBonus(true);
    try {
      const { data } = await api.post<{ bonus: number; streak: number; chipBalance: number }>('/user/daily-bonus');
      setBonusResult({ bonus: data.bonus, streak: data.streak });
      if (user && token) setAuth({ ...user, chipBalance: data.chipBalance }, token);
      setProfile(p => p ? { ...p, chipBalance: data.chipBalance, loginStreak: data.streak, dailyBonusAvailable: false } : p);
    } catch { /* ignore */ } finally { setClaimingBonus(false); }
  }

  function handleImageFile(file: File) {
    setUploadError('');
    if (!file.type.match(/^image\/(jpeg|png|webp)$/)) { setUploadError('Sadece JPG, PNG veya WebP.'); return; }
    if (file.size > 2 * 1024 * 1024) { setUploadError('Maksimum dosya boyutu 2MB.'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 200; canvas.height = 200;
        const ctx = canvas.getContext('2d')!;
        // Center-crop to square then scale to 200×200
        const size = Math.min(img.width, img.height);
        const sx = (img.width - size) / 2, sy = (img.height - size) / 2;
        ctx.drawImage(img, sx, sy, size, size, 0, 0, 200, 200);
        setPendingAvatar(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveAvatar() {
    if (!pendingAvatar) return;
    setSavingAvatar(true);
    try {
      const { data } = await api.put<{ avatar: string }>('/auth/profile', { avatar: pendingAvatar });
      if (user && token) setAuth({ ...user, avatar: data.avatar }, token);
      setProfile(p => p ? { ...p, avatar: data.avatar } : p);
      setShowAvatarPicker(false);
    } catch { /* ignore */ } finally { setSavingAvatar(false); }
  }

  if (!mounted || !user) return null;

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-[#060d08] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const referralLink = typeof window !== 'undefined' ? `${window.location.origin}/register?ref=${profile.referralCode}` : '';
  function copyReferral() {
    void navigator.clipboard.writeText(referralLink).then(() => {
      setReferralCopied(true);
      setTimeout(() => setReferralCopied(false), 2000);
    });
  }

  const memberSince = new Date(profile.createdAt).toLocaleDateString('tr-TR', { year: 'numeric', month: 'long' });
  const netProfit = profile.stats.totalWon - profile.stats.totalLost;

  return (
    <div className="min-h-screen bg-[#060d08] text-white">

      {/* Header */}
      <header className="sticky top-0 z-10 bg-[#060d08]/95 backdrop-blur-sm border-b border-[#1a3320] px-4 py-3 flex items-center justify-between">
        <button
          onClick={() => router.back()}
          className="text-slate-400 hover:text-slate-200 transition-colors text-sm flex items-center gap-1.5"
        >
          ← Geri
        </button>
        <h1 className="text-white font-bold text-lg">Profilim</h1>
        <button
          onClick={() => router.push('/lobby')}
          className="text-slate-400 hover:text-green-400 text-sm transition-colors"
        >
          Lobi →
        </button>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 space-y-5">

        {/* Identity card */}
        <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 flex items-center gap-5">
          {/* Avatar */}
          <button
            onClick={() => { setPendingAvatar(profile.avatar); setShowAvatarPicker(true); setUploadError(''); }}
            className="relative shrink-0 w-16 h-16 rounded-full bg-[#101e13] border-2 border-green-700/60 flex items-center justify-center text-4xl hover:border-green-500 transition-colors group overflow-hidden"
          >
            {profile.avatar.startsWith('data:image')
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={profile.avatar} alt="avatar" className="w-full h-full object-cover" />
              : profile.avatar}
            <span className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs text-white font-semibold">Değiştir</span>
          </button>

          <div className="flex-1 min-w-0">
            {editingName ? (
              <div className="space-y-1.5">
                <input
                  ref={nameInputRef}
                  value={newUsername}
                  onChange={e => setNewUsername(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') void handleSaveUsername(); if (e.key === 'Escape') setEditingName(false); }}
                  maxLength={20}
                  autoFocus
                  className="w-full bg-[#101e13] border border-green-700/50 focus:border-green-500 rounded-lg px-3 py-1.5 text-white text-sm outline-none"
                />
                {nameError && <p className="text-red-400 text-xs">{nameError}</p>}
                <div className="flex gap-2">
                  <button onClick={() => void handleSaveUsername()} disabled={nameSaving}
                    className="text-xs bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white font-semibold px-3 py-1 rounded-lg transition-colors">
                    {nameSaving ? 'Kaydediliyor…' : 'Kaydet'}
                  </button>
                  <button onClick={() => setEditingName(false)}
                    className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
                    İptal
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <h2 className="text-white font-bold text-xl truncate">{profile.username}</h2>
                <span className="text-base shrink-0" title={`Seviye ${profile.level} — ${getLevelLabel(profile.level)}`}>
                  {getLevelBadge(profile.level)}
                </span>
                <span className="text-slate-400 text-xs font-semibold shrink-0">Lv.{profile.level}</span>
                <button
                  onClick={() => { setNewUsername(profile.username); setNameError(''); setEditingName(true); }}
                  className="text-slate-600 hover:text-slate-300 text-xs transition-colors shrink-0"
                  title="Kullanıcı adını değiştir"
                >
                  ✏
                </button>
              </div>
            )}
            <p className="text-slate-500 text-xs mt-0.5">{memberSince} tarihinde katıldı</p>
            <div className="flex items-center gap-3 mt-2">
              <span className="text-yellow-400 font-bold text-sm">🪙 {profile.chipBalance.toLocaleString()}</span>
              <span className="text-slate-500 text-xs">{profile.stats.handsPlayed} el oynadı</span>
            </div>
            {/* XP progress bar */}
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-500 text-xs">{profile.xp.toLocaleString()} XP</span>
                <span className="text-slate-600 text-xs">Sonraki seviye: {profile.xpToNextLevel.toLocaleString()} XP</span>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-linear-to-r from-green-600 to-green-400 rounded-full transition-all duration-500"
                  style={{ width: `${Math.round(profile.xpProgress * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Daily bonus */}
        {bonusResult ? (
          <div className="bg-yellow-900/20 border border-yellow-700/40 rounded-2xl p-4 text-center">
            <p className="text-yellow-300 font-bold text-lg">+{bonusResult.bonus.toLocaleString()} 🪙</p>
            <p className="text-slate-400 text-sm mt-0.5">{bonusResult.streak} günlük seri! Yarın geri gel.</p>
          </div>
        ) : profile.dailyBonusAvailable && (
          <div className="bg-[#0d1a10] border border-yellow-700/40 rounded-2xl p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-yellow-300 font-semibold text-sm">Günlük Bonus Hazır!</p>
              <p className="text-slate-500 text-xs mt-0.5">
                {profile.loginStreak >= 30 ? '10.000 🪙' : profile.loginStreak >= 7 ? '2.000 🪙' : '500 🪙'} &middot; {profile.loginStreak} günlük seri
              </p>
            </div>
            <button
              onClick={() => void handleClaimBonus()}
              disabled={claimingBonus}
              className="bg-yellow-700 hover:bg-yellow-600 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-xl text-sm transition-colors shrink-0"
            >
              {claimingBonus ? '…' : 'Al'}
            </button>
          </div>
        )}

        {/* Referral card */}
        <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-white font-semibold text-sm">Arkadaşını Davet Et</p>
              <p className="text-slate-500 text-xs mt-0.5">Her kayıt için +500 🪙 (sana ve arkadaşına)</p>
            </div>
            <span className="text-2xl">🎁</span>
          </div>
          <div className="flex gap-2">
            <div className="flex-1 bg-[#060d08] border border-[#1a3320] rounded-lg px-3 py-2 font-mono text-xs text-green-400 tracking-wider truncate">
              {profile.referralCode}
            </div>
            <button
              onClick={copyReferral}
              className={['px-3 py-2 rounded-lg text-xs font-semibold transition-colors shrink-0', referralCopied ? 'bg-green-700 text-white' : 'bg-[#1a3320] hover:bg-green-800/60 text-slate-300'].join(' ')}
            >
              {referralCopied ? '✓ Kopyalandı' : 'Linki Kopyala'}
            </button>
          </div>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 bg-[#0d1a10] border border-[#1a3320] rounded-xl p-1 flex-wrap">
          {(['stats', 'achievements', 'history', 'tournaments'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={[
                'flex-1 py-2 rounded-lg text-sm font-semibold transition-colors min-w-0',
                activeTab === tab ? 'bg-green-700 text-white' : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              {tab === 'stats' ? 'İstatistikler' : tab === 'achievements' ? `Başarımlar (${profile.achievements.length})` : tab === 'history' ? 'El Geçmişi' : 'Turnuvalar'}
            </button>
          ))}
        </div>

        {/* Stats */}
        {activeTab === 'stats' && (
          <div className="space-y-4">
            {balanceHistory.length > 0 && <BalanceChart data={balanceHistory} />}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: 'El Sayısı',    value: profile.stats.handsPlayed.toLocaleString(), sub: 'toplam' },
                { label: 'Galibiyet',    value: `${profile.stats.winRate}%`, sub: `${profile.stats.winCount} el` },
                { label: 'Net Kâr/Zarar', value: `${netProfit >= 0 ? '+' : ''}${netProfit.toLocaleString()} 🪙`, sub: netProfit >= 0 ? 'kâr' : 'zarar', positive: netProfit >= 0 },
                { label: 'Toplam Kazanç', value: `${profile.stats.totalWon.toLocaleString()} 🪙`, sub: 'çip kazandı' },
                { label: 'En Büyük Pot', value: `${profile.stats.biggestPot.toLocaleString()} 🪙`, sub: 'tek pot' },
                { label: 'VPIP / PFR',   value: `${profile.stats.vpip}% / ${profile.stats.pfr}%`, sub: 'agresiflik' },
              ].map(({ label, value, sub, positive }) => (
                <div key={label} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4">
                  <p className="text-slate-500 text-xs mb-1">{label}</p>
                  <p className={`font-bold text-base truncate ${positive === false ? 'text-red-400' : positive ? 'text-green-400' : 'text-white'}`}>
                    {value}
                  </p>
                  <p className="text-slate-600 text-xs mt-0.5">{sub}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Achievements */}
        {activeTab === 'achievements' && (
          <div className="space-y-2">
            {profile.achievements.length === 0 ? (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4 opacity-30">🎖</div>
                <p className="text-slate-500 text-sm">Henüz başarım yok. Oynamaya başla!</p>
              </div>
            ) : (
              profile.achievements.map(a => (
                <div key={a.type} className="bg-[#0d1a10] border border-yellow-800/30 rounded-xl p-4 flex items-center gap-4">
                  <span className="text-3xl shrink-0">{a.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-semibold text-sm">{a.label}</p>
                    <p className="text-slate-500 text-xs mt-0.5">{a.description}</p>
                  </div>
                  <p className="text-slate-600 text-xs shrink-0">
                    {new Date(a.awardedAt).toLocaleDateString('tr-TR')}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* Hand history */}
        {activeTab === 'history' && (
          <div className="space-y-2">
            {profile.handHistory.length === 0 ? (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4 opacity-30">🃏</div>
                <p className="text-slate-500 text-sm">Henüz el geçmişi yok.</p>
              </div>
            ) : (
              profile.handHistory.map(h => {
                const won = h.chipDelta > 0;
                const broke = h.chipDelta === 0;
                return (
                  <div key={h.id} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 text-xs font-mono">{h.roomCode}</span>
                          <span className="text-slate-600 text-xs">El #{h.handNumber}</span>
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {h.communityCards.slice(0, 5).map((c, i) => <MiniCard key={i} code={c} />)}
                        </div>
                        {h.winnerNames.length > 0 && (
                          <p className="text-slate-500 text-xs mt-1.5 truncate">
                            Kazanan: <span className="text-slate-300">{h.winnerNames.join(', ')}</span>
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-bold text-sm ${won ? 'text-green-400' : broke ? 'text-slate-400' : 'text-red-400'}`}>
                          {h.chipDelta > 0 ? '+' : ''}{h.chipDelta.toLocaleString()} 🪙
                        </p>
                        <p className="text-slate-600 text-xs mt-0.5">Pot: {h.pot.toLocaleString()}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex justify-end border-t border-white/5 pt-2.5">
                      <button
                        onClick={() => setReplayHandId(h.id)}
                        className="text-xs text-slate-500 hover:text-green-400 transition-colors flex items-center gap-1 font-medium"
                      >
                        ▶ Tekrar İzle
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tournaments tab */}
        {activeTab === 'tournaments' && (
          <div className="space-y-3">
            {/* ROI stats */}
            {tournamentHistory && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Turnuvalar', value: tournamentHistory.stats.played.toString() },
                  { label: 'ITM %', value: `${tournamentHistory.stats.itm}%` },
                  { label: 'ROI', value: `${tournamentHistory.stats.roi >= 0 ? '+' : ''}${tournamentHistory.stats.roi}%`, color: tournamentHistory.stats.roi >= 0 ? 'text-green-400' : 'text-red-400' },
                  { label: 'Net Kâr', value: `${(tournamentHistory.stats.totalPrize - tournamentHistory.stats.totalBuyIn) >= 0 ? '+' : ''}${(tournamentHistory.stats.totalPrize - tournamentHistory.stats.totalBuyIn).toLocaleString()} 🪙`, color: tournamentHistory.stats.totalPrize >= tournamentHistory.stats.totalBuyIn ? 'text-green-400' : 'text-red-400' },
                ].map(({ label, value, color }) => (
                  <div key={label} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4">
                    <p className="text-slate-500 text-xs mb-1">{label}</p>
                    <p className={`font-bold text-base ${color ?? 'text-white'}`}>{value}</p>
                  </div>
                ))}
              </div>
            )}
            {/* Entry list */}
            {!tournamentHistory ? (
              <div className="flex justify-center py-16"><div className="w-8 h-8 border-2 border-green-600 border-t-transparent rounded-full animate-spin" /></div>
            ) : tournamentHistory.entries.length === 0 ? (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4 opacity-30">🏆</div>
                <p className="text-slate-500 text-sm">Henüz turnuva oynamadın.</p>
              </div>
            ) : (
              tournamentHistory.entries.map(e => (
                <div key={`${e.tournamentId}-${e.date}`} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-white font-semibold text-sm truncate">{e.name}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${e.type === 'sit_and_go' ? 'bg-blue-900/60 text-blue-300' : e.type === 'knockout' ? 'bg-red-900/60 text-red-300' : 'bg-slate-800 text-slate-400'}`}>
                          {e.type === 'sit_and_go' ? 'Sit & Go' : e.type === 'knockout' ? 'KO' : e.type === 'mystery_bounty' ? 'Mystery' : 'Normal'}
                        </span>
                      </div>
                      <p className="text-slate-500 text-xs mt-0.5">
                        {new Date(e.date).toLocaleDateString('tr-TR')} · {e.players} oyuncu · Giriş: {e.buyIn.toLocaleString()} 🪙
                        {e.rebuyCount > 0 && ` (+${e.rebuyCount} rebuy)`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {e.finishPosition ? (
                        <p className={`font-bold text-sm ${e.finishPosition === 1 ? 'text-yellow-400' : e.finishPosition <= 3 ? 'text-slate-300' : 'text-slate-500'}`}>
                          {e.finishPosition === 1 ? '🥇' : e.finishPosition === 2 ? '🥈' : e.finishPosition === 3 ? '🥉' : ''} {e.finishPosition}. sıra
                        </p>
                      ) : (
                        <p className="text-slate-600 text-sm">—</p>
                      )}
                      {e.prizeWon > 0 && (
                        <p className="text-green-400 text-xs font-bold">+{e.prizeWon.toLocaleString()} 🪙</p>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* Hand replay modal */}
      {replayHandId && <HandReplayModal handId={replayHandId} onClose={() => setReplayHandId(null)} />}

      {/* Avatar picker modal */}
      {showAvatarPicker && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-40"
          onClick={e => { if (e.target === e.currentTarget) { setShowAvatarPicker(false); setUploadError(''); } }}>
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold">Avatar Seç</h3>
              <button onClick={() => { setShowAvatarPicker(false); setUploadError(''); }} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
            </div>

            {/* Custom image upload */}
            <div className="mb-4">
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleImageFile(f); e.target.value = ''; }}
              />
              <button
                onClick={() => uploadInputRef.current?.click()}
                className="w-full border border-dashed border-slate-600 hover:border-green-600 text-slate-400 hover:text-green-400 rounded-xl py-3 text-sm font-semibold transition-colors flex items-center justify-center gap-2"
              >
                📷 Fotoğraf Yükle <span className="text-slate-600 text-xs font-normal">(JPG/PNG/WebP, max 2MB)</span>
              </button>
              {uploadError && <p className="text-red-400 text-xs mt-1 text-center">{uploadError}</p>}
              {pendingAvatar.startsWith('data:image') && (
                <div className="mt-3 flex justify-center">
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pendingAvatar} alt="Önizleme" className="w-20 h-20 rounded-full object-cover border-2 border-green-500" />
                    <button
                      onClick={() => setPendingAvatar('')}
                      className="absolute -top-1 -right-1 w-5 h-5 bg-red-600 rounded-full text-white text-xs flex items-center justify-center"
                    >✕</button>
                  </div>
                </div>
              )}
            </div>

            <p className="text-slate-600 text-xs text-center mb-3">— veya emoji seç —</p>
            <div className="grid grid-cols-4 gap-3">
              {AVATARS.map(av => (
                <button
                  key={av}
                  onClick={() => setPendingAvatar(av)}
                  className={[
                    'aspect-square rounded-xl text-3xl flex items-center justify-center transition-all',
                    pendingAvatar === av
                      ? 'bg-green-800/60 border-2 border-green-500 scale-105'
                      : 'bg-[#101e13] border border-[#1a3320] hover:border-green-700/50',
                  ].join(' ')}
                >
                  {av}
                </button>
              ))}
            </div>
            <button
              onClick={() => void handleSaveAvatar()}
              disabled={savingAvatar || !pendingAvatar}
              className="w-full mt-4 bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white font-bold py-3 rounded-xl transition-colors"
            >
              {savingAvatar ? 'Kaydediliyor…' : 'Seç'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function HandReplayModal({ handId, onClose }: { handId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<HandDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(0);

  useEffect(() => {
    setLoading(true);
    setDetail(null);
    setStep(0);
    api.get<HandDetail>(`/user/hand/${handId}`)
      .then(r => setDetail(r.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [handId]);

  const steps = detail ? [
    { label: 'Pre-Flop', count: 0 },
    ...(detail.communityCards.length >= 3 ? [{ label: 'Flop', count: 3 }] : []),
    ...(detail.communityCards.length >= 4 ? [{ label: 'Turn', count: 4 }] : []),
    ...(detail.communityCards.length >= 5 ? [{ label: 'River', count: 5 }] : []),
    { label: 'Showdown', count: detail.communityCards.length },
  ] : [];

  const currentStep = steps[step];
  const visibleCount = currentStep?.count ?? 0;
  const isShowdown = currentStep?.label === 'Showdown';

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-white font-bold text-lg">El Tekrarı</h3>
            {detail && (
              <p className="text-slate-500 text-xs">{detail.roomCode} · El #{detail.handNumber} · Pot: <span className="text-yellow-400 font-semibold">{detail.pot.toLocaleString()} 🪙</span></p>
            )}
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 text-xl leading-none ml-4">✕</button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : !detail ? (
          <p className="text-center text-slate-500 py-16">El yüklenemedi</p>
        ) : (
          <>
            {/* Step tabs */}
            <div className="flex gap-1 mb-5">
              {steps.map((s, i) => (
                <button
                  key={s.label}
                  onClick={() => setStep(i)}
                  className={[
                    'flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                    i === step
                      ? 'bg-green-700 text-white'
                      : i < step
                      ? 'bg-green-900/40 text-green-400'
                      : 'bg-white/5 text-slate-500 hover:text-slate-300',
                  ].join(' ')}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Community cards */}
            <div className="flex gap-2 justify-center mb-5 min-h-22 items-center">
              {detail.communityCards.length === 0 ? (
                <p className="text-slate-600 text-sm">Topluluk kartı yok</p>
              ) : (
                detail.communityCards.map((card, i) =>
                  i < visibleCount
                    ? <PlayingCard key={i} card={card} />
                    : <CardBack key={i} />
                )
              )}
            </div>

            {/* Players */}
            <div className="space-y-2 mb-5">
              {detail.players.map(p => {
                const isWinner = detail.winnerIds.includes(p.userId);
                return (
                  <div
                    key={p.userId}
                    className={[
                      'rounded-xl p-3 flex items-center gap-3 border transition-colors',
                      isWinner && isShowdown
                        ? 'bg-yellow-900/20 border-yellow-700/40'
                        : 'bg-white/5 border-white/10',
                    ].join(' ')}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">{p.username}</span>
                        {isWinner && isShowdown && (
                          <span className="text-yellow-400 text-xs font-bold">🏆 Kazandı</span>
                        )}
                      </div>
                      <span className={`text-xs font-semibold ${p.chipDelta > 0 ? 'text-green-400' : p.chipDelta < 0 ? 'text-red-400' : 'text-slate-500'}`}>
                        {p.chipDelta > 0 ? '+' : ''}{p.chipDelta.toLocaleString()} 🪙
                      </span>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {p.holeCards.length > 0
                        ? p.holeCards.map((c, i) => <PlayingCard key={i} card={c} small />)
                        : [0, 1].map(i => <CardBack key={i} small />)
                      }
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Navigation */}
            <div className="flex gap-3">
              <button
                onClick={() => setStep(s => Math.max(0, s - 1))}
                disabled={step === 0}
                className="flex-1 py-2.5 rounded-xl border border-white/10 text-sm font-semibold text-slate-300 hover:bg-white/5 disabled:opacity-30 transition-colors"
              >
                ← Önceki
              </button>
              <button
                onClick={() => setStep(s => Math.min(steps.length - 1, s + 1))}
                disabled={step === steps.length - 1}
                className="flex-1 py-2.5 rounded-xl bg-green-700 hover:bg-green-600 disabled:opacity-30 text-white text-sm font-semibold transition-colors"
              >
                Sonraki →
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
