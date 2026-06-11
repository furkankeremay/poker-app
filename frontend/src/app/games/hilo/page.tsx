'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

// ── helpers ───────────────────────────────────────────────────────────────────

const RANK_LABEL: Record<number, string> = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J' };
function rankLabel(r: number) { return RANK_LABEL[r] ?? String(r); }

const SUIT_CHAR:  Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_COLOR: Record<string, string> = { S: '#e2e8f0', H: '#f87171', D: '#60a5fa', C: '#4ade80' };
const SUIT_GLOW:  Record<string, string> = {
  S: '0 0 40px rgba(226,232,240,0.25), 0 0 80px rgba(226,232,240,0.1)',
  H: '0 0 40px rgba(248,113,113,0.55), 0 0 80px rgba(248,113,113,0.25)',
  D: '0 0 40px rgba(96,165,250,0.55),  0 0 80px rgba(96,165,250,0.25)',
  C: '0 0 40px rgba(74,222,128,0.55),  0 0 80px rgba(74,222,128,0.25)',
};

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// ── types ─────────────────────────────────────────────────────────────────────

interface HiloCard { rank: number; suit: 'S' | 'H' | 'D' | 'C' }
interface Multipliers { higher: number; lower: number; same: number }

interface StartResponse {
  card: HiloCard; bet: number; multiplier: number; streak: number;
  nextMultipliers: Multipliers; balance: number;
}
interface GuessWinResponse {
  won: true; nextCard: HiloCard; multiplier: number; streak: number;
  winnings: number; nextMultipliers: Multipliers; deckRemaining: number;
}
interface GuessLoseResponse { won: false; nextCard: HiloCard; prevMultiplier: number; streak: number; }
type GuessResponse = GuessWinResponse | GuessLoseResponse;
interface CollectResponse { winnings: number; bet: number; multiplier: number; streak: number; balance: number; }
interface StatusResponse {
  active: boolean; card?: HiloCard; bet?: number; multiplier?: number; streak?: number;
  winnings?: number; nextMultipliers?: Multipliers; balance: number;
}

type Phase         = 'idle' | 'playing' | 'lost' | 'collected';
type CardAnimState = 'waiting' | 'flipping' | 'showing_result' | 'sliding';

interface GameData {
  card: HiloCard | null; bet: number; multiplier: number;
  streak: number; winnings: number; mults: Multipliers;
}

function extractError(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir hata oluştu');
}

// ── decorative background suits ───────────────────────────────────────────────

const DECO = [
  { suit: 'S', top: 8,  left: 4,  size: 5,   opacity: 0.07, delay: 0,    dur: 9  },
  { suit: 'H', top: 15, left: 88, size: 6,   opacity: 0.09, delay: -3,   dur: 11 },
  { suit: 'D', top: 55, left: 6,  size: 3.5, opacity: 0.06, delay: -5,   dur: 8  },
  { suit: 'C', top: 70, left: 90, size: 5,   opacity: 0.08, delay: -2,   dur: 10 },
  { suit: 'H', top: 38, left: 93, size: 7,   opacity: 0.05, delay: -4,   dur: 13 },
  { suit: 'S', top: 82, left: 18, size: 4,   opacity: 0.06, delay: -6,   dur: 8  },
  { suit: 'D', top: 4,  left: 65, size: 3,   opacity: 0.07, delay: -7,   dur: 12 },
  { suit: 'C', top: 50, left: 2,  size: 6,   opacity: 0.05, delay: -1.5, dur: 9  },
  { suit: 'S', top: 90, left: 75, size: 3,   opacity: 0.06, delay: -8,   dur: 7  },
  { suit: 'H', top: 78, left: 45, size: 2.5, opacity: 0.04, delay: -3.5, dur: 14 },
];

const FAN_CARDS: Array<{ rank: number; suit: HiloCard['suit']; rotate: number; tx: number; ty: number }> = [
  { rank: 14, suit: 'S', rotate: -18, tx: -90, ty: 10 },
  { rank: 12, suit: 'H', rotate: -8,  tx: -40, ty: 0  },
  { rank: 11, suit: 'D', rotate: 4,   tx: 10,  ty: 0  },
  { rank: 9,  suit: 'C', rotate: 16,  tx: 60,  ty: 10 },
];

const QUICK_BETS = [10, 50, 100, 500];

// ── Card components ───────────────────────────────────────────────────────────

/** Dark navy card back with gold "91 Poker" branding */
function CardBack() {
  return (
    <div className="w-28 h-40 rounded-2xl flex items-center justify-center relative overflow-hidden select-none"
      style={{
        background: 'linear-gradient(145deg, #0d0a2e 0%, #050518 100%)',
        border: '2px solid rgba(212,175,55,0.25)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.8)',
      }}>
      <div className="absolute inset-2 rounded-xl border border-yellow-800/25" />
      <div className="absolute inset-3.5 rounded-lg border border-yellow-700/15" />
      {/* Diagonal gold stripe pattern */}
      <div className="absolute inset-0 opacity-[0.04]"
        style={{ backgroundImage: 'repeating-linear-gradient(45deg,#D4AF37 0,#D4AF37 1px,transparent 1px,transparent 14px)' }} />
      <div className="text-center relative z-10">
        <div className="text-yellow-500/70 font-black text-2xl leading-none">91</div>
        <div className="text-yellow-600/50 font-bold text-xs tracking-[0.25em] mt-0.5">POKER</div>
      </div>
    </div>
  );
}

/** Face-up playing card — size 'md' = w-28 h-40, 'sm' = w-24 h-36, 'lg' = larger */
function PlayingCard({
  card, size = 'md', glow = false, animIn = false,
}: {
  card: HiloCard | null; size?: 'sm' | 'md' | 'lg'; glow?: boolean; animIn?: boolean;
}) {
  const dims =
    size === 'sm' ? 'w-24 h-36' :
    size === 'lg' ? 'w-36 sm:w-44 h-52 sm:h-64' :
    'w-28 h-40';

  if (!card) return (
    <div className={`${dims} rounded-2xl border-2 border-dashed border-purple-800/40 flex items-center justify-center`}
      style={{ background: 'rgba(20,10,40,0.7)' }}>
      <span className="text-5xl opacity-20">🂠</span>
    </div>
  );

  const color = SUIT_COLOR[card.suit];
  const suit  = SUIT_CHAR[card.suit];
  const rank  = rankLabel(card.rank);
  const large = size !== 'sm';

  return (
    <div
      className={[dims, 'relative rounded-2xl flex flex-col justify-between select-none',
        size === 'sm' ? 'p-2' : 'p-2.5',
        animIn ? 'hilo-card-in' : '',
      ].join(' ')}
      style={{
        background: 'linear-gradient(145deg, #1e1040 0%, #0d0820 100%)',
        border: `2px solid ${color}33`,
        boxShadow: glow ? SUIT_GLOW[card.suit] : `0 8px 32px rgba(0,0,0,0.7), 0 0 0 1px ${color}22`,
      }}
    >
      <div style={{ color }} className={large ? 'text-xl font-black leading-none' : 'text-base font-black leading-none'}>
        <div>{rank}</div>
        <div className={large ? 'text-base' : 'text-sm'}>{suit}</div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span style={{ color, opacity: 0.08, fontSize: large ? '5.5rem' : '4rem', lineHeight: 1 }}>{suit}</span>
      </div>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span style={{ color, fontSize: large ? '2.8rem' : '2rem', lineHeight: 1, textShadow: `0 0 18px ${color}88` }}>{suit}</span>
      </div>
      <div style={{ color }} className={['self-end rotate-180', large ? 'text-xl font-black leading-none' : 'text-base font-black leading-none'].join(' ')}>
        <div>{rank}</div>
        <div className={large ? 'text-base' : 'text-sm'}>{suit}</div>
      </div>
    </div>
  );
}

/** Right-slot card that flips from back→front */
function FlippableCard({ revealCard, isFlipped }: { revealCard: HiloCard | null; isFlipped: boolean }) {
  return (
    <div className="hilo-flip-container" style={{ width: '7rem', height: '10rem' }}>
      <div className={`hilo-flip-inner${isFlipped ? ' hilo-flipped' : ''}`}>
        <div className="hilo-flip-face hilo-flip-back">
          <CardBack />
        </div>
        <div className="hilo-flip-face hilo-flip-front">
          {revealCard
            ? <PlayingCard card={revealCard} size="md" glow />
            : <CardBack />}
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function HiloPage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted]       = useState(false);
  const [balance, setBalance]       = useState(0);
  const [bestStreak, setBestStreak] = useState(0);

  const [phase, setPhase] = useState<Phase>('idle');
  const [game, setGame]   = useState<GameData>({
    card: null, bet: 50, multiplier: 1, streak: 0, winnings: 0,
    mults: { higher: 0, lower: 0, same: 12.35 },
  });
  const [betInput, setBetInput] = useState(50);
  const [busy, setBusy]         = useState(false);
  const [error, setError]       = useState('');

  // card animation machine
  const [cardAnim,     setCardAnim]     = useState<CardAnimState>('waiting');
  const [revealedCard, setRevealedCard] = useState<HiloCard | null>(null);
  const [resultWon,    setResultWon]    = useState<boolean | null>(null);
  const [showNewCard,  setShowNewCard]  = useState(false);
  const [flipKey,      setFlipKey]      = useState(0);     // increment to remount FlippableCard face-down
  const [resultKey,    setResultKey]    = useState(0);     // increment to restart label animation

  // result/end-screen state
  const [lostCard,        setLostCard]        = useState<HiloCard | null>(null);
  const [collectedAmount, setCollectedAmount] = useState(0);
  const [finalStreak,     setFinalStreak]     = useState(0);
  const [finalMult,       setFinalMult]       = useState(1);
  const [streakPopKey,    setStreakPopKey]     = useState(0);

  // ── lifecycle ──────────────────────────────────────────────────────────────

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  useEffect(() => {
    if (!mounted) return;
    const saved = localStorage.getItem('hilo_best_streak');
    if (saved) setBestStreak(parseInt(saved, 10) || 0);
  }, [mounted]);

  useEffect(() => {
    if (!mounted || !token) return;
    setBalance(user?.chipBalance ?? 0);
    api.get<StatusResponse>('/games/hilo/status').then(({ data }) => {
      const live = data.balance ?? user?.chipBalance ?? 0;
      setBalance(live);
      if (user) setAuth({ ...user, chipBalance: live }, token);
      if (data.active && data.card) {
        setGame({
          card: data.card, bet: data.bet ?? 50, multiplier: data.multiplier ?? 1,
          streak: data.streak ?? 0, winnings: data.winnings ?? 0,
          mults: data.nextMultipliers ?? { higher: 0, lower: 0, same: 12.35 },
        });
        setBetInput(data.bet ?? 50);
        setPhase('playing');
      }
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, token]);

  useEffect(() => {
    if (game.streak > 0 && game.streak > bestStreak) {
      setBestStreak(game.streak);
      localStorage.setItem('hilo_best_streak', String(game.streak));
    }
  }, [game.streak, bestStreak]);

  // ── handlers ──────────────────────────────────────────────────────────────

  const handleStart = useCallback(async () => {
    if (busy || betInput < 1) return;
    setError(''); setBusy(true);
    try {
      const { data } = await api.post<StartResponse>('/games/hilo/start', { bet: betInput });
      setGame({ card: data.card, bet: data.bet, multiplier: 1, streak: 0, winnings: 0, mults: data.nextMultipliers });
      setBalance(data.balance);
      if (user) setAuth({ ...user, chipBalance: data.balance }, token!);
      setCardAnim('waiting');
      setRevealedCard(null);
      setFlipKey(k => k + 1);
      setPhase('playing');
    } catch (err) { setError(extractError(err)); }
    finally { setBusy(false); }
  }, [busy, betInput, user, token, setAuth]);

  const handleGuess = useCallback(async (direction: 'higher' | 'lower' | 'same') => {
    if (busy || cardAnim !== 'waiting' || phase !== 'playing') return;
    const { card } = game;
    if (direction === 'higher' && card?.rank === 14) return;
    if (direction === 'lower'  && card?.rank === 2)  return;

    setError(''); setBusy(true);
    try {
      // Fire API immediately; animations start when response arrives
      const { data } = await api.post<GuessResponse>('/games/hilo/guess', { direction });

      // 1 · load revealed card + begin flip
      setRevealedCard(data.nextCard);
      setResultWon(data.won);
      setResultKey(k => k + 1);
      setCardAnim('flipping');

      // 2 · wait for flip (400 ms)
      await wait(400);
      setCardAnim('showing_result');

      if (data.won) {
        // 3a · show ✓ result for 500 ms
        await wait(500);

        // 4a · slide revealed card left, new back-card enters from right
        setCardAnim('sliding');
        setShowNewCard(true);

        // 5a · wait for slide (400 ms) then commit new game state
        await wait(400);
        setGame(g => ({
          ...g,
          card:       data.nextCard,
          multiplier: data.multiplier,
          streak:     data.streak,
          winnings:   data.winnings,
          mults:      data.nextMultipliers,
        }));
        setRevealedCard(null);
        setShowNewCard(false);
        setFlipKey(k => k + 1);   // remount FlippableCard → face-down, no transition flash
        setCardAnim('waiting');
        setStreakPopKey(k => k + 1);

      } else {
        // 3b · show ✗ result for 600 ms then go to lost screen
        await wait(600);
        setLostCard(data.nextCard);
        setFinalStreak(data.streak);
        setFinalMult(data.prevMultiplier);
        setPhase('lost');
      }
    } catch (err) {
      setError(extractError(err));
      setCardAnim('waiting');
    } finally {
      setBusy(false);
    }
  }, [busy, cardAnim, phase, game]);

  const handleCollect = useCallback(async () => {
    if (busy || phase !== 'playing' || game.streak === 0 || cardAnim !== 'waiting') return;
    setError(''); setBusy(true);
    try {
      const { data } = await api.post<CollectResponse>('/games/hilo/collect');
      setCollectedAmount(data.winnings);
      setFinalStreak(data.streak);
      setFinalMult(data.multiplier);
      setBalance(data.balance);
      if (user) setAuth({ ...user, chipBalance: data.balance }, token!);
      setPhase('collected');
    } catch (err) { setError(extractError(err)); }
    finally { setBusy(false); }
  }, [busy, phase, game.streak, cardAnim, user, token, setAuth]);

  function resetGame() {
    setPhase('idle');
    setGame(g => ({ ...g, card: null, multiplier: 1, streak: 0, winnings: 0 }));
    setCardAnim('waiting'); setRevealedCard(null); setShowNewCard(false);
    setFlipKey(k => k + 1);
    setLostCard(null); setCollectedAmount(0); setError('');
  }

  if (!mounted || !user) return null;

  const { card, multiplier, streak, winnings, mults, bet } = game;
  const canCollect      = phase === 'playing' && streak > 0 && cardAnim === 'waiting';
  const buttonsDisabled = busy || cardAnim !== 'waiting';

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <div className="relative min-h-screen flex flex-col overflow-hidden"
      style={{ background: 'linear-gradient(135deg, #1a0533 0%, #0d1535 45%, #060e1a 100%)' }}>

      {/* Decorative floating suits */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
        {DECO.map((d, i) => (
          <span key={i} className="absolute hilo-float"
            style={{ top: `${d.top}%`, left: `${d.left}%`, fontSize: `${d.size}rem`,
              color: SUIT_COLOR[d.suit], opacity: d.opacity,
              animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }}>
            {SUIT_CHAR[d.suit]}
          </span>
        ))}
        <div className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 80% 60% at 50% 40%, transparent 0%, rgba(6,14,26,0.5) 100%)' }} />
      </div>

      {/* Navbar */}
      <nav className="relative z-20 flex items-center justify-between px-4 sm:px-6 py-3 border-b border-purple-900/40"
        style={{ background: 'rgba(8,4,20,0.85)', backdropFilter: 'blur(12px)' }}>
        <div className="flex items-center gap-3">
          <button onClick={() => router.push('/games')}
            className="flex items-center gap-1.5 text-purple-300 hover:text-white transition-colors text-sm font-medium">
            <span>←</span><span>Oyunlar</span>
          </button>
          <span className="text-purple-800">|</span>
          <span className="text-white font-bold text-lg">
            <span className="text-yellow-400">91</span> Poker
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-yellow-400">💰</span>
          <span className="text-white font-bold">{balance.toLocaleString()}</span>
          <span className="text-purple-400 text-sm">chip</span>
        </div>
      </nav>

      {/* Main */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-6 gap-4">

        {/* ══════════ IDLE ══════════ */}
        {phase === 'idle' && (
          <>
            <div className="text-center mb-2">
              <h1 className="text-5xl sm:text-6xl font-black tracking-tight leading-none mb-2"
                style={{ background: 'linear-gradient(90deg,#D4AF37 0%,#f87171 50%,#D4AF37 100%)',
                  WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
                Hi — Lo
              </h1>
              <p className="text-purple-300 text-lg font-medium tracking-wide">Şansını Test Et!</p>
            </div>

            {/* Fanned preview cards */}
            <div className="relative h-44 w-80 my-2">
              {FAN_CARDS.map((fc, i) => (
                <div key={i} className="absolute"
                  style={{ top: fc.ty + 20, left: '50%', zIndex: i,
                    transform: `translateX(calc(-50% + ${fc.tx}px)) rotate(${fc.rotate}deg)` }}>
                  <PlayingCard card={{ rank: fc.rank, suit: fc.suit }} size="sm" />
                </div>
              ))}
            </div>

            <div className="flex gap-6 text-center mb-2">
              <div>
                <div className="text-yellow-400 font-black text-2xl">{balance.toLocaleString()}</div>
                <div className="text-purple-400 text-xs mt-0.5">Bakiye</div>
              </div>
              <div className="w-px bg-purple-800/60" />
              <div>
                <div className="text-amber-300 font-black text-2xl">{bestStreak}</div>
                <div className="text-purple-400 text-xs mt-0.5">En Yüksek Seri</div>
              </div>
            </div>

            <div className="w-full max-w-xs bg-black/30 border border-purple-800/50 rounded-2xl p-4 flex flex-col gap-3 backdrop-blur-sm">
              <div className="flex items-center gap-2">
                <button onClick={() => setBetInput(b => Math.max(1, b - 10))}
                  className="w-9 h-9 rounded-lg bg-purple-900/60 hover:bg-purple-800/60 text-white font-bold text-lg flex items-center justify-center transition-colors">−</button>
                <input type="number" min={1} max={balance} value={betInput}
                  onChange={e => setBetInput(Math.max(1, parseInt(e.target.value) || 1))}
                  className="flex-1 bg-black/40 border border-purple-800/50 rounded-lg px-3 py-2 text-white text-center font-bold text-lg outline-none focus:border-yellow-500/60" />
                <button onClick={() => setBetInput(b => Math.min(balance, b + 10))}
                  className="w-9 h-9 rounded-lg bg-purple-900/60 hover:bg-purple-800/60 text-white font-bold text-lg flex items-center justify-center transition-colors">+</button>
              </div>
              <div className="flex gap-2">
                {QUICK_BETS.map(amt => (
                  <button key={amt} onClick={() => setBetInput(Math.min(balance, amt))}
                    disabled={amt > balance}
                    className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-purple-900/40 hover:bg-purple-800/60 disabled:opacity-30 disabled:cursor-not-allowed text-purple-200 hover:text-white transition-colors">
                    {amt}
                  </button>
                ))}
              </div>
              <button onClick={() => void handleStart()}
                disabled={busy || betInput < 1 || betInput > balance}
                className="w-full py-4 rounded-xl font-black text-white text-xl hilo-gold-pulse disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95"
                style={{ background: 'linear-gradient(135deg,#b7791f 0%,#D4AF37 50%,#b7791f 100%)' }}>
                {busy ? 'Yükleniyor…' : '🎴 OYNA'}
              </button>
            </div>
            {error && <p className="text-red-400 text-sm text-center">{error}</p>}
          </>
        )}

        {/* ══════════ PLAYING ══════════ */}
        {phase === 'playing' && (
          <>
            {/* Stats bar */}
            <div className="flex items-center gap-4 sm:gap-6 rounded-2xl px-5 py-3 border border-purple-800/50"
              style={{ background: 'rgba(15,5,35,0.7)', backdropFilter: 'blur(8px)' }}>
              <div className="text-center">
                <div className="text-purple-400 text-xs uppercase tracking-widest">🔥 Seri</div>
                <div key={streakPopKey}
                  className={['text-yellow-400 font-black text-3xl leading-none mt-0.5', streak > 0 ? 'hilo-streak-pop' : ''].join(' ')}>
                  {streak}
                </div>
              </div>
              <div className="w-px h-10 bg-purple-800/60" />
              <div className="text-center">
                <div className="text-purple-400 text-xs uppercase tracking-widest">Çarpan</div>
                <div className="text-white font-black text-3xl leading-none mt-0.5">
                  {multiplier.toFixed(2)}<span className="text-purple-400 text-lg">×</span>
                </div>
              </div>
              <div className="w-px h-10 bg-purple-800/60" />
              <div className="text-center">
                <div className="text-purple-400 text-xs uppercase tracking-widest">Kazanç</div>
                <div className={['font-black text-3xl leading-none mt-0.5', streak > 0 ? 'text-green-400' : 'text-slate-600'].join(' ')}>
                  {streak > 0 ? winnings.toLocaleString() : '—'}
                </div>
              </div>
            </div>

            {/* Two-card area */}
            <div className="flex flex-col items-center gap-2">

              {/* Result label row — fixed height so layout doesn't jump */}
              <div className="h-8 flex items-center justify-center">
                {(cardAnim === 'showing_result' || cardAnim === 'sliding') && resultWon !== null && (
                  <span key={resultKey}
                    className={`hilo-result-label font-black text-xl tracking-wide ${resultWon ? 'text-green-400' : 'text-red-400'}`}>
                    {resultWon ? '✓ Doğru!' : '✗ Kaybettin!'}
                  </span>
                )}
              </div>

              {/* Column labels */}
              <div className="flex gap-4" style={{ width: '15rem' }}>
                <div className="w-28 text-center text-xs text-purple-500 uppercase tracking-widest">Şimdiki</div>
                <div className="w-28 text-center text-xs text-purple-500 uppercase tracking-widest">Sonraki</div>
              </div>

              {/*
               * Card stage — 15 rem wide (two 7 rem cards + 1 rem gap).
               * Left card:  absolute left=0
               * Right card: absolute left=8rem (7rem card + 1rem gap)
               * Slide:      right card animates translateX(-8rem) → covers left card
               * New card:   appears at left=8rem, slides in from translateX(100%) outside right
               */}
              <div className="relative" style={{ width: '15rem', height: '10rem' }}>

                {/* Left slot — current face-up card */}
                <div className="absolute top-0 left-0" style={{ zIndex: 1 }}>
                  <PlayingCard card={card} size="md" glow />
                </div>

                {/* Right slot — flippable card (slides left on win) */}
                <div
                  className={`absolute top-0 ${cardAnim === 'sliding' ? 'hilo-slide-left' : ''}`}
                  style={{ left: '8rem', zIndex: cardAnim === 'sliding' ? 10 : 2 }}
                >
                  <FlippableCard
                    key={flipKey}
                    revealCard={revealedCard}
                    isFlipped={cardAnim !== 'waiting'}
                  />
                </div>

                {/* New face-down card entering from the right during slide */}
                {showNewCard && (
                  <div className="absolute top-0 hilo-new-card-in" style={{ left: '8rem', zIndex: 3 }}>
                    <CardBack />
                  </div>
                )}

              </div>
            </div>

            {/* Guess buttons */}
            <div className="flex gap-3 sm:gap-4">

              {/* YÜKSEK ▲ */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  onClick={() => void handleGuess('higher')}
                  disabled={buttonsDisabled || card?.rank === 14}
                  className="px-5 sm:px-7 py-3.5 rounded-2xl font-black text-base sm:text-lg text-white transition-all active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed shadow-lg"
                  style={{
                    background: (buttonsDisabled || card?.rank === 14) ? 'rgba(22,163,74,0.3)' : 'linear-gradient(135deg,#15803d 0%,#22c55e 100%)',
                    boxShadow:  (!buttonsDisabled && card?.rank !== 14) ? '0 4px 20px rgba(34,197,94,0.4)' : 'none',
                  }}>
                  YÜKSEK ▲
                </button>
                {mults.higher > 0
                  ? <span className="text-xs font-bold text-green-400 bg-green-900/30 px-2 py-0.5 rounded-full">{mults.higher.toFixed(2)}×</span>
                  : <span className="text-xs text-slate-600 bg-slate-800/40 px-2 py-0.5 rounded-full">Üst yok</span>}
              </div>

              {/* AYNI = */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  onClick={() => void handleGuess('same')}
                  disabled={buttonsDisabled}
                  className="px-4 sm:px-6 py-3.5 rounded-2xl font-black text-base sm:text-lg text-black transition-all active:scale-95 disabled:opacity-40 shadow-lg"
                  style={{
                    background: 'linear-gradient(135deg,#b7791f 0%,#D4AF37 50%,#b7791f 100%)',
                    boxShadow:  buttonsDisabled ? 'none' : '0 4px 20px rgba(212,175,55,0.45)',
                  }}>
                  AYNI =
                </button>
                <span className="text-xs font-bold text-yellow-400 bg-yellow-900/30 px-2 py-0.5 rounded-full">{mults.same.toFixed(2)}×</span>
              </div>

              {/* DÜŞÜK ▼ */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  onClick={() => void handleGuess('lower')}
                  disabled={buttonsDisabled || card?.rank === 2}
                  className="px-5 sm:px-7 py-3.5 rounded-2xl font-black text-base sm:text-lg text-white transition-all active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed shadow-lg"
                  style={{
                    background: (buttonsDisabled || card?.rank === 2) ? 'rgba(220,38,38,0.3)' : 'linear-gradient(135deg,#991b1b 0%,#ef4444 100%)',
                    boxShadow:  (!buttonsDisabled && card?.rank !== 2) ? '0 4px 20px rgba(239,68,68,0.4)' : 'none',
                  }}>
                  DÜŞÜK ▼
                </button>
                {mults.lower > 0
                  ? <span className="text-xs font-bold text-red-400 bg-red-900/30 px-2 py-0.5 rounded-full">{mults.lower.toFixed(2)}×</span>
                  : <span className="text-xs text-slate-600 bg-slate-800/40 px-2 py-0.5 rounded-full">Alt yok</span>}
              </div>

            </div>

            {/* TOPLA button */}
            {canCollect && (
              <button onClick={() => void handleCollect()} disabled={busy}
                className="px-10 py-3.5 rounded-xl font-black text-black text-lg hilo-gold-pulse disabled:opacity-40 transition-all active:scale-95"
                style={{ background: 'linear-gradient(135deg,#b7791f 0%,#D4AF37 50%,#b7791f 100%)' }}>
                TOPLA · {winnings.toLocaleString()} chip
              </button>
            )}

            {error && <p className="text-red-400 text-sm text-center">{error}</p>}
          </>
        )}

        {/* ══════════ LOST ══════════ */}
        {phase === 'lost' && (
          <div className="flex flex-col items-center gap-5 text-center">
            <div className="text-5xl">💥</div>
            <div>
              <p className="text-red-400 font-black text-2xl tracking-wide">KAYBETTİN!</p>
              <p className="text-purple-300 text-sm mt-1">
                Seri: <span className="text-white font-bold">{finalStreak}</span>
                {' · '}Çarpan: <span className="text-white font-bold">{finalMult.toFixed(2)}×</span>
                {' · '}{bet.toLocaleString()} chip bahis gitti
              </p>
            </div>
            <div className="flex gap-4 items-center">
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-xs text-purple-400 uppercase tracking-wider">Önceki</span>
                <PlayingCard card={card} size="md" />
              </div>
              <div className="text-red-500 text-3xl font-black">✗</div>
              <div className="flex flex-col items-center gap-1.5">
                <span className="text-xs text-red-400 uppercase tracking-wider">Yeni kart</span>
                <PlayingCard card={lostCard} size="md" animIn />
              </div>
            </div>
            <button onClick={resetGame}
              className="mt-1 px-8 py-3 rounded-xl font-bold text-white transition-colors"
              style={{ background: 'rgba(88,28,135,0.6)', border: '1px solid rgba(147,51,234,0.5)' }}>
              Tekrar Oyna
            </button>
          </div>
        )}

        {/* ══════════ COLLECTED ══════════ */}
        {phase === 'collected' && (
          <div className="flex flex-col items-center gap-5 text-center">
            <div className="text-5xl">🏆</div>
            <div>
              <p className="font-black text-4xl mb-1"
                style={{ background: 'linear-gradient(90deg,#D4AF37,#f0dc6a,#D4AF37)',
                  WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
                {collectedAmount.toLocaleString()} chip!
              </p>
              <p className="text-purple-300 text-sm">
                {bet.toLocaleString()} bahse karşı {finalMult.toFixed(2)}× çarpan
                {' · '}{finalStreak} seri
              </p>
              {collectedAmount > bet * 5 && (
                <p className="text-yellow-400 text-sm font-semibold mt-1 animate-pulse">🔥 Harika seri!</p>
              )}
            </div>
            <button onClick={resetGame}
              className="mt-1 px-8 py-3.5 rounded-xl font-black text-black text-lg hilo-gold-pulse"
              style={{ background: 'linear-gradient(135deg,#b7791f 0%,#D4AF37 50%,#b7791f 100%)' }}>
              Tekrar Oyna
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
