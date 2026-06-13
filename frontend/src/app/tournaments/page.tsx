'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

interface GlobalTournamentResult {
  id: string;
  name: string;
  type: string;
  buyIn: number;
  prizePool: number;
  players: number;
  date: string;
  topFinishers: {
    position: number | null;
    username: string;
    avatar: string;
    level: number;
    prizeWon: number;
  }[];
}

function getLevelBadge(level: number): string {
  if (level >= 10) return '💎';
  if (level >= 7) return '🥇';
  if (level >= 4) return '🥈';
  return '🥉';
}

function typeBadge(type: string) {
  if (type === 'sit_and_go') return <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-blue-900/60 text-blue-300">Sit & Go</span>;
  if (type === 'knockout') return <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-red-900/60 text-red-300">💰 KO</span>;
  if (type === 'mystery_bounty') return <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-purple-900/60 text-purple-300">🎁 Mystery</span>;
  return <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-slate-800 text-slate-400">Normal</span>;
}

export default function TournamentsPage() {
  const router = useRouter();
  const { token } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [results, setResults] = useState<GlobalTournamentResult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { setMounted(true); document.title = 'Turnuva Sonuçları | 91 Poker'; }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  const fetchResults = useCallback(async () => {
    try {
      const { data } = await api.get<GlobalTournamentResult[]>('/tournaments/results');
      setResults(data);
    } catch { /* ignore */ } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (token) void fetchResults(); }, [token, fetchResults]);

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-[#060d08] text-white">
      <header className="sticky top-0 z-10 bg-[#060d08]/95 backdrop-blur-sm border-b border-[#1a3320] px-4 py-3 flex items-center justify-between">
        <button onClick={() => router.back()} className="text-slate-400 hover:text-slate-200 transition-colors text-sm flex items-center gap-1.5">
          ← Geri
        </button>
        <h1 className="text-white font-bold text-lg">🏆 Turnuva Sonuçları</h1>
        <button onClick={() => router.push('/lobby')} className="text-slate-400 hover:text-green-400 text-sm transition-colors">
          Lobi →
        </button>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center py-20 text-center">
            <div className="text-6xl mb-4 opacity-30">🏆</div>
            <p className="text-slate-500">Henüz tamamlanmış turnuva yok.</p>
          </div>
        ) : (
          results.map(t => (
            <div key={t.id} className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-white font-bold text-base truncate">{t.name}</h2>
                    {typeBadge(t.type)}
                  </div>
                  <p className="text-slate-500 text-xs mt-0.5">
                    {new Date(t.date).toLocaleDateString('tr-TR')} · {t.players} oyuncu
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-yellow-400 font-bold text-sm">🏆 {t.prizePool.toLocaleString()} 🪙</p>
                  <p className="text-slate-600 text-xs">Giriş: {t.buyIn.toLocaleString()}</p>
                </div>
              </div>
              {/* Top finishers */}
              <div className="space-y-2">
                {t.topFinishers.map((f, i) => (
                  <div key={i} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${i === 0 ? 'bg-yellow-900/20 border border-yellow-700/30' : 'bg-white/5'}`}>
                    <span className="text-lg shrink-0 w-6 text-center">
                      {f.position === 1 ? '🥇' : f.position === 2 ? '🥈' : f.position === 3 ? '🥉' : `${f.position}.`}
                    </span>
                    <span className="text-xl shrink-0">{f.avatar}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-white text-sm font-semibold truncate">{f.username}</span>
                        <span className="text-xs shrink-0" title={`Seviye ${f.level}`}>{getLevelBadge(f.level)}</span>
                      </div>
                    </div>
                    {f.prizeWon > 0 && (
                      <span className="text-green-400 text-sm font-bold shrink-0">+{f.prizeWon.toLocaleString()} 🪙</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </main>
    </div>
  );
}
