'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

// ── types ─────────────────────────────────────────────────────────────────────
interface BJCard { rank: number; suit: 'S' | 'H' | 'D' | 'C' }
type Phase = 'betting' | 'playing' | 'done';
type GameResult = 'win' | 'lose' | 'push' | 'blackjack' | 'bust';

// ── helpers ───────────────────────────────────────────────────────────────────
const RANK_LABEL: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const rankLabel = (r: number) => RANK_LABEL[r] ?? String(r);
const SUIT_CHAR: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RED_SUITS = new Set(['H', 'D']);

function extractError(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir hata oluştu');
}

function playCardSound() {
  try {
    const ctx = new AudioContext();
    const duration = 0.09;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.02)) * 0.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, ctx.currentTime);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    setTimeout(() => ctx.close(), 500);
  } catch { /* no audio support */ }
}

// ── card components ───────────────────────────────────────────────────────────
function CardBack() {
  return (
    <div
      className="flex-shrink-0 rounded-2xl border-2 border-blue-900/70 shadow-xl select-none"
      style={{
        width: 90, height: 128,
        background: 'linear-gradient(135deg, #1a3a5c 0%, #0a1f3a 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <span className="text-blue-800/70 font-black text-2xl">91</span>
    </div>
  );
}

function PlayingCard({ card, animClass = '', animDelay = 0 }: {
  card: BJCard; animClass?: string; animDelay?: number;
}) {
  const red = RED_SUITS.has(card.suit);
  const color = red ? '#dc2626' : '#1e293b';
  const rank = rankLabel(card.rank);
  const suit = SUIT_CHAR[card.suit];
  return (
    <div
      className={`flex-shrink-0 rounded-2xl border border-slate-200 bg-white shadow-xl select-none ${animClass}`}
      style={{
        width: 90, height: 128, padding: '7px 9px',
        display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        animationDelay: animDelay > 0 ? `${animDelay}ms` : undefined,
      }}
    >
      <div>
        <div className="font-black leading-none" style={{ color, fontSize: 22 }}>{rank}</div>
        <div className="font-bold leading-none" style={{ color, fontSize: 16 }}>{suit}</div>
      </div>
      <div className="text-center font-bold" style={{ color, fontSize: 44, lineHeight: 1 }}>{suit}</div>
      <div style={{ transform: 'rotate(180deg)' }}>
        <div className="font-black leading-none" style={{ color, fontSize: 22 }}>{rank}</div>
        <div className="font-bold leading-none" style={{ color, fontSize: 16 }}>{suit}</div>
      </div>
    </div>
  );
}

function HandValue({ value, label }: { value: number; label?: string }) {
  const bust = value > 21;
  return (
    <div className="flex items-center gap-2 mt-1">
      {label && <span className="text-slate-500 text-xs font-semibold tracking-widest uppercase">{label}</span>}
      <div className="bg-black/50 rounded-full px-3 py-0.5">
        <span className={`font-bold text-base ${bust ? 'text-red-400' : 'text-white'}`}>
          {value}{bust ? ' BUST' : ''}
        </span>
      </div>
    </div>
  );
}

const RESULT_CFG: Record<GameResult, { label: string; color: string; flash: string }> = {
  win:       { label: 'KAZANDIN!',   color: 'text-green-400',  flash: 'bj-win-flash' },
  blackjack: { label: 'BLACKJACK!',  color: 'text-yellow-400', flash: 'bj-win-flash' },
  lose:      { label: 'KAYBETTİN!', color: 'text-red-400',    flash: 'bj-lose-flash' },
  bust:      { label: 'BUST!',       color: 'text-red-400',    flash: 'bj-lose-flash' },
  push:      { label: 'BERABERE',    color: 'text-slate-400',  flash: '' },
};

const BET_PRESETS = [50, 100, 250, 500, 1000];

// ── main page ─────────────────────────────────────────────────────────────────
export default function BlackjackPage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  const [phase, setPhase] = useState<Phase>('betting');
  const [playerHand, setPlayerHand] = useState<BJCard[]>([]);
  const [dealerHand, setDealerHand] = useState<BJCard[]>([]); // [0]=face-up always; full array in done
  const [dealerShowAll, setDealerShowAll] = useState(false);  // false=show hole card back, true=show all
  const [playerValue, setPlayerValue] = useState(0);
  const [dealerValue, setDealerValue] = useState(0);
  const [bet, setBet] = useState(100);
  const [betInput, setBetInput] = useState(100);
  const [canDouble, setCanDouble] = useState(false);
  const [result, setResult] = useState<GameResult | null>(null);
  const [winnings, setWinnings] = useState(0);
  const [showResult, setShowResult] = useState(false);
  const [flashClass, setFlashClass] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  // Restore active session
  useEffect(() => {
    if (!mounted || !token) return;
    api.get('/games/blackjack/status').then(res => {
      const d = res.data;
      if (d.active) {
        setPhase('playing');
        setDealerHand([d.dealerVisible]);
        setDealerShowAll(false);
        setPlayerHand(d.playerHand);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerVisibleValue);
        setBet(d.bet);
        setCanDouble(d.canDouble);
      }
    }).catch(() => {});
  }, [mounted, token]);

  // Show result 600ms after entering done phase, then flash
  useEffect(() => {
    if (phase === 'done') {
      const t = setTimeout(() => {
        setShowResult(true);
        setFlashClass(result ? RESULT_CFG[result].flash : '');
        // Clear flash class after animation
        flashTimerRef.current = setTimeout(() => setFlashClass(''), 800);
      }, 600);
      return () => { clearTimeout(t); if (flashTimerRef.current) clearTimeout(flashTimerRef.current); };
    } else {
      setShowResult(false);
      setFlashClass('');
    }
  }, [phase, result]);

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
      playCardSound();
      if (d.status === 'done') {
        // Immediate BJ result
        setPlayerHand(d.playerHand);
        setDealerHand(d.dealerHand);
        setDealerShowAll(true);
        setPlayerValue(d.playerValue);
        setDealerValue(d.dealerValue);
        setResult(d.result as GameResult);
        setWinnings(d.winnings);
        setPhase('done');
      } else {
        setPlayerHand(d.playerHand);
        setDealerHand([d.dealerVisible]);
        setDealerShowAll(false);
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
      playCardSound();
      if (d.status === 'done') {
        syncBalance(d.balance);
        setPlayerHand(d.playerHand);
        setDealerHand(d.dealerHand);
        setDealerShowAll(true);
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
      playCardSound();
      setPlayerHand(d.playerHand);
      setDealerHand(d.dealerHand);
      setDealerShowAll(true);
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
      playCardSound();
      setPlayerHand(d.playerHand);
      setDealerHand(d.dealerHand);
      setDealerShowAll(true);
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
    setDealerShowAll(false);
    setPlayerValue(0);
    setDealerValue(0);
    setResult(null);
    setError('');
  }, []);

  if (!mounted || !user) return null;

  // Dealer cards animation class per index:
  // index 0: already was visible (no animation after stand/double)
  // index 1: flip reveal (was the hole card)
  // index 2+: deal in with staggered delay
  const dealerAnimClass = (i: number) => {
    if (!dealerShowAll) return '';
    if (i === 0) return '';
    if (i === 1) return 'bj-reveal';
    return 'bj-deal';
  };
  const dealerAnimDelay = (i: number) => (dealerShowAll && i >= 2 ? (i - 1) * 220 : 0);

  // Player cards: newest card gets the deal animation
  const playerAnimClass = (i: number) => (i === playerHand.length - 1 ? 'bj-deal' : '');

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: 'radial-gradient(ellipse at 50% 0%, #0d3a18 0%, #040d06 85%)' }}
    >
      {/* Header */}
      <header className="bg-black/30 border-b border-[#1a3320]/60 px-4 py-3 flex items-center justify-between backdrop-blur-sm">
        <Link href="/games" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <Image src="/logo-transparent.png" alt="91 Poker" width={34} height={34} />
          <span className="text-white font-bold text-lg">Blackjack</span>
        </Link>
        <div className="flex items-center gap-1.5 bg-black/30 border border-[#1a3320]/60 rounded-lg px-4 py-1.5">
          <span className="text-yellow-500">🪙</span>
          <span className="text-yellow-400 font-bold text-base">{user.chipBalance.toLocaleString()}</span>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center px-4 py-4 max-w-lg mx-auto w-full gap-4">

        {/* ── DEALER ZONE ── */}
        <div className="flex flex-col items-center gap-2 w-full">
          <span className="text-slate-600 text-xs font-semibold tracking-widest uppercase">Krupiyer</span>
          <div className="flex gap-3 flex-wrap justify-center min-h-[128px] items-center">
            {phase === 'betting' && (
              <span className="text-slate-800 text-3xl tracking-[0.4em]">• • • •</span>
            )}
            {phase !== 'betting' && dealerHand.map((c, i) => (
              <PlayingCard key={i} card={c} animClass={dealerAnimClass(i)} animDelay={dealerAnimDelay(i)} />
            ))}
            {!dealerShowAll && phase === 'playing' && <CardBack />}
          </div>
          {phase !== 'betting' && <HandValue value={dealerValue} />}
        </div>

        {/* ── FELT TABLE ── */}
        <div
          className={`w-full rounded-3xl border border-[#1a4a25]/60 p-6 flex flex-col items-center gap-5 ${flashClass}`}
          style={{
            background: 'radial-gradient(ellipse at 50% 40%, #0c2e14 0%, #071a0c 100%)',
            boxShadow: 'inset 0 0 60px rgba(0,0,0,0.5), 0 0 40px rgba(5,20,10,0.4)',
            minHeight: 180,
          }}
        >
          {/* BETTING */}
          {phase === 'betting' && (
            <>
              <span className="text-slate-500 text-sm font-semibold tracking-widest uppercase">Bahsini Seç</span>
              <div className="flex gap-2 flex-wrap justify-center">
                {BET_PRESETS.map(p => (
                  <button
                    key={p}
                    onClick={() => setBetInput(p)}
                    className={`px-4 py-2 rounded-xl font-black text-base border-2 transition-all ${
                      betInput === p
                        ? 'bg-yellow-500 text-black border-yellow-500 scale-105 shadow-lg shadow-yellow-500/25'
                        : 'bg-transparent border-[#1a3320] text-yellow-400/60 hover:border-yellow-500/40 hover:text-yellow-400'
                    }`}
                  >
                    {p >= 1000 ? `${p / 1000}K` : p}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-yellow-500 text-xl">🪙</span>
                <input
                  type="number" min={1} max={user.chipBalance}
                  value={betInput}
                  onChange={e => setBetInput(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-32 bg-black/30 border-2 border-[#1a3320] focus:border-yellow-500/60 rounded-xl text-yellow-400 font-black text-center py-2 text-lg focus:outline-none transition-colors"
                />
              </div>
              {error && <p className="text-red-400 text-sm">{error}</p>}
              <button
                onClick={handleStart}
                disabled={loading || betInput < 1 || betInput > user.chipBalance}
                className="py-4 px-16 bg-yellow-500 hover:bg-yellow-400 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-black font-black text-2xl rounded-2xl transition-all shadow-2xl shadow-yellow-500/25"
              >
                {loading ? '...' : 'OYNA'}
              </button>
            </>
          )}

          {/* PLAYING */}
          {phase === 'playing' && (
            <>
              <span className="text-slate-500 text-sm">Bahis: 🪙 <span className="text-yellow-400 font-bold">{bet.toLocaleString()}</span></span>
              {error && <p className="text-red-400 text-sm">{error}</p>}
              <div className="flex gap-3 flex-wrap justify-center">
                <button
                  onClick={handleHit}
                  disabled={loading}
                  className="py-4 px-9 bg-emerald-700 hover:bg-emerald-600 active:scale-95 disabled:opacity-40 text-white font-black text-xl rounded-2xl transition-all shadow-xl shadow-emerald-900/50"
                >
                  ÇEK
                </button>
                <button
                  onClick={handleStand}
                  disabled={loading}
                  className="py-4 px-9 bg-rose-800 hover:bg-rose-700 active:scale-95 disabled:opacity-40 text-white font-black text-xl rounded-2xl transition-all shadow-xl shadow-rose-900/50"
                >
                  DUR
                </button>
                {canDouble && (
                  <button
                    onClick={handleDouble}
                    disabled={loading}
                    className="py-4 px-7 bg-violet-800 hover:bg-violet-700 active:scale-95 disabled:opacity-40 text-white font-black text-lg rounded-2xl transition-all shadow-xl shadow-violet-900/50"
                  >
                    2× KATLA
                  </button>
                )}
              </div>
            </>
          )}

          {/* DONE */}
          {phase === 'done' && result && (
            <>
              {showResult && (
                <div className="bj-result-in text-center">
                  <div className={`font-black text-4xl ${RESULT_CFG[result].color}`}>
                    {RESULT_CFG[result].label}
                  </div>
                  {winnings !== 0 && (
                    <div className={`text-lg font-bold mt-1 ${winnings > 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {winnings > 0 ? '+' : ''}{winnings.toLocaleString()} 🪙
                    </div>
                  )}
                </div>
              )}
              {!showResult && <div className="h-14" />}
              {error && <p className="text-red-400 text-sm">{error}</p>}
              <button
                onClick={reset}
                className="py-4 px-14 bg-yellow-500 hover:bg-yellow-400 active:scale-95 text-black font-black text-2xl rounded-2xl transition-all shadow-2xl shadow-yellow-500/25"
              >
                TEKRAR
              </button>
            </>
          )}
        </div>

        {/* ── PLAYER ZONE ── */}
        <div className="flex flex-col items-center gap-2 w-full">
          <div className="flex gap-3 flex-wrap justify-center min-h-[128px] items-center">
            {(phase === 'playing' || phase === 'done') && playerHand.map((c, i) => (
              <PlayingCard key={i} card={c} animClass={playerAnimClass(i)} />
            ))}
            {phase === 'betting' && (
              <span className="text-slate-800 text-3xl tracking-[0.4em]">• • • •</span>
            )}
          </div>
          {phase !== 'betting' && <HandValue value={playerValue} label={user.username} />}
        </div>
      </div>
    </div>
  );
}
