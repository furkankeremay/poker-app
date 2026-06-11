'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

type BetType =
  | 'number' | 'red' | 'black' | 'odd' | 'even'
  | 'low' | 'high' | 'dozen1' | 'dozen2' | 'dozen3'
  | 'col1' | 'col2' | 'col3';

interface PlacedBet { type: BetType; number?: number; amount: number }

const RED_NUMS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

// row0 top = multiples of 3 (col3), row1 mid = n%3==2 (col2), row2 bot = n%3==1 (col1)
const TABLE_ROWS: number[][] = [
  [3,6,9,12,15,18,21,24,27,30,33,36],
  [2,5,8,11,14,17,20,23,26,29,32,35],
  [1,4,7,10,13,16,19,22,25,28,31,34],
];
const COL_BETS: BetType[] = ['col3', 'col2', 'col1'];

const CHIP_VALUES = [10, 25, 50, 100, 500];

function numBg(n: number, isResult: boolean): string {
  if (isResult) return '#b45309';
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
  const label = amount >= 1000 ? `${Math.floor(amount / 1000)}K` : String(amount);
  return (
    <span className="absolute -top-1.5 -right-1.5 bg-yellow-400 text-black text-[8px] font-black rounded-full min-w-[16px] h-4 px-0.5 flex items-center justify-center z-10 shadow leading-none">
      {label}
    </span>
  );
}

export default function RoulettePage() {
  const router = useRouter();
  const { user, token, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [selectedChip, setSelectedChip] = useState(50);
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<number | null>(null);
  const [netWinnings, setNetWinnings] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login'); }, [mounted, token, router]);

  const placeBet = useCallback((type: BetType, number?: number) => {
    setResult(null);
    setNetWinnings(null);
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
    try {
      const res = await api.post('/games/roulette/spin', { bets });
      const d = res.data;
      if (user) setAuth({ ...user, chipBalance: d.balance }, token!);
      setResult(d.result);
      setNetWinnings(d.netWinnings);
      setBets([]);
    } catch (e) { setError(extractError(e)); }
    finally { setSpinning(false); }
  }, [spinning, bets, user, token, setAuth]);

  if (!mounted || !user) return null;

  const OUTSIDE_BETS: { type: BetType; label: string; bg?: string; border?: string }[] = [
    { type: 'low',   label: '1–18' },
    { type: 'even',  label: 'Çift' },
    { type: 'red',   label: '🔴 Kırmızı', bg: '#7f1d1d', border: '#dc2626' },
    { type: 'black', label: '⚫ Siyah',   bg: '#1e293b', border: '#475569' },
    { type: 'odd',   label: 'Tek' },
    { type: 'high',  label: '19–36' },
  ];

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: 'radial-gradient(ellipse at 50% 0%, #1a0a2e 0%, #050510 80%)' }}
    >
      {/* Header */}
      <header className="bg-black/40 border-b border-purple-900/30 px-4 py-2.5 flex items-center justify-between backdrop-blur-sm">
        <Link href="/games" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <Image src="/logo-transparent.png" alt="91 Poker" width={32} height={32} />
          <span className="text-white font-bold">Rulet</span>
        </Link>
        <div className="flex items-center gap-1.5 bg-black/30 border border-purple-900/30 rounded-lg px-3 py-1">
          <span className="text-yellow-500 text-sm">🪙</span>
          <span className="text-yellow-400 font-semibold text-sm">{user.chipBalance.toLocaleString()}</span>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center px-2 py-4 gap-4">

        {/* Result ball */}
        {result !== null ? (
          <div className="flex flex-col items-center gap-1.5">
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center font-black text-3xl shadow-2xl border-4"
              style={{
                background: result === 0 ? '#166534' : RED_NUMS.has(result) ? '#991b1b' : '#1e293b',
                borderColor: result === 0 ? '#22c55e' : RED_NUMS.has(result) ? '#f87171' : '#64748b',
                color: 'white',
                boxShadow: `0 0 40px ${result === 0 ? 'rgba(34,197,94,0.4)' : RED_NUMS.has(result) ? 'rgba(248,113,113,0.4)' : 'rgba(100,116,139,0.3)'}`,
              }}
            >
              {result}
            </div>
            {netWinnings !== null && (
              <div className={`font-black text-2xl ${netWinnings > 0 ? 'text-green-400' : netWinnings < 0 ? 'text-red-400' : 'text-slate-400'}`}>
                {netWinnings > 0 ? '+' : ''}{netWinnings.toLocaleString()} 🪙
              </div>
            )}
          </div>
        ) : (
          <div className="w-20 h-20 rounded-full border-4 border-dashed border-slate-800/60 flex items-center justify-center">
            <span className="text-slate-800 text-3xl">?</span>
          </div>
        )}

        {/* Chip selector */}
        <div className="flex gap-2 flex-wrap justify-center">
          {CHIP_VALUES.map(v => (
            <button
              key={v}
              onClick={() => setSelectedChip(v)}
              className={`w-13 h-13 w-12 h-12 rounded-full font-black text-sm border-4 transition-all select-none ${
                selectedChip === v
                  ? 'border-yellow-400 bg-yellow-500/20 text-yellow-300 scale-110 shadow-lg shadow-yellow-500/20'
                  : 'border-slate-700 bg-slate-900/50 text-slate-500 hover:border-slate-500 hover:text-slate-300'
              }`}
            >
              {v >= 1000 ? `${v / 1000}K` : v}
            </button>
          ))}
        </div>

        {/* Betting table */}
        <div className="overflow-x-auto w-full">
          <div className="min-w-[340px] w-fit mx-auto px-1">

            {/* Main grid: 0 | numbers | 2:1 */}
            <div className="flex gap-0.5">

              {/* 0 — spans all 3 rows */}
              <button
                onClick={() => placeBet('number', 0)}
                className="relative flex-shrink-0 w-9 rounded-lg flex items-center justify-center text-white font-black text-sm transition-all hover:brightness-125 border"
                style={{
                  background: numBg(0, result === 0),
                  borderColor: numBorder(0, result === 0),
                  minHeight: 84,
                }}
              >
                0
                {getBetAmt('number', 0) > 0 && <BetBadge amount={getBetAmt('number', 0)} />}
              </button>

              {/* 3 rows of numbers */}
              <div className="flex-1 flex flex-col gap-0.5">
                {TABLE_ROWS.map((row, ri) => (
                  <div key={ri} className="flex gap-0.5">
                    {row.map(n => {
                      const isResult = result === n;
                      const betAmt = getBetAmt('number', n);
                      return (
                        <button
                          key={n}
                          onClick={() => placeBet('number', n)}
                          className="relative flex-1 h-[26px] rounded text-white font-bold text-[11px] flex items-center justify-center transition-all hover:brightness-125 border"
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
              <div className="flex-shrink-0 flex flex-col gap-0.5">
                {COL_BETS.map(colType => {
                  const betAmt = getBetAmt(colType);
                  return (
                    <button
                      key={colType}
                      onClick={() => placeBet(colType)}
                      className="relative w-11 h-[26px] bg-slate-900/60 hover:bg-slate-700/60 text-slate-400 font-bold text-[9px] rounded flex items-center justify-center transition-all border border-slate-700/40"
                    >
                      2:1
                      {betAmt > 0 && <BetBadge amount={betAmt} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dozens */}
            <div className="flex gap-0.5 mt-0.5">
              <div className="w-9 flex-shrink-0" />
              {(['dozen1', 'dozen2', 'dozen3'] as const).map((d, i) => {
                const labels = ['1inci 12', '2nci 12', '3üncü 12'];
                const betAmt = getBetAmt(d);
                return (
                  <button
                    key={d}
                    onClick={() => placeBet(d)}
                    className="relative flex-1 h-7 bg-slate-900/60 hover:bg-slate-700/60 text-slate-400 font-bold text-[10px] rounded flex items-center justify-center transition-all border border-slate-700/40"
                  >
                    {labels[i]}
                    {betAmt > 0 && <BetBadge amount={betAmt} />}
                  </button>
                );
              })}
              <div className="w-11 flex-shrink-0" />
            </div>

            {/* Outside bets */}
            <div className="flex gap-0.5 mt-0.5">
              <div className="w-9 flex-shrink-0" />
              {OUTSIDE_BETS.map(({ type, label, bg, border }) => {
                const betAmt = getBetAmt(type);
                return (
                  <button
                    key={type}
                    onClick={() => placeBet(type)}
                    className="relative flex-1 h-7 font-bold text-[9px] rounded flex items-center justify-center transition-all border hover:brightness-125"
                    style={{
                      background: bg ?? 'rgba(30,41,59,0.5)',
                      borderColor: border ?? '#475569',
                      color: '#cbd5e1',
                    }}
                  >
                    {label}
                    {betAmt > 0 && <BetBadge amount={betAmt} />}
                  </button>
                );
              })}
              <div className="w-11 flex-shrink-0" />
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-col items-center gap-3 pb-4">
          {error && <p className="text-red-400 text-sm text-center">{error}</p>}
          {bets.length > 0 && (
            <div className="text-slate-500 text-sm">
              Toplam: <span className="text-yellow-400 font-bold">🪙 {totalBet.toLocaleString()}</span>
            </div>
          )}
          <div className="flex gap-3 items-center">
            {bets.length > 0 && (
              <button
                onClick={() => { setBets([]); }}
                disabled={spinning}
                className="py-2 px-5 border border-slate-700 text-slate-500 hover:text-slate-300 hover:border-slate-500 font-semibold text-sm rounded-xl transition-all"
              >
                Temizle
              </button>
            )}
            <button
              onClick={handleSpin}
              disabled={spinning || bets.length === 0}
              className="py-3 px-10 bg-purple-700 hover:bg-purple-600 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xl rounded-xl transition-all shadow-xl shadow-purple-700/30"
            >
              {spinning ? '...' : 'DÖNDÜR'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
