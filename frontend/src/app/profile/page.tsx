'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

interface ProfileData {
  id: string;
  username: string;
  avatar: string;
  chipBalance: number;
  loginStreak: number;
  dailyBonusAvailable: boolean;
  createdAt: string;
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

const AVATARS = ['🦁','🐯','🦊','🐺','🦝','🐸','🦅','🐙','🦈','🐲','🎩','👑','🤖','👾','🎭','🃏'];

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
  const [activeTab, setActiveTab] = useState<'stats' | 'achievements' | 'history'>('stats');
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); }, []);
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
            onClick={() => { setPendingAvatar(profile.avatar); setShowAvatarPicker(true); }}
            className="relative shrink-0 w-16 h-16 rounded-full bg-[#101e13] border-2 border-green-700/60 flex items-center justify-center text-4xl hover:border-green-500 transition-colors group"
          >
            {profile.avatar}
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

        {/* Tab bar */}
        <div className="flex gap-1 bg-[#0d1a10] border border-[#1a3320] rounded-xl p-1">
          {(['stats', 'achievements', 'history'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={[
                'flex-1 py-2 rounded-lg text-sm font-semibold transition-colors',
                activeTab === tab ? 'bg-green-700 text-white' : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              {tab === 'stats' ? 'İstatistikler' : tab === 'achievements' ? `Başarımlar (${profile.achievements.length})` : 'El Geçmişi'}
            </button>
          ))}
        </div>

        {/* Stats */}
        {activeTab === 'stats' && (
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
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Avatar picker modal */}
      {showAvatarPicker && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={e => { if (e.target === e.currentTarget) setShowAvatarPicker(false); }}>
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold">Avatar Seç</h3>
              <button onClick={() => setShowAvatarPicker(false)} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
            </div>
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
