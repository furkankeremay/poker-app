'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  avatar: string;
  value: number;
  achievementCount: number;
}

interface LeaderboardData {
  byChips: LeaderboardEntry[];
  byWins: LeaderboardEntry[];
  byBiggestPot: LeaderboardEntry[];
}

type Tab = 'chips' | 'wins' | 'biggestPot';

const TAB_CONFIG: { id: Tab; label: string; valueLabel: string; format: (v: number) => string }[] = [
  { id: 'chips',      label: 'Chip Sıralaması', valueLabel: 'Chip',       format: v => v.toLocaleString() + ' 🪙' },
  { id: 'wins',       label: 'El Kazanma',      valueLabel: 'Kazanılan El', format: v => v.toLocaleString() },
  { id: 'biggestPot', label: 'En Büyük Pot',    valueLabel: 'Pot',        format: v => v.toLocaleString() + ' 🪙' },
];

export default function LeaderboardPage() {
  const router = useRouter();
  const { user, token } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('chips');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { setMounted(true); document.title = 'Sıralama | 91 Poker'; }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const { data: res } = await api.get<LeaderboardData>('/user/leaderboard');
      setData(res);
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    void fetchLeaderboard();
    timerRef.current = setInterval(() => void fetchLeaderboard(), 30_000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [token, fetchLeaderboard]);

  if (!mounted || !user) return null;

  const tabCfg = TAB_CONFIG.find(t => t.id === activeTab)!;
  const entries: LeaderboardEntry[] = data
    ? (activeTab === 'chips' ? data.byChips : activeTab === 'wins' ? data.byWins : data.byBiggestPot)
    : [];

  const RANK_MEDALS = ['🥇', '🥈', '🥉'];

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
        <h1 className="text-white font-bold text-lg flex items-center gap-2">
          🏆 Sıralama Tablosu
        </h1>
        <span className="text-slate-600 text-xs">30s&apos;de yenilenir</span>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6">
        {/* Tab bar */}
        <div className="flex gap-2 mb-6 bg-[#0d1a10] p-1 rounded-xl border border-[#1a3320]">
          {TAB_CONFIG.map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={[
                'flex-1 py-2 px-2 rounded-lg text-sm font-semibold transition-colors',
                activeTab === t.id
                  ? 'bg-green-700 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl px-4 py-3 border border-[#1a3320] bg-[#0d1a10] animate-pulse">
                <div className="w-8 h-6 bg-slate-700/50 rounded shrink-0" />
                <div className="w-8 h-8 bg-slate-700/50 rounded-full shrink-0" />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="h-3.5 bg-slate-700/50 rounded w-1/3" />
                  <div className="h-2.5 bg-slate-800/50 rounded w-1/4" />
                </div>
                <div className="text-right space-y-1">
                  <div className="h-3.5 bg-slate-700/50 rounded w-20" />
                  <div className="h-2.5 bg-slate-800/50 rounded w-14 ml-auto" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {entries.map((entry, i) => {
              const isMe = entry.userId === user.id;
              return (
                <div
                  key={entry.userId}
                  className={[
                    'flex items-center gap-3 rounded-xl px-4 py-3 border transition-colors',
                    isMe
                      ? 'bg-green-900/30 border-green-700/50 ring-1 ring-green-600/40'
                      : 'bg-[#0d1a10] border-[#1a3320]',
                  ].join(' ')}
                >
                  {/* Rank */}
                  <div className="w-8 text-center shrink-0">
                    {i < 3
                      ? <span className="text-xl">{RANK_MEDALS[i]}</span>
                      : <span className="text-slate-500 font-bold text-sm">#{entry.rank}</span>
                    }
                  </div>

                  {/* Avatar */}
                  <span className="text-2xl leading-none">{entry.avatar}</span>

                  {/* Name */}
                  <div className="flex-1 min-w-0">
                    <p className={`font-semibold text-sm truncate ${isMe ? 'text-green-300' : 'text-white'}`}>
                      {entry.username} {isMe && <span className="text-xs text-green-500">(Sen)</span>}
                    </p>
                    {entry.achievementCount > 0 && (
                      <p className="text-slate-600 text-xs">🎖 {entry.achievementCount} başarım</p>
                    )}
                  </div>

                  {/* Stat value */}
                  <div className="text-right shrink-0">
                    <p className={`font-bold text-sm ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-amber-600' : 'text-slate-400'}`}>
                      {tabCfg.format(entry.value)}
                    </p>
                    <p className="text-slate-600 text-[10px]">{tabCfg.valueLabel}</p>
                  </div>
                </div>
              );
            })}

            {entries.length === 0 && (
              <div className="flex flex-col items-center py-20 text-center">
                <div className="text-5xl mb-4 opacity-30">🏆</div>
                <p className="text-slate-500 text-sm">Henüz sıralama verisi yok.</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
