'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

interface BJCard { rank: number; suit: 'S' | 'H' | 'D' | 'C' }

const RANK_LABEL: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const rankLabel = (r: number) => RANK_LABEL[r] ?? String(r);
const SUIT_CHAR: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RED_SUITS = new Set(['H', 'D']);

function extractError(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir hata oluştu');
}

function CardBack() {
  return (
    <div className="w-16 h-[90px] rounded-xl border-2 border-blue-900/70 bg-gradient-to-br from-[#1a3a5c] to-[#0a1f3a] flex items-center justify-center shadow-lg flex-shrink-0">
      <span className="text-blue-800/80 font-black text-lg select-none">91</span>
    </div>
  );
}

function PlayingCard({ card }: { card: BJCard }) {
  const red = RED_SUITS.has(card.suit);
  const color = red ? '#dc2626' : '#1e293b';
  return (
    <div className="w-16 h-[90px] rounded-xl border border-slate-200 bg-white flex flex-col justify-between p-1.5 shadow-lg flex-shrink-0">
      <span className="font-black text-base leading-none" style={{ color }}>{rankLabel(card.rank)}</span>
      <span className="text-center font-bold text-2xl" style={{ color }}>{SUIT_CHAR[card.suit]}</span>
      <span className="font-black text-base leading-none self-end rotate-180" style={{ color }}>{rankLabel(card.rank)}</span>
    </div>
  );
}

function HandValue({ value, bust }: { value: number; bust?: boolean }) {
  return (
    <div className="bg-black/50 rounded-full px-3 py-0.5 mt-1">
      <span className={`font-bold text-sm ${bust || value > 21 ? 'text-red-400' : 'text-white'}`}>{value}</span>
    </div>
  );
}

type Phase = 'betting' | 'playing' | 'done';
type GameResult = 'win' | 'lose' | 'push' | 'blackjack' | 'bust';

const RESULT_CFG: Record<GameResult, { label: string; color: string; glow: string }> = {
  win:       { label: 'KAZANDIN!',   color: 'text-green-400',  glow: 'shadow-green-500/30' },
  blackjack: { label: 'BLACKJACK!',  color: 'text-yellow-400', glow: 'shadow-yellow-500/30' },
  lose:      { label: 'KAYBETTİN!', color: 'text-red-400',    glow: 'shadow-red-500/20' },
  bust:      { label: 'BUST!',       color: 'text-red-400',    glow: 'shadow-red-500/20' },
  push:      { label: 'BERABERE',    color: 'text-slate-400',  glow: '' },
};

const BET_PRESETS = [50, 100, 250, 500, 1000];

export default function BlackjackPage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  const [phase, setPhase] = useState<Phase>('betting');
  const [playerHand, setPlayerHand] = useState<BJCard[]>([]);
  const [dealerHand, setDealerHand] = useState<BJCard[]>([]);
  const [dealerVisible, setDealerVisible] = useState<BJCard | null>(null);
  const [playerValue, setPlayerValue] = useState(0);
  const [dealerValue, setDealerValue] = useState(0);
  const [bet, setBet] = useState(100);
  const [betInput, setBetInput] = useState(100);
  const [canDouble, setCanDouble] = useState(false);
  const [result, setResult] = useState<GameResult | null>(null);
  const [winnings, setWinnings] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  useEffect(() => {
    if (!mounted || !token) return;
    api.get('/games/blackjack/status').then(res => {
      const d = res.data;
      if (d.active) {
        setPhase('playing');
        setPlayerHand(d.playerHand);
        setDealerVisible(d.dealerVisible);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerVisibleValue);
        setBet(d.bet);
        setCanDouble(d.canDouble);
      }
    }).catch(() => {});
  }, [mounted, token]);

  const syncBalance = useCallback((balance: number) => {
    if (user) setAuth({ ...user, chipBalance: balance }, token!);
  }, [user, token, setAuth]);

  const handleStart = useCallback(async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/games/blackjack/start', { bet: betInput });
      const d = res.data;
      syncBalance(d.balance);
      setBet(betInput);
      if (d.status === 'done') {
        setPlayerHand(d.playerHand);
        setDealerHand(d.dealerHand);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerValue);
        setResult(d.result as GameResult);
        setWinnings(d.winnings);
        setPhase('done');
      } else {
        setPlayerHand(d.playerHand);
        setDealerVisible(d.dealerVisible);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerVisibleValue);
        setCanDouble(d.canDouble);
        setResult(null);
        setPhase('playing');
      }
    } catch (e) { setError(extractError(e)); }
    finally { setLoading(false); }
  }, [betInput, loading, syncBalance]);

  const handleHit = useCallback(async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/games/blackjack/hit');
      const d = res.data;
      if (d.status === 'done') {
        syncBalance(d.balance);
        setPlayerHand(d.playerHand);
        setDealerHand(d.dealerHand);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerValue);
        setResult(d.result as GameResult);
        setWinnings(d.winnings);
        setPhase('done');
      } else {
        setPlayerHand(d.playerHand);
        setPlayerValue(d.playerValue);
        setCanDouble(false);
      }
    } catch (e) { setError(extractError(e)); }
    finally { setLoading(false); }
  }, [loading, syncBalance]);

  const handleStand = useCallback(async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/games/blackjack/stand');
      const d = res.data;
      syncBalance(d.balance);
      setPlayerHand(d.playerHand);
      setDealerHand(d.dealerHand);
      setPlayerValue(d.playerValue);
      setDealerValue(d.dealerValue);
      setResult(d.result as GameResult);
      setWinnings(d.winnings);
      setPhase('done');
    } catch (e) { setError(extractError(e)); }
    finally { setLoading(false); }
  }, [loading, syncBalance]);

  const handleDouble = useCallback(async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/games/blackjack/double');
      const d = res.data;
      syncBalance(d.balance);
      setPlayerHand(d.playerHand);
      setDealerHand(d.dealerHand);
      setPlayerValue(d.playerValue);
      setDealerValue(d.dealerValue);
      setResult(d.result as GameResult);
      setWinnings(d.winnings);
      setPhase('done');
    } catch (e) { setError(extractError(e)); }
    finally { setLoading(false); }
  }, [loading, syncBalance]);

  const reset = useCallback(() => {
    setPhase('betting');
    setPlayerHand([]);
    setDealerHand([]);
    setDealerVisible(null);
    setPlayerValue(0);
    setDealerValue(0);
    setResult(null);
    setError('');
  }, []);

  if (!mounted || !user) return null;

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: 'radial-gradient(ellipse at 50% 0%, #0d3a18 0%, #040d06 80%)' }}
    >
      {/* Header */}
      <header className="bg-black/30 border-b border-[#1a3320]/60 px-4 py-2.5 flex items-center justify-between backdrop-blur-sm">
        <Link href="/games" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <Image src="/logo-transparent.png" alt="91 Poker" width={32} height={32} />
          <span className="text-white font-bold">Blackjack</span>
        </Link>
        <div className="flex items-center gap-1.5 bg-black/30 border border-[#1a3320]/60 rounded-lg px-3 py-1">
          <span className="text-yellow-500 text-sm">🪙</span>
          <span className="text-yellow-400 font-semibold text-sm">{user.chipBalance.toLocaleString()}</span>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-between px-4 py-6 max-w-md mx-auto w-full gap-3">

        {/* Dealer zone */}
        <div className="flex flex-col items-center gap-2 w-full">
          <span className="text-slate-600 text-[10px] font-semibold tracking-widest uppercase">Krupiyer</span>
          <div className="flex gap-2 min-h-[90px] items-center justify-center">
            {phase === 'betting' && (
              <span className="text-slate-800 text-2xl tracking-widest">• • • •</span>
            )}
            {phase === 'playing' && dealerVisible && (
              <>
                <PlayingCard card={dealerVisible} />
                <CardBack />
              </>
            )}
            {phase === 'done' && dealerHand.map((c, i) => <PlayingCard key={i} card={c} />)}
          </div>
          {(phase === 'playing' || phase === 'done') && (
            <HandValue value={dealerValue} bust={phase === 'done' && dealerValue > 21} />
          )}
        </div>

        {/* Felt table */}
        <div
          className="w-full rounded-2xl border border-[#1a4a25]/50 p-5 flex flex-col items-center gap-4"
          style={{
            background: 'radial-gradient(ellipse at 50% 50%, #0c2e14 0%, #071a0c 100%)',
            boxShadow: 'inset 0 0 50px rgba(0,0,0,0.6), 0 0 40px rgba(5,20,10,0.5)',
          }}
        >
          {/* BETTING PHASE */}
          {phase === 'betting' && (
            <>
              <span className="text-slate-500 text-xs font-semibold tracking-widest uppercase">Bahsini Seç</span>

              <div className="flex gap-2 flex-wrap justify-center">
                {BET_PRESETS.map(p => (
                  <button
                    key={p}
                    onClick={() => setBetInput(p)}
                    className={`px-3 py-1.5 rounded-lg font-bold text-sm border transition-all ${
                      betInput === p
                        ? 'bg-yellow-500 text-black border-yellow-500'
                        : 'bg-transparent border-[#1a3320] text-yellow-400/60 hover:border-yellow-500/40 hover:text-yellow-400/90'
                    }`}
                  >
                    {p >= 1000 ? `${p / 1000}K` : p}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-yellow-500">🪙</span>
                <input
                  type="number" min={1} max={user.chipBalance}
                  value={betInput}
                  onChange={e => setBetInput(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-28 bg-black/30 border border-[#1a3320] focus:border-yellow-500/50 rounded-lg text-yellow-400 font-bold text-center py-1.5 text-base focus:outline-none transition-colors"
                />
              </div>

              {error && <p className="text-red-400 text-sm">{error}</p>}

              <button
                onClick={handleStart}
                disabled={loading || betInput < 1 || betInput > user.chipBalance}
                className="py-3 px-14 bg-yellow-500 hover:bg-yellow-400 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-black font-black text-xl rounded-xl transition-all shadow-xl shadow-yellow-500/20"
              >
                {loading ? '...' : 'OYNA'}
              </button>
            </>
          )}

          {/* PLAYING PHASE */}
          {phase === 'playing' && (
            <>
              <span className="text-slate-600 text-xs">Bahis: 🪙 {bet.toLocaleString()}</span>

              <div className="flex gap-2 flex-wrap justify-center">
                {playerHand.map((c, i) => <PlayingCard key={i} card={c} />)}
              </div>
              <HandValue value={playerValue} />

              {error && <p className="text-red-400 text-sm">{error}</p>}

              <div className="flex gap-2 flex-wrap justify-center">
                <button
                  onClick={handleHit}
                  disabled={loading}
                  className="py-3 px-7 bg-emerald-700 hover:bg-emerald-600 active:scale-95 disabled:opacity-40 text-white font-black text-base rounded-xl transition-all shadow-lg"
                >
                  ÇEK
                </button>
                <button
                  onClick={handleStand}
                  disabled={loading}
                  className="py-3 px-7 bg-rose-800 hover:bg-rose-700 active:scale-95 disabled:opacity-40 text-white font-black text-base rounded-xl transition-all shadow-lg"
                >
                  DUR
                </button>
                {canDouble && (
                  <button
                    onClick={handleDouble}
                    disabled={loading}
                    className="py-3 px-5 bg-violet-800 hover:bg-violet-700 active:scale-95 disabled:opacity-40 text-white font-black text-sm rounded-xl transition-all shadow-lg"
                  >
                    2× KATLA
                  </button>
                )}
              </div>
            </>
          )}

          {/* DONE PHASE */}
          {phase === 'done' && result && (
            <>
              <div className={`text-center shadow-xl rounded-xl px-6 py-2 ${RESULT_CFG[result].glow}`}>
                <div className={`font-black text-3xl ${RESULT_CFG[result].color}`}>
                  {RESULT_CFG[result].label}
                </div>
                {winnings !== 0 && (
                  <div className={`text-sm font-semibold mt-0.5 ${winnings > 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {winnings > 0 ? '+' : ''}{winnings.toLocaleString()} 🪙
                  </div>
                )}
              </div>

              <div className="flex gap-2 flex-wrap justify-center">
                {playerHand.map((c, i) => <PlayingCard key={i} card={c} />)}
              </div>
              <HandValue value={playerValue} bust={playerValue > 21} />

              {error && <p className="text-red-400 text-sm">{error}</p>}

              <button
                onClick={reset}
                className="py-3 px-12 bg-yellow-500 hover:bg-yellow-400 active:scale-95 text-black font-black text-lg rounded-xl transition-all shadow-xl shadow-yellow-500/20"
              >
                TEKRAR
              </button>
            </>
          )}
        </div>

        {/* Player label */}
        <div className="text-slate-700 text-[10px] font-semibold tracking-widest uppercase">
          {phase !== 'betting' ? user.username : ' '}
        </div>
      </div>
    </div>
  );
}
