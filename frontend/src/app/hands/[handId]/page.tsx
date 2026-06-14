'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';

const SUIT_COLOR: Record<string, string> = {
  '♠': 'text-slate-100',
  '♣': 'text-slate-100',
  '♥': 'text-red-400',
  '♦': 'text-red-400',
};

const STREET_LABEL: Record<string, string> = {
  PREFLOP: 'Pre-Flop',
  FLOP: 'Flop',
  TURN: 'Turn',
  RIVER: 'River',
  SHOWDOWN: 'Showdown',
};

const ACTION_COLOR: Record<string, string> = {
  fold: 'text-slate-500',
  check: 'text-blue-400',
  call: 'text-green-400',
  raise: 'text-amber-400',
  allin: 'text-red-400',
};

interface HandAction { street: string; username: string; action: string; amount: number }
interface HandPlayer { userId: string; username: string; holeCards: string[]; chipDelta: number; position: number }
interface Hand {
  id: string;
  roomCode: string;
  handNumber: number;
  pot: number;
  smallBlind: number;
  bigBlind: number;
  winnerIds: string[];
  winnerNames: string[];
  communityCards: string[];
  createdAt: string;
  players: HandPlayer[];
  actions: HandAction[];
}

function Card({ card }: { card: string }) {
  if (!card) return null;
  const rank = card.slice(0, -1);
  const suit = card.slice(-1);
  return (
    <div className="w-9 h-12 rounded bg-white border border-slate-300 flex flex-col items-center justify-center shadow-sm select-none">
      <span className={`text-xs font-bold leading-none ${SUIT_COLOR[suit] ?? 'text-slate-800'}`}>{rank}</span>
      <span className={`text-base leading-none ${SUIT_COLOR[suit] ?? 'text-slate-800'}`}>{suit}</span>
    </div>
  );
}

export default function HandReplayPage() {
  const params = useParams();
  const router = useRouter();
  const handId = params.handId as string;
  const [hand, setHand] = useState<Hand | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!handId) return;
    api.get<Hand>(`/rooms/hand/${handId}`)
      .then(r => setHand(r.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [handId]);

  const grouped = hand?.actions.reduce<Record<string, HandAction[]>>((acc, a) => {
    if (!acc[a.street]) acc[a.street] = [];
    acc[a.street].push(a);
    return acc;
  }, {}) ?? {};

  const streets = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'];

  const community = hand?.communityCards ?? [];

  const streetCards: Record<string, string[]> = {
    FLOP: community.slice(0, 3),
    TURN: community.slice(0, 4),
    RIVER: community.slice(0, 5),
  };

  if (loading) return (
    <div className="min-h-screen bg-[#0d1117] flex items-center justify-center">
      <p className="text-slate-500 animate-pulse text-sm">Yükleniyor…</p>
    </div>
  );

  if (!hand) return (
    <div className="min-h-screen bg-[#0d1117] flex flex-col items-center justify-center gap-3">
      <p className="text-red-400 text-sm">El bulunamadı.</p>
      <button onClick={() => router.back()} className="text-slate-400 text-sm hover:text-white">← Geri</button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0d1117] text-white">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur border-b border-[#21262d] px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="text-slate-500 hover:text-slate-300 text-sm">←</button>
          <div>
            <p className="text-white font-bold text-sm">El #{hand.handNumber} — {hand.roomCode}</p>
            <p className="text-slate-600 text-xs">{new Date(hand.createdAt).toLocaleString('tr-TR')}</p>
          </div>
        </div>
        <button
          onClick={async () => {
            const token = typeof window !== 'undefined' ? localStorage.getItem('token') ?? '' : '';
            const base = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:3001';
            const res = await fetch(`${base}/rooms/hand/${handId}/pokerstars-export`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            const text = await res.text();
            const blob = new Blob([text], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = `hand-${hand?.handNumber ?? handId}.txt`; a.click();
            URL.revokeObjectURL(url);
          }}
          className="text-xs px-3 py-1.5 rounded-lg bg-[#1f6feb] hover:bg-[#388bfd] text-white font-semibold transition-colors"
        >⬇ PokerStars Export</button>
      </header>

      <div className="max-w-2xl mx-auto p-4 space-y-5">
        {/* Summary */}
        <div className="bg-[#161b22] border border-[#21262d] rounded-xl p-4">
          <div className="grid grid-cols-3 gap-3 text-center mb-4">
            {[
              { label: 'Pot', value: `🪙 ${hand.pot.toLocaleString()}` },
              { label: 'Blind', value: `${hand.smallBlind}/${hand.bigBlind}` },
              { label: 'Kazanan', value: hand.winnerNames.join(', ') },
            ].map(({ label, value }) => (
              <div key={label} className="bg-[#0d1117] rounded-lg px-2 py-2">
                <p className="text-slate-600 text-[10px] mb-0.5">{label}</p>
                <p className="text-slate-200 text-xs font-semibold truncate">{value}</p>
              </div>
            ))}
          </div>

          {/* Community cards */}
          <div className="flex items-center gap-2 justify-center flex-wrap">
            {community.map((c, i) => <Card key={i} card={c} />)}
            {community.length === 0 && <p className="text-slate-600 text-xs">Board yok</p>}
          </div>
        </div>

        {/* Players */}
        <div className="bg-[#161b22] border border-[#21262d] rounded-xl overflow-hidden">
          <div className="px-4 py-2 border-b border-[#21262d]">
            <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide">Oyuncular</p>
          </div>
          {hand.players.sort((a, b) => a.position - b.position).map(p => {
            const isWinner = hand.winnerIds.includes(p.userId);
            return (
              <div key={p.userId} className="flex items-center justify-between px-4 py-2.5 border-b border-[#21262d]/50 last:border-b-0">
                <div className="flex items-center gap-3">
                  <span className="text-slate-600 text-xs w-6 text-center">#{p.position + 1}</span>
                  <span className={`text-sm font-medium ${isWinner ? 'text-amber-400' : 'text-slate-300'}`}>
                    {isWinner && '🏆 '}{p.username}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex gap-1">
                    {p.holeCards.length > 0
                      ? p.holeCards.map((c, i) => <Card key={i} card={c} />)
                      : <span className="text-slate-700 text-xs italic">gizli</span>}
                  </div>
                  <span className={`text-sm font-bold tabular-nums min-w-15 text-right ${p.chipDelta >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {p.chipDelta >= 0 ? '+' : ''}{p.chipDelta.toLocaleString()}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action log by street */}
        {streets.map(street => {
          const acts = grouped[street];
          if (!acts?.length) return null;
          const cards = streetCards[street];
          return (
            <div key={street} className="bg-[#161b22] border border-[#21262d] rounded-xl overflow-hidden">
              <div className="px-4 py-2 border-b border-[#21262d] flex items-center justify-between">
                <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide">{STREET_LABEL[street] ?? street}</p>
                {cards && cards.length > 0 && (
                  <div className="flex gap-1">
                    {cards.map((c, i) => <Card key={i} card={c} />)}
                  </div>
                )}
              </div>
              <div className="divide-y divide-[#21262d]/40">
                {acts.map((a, i) => (
                  <div key={i} className="flex items-center justify-between px-4 py-2">
                    <span className="text-slate-400 text-xs">{a.username}</span>
                    <span className={`text-xs font-semibold ${ACTION_COLOR[a.action] ?? 'text-slate-300'}`}>
                      {a.action === 'allin' ? 'All-In' : a.action.charAt(0).toUpperCase() + a.action.slice(1)}
                      {a.amount > 0 && ` 🪙${a.amount.toLocaleString()}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
