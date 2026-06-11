'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

// ── types ─────────────────────────────────────────────────────────────────────
type BetType =
  | 'number' | 'red' | 'black' | 'odd' | 'even'
  | 'low' | 'high' | 'dozen1' | 'dozen2' | 'dozen3'
  | 'col1' | 'col2' | 'col3';

interface PlacedBet { type: BetType; number?: number; amount: number }

// ── wheel constants ───────────────────────────────────────────────────────────
const WHEEL_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const RED_NUMS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const SECTOR_ANGLE = 360 / WHEEL_ORDER.length; // ≈ 9.7297°

// SVG wheel geometry (400×400 viewBox, center 200,200)
const CX = 200, CY = 200, OUTER_R = 178, INNER_R = 75;

interface WheelSector {
  num: number; path: string;
  lx: number; ly: number; textAngle: number;
  fillColor: string;
}

// Precompute all 37 sectors once
const WHEEL_SECTORS: WheelSector[] = WHEEL_ORDER.map((num, idx) => {
  const startDeg = idx * SECTOR_ANGLE - 90;
  const endDeg = (idx + 1) * SECTOR_ANGLE - 90;
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;

  const x1 = CX + OUTER_R * Math.cos(s);  const y1 = CY + OUTER_R * Math.sin(s);
  const x2 = CX + OUTER_R * Math.cos(e);  const y2 = CY + OUTER_R * Math.sin(e);
  const ix1 = CX + INNER_R * Math.cos(s); const iy1 = CY + INNER_R * Math.sin(s);
  const ix2 = CX + INNER_R * Math.cos(e); const iy2 = CY + INNER_R * Math.sin(e);

  const path = [
    `M${ix1.toFixed(1)},${iy1.toFixed(1)}`,
    `L${x1.toFixed(1)},${y1.toFixed(1)}`,
    `A${OUTER_R},${OUTER_R} 0 0,1 ${x2.toFixed(1)},${y2.toFixed(1)}`,
    `L${ix2.toFixed(1)},${iy2.toFixed(1)}`,
    `A${INNER_R},${INNER_R} 0 0,0 ${ix1.toFixed(1)},${iy1.toFixed(1)}`,
    'Z',
  ].join(' ');

  const midDeg = (idx + 0.5) * SECTOR_ANGLE - 90;
  const m = (midDeg * Math.PI) / 180;
  const lR = (OUTER_R + INNER_R) / 2;
  const lx = CX + lR * Math.cos(m);
  const ly = CY + lR * Math.sin(m);

  const fillColor = num === 0 ? '#166534' : RED_NUMS.has(num) ? '#991b1b' : '#1e293b';

  return { num, path, lx: +lx.toFixed(1), ly: +ly.toFixed(1), textAngle: midDeg + 90, fillColor };
});

// ── roulette wheel SVG ────────────────────────────────────────────────────────
function RouletteWheel({ wheelDeg, wheelTrans, ballDeg, ballTrans, resultNum }: {
  wheelDeg: number; wheelTrans: string;
  ballDeg: number;  ballTrans: string;
  resultNum: number | null;
}) {
  return (
    <svg
      viewBox="0 0 400 400"
      style={{ width: '100%', maxWidth: 420, display: 'block', overflow: 'visible' }}
    >
      <defs>
        <filter id="ballGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <filter id="hubGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id="woodGrad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#4a2c0a" />
          <stop offset="100%" stopColor="#1a0a04" />
        </radialGradient>
      </defs>

      {/* Outer wood ring */}
      <circle cx={CX} cy={CY} r={198} fill="url(#woodGrad)" />
      <circle cx={CX} cy={CY} r={192} fill="none" stroke="#6b3a10" strokeWidth={1.5} />
      <circle cx={CX} cy={CY} r={183} fill="none" stroke="#2a1a08" strokeWidth={1} />

      {/* Spinning wheel group */}
      <g style={{ transform: `rotate(${wheelDeg}deg)`, transformOrigin: `${CX}px ${CY}px`, transition: wheelTrans }}>
        {WHEEL_SECTORS.map(({ num, path, lx, ly, textAngle, fillColor }) => {
          const isResult = resultNum === num;
          const sectorFill = isResult
            ? (num === 0 ? '#22c55e' : RED_NUMS.has(num) ? '#ef4444' : '#64748b')
            : fillColor;
          return (
            <g key={num}>
              <path d={path} fill={sectorFill} stroke="#0a0a1a" strokeWidth={0.7} />
              <text
                x={lx} y={ly}
                textAnchor="middle"
                dominantBaseline="central"
                fill={isResult ? '#fbbf24' : '#e2e8f0'}
                fontSize={isResult ? 11 : 9.5}
                fontWeight="bold"
                style={{ transform: `rotate(${textAngle}deg)`, transformOrigin: `${lx}px ${ly}px` }}
              >
                {num}
              </text>
            </g>
          );
        })}

        {/* Dividers: thin gold lines at each sector boundary */}
        {WHEEL_ORDER.map((_, idx) => {
          const deg = idx * SECTOR_ANGLE - 90;
          const r = (deg * Math.PI) / 180;
          const x1 = CX + INNER_R * Math.cos(r), y1 = CY + INNER_R * Math.sin(r);
          const x2 = CX + OUTER_R * Math.cos(r), y2 = CY + OUTER_R * Math.sin(r);
          return <line key={idx} x1={x1.toFixed(1)} y1={y1.toFixed(1)} x2={x2.toFixed(1)} y2={y2.toFixed(1)} stroke="#b45309" strokeWidth={0.5} opacity={0.6} />;
        })}

        {/* Hub */}
        <circle cx={CX} cy={CY} r={INNER_R} fill="#1a0a04" stroke="#3a1a08" strokeWidth={2} />
        <circle cx={CX} cy={CY} r={50} fill="#120708" stroke="#2a1208" strokeWidth={1} />
        <circle cx={CX} cy={CY} r={28} fill="#0a0508" />
        <circle cx={CX} cy={CY} r={14} fill="#d97706" filter="url(#hubGlow)" />
        <circle cx={CX} cy={CY} r={7} fill="#fbbf24" />
      </g>

      {/* Ball orbit group (rotates independently) */}
      <g style={{ transform: `rotate(${ballDeg}deg)`, transformOrigin: `${CX}px ${CY}px`, transition: ballTrans }}>
        {/* Ball glow */}
        <circle cx={CX} cy={12} r={10} fill="white" opacity={0.25} filter="url(#ballGlow)" />
        {/* Ball */}
        <circle cx={CX} cy={12} r={7} fill="white" filter="url(#ballGlow)" />
      </g>
    </svg>
  );
}

// ── table helpers ─────────────────────────────────────────────────────────────
const TABLE_ROWS: number[][] = [
  [3,6,9,12,15,18,21,24,27,30,33,36],  // col3 (n%3===0)
  [2,5,8,11,14,17,20,23,26,29,32,35],  // col2
  [1,4,7,10,13,16,19,22,25,28,31,34],  // col1
];
const COL_BETS: BetType[] = ['col3', 'col2', 'col1'];
const CHIP_VALUES = [10, 25, 50, 100, 500];

function numBg(n: number, isResult: boolean): string {
  if (isResult) return '#92400e';
  if (n === 0) return '#14532d';
  return RED_NUMS.has(n) ? '#7f1d1d' : '#1e293b';
}
function numBorder(n: number, isResult: boolean): string {
  if (isResult) return '#fbbf24';
  if (n === 0) return '#166534';
  return RED_NUMS.has(n) ? '#991b1b' : '#334155';
}

function extractError(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir hata oluştu');
}

function BetBadge({ amount }: { amount: number }) {
  return (
    <span className="absolute -top-2 -right-2 bg-yellow-400 text-black text-[9px] font-black rounded-full min-w-4.5 h-4.5 px-0.5 flex items-center justify-center z-10 shadow-lg leading-none">
      {amount >= 1000 ? `${Math.floor(amount / 1000)}K` : amount}
    </span>
  );
}

// ── main page ─────────────────────────────────────────────────────────────────
export default function RoulettePage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  const [selectedChip, setSelectedChip] = useState(50);
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState('');

  // Wheel animation state
  const [wheelDeg, setWheelDeg] = useState(0);
  const [wheelTrans, setWheelTrans] = useState('none');
  const [ballDeg, setBallDeg] = useState(0);
  const [ballTrans, setBallTrans] = useState('none');

  // Result display
  const [spinResult, setSpinResult] = useState<number | null>(null);   // highlights on wheel
  const [showResult, setShowResult] = useState<number | null>(null);   // shown in UI
  const [showWinnings, setShowWinnings] = useState<number | null>(null);

  const spinAbortRef = useRef(false);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  const placeBet = useCallback((type: BetType, number?: number) => {
    setShowResult(null);
    setShowWinnings(null);
    setSpinResult(null);
    setError('');
    setBets(prev => {
      const idx = prev.findIndex(b => b.type === type && b.number === number);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], amount: next[idx].amount + selectedChip };
        return next;
      }
      return [...prev, { type, number, amount: selectedChip }];
    });
  }, [selectedChip]);

  const getBetAmt = useCallback((type: BetType, number?: number): number =>
    bets.find(b => b.type === type && b.number === number)?.amount ?? 0
  , [bets]);

  const totalBet = bets.reduce((s, b) => s + b.amount, 0);

  const handleSpin = useCallback(async () => {
    if (spinning || bets.length === 0) return;
    setError('');
    setSpinning(true);
    setShowResult(null);
    setShowWinnings(null);
    setSpinResult(null);
    spinAbortRef.current = false;

    try {
      const res = await api.post('/games/roulette/spin', { bets });
      const d = res.data;
      const result: number = d.result;

      // Calculate wheel stop angle so result sector lands at top (0°)
      const idx = WHEEL_ORDER.indexOf(result);
      // Sector center in wheel frame (before CSS rotation): (idx + 0.5) * SECTOR_ANGLE degrees CW from top
      // To bring it to top: wheel must rotate by (360 - (idx+0.5)*SECTOR_ANGLE) extra degrees from 0
      const rawStop = ((360 - (idx + 0.5) * SECTOR_ANGLE) % 360 + 360) % 360;
      const currentMod = ((wheelDeg % 360) + 360) % 360;
      const delta = ((rawStop - currentMod) + 360) % 360;
      const wheelTarget = wheelDeg + 5 * 360 + delta; // 5 full rotations + final stop

      // Ball: goes opposite direction, 4 full rotations + ends at 0 (top stays fixed)
      const ballTarget = ballDeg - 4 * 360;

      // Start animations
      const spinDuration = 4000; // ms
      const spinEase = 'cubic-bezier(0.1, 0, 0.05, 1)';
      setWheelTrans(`transform ${spinDuration}ms ${spinEase}`);
      setWheelDeg(wheelTarget);
      setBallTrans(`transform ${spinDuration}ms ${spinEase}`);
      setBallDeg(ballTarget);

      // Wait for spin + 0.5s pause
      await new Promise<void>(r => setTimeout(r, spinDuration + 500));
      if (spinAbortRef.current) return;

      // Highlight result on wheel + show result number in UI
      setSpinResult(result);
      setShowResult(result);

      await new Promise<void>(r => setTimeout(r, 1000));
      if (spinAbortRef.current) return;

      // Show winnings + update balance + clear bets
      setShowWinnings(d.netWinnings);
      if (user) setAuth({ ...user, chipBalance: d.balance }, token!);
      setBets([]);

    } catch (e) {
      setError(extractError(e));
      // Reset transition so wheel doesn't animate on next render
      setWheelTrans('none');
      setBallTrans('none');
    } finally {
      setSpinning(false);
    }
  }, [spinning, bets, wheelDeg, ballDeg, user, token, setAuth]);

  // Cleanup on unmount
  useEffect(() => () => { spinAbortRef.current = true; }, []);

  if (!mounted || !user) return null;

  const OUTSIDE_BETS: { type: BetType; label: string; bg?: string; border?: string }[] = [
    { type: 'low',   label: '1–18' },
    { type: 'even',  label: 'Çift' },
    { type: 'red',   label: '🔴', bg: '#7f1d1d', border: '#dc2626' },
    { type: 'black', label: '⚫', bg: '#1e293b', border: '#475569' },
    { type: 'odd',   label: 'Tek' },
    { type: 'high',  label: '19–36' },
  ];

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: 'radial-gradient(ellipse at 50% 0%, #1a0a2e 0%, #050510 80%)' }}
    >
      {/* Header */}
      <header className="bg-black/40 border-b border-purple-900/30 px-4 py-3 flex items-center justify-between backdrop-blur-sm">
        <Link href="/games" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <Image src="/logo-transparent.png" alt="91 Poker" width={34} height={34} />
          <span className="text-white font-bold text-lg">Rulet</span>
        </Link>
        <div className="flex items-center gap-1.5 bg-black/30 border border-purple-900/30 rounded-lg px-4 py-1.5">
          <span className="text-yellow-500">🪙</span>
          <span className="text-yellow-400 font-bold text-base">{user.chipBalance.toLocaleString()}</span>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center px-2 py-3 gap-3">

        {/* ── WHEEL ── */}
        <div className="w-full max-w-105 px-4">
          <RouletteWheel
            wheelDeg={wheelDeg} wheelTrans={wheelTrans}
            ballDeg={ballDeg}   ballTrans={ballTrans}
            resultNum={spinResult}
          />
        </div>

        {/* ── RESULT DISPLAY ── */}
        <div className="h-14 flex flex-col items-center justify-center gap-1">
          {showResult !== null && (
            <div className="flex items-center gap-3 animate-[fadeIn_0.4s_ease_forwards]">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center font-black text-xl border-2 shadow-lg"
                style={{
                  background: showResult === 0 ? '#166534' : RED_NUMS.has(showResult) ? '#991b1b' : '#1e293b',
                  borderColor: showResult === 0 ? '#22c55e' : RED_NUMS.has(showResult) ? '#f87171' : '#64748b',
                  color: 'white',
                }}
              >
                {showResult}
              </div>
              <span className="font-bold text-base" style={{
                color: showResult === 0 ? '#22c55e' : RED_NUMS.has(showResult) ? '#f87171' : '#94a3b8'
              }}>
                {showResult === 0 ? 'YEŞİL' : RED_NUMS.has(showResult) ? 'KIRMIZI' : 'SİYAH'}
              </span>
              {showWinnings !== null && (
                <span className={`font-black text-xl ml-2 ${showWinnings > 0 ? 'text-green-400' : showWinnings < 0 ? 'text-red-400' : 'text-slate-400'}`}>
                  {showWinnings > 0 ? '+' : ''}{showWinnings.toLocaleString()} 🪙
                </span>
              )}
            </div>
          )}
        </div>

        {/* ── CHIP SELECTOR ── */}
        <div className="flex gap-2.5 flex-wrap justify-center">
          {CHIP_VALUES.map(v => (
            <button
              key={v}
              onClick={() => setSelectedChip(v)}
              className={`w-14 h-14 rounded-full font-black text-base border-4 transition-all select-none ${
                selectedChip === v
                  ? 'border-yellow-400 bg-yellow-500/20 text-yellow-300 scale-110 shadow-lg shadow-yellow-500/20'
                  : 'border-slate-700 bg-slate-900/50 text-slate-500 hover:border-slate-500 hover:text-slate-300'
              }`}
            >
              {v >= 1000 ? `${v / 1000}K` : v}
            </button>
          ))}
        </div>

        {/* ── BETTING TABLE ── */}
        <div className="overflow-x-auto w-full pb-1">
          <div className="min-w-105 w-fit mx-auto px-2">

            {/* Main grid: 0 | numbers(3×12) | 2:1 */}
            <div className="flex gap-1">

              {/* 0 */}
              <button
                onClick={() => placeBet('number', 0)}
                disabled={spinning}
                className="relative shrink-0 w-10 rounded-lg flex items-center justify-center text-white font-black text-sm transition-all hover:brightness-125 border disabled:cursor-not-allowed"
                style={{
                  background: numBg(0, spinResult === 0),
                  borderColor: numBorder(0, spinResult === 0),
                  minHeight: 108,
                }}
              >
                0
                {getBetAmt('number', 0) > 0 && <BetBadge amount={getBetAmt('number', 0)} />}
              </button>

              {/* 3 rows × 12 cols */}
              <div className="flex-1 flex flex-col gap-1">
                {TABLE_ROWS.map((row, ri) => (
                  <div key={ri} className="flex gap-1">
                    {row.map(n => {
                      const isResult = spinResult === n;
                      const betAmt = getBetAmt('number', n);
                      return (
                        <button
                          key={n}
                          onClick={() => placeBet('number', n)}
                          disabled={spinning}
                          className="relative flex-1 h-9 rounded text-white font-bold text-xs flex items-center justify-center transition-all hover:brightness-125 border disabled:cursor-not-allowed"
                          style={{
                            background: numBg(n, isResult),
                            borderColor: numBorder(n, isResult),
                          }}
                        >
                          {n}
                          {betAmt > 0 && <BetBadge amount={betAmt} />}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* 2:1 column bets */}
              <div className="shrink-0 flex flex-col gap-1">
                {COL_BETS.map(colType => {
                  const betAmt = getBetAmt(colType);
                  return (
                    <button
                      key={colType}
                      onClick={() => placeBet(colType)}
                      disabled={spinning}
                      className="relative w-12 h-9 bg-slate-900/60 hover:bg-slate-700/60 text-slate-400 font-bold text-[10px] rounded flex items-center justify-center transition-all border border-slate-700/40 disabled:cursor-not-allowed"
                    >
                      2:1
                      {betAmt > 0 && <BetBadge amount={betAmt} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dozens */}
            <div className="flex gap-1 mt-1">
              <div className="w-10 shrink-0" />
              {(['dozen1', 'dozen2', 'dozen3'] as const).map((d, i) => {
                const betAmt = getBetAmt(d);
                return (
                  <button
                    key={d}
                    onClick={() => placeBet(d)}
                    disabled={spinning}
                    className="relative flex-1 h-9 bg-slate-900/60 hover:bg-slate-700/60 text-slate-300 font-bold text-xs rounded flex items-center justify-center transition-all border border-slate-700/40 disabled:cursor-not-allowed"
                  >
                    {['1. 12', '2. 12', '3. 12'][i]}
                    {betAmt > 0 && <BetBadge amount={betAmt} />}
                  </button>
                );
              })}
              <div className="w-12 shrink-0" />
            </div>

            {/* Outside bets */}
            <div className="flex gap-1 mt-1">
              <div className="w-10 shrink-0" />
              {OUTSIDE_BETS.map(({ type, label, bg, border }) => {
                const betAmt = getBetAmt(type);
                return (
                  <button
                    key={type}
                    onClick={() => placeBet(type)}
                    disabled={spinning}
                    className="relative flex-1 h-9 font-bold text-xs rounded flex items-center justify-center transition-all border hover:brightness-125 disabled:cursor-not-allowed"
                    style={{
                      background: bg ?? 'rgba(30,41,59,0.6)',
                      borderColor: border ?? '#475569',
                      color: '#cbd5e1',
                    }}
                  >
                    {label}
                    {betAmt > 0 && <BetBadge amount={betAmt} />}
                  </button>
                );
              })}
              <div className="w-12 shrink-0" />
            </div>
          </div>
        </div>

        {/* ── CONTROLS ── */}
        <div className="flex flex-col items-center gap-3 pb-4">
          {error && <p className="text-red-400 text-sm text-center">{error}</p>}
          {bets.length > 0 && (
            <div className="text-slate-500 text-sm">
              Toplam: <span className="text-yellow-400 font-bold">🪙 {totalBet.toLocaleString()}</span>
            </div>
          )}
          <div className="flex gap-4 items-center">
            {bets.length > 0 && (
              <button
                onClick={() => setBets([])}
                disabled={spinning}
                className="py-3 px-6 border-2 border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-500 font-bold text-base rounded-2xl transition-all disabled:opacity-40"
              >
                Temizle
              </button>
            )}
            <button
              onClick={handleSpin}
              disabled={spinning || bets.length === 0}
              className="py-4 px-12 bg-purple-700 hover:bg-purple-600 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-2xl rounded-2xl transition-all shadow-2xl shadow-purple-700/30"
            >
              {spinning ? '⠿' : 'DÖNDÜR'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
