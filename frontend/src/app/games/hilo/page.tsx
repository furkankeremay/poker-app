'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

// ── card helpers ──────────────────────────────────────────────────────────────

const RANK_LABEL: Record<number, string> = {
  14: 'A', 13: 'K', 12: 'Q', 11: 'J',
};
function rankLabel(r: number) { return RANK_LABEL[r] ?? String(r); }

const SUIT_CHAR: Record<string, string>  = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_COLOR: Record<string, string> = { S: '#e2e8f0', H: '#f87171', D: '#60a5fa', C: '#4ade80' };

interface HiloCard { rank: number; suit: 'S' | 'H' | 'D' | 'C' }

// ── API response types ────────────────────────────────────────────────────────

interface StartResponse {
  card: HiloCard;
  bet: number;
  multiplier: number;
  streak: number;
  nextMultipliers: { higher: number; lower: number };
  balance: number;
}

interface GuessWinResponse {
  won: true;
  nextCard: HiloCard;
  multiplier: number;
  streak: number;
  winnings: number;
  nextMultipliers: { higher: number; lower: number };
  deckRemaining: number;
}

interface GuessLoseResponse {
  won: false;
  nextCard: HiloCard;
  prevMultiplier: number;
  streak: number;
}

type GuessResponse = GuessWinResponse | GuessLoseResponse;

interface CollectResponse {
  winnings: number;
  bet: number;
  multiplier: number;
  streak: number;
  balance: number;
}

interface StatusResponse {
  active: boolean;
  card?: HiloCard;
  bet?: number;
  multiplier?: number;
  streak?: number;
  winnings?: number;
  nextMultipliers?: { higher: number; lower: number };
  balance?: number;
}

// ── game state ────────────────────────────────────────────────────────────────

type Phase = 'idle' | 'playing' | 'lost' | 'collected';

interface GameState {
  card: HiloCard | null;
  revealedCard: HiloCard | null; // the card that was just flipped (shown briefly)
  bet: number;
  multiplier: number;
  streak: number;
  winnings: number;
  nextMultipliers: { higher: number; lower: number };
}

function extractError(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir hata oluştu');
}

// ── PlayingCard component ─────────────────────────────────────────────────────

function PlayingCard({ card, size = 'lg', revealed = false }: {
  card: HiloCard | null;
  size?: 'sm' | 'lg';
  revealed?: boolean;
}) {
  const isLg = size === 'lg';
  const color = card ? SUIT_COLOR[card.suit] : '#64748b';
  const suit  = card ? SUIT_CHAR[card.suit]  : '';
  const rank  = card ? rankLabel(card.rank)  : '';

  if (!card) {
    return (
      <div className={`${isLg ? 'w-40 h-56' : 'w-24 h-36'} rounded-2xl bg-[#0d1b2a] border-2 border-[#1e3a5f] flex items-center justify-center`}>
        <span className="text-4xl opacity-20">🂠</span>
      </div>
    );
  }

  return (
    <div
      className={[
        isLg ? 'w-40 h-56' : 'w-24 h-36',
        'relative rounded-2xl flex flex-col justify-between p-3 select-none',
        'shadow-2xl transition-all duration-300',
        revealed ? 'scale-105' : '',
      ].join(' ')}
      style={{
        background: 'linear-gradient(145deg, #1a2a3a 0%, #0d1e30 100%)',
        border: `2px solid ${color}44`,
        boxShadow: `0 0 30px ${color}22, 0 8px 32px rgba(0,0,0,0.6)`,
      }}
    >
      {/* Top-left rank + suit */}
      <div style={{ color }} className={isLg ? 'text-2xl font-black leading-none' : 'text-lg font-black leading-none'}>
        <div>{rank}</div>
        <div className={isLg ? 'text-xl' : 'text-base'}>{suit}</div>
      </div>

      {/* Center suit */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span style={{ color, opacity: 0.15, fontSize: isLg ? '7rem' : '4rem', lineHeight: 1 }}>{suit}</span>
      </div>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span style={{ color, fontSize: isLg ? '3.5rem' : '2rem', lineHeight: 1 }}>{suit}</span>
      </div>

      {/* Bottom-right rank + suit (rotated) */}
      <div style={{ color }} className={[
        'self-end rotate-180',
        isLg ? 'text-2xl font-black leading-none' : 'text-lg font-black leading-none',
      ].join(' ')}>
        <div>{rank}</div>
        <div className={isLg ? 'text-xl' : 'text-base'}>{suit}</div>
      </div>
    </div>
  );
}

// ── MultiplierBadge ────────────────────────────────────────────────────────────

function MultiplierBadge({ value, disabled, direction }: {
  value: number;
  disabled: boolean;
  direction: 'higher' | 'lower';
}) {
  if (disabled || value === 0) {
    return (
      <span className="text-xs font-semibold text-slate-600 bg-slate-800/50 px-2 py-0.5 rounded-full">
        {direction === 'higher' ? 'Üst' : 'Alt'} yok
      </span>
    );
  }
  const isHigh = value >= 3;
  return (
    <span className={[
      'text-xs font-bold px-2 py-0.5 rounded-full',
      isHigh ? 'bg-yellow-900/40 text-yellow-400' : 'bg-slate-700/60 text-slate-300',
    ].join(' ')}>
      {value.toFixed(2)}x
    </span>
  );
}

// ── main page ─────────────────────────────────────────────────────────────────

const QUICK_BETS = [10, 50, 100, 500];

export default function HiloPage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [balance, setBalance] = useState(0);

  const [phase, setPhase] = useState<Phase>('idle');
  const [game, setGame] = useState<GameState>({
    card: null, revealedCard: null, bet: 50,
    multiplier: 1, streak: 0, winnings: 0,
    nextMultipliers: { higher: 0, lower: 0 },
  });
  const [betInput, setBetInput] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lostCard, setLostCard] = useState<HiloCard | null>(null);
  const [collectedAmount, setCollectedAmount] = useState(0);
  const [flashResult, setFlashResult] = useState<'win' | 'lose' | null>(null);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (mounted && !token) router.replace('/login');
  }, [mounted, token, router]);

  // Sync balance from DB on mount (always use live value, auth store may be stale)
  useEffect(() => {
    if (!mounted || !token) return;
    setBalance(user?.chipBalance ?? 0);

    api.get<StatusResponse>('/games/hilo/status').then(({ data }) => {
      // Always sync balance from the DB (status endpoint always returns it)
      const liveBalance = data.balance ?? user?.chipBalance ?? 0;
      setBalance(liveBalance);
      if (user) setAuth({ ...user, chipBalance: liveBalance }, token);

      if (data.active && data.card) {
        setGame(g => ({
          ...g,
          card: data.card!,
          revealedCard: null,
          bet: data.bet ?? g.bet,
          multiplier: data.multiplier ?? 1,
          streak: data.streak ?? 0,
          winnings: data.winnings ?? 0,
          nextMultipliers: data.nextMultipliers ?? { higher: 0, lower: 0 },
        }));
        setBetInput(data.bet ?? 50);
        setPhase('playing');
      }
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, token]);

  const handleStart = useCallback(async () => {
    if (busy || betInput < 1) return;
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<StartResponse>('/games/hilo/start', { bet: betInput });
      setGame({
        card: data.card,
        revealedCard: null,
        bet: data.bet,
        multiplier: 1,
        streak: 0,
        winnings: 0,
        nextMultipliers: data.nextMultipliers,
      });
      setBalance(data.balance);
      if (user) setAuth({ ...user, chipBalance: data.balance }, token!);
      setPhase('playing');
    } catch (err) {
      setError(extractError(err));
    } finally {
      setBusy(false);
    }
  }, [busy, betInput, user, token, setAuth]);

  const handleGuess = useCallback(async (direction: 'higher' | 'lower') => {
    if (busy || phase !== 'playing') return;
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<GuessResponse>('/games/hilo/guess', { direction });

      if (data.won) {
        setFlashResult('win');
        setTimeout(() => setFlashResult(null), 600);
        setGame(g => ({
          ...g,
          revealedCard: data.nextCard,
          card: data.nextCard,
          multiplier: data.multiplier,
          streak: data.streak,
          winnings: data.winnings,
          nextMultipliers: data.nextMultipliers,
        }));
      } else {
        setFlashResult('lose');
        setTimeout(() => setFlashResult(null), 600);
        setLostCard(data.nextCard);
        setPhase('lost');
      }
    } catch (err) {
      setError(extractError(err));
    } finally {
      setBusy(false);
    }
  }, [busy, phase]);

  const handleCollect = useCallback(async () => {
    if (busy || phase !== 'playing' || game.streak === 0) return;
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<CollectResponse>('/games/hilo/collect');
      setCollectedAmount(data.winnings);
      setBalance(data.balance);
      if (user) setAuth({ ...user, chipBalance: data.balance }, token!);
      setPhase('collected');
    } catch (err) {
      setError(extractError(err));
    } finally {
      setBusy(false);
    }
  }, [busy, phase, game.streak, user, token, setAuth]);

  function resetGame() {
    setPhase('idle');
    setGame(g => ({ ...g, card: null, revealedCard: null, multiplier: 1, streak: 0, winnings: 0 }));
    setLostCard(null);
    setCollectedAmount(0);
    setError('');
  }

  if (!mounted || !user) return null;

  const { card, multiplier, streak, winnings, nextMultipliers } = game;
  const canCollect = phase === 'playing' && streak > 0;

  return (
    <div className="min-h-screen bg-[#060e1a] flex flex-col overflow-hidden">

      {/* ── Navbar ─────────────────────────────────────────────────────────── */}
      <nav className="flex items-center justify-between px-4 sm:px-6 py-3 bg-[#080f1c] border-b border-[#1a2a3a]">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/games')}
            className="flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors text-sm"
          >
            <span className="text-base">←</span>
            <span>Oyunlar</span>
          </button>
          <span className="text-slate-700">|</span>
          <span className="text-white font-bold text-lg tracking-wide">
            <span className="text-yellow-400">91</span> Poker
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-yellow-400 text-base">💰</span>
          <span className="text-white font-bold">{balance.toLocaleString()}</span>
          <span className="text-slate-500 text-sm">chip</span>
        </div>
      </nav>

      {/* ── Main layout ────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-center gap-5 px-4 py-6">

        {/* Title */}
        <div className="text-center">
          <h1 className="text-3xl font-black text-white tracking-tight">
            <span className="text-yellow-400">Hi</span>
            <span className="text-slate-400 mx-1">—</span>
            <span className="text-red-400">Lo</span>
          </h1>
          <p className="text-slate-500 text-xs mt-0.5">Bir sonraki kart yüksek mi, düşük mü?</p>
        </div>

        {/* ── Streak / multiplier bar ───────────────────────────────────── */}
        {phase === 'playing' && (
          <div className="flex items-center gap-4 sm:gap-6 bg-[#0d1b2a] border border-[#1e3a5f] rounded-xl px-5 py-2.5">
            <div className="text-center">
              <div className="text-slate-500 text-xs uppercase tracking-widest">Seri</div>
              <div className="text-yellow-400 font-black text-2xl leading-none mt-0.5">{streak}</div>
            </div>
            <div className="w-px h-8 bg-[#1e3a5f]" />
            <div className="text-center">
              <div className="text-slate-500 text-xs uppercase tracking-widest">Çarpan</div>
              <div className="text-white font-black text-2xl leading-none mt-0.5">
                {multiplier.toFixed(2)}
                <span className="text-slate-400 text-base font-semibold">x</span>
              </div>
            </div>
            <div className="w-px h-8 bg-[#1e3a5f]" />
            <div className="text-center">
              <div className="text-slate-500 text-xs uppercase tracking-widest">Kazanç</div>
              <div className={[
                'font-black text-2xl leading-none mt-0.5',
                streak > 0 ? 'text-green-400' : 'text-slate-500',
              ].join(' ')}>
                {winnings > 0 ? winnings.toLocaleString() : '—'}
              </div>
            </div>
          </div>
        )}

        {/* ── Card area ────────────────────────────────────────────────── */}
        <div className="relative flex flex-col items-center gap-3">

          {/* Flash overlay */}
          {flashResult && (
            <div className={[
              'absolute inset-0 rounded-2xl pointer-events-none z-10 animate-pulse',
              flashResult === 'win' ? 'bg-green-500/20' : 'bg-red-500/20',
            ].join(' ')} />
          )}

          {phase === 'lost' ? (
            <div className="flex gap-4 items-end">
              <div className="flex flex-col items-center gap-1">
                <div className="text-xs text-slate-500">Önceki</div>
                <PlayingCard card={card} />
              </div>
              <div className="flex flex-col items-center gap-1">
                <div className="text-xs text-red-400 font-semibold">Yeni kart</div>
                <PlayingCard card={lostCard} revealed />
              </div>
            </div>
          ) : (
            <PlayingCard card={card} revealed={!!flashResult} />
          )}

          {/* Card label */}
          {phase === 'playing' && card && (
            <p className="text-slate-500 text-xs">
              Mevcut kart · {rankLabel(card.rank)} {SUIT_CHAR[card.suit]}
            </p>
          )}
        </div>

        {/* ── YÜKSEK / DÜŞÜK buttons ──────────────────────────────────── */}
        {phase === 'playing' && (
          <div className="flex gap-3 sm:gap-4">
            <div className="flex flex-col items-center gap-1">
              <button
                onClick={() => void handleGuess('higher')}
                disabled={busy || nextMultipliers.higher === 0}
                className="px-7 py-4 rounded-2xl font-black text-lg bg-green-600 hover:bg-green-500 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-lg shadow-green-900/40 transition-all active:scale-95"
              >
                YÜKSEK ▲
              </button>
              <MultiplierBadge value={nextMultipliers.higher} disabled={nextMultipliers.higher === 0} direction="higher" />
            </div>
            <div className="flex flex-col items-center gap-1">
              <button
                onClick={() => void handleGuess('lower')}
                disabled={busy || nextMultipliers.lower === 0}
                className="px-7 py-4 rounded-2xl font-black text-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-lg shadow-red-900/40 transition-all active:scale-95"
              >
                DÜŞÜK ▼
              </button>
              <MultiplierBadge value={nextMultipliers.lower} disabled={nextMultipliers.lower === 0} direction="lower" />
            </div>
          </div>
        )}

        {/* ── Result overlays ─────────────────────────────────────────── */}
        {phase === 'lost' && (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="text-4xl">💥</div>
            <div>
              <p className="text-red-400 font-black text-xl">Kaybettin!</p>
              <p className="text-slate-400 text-sm mt-0.5">
                Seri: <span className="text-white font-semibold">{game.streak}</span>
                {' · '}Bahis: <span className="text-white font-semibold">{game.bet.toLocaleString()}</span> chip kayboldu
              </p>
            </div>
            <button
              onClick={resetGame}
              className="mt-1 px-6 py-3 rounded-xl font-bold bg-slate-700 hover:bg-slate-600 text-white transition-colors"
            >
              Tekrar Oyna
            </button>
          </div>
        )}

        {phase === 'collected' && (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="text-4xl">🏆</div>
            <div>
              <p className="text-green-400 font-black text-2xl">{collectedAmount.toLocaleString()} chip!</p>
              <p className="text-slate-400 text-sm mt-0.5">
                {game.bet.toLocaleString()} bahse karşılık {multiplier.toFixed(2)}x çarpan
              </p>
            </div>
            <button
              onClick={resetGame}
              className="mt-1 px-6 py-3 rounded-xl font-bold bg-yellow-600 hover:bg-yellow-500 text-white transition-colors"
            >
              Tekrar Oyna
            </button>
          </div>
        )}

        {/* ── Bet panel (idle) ────────────────────────────────────────── */}
        {phase === 'idle' && (
          <div className="w-full max-w-sm bg-[#0d1b2a] border border-[#1e3a5f] rounded-2xl p-4 flex flex-col gap-3">
            {/* Balance */}
            <div className="flex justify-between items-center text-sm">
              <span className="text-slate-400">Bakiye</span>
              <span className="text-yellow-400 font-bold">{balance.toLocaleString()} chip</span>
            </div>

            {/* Bet input */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setBetInput(b => Math.max(1, b - 10))}
                className="w-9 h-9 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold text-lg transition-colors flex items-center justify-center"
              >−</button>
              <input
                type="number"
                min={1}
                max={balance}
                value={betInput}
                onChange={e => setBetInput(Math.max(1, parseInt(e.target.value) || 1))}
                className="flex-1 bg-[#060e1a] border border-[#1e3a5f] rounded-lg px-3 py-2 text-white text-center font-bold text-lg outline-none focus:border-yellow-500/60"
              />
              <button
                onClick={() => setBetInput(b => Math.min(balance, b + 10))}
                className="w-9 h-9 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold text-lg transition-colors flex items-center justify-center"
              >+</button>
            </div>

            {/* Quick bets */}
            <div className="flex gap-2">
              {QUICK_BETS.map(amt => (
                <button
                  key={amt}
                  onClick={() => setBetInput(Math.min(balance, amt))}
                  disabled={amt > balance}
                  className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-slate-700/60 hover:bg-slate-600 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 hover:text-white transition-colors"
                >
                  {amt}
                </button>
              ))}
            </div>

            {/* Start button */}
            <button
              onClick={() => void handleStart()}
              disabled={busy || betInput < 1 || betInput > balance}
              className="w-full py-3.5 rounded-xl font-black text-white text-lg bg-yellow-600 hover:bg-yellow-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-yellow-900/30 transition-all active:scale-95"
            >
              {busy ? 'Yükleniyor…' : 'BAHİS KOY'}
            </button>
          </div>
        )}

        {/* ── Collect button (playing) ───────────────────────────────── */}
        {canCollect && (
          <button
            onClick={() => void handleCollect()}
            disabled={busy}
            className="px-8 py-3 rounded-xl font-black text-white bg-yellow-600 hover:bg-yellow-500 disabled:opacity-40 shadow-lg shadow-yellow-900/30 transition-all active:scale-95"
          >
            KAZAN {winnings > 0 ? `· ${winnings.toLocaleString()} chip` : ''}
          </button>
        )}

        {/* Error */}
        {error && (
          <p className="text-red-400 text-sm text-center max-w-xs">{error}</p>
        )}
      </div>
    </div>
  );
}
