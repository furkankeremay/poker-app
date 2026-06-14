'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

interface HandHistoryEntry {
  id: string;
  handNumber: number;
  pot: number;
  smallBlind: number;
  bigBlind: number;
  winnerNames: string[];
  communityCards: string[];
  createdAt: string;
  players: { userId: string; username: string; chipDelta: number }[];
}

const SUIT_COLOR: Record<string, string> = {
  '♥': 'text-red-400',
  '♦': 'text-red-400',
  '♠': 'text-slate-200',
  '♣': 'text-slate-200',
};

function MiniCard({ card }: { card: string }) {
  const suit = card.slice(-1);
  const rank = card.slice(0, -1);
  return (
    <span className={`text-[11px] font-bold ${SUIT_COLOR[suit] ?? 'text-slate-300'}`}>
      {rank}{suit}
    </span>
  );
}

export default function HandHistoryPage() {
  const router = useRouter();
  const { user } = useAuthStore();
  const [roomCode, setRoomCode] = useState('');
  const [hands, setHands] = useState<HandHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = async () => {
    if (!roomCode.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const { data } = await api.get<HandHistoryEntry[]>(`/rooms/${roomCode.trim().toUpperCase()}/hand-history`);
      setHands(data);
    } catch {
      setHands([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0d1117] text-white">
      <header className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur border-b border-[#21262d] px-4 py-3 flex items-center gap-3">
        <button onClick={() => router.push('/lobby')} className="text-slate-500 hover:text-slate-300 text-sm">←</button>
        <p className="text-white font-bold text-sm">El Geçmişi</p>
      </header>

      <div className="max-w-2xl mx-auto p-4 space-y-4">
        {/* Search */}
        <div className="bg-[#161b22] border border-[#21262d] rounded-xl p-4">
          <p className="text-slate-500 text-xs mb-3">Masa kodu gir (örn: ABC123)</p>
          <div className="flex gap-2">
            <input
              value={roomCode}
              onChange={e => setRoomCode(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === 'Enter' && search()}
              placeholder="Masa kodu"
              maxLength={6}
              className="flex-1 bg-[#0d1117] border border-[#30363d] focus:border-[#1f6feb] rounded-lg px-3 py-2 text-sm text-white placeholder-slate-600 outline-none font-mono uppercase transition-colors"
            />
            <button
              onClick={search}
              disabled={loading || !roomCode.trim()}
              className="px-4 py-2 rounded-lg bg-[#1f6feb] hover:bg-[#388bfd] text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {loading ? '…' : 'Ara'}
            </button>
          </div>
        </div>

        {/* Results */}
        {searched && !loading && hands.length === 0 && (
          <p className="text-slate-600 text-sm text-center py-8">El geçmişi bulunamadı.</p>
        )}

        {hands.map(h => {
          const me = h.players.find(p => p.userId === user?.id);
          const isWin = me && me.chipDelta > 0;
          const isLoss = me && me.chipDelta < 0;
          return (
            <Link
              key={h.id}
              href={`/hands/${h.id}`}
              className="block bg-[#161b22] border border-[#21262d] rounded-xl p-4 hover:border-[#30363d] hover:bg-[#1a1f2d] transition-colors"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <p className="text-white font-semibold text-sm">El #{h.handNumber}</p>
                  <p className="text-slate-600 text-xs mt-0.5">{new Date(h.createdAt).toLocaleString('tr-TR')}</p>
                </div>
                <div className="text-right">
                  <p className="text-slate-400 text-xs">Pot: 🪙{h.pot.toLocaleString()}</p>
                  <p className="text-slate-600 text-xs">{h.smallBlind}/{h.bigBlind}</p>
                </div>
              </div>

              {/* Community cards */}
              <div className="flex items-center gap-1.5 mb-3 flex-wrap">
                {h.communityCards.map((c, i) => <MiniCard key={i} card={c} />)}
                {h.communityCards.length === 0 && <span className="text-slate-700 text-xs">No board</span>}
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-500">Kazanan:</span>
                  <span className="text-amber-400 text-xs font-semibold">{h.winnerNames.join(', ')}</span>
                </div>
                {me && (
                  <span className={`text-sm font-bold tabular-nums ${isWin ? 'text-green-400' : isLoss ? 'text-red-400' : 'text-slate-500'}`}>
                    {me.chipDelta >= 0 ? '+' : ''}{me.chipDelta.toLocaleString()}
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
