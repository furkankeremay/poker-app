'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';
import type { Room } from '@/types/room';

type SeatInfo = Room['roomPlayers'][number] | null;

function seatPositions(maxPlayers: number): { top: string; left: string }[] {
  if (maxPlayers <= 6) {
    return [
      { top: '5%',  left: '50%' },
      { top: '20%', left: '88%' },
      { top: '70%', left: '88%' },
      { top: '88%', left: '50%' },
      { top: '70%', left: '12%' },
      { top: '20%', left: '12%' },
    ].slice(0, maxPlayers);
  }
  return [
    { top: '5%',  left: '35%' },
    { top: '5%',  left: '65%' },
    { top: '25%', left: '90%' },
    { top: '60%', left: '90%' },
    { top: '88%', left: '65%' },
    { top: '88%', left: '35%' },
    { top: '60%', left: '10%' },
    { top: '25%', left: '10%' },
    { top: '5%',  left: '50%' },
  ].slice(0, maxPlayers);
}

export default function RoomPage() {
  const params = useParams();
  const code = (typeof params.code === 'string' ? params.code : '').toUpperCase();
  const router = useRouter();
  const { user, token, logout } = useAuthStore();

  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Buy-in modal
  const [buyInModal, setBuyInModal] = useState(false);
  const [buyIn, setBuyIn] = useState(0);
  const [sitting, setSitting] = useState(false);
  const [sitError, setSitError] = useState('');
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!token) router.replace('/login');
  }, [token, router]);

  const fetchRoom = useCallback(async () => {
    try {
      const { data } = await api.get<Room>(`/rooms/${code}`);
      setRoom(data);
      if (data.status === 'PLAYING') {
        router.push(`/room/${code}/game`);
      }
    } catch {
      setError('Room not found.');
    }
  }, [code, router]);

  useEffect(() => {
    if (!token || !code) return;
    fetchRoom();
    intervalRef.current = setInterval(fetchRoom, 3000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [fetchRoom, token, code]);

  if (!user) return null;

  if (error) {
    return (
      <div className="min-h-screen bg-[#060d08] flex items-center justify-center p-4">
        <div className="text-center">
          <p className="text-red-400 mb-4">{error}</p>
          <button onClick={() => router.push('/lobby')} className="text-green-500 hover:text-green-400 text-sm transition-colors">
            ← Back to lobby
          </button>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen bg-[#060d08] flex items-center justify-center">
        <div className="text-slate-500 text-sm animate-pulse">Loading table…</div>
      </div>
    );
  }

  const minBuyIn = room.bigBlind * 20;
  const maxBuyIn = room.bigBlind * 100;
  const myChips = user.chipBalance;

  const seatedPlayer = room.roomPlayers.find(p => p.user.id === user.id) ?? null;
  const isSeated = seatedPlayer !== null;
  const isFull = room.roomPlayers.length >= room.maxPlayers;

  const seatMap = new Map<number, Room['roomPlayers'][number]>();
  for (const p of room.roomPlayers) seatMap.set(p.seatNumber, p);

  const positions = seatPositions(room.maxPlayers);

  function openBuyIn() {
    const defaultBuyIn = Math.min(Math.max(Math.floor(room!.bigBlind * 40), minBuyIn), Math.min(maxBuyIn, myChips));
    setBuyIn(defaultBuyIn);
    setSitError('');
    setBuyInModal(true);
  }

  async function handleSit() {
    if (!room) return;
    setSitting(true);
    setSitError('');
    try {
      const { data } = await api.post<Room>(`/rooms/${code}/sit`, { buyIn });
      setRoom(data);
      setBuyInModal(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setSitError(msg ?? 'Failed to sit down');
    } finally {
      setSitting(false);
    }
  }

  async function handleLeave() {
    setLeaving(true);
    try {
      await api.post(`/rooms/${code}/leave`);
      await fetchRoom();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      alert(msg ?? 'Failed to leave seat');
    } finally {
      setLeaving(false);
    }
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(`${window.location.origin}/room/${code}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="min-h-screen bg-[#060d08] flex flex-col">

      {/* Header */}
      <header className="bg-[#0d1a10] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button onClick={() => router.push('/lobby')} className="text-slate-500 hover:text-slate-300 transition-colors shrink-0">←</button>
          <span className="text-white font-bold truncate max-w-[140px] sm:max-w-xs">{room.name}</span>
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
            room.status === 'WAITING'
              ? 'bg-yellow-900/50 text-yellow-400 border border-yellow-800/50'
              : 'bg-green-900/50 text-green-400 border border-green-800/50'
          }`}>
            {room.status === 'WAITING' ? 'Waiting' : 'Playing'}
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-2 sm:px-3 py-1.5">
            <span className="text-yellow-500 text-sm">🪙</span>
            <span className="text-yellow-400 font-semibold text-sm">{user.chipBalance.toLocaleString()}</span>
          </div>
          <button
            onClick={handleCopy}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${copied ? 'bg-green-900/40 border-green-700 text-green-400' : 'bg-[#101e13] border-[#1a3320] text-slate-400 hover:text-slate-200'}`}
          >
            {copied ? '✓ Copied' : '⎘ Share'}
          </button>
          <button onClick={() => { logout(); router.push('/login'); }} className="text-slate-500 hover:text-slate-300 text-sm transition-colors">
            Sign out
          </button>
        </div>
      </header>

      {/* Table info bar */}
      <div className="bg-[#0a150c] border-b border-[#1a3320] px-4 sm:px-6 py-2 flex items-center gap-4 text-xs text-slate-500">
        <span>Code: <span className="text-slate-300 font-mono font-semibold">{room.code}</span></span>
        <span>Blinds: <span className="text-slate-300">{room.smallBlind}/{room.bigBlind}</span></span>
        <span>Buy-in: <span className="text-slate-300">{minBuyIn.toLocaleString()}–{maxBuyIn.toLocaleString()}</span></span>
        <span>Players: <span className="text-slate-300">{room.roomPlayers.length}/{room.maxPlayers}</span></span>
      </div>

      {/* Table visualization */}
      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8 gap-6">
        <div className="relative w-full max-w-2xl" style={{ paddingBottom: '60%' }}>

          {/* Oval table surface */}
          <div className="absolute inset-[12%] rounded-[50%] bg-[#0f4a20] border-4 border-[#1a6e35] shadow-[0_0_60px_rgba(15,74,32,0.5),inset_0_0_40px_rgba(0,0,0,0.4)] flex flex-col items-center justify-center gap-1">
            <span className="text-[10px] sm:text-xs text-green-900/60 font-medium select-none tracking-widest uppercase">Texas Hold&apos;em</span>
            <div className="flex items-center gap-2 text-slate-600 text-sm select-none">
              <span className="text-slate-700">♠</span>
              <span className="text-red-900/70">♥</span>
              <span className="text-red-900/70">♦</span>
              <span className="text-slate-700">♣</span>
            </div>
            <span className="text-[10px] text-green-900/50 font-mono">{room.smallBlind}/{room.bigBlind}</span>
          </div>

          {/* Seats */}
          {positions.map((pos, idx) => {
            const seatNum = idx + 1;
            const player = seatMap.get(seatNum) as SeatInfo;
            const isMe = player?.user.id === user.id;

            return (
              <div
                key={seatNum}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ top: pos.top, left: pos.left }}
              >
                {player ? (
                  <div className={`flex flex-col items-center gap-0.5 ${isMe ? 'scale-110' : ''}`}>
                    <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full border-2 flex items-center justify-center text-xl sm:text-2xl bg-[#0d1a10] shadow-lg ${isMe ? 'border-green-500 shadow-green-900/50' : 'border-[#1a3320]'}`}>
                      {player.user.avatar ?? '🦁'}
                    </div>
                    <span className="text-[9px] sm:text-[10px] text-white font-semibold bg-[#0a150c]/90 px-1.5 rounded max-w-[60px] truncate text-center">
                      {player.user.username}
                      {isMe && <span className="text-green-400"> ●</span>}
                    </span>
                    <span className="text-[8px] sm:text-[9px] text-yellow-400 font-medium">
                      🪙 {player.chips.toLocaleString()}
                    </span>
                  </div>
                ) : (
                  <button
                    onClick={!isSeated && !isFull ? openBuyIn : undefined}
                    className={[
                      'w-10 h-10 sm:w-12 sm:h-12 rounded-full border-2 flex items-center justify-center text-xs font-medium transition-all',
                      !isSeated && !isFull
                        ? 'border-dashed border-green-800/60 bg-[#0d1a10]/60 text-green-700 hover:border-green-500 hover:text-green-400 hover:bg-[#0d1a10] cursor-pointer'
                        : 'border-dashed border-[#1a3320]/50 bg-[#060d08]/40 text-slate-700 cursor-default',
                    ].join(' ')}
                    title={!isSeated && !isFull ? 'Sit down' : undefined}
                  >
                    {seatNum}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom action area */}
        <div className="flex flex-col items-center gap-3 w-full max-w-xs">
          {isSeated ? (
            <>
              <div className="text-center">
                <p className="text-green-400 text-sm font-semibold">You&apos;re seated at seat {seatedPlayer!.seatNumber}</p>
                <p className="text-slate-500 text-xs mt-0.5">
                  {isFull ? 'Table is full — game starting…' : `Waiting for ${room.maxPlayers - room.roomPlayers.length} more player${room.maxPlayers - room.roomPlayers.length !== 1 ? 's' : ''}…`}
                </p>
              </div>
              <button
                onClick={handleLeave}
                disabled={leaving}
                className="w-full py-2.5 rounded-xl text-sm font-semibold border border-red-900/50 text-red-400 hover:bg-red-950/30 hover:border-red-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {leaving ? 'Leaving…' : 'Leave Seat'}
              </button>
            </>
          ) : isFull ? (
            <div className="text-center">
              <p className="text-slate-400 text-sm font-medium">Table is full</p>
              <p className="text-slate-600 text-xs mt-0.5">Watching as spectator</p>
            </div>
          ) : (
            <>
              <p className="text-slate-500 text-sm text-center">
                Click any empty seat to sit down, or watch as spectator
              </p>
              <button
                onClick={openBuyIn}
                className="w-full bg-green-700 hover:bg-green-600 active:bg-green-800 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors"
              >
                Sit Down
              </button>
            </>
          )}
        </div>
      </main>

      {/* Buy-in modal */}
      {buyInModal && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) setBuyInModal(false); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-white font-bold text-lg">Buy In</h3>
              <button onClick={() => setBuyInModal(false)} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
            </div>

            {sitError && (
              <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-4">
                {sitError}
              </div>
            )}

            <div className="space-y-4">
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>Min: 🪙 {minBuyIn.toLocaleString()} (20× BB)</span>
                <span>Max: 🪙 {maxBuyIn.toLocaleString()} (100× BB)</span>
              </div>

              <input
                type="range"
                min={minBuyIn}
                max={Math.min(maxBuyIn, myChips)}
                step={room.bigBlind}
                value={buyIn}
                onChange={(e) => setBuyIn(+e.target.value)}
                className="w-full accent-green-500"
                disabled={myChips < minBuyIn}
              />

              <div className="text-center">
                <span className="text-3xl font-bold text-yellow-400">
                  🪙 {buyIn.toLocaleString()}
                </span>
                <p className="text-slate-500 text-xs mt-1">
                  Remaining balance: 🪙 {(myChips - buyIn).toLocaleString()}
                </p>
              </div>

              {myChips < minBuyIn ? (
                <div className="bg-red-950/40 border border-red-900/50 rounded-lg px-4 py-3 text-red-400 text-sm text-center">
                  Insufficient chips. Need at least {minBuyIn.toLocaleString()}.
                </div>
              ) : (
                <button
                  onClick={handleSit}
                  disabled={sitting || buyIn < minBuyIn || buyIn > maxBuyIn || buyIn > myChips}
                  className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/40 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-colors"
                >
                  {sitting ? 'Sitting…' : `Sit Down with 🪙 ${buyIn.toLocaleString()}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
