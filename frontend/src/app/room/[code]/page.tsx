'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';
import type { Room } from '@/types/room';

// Same trig layout as game page — seat 1 at bottom center, clockwise
function computeSeatPositions(n: number): [number, number][] {
  const rx = 36, ry = 38;
  return Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n;
    return [
      Math.round((50 + rx * Math.sin(angle)) * 10) / 10,
      Math.round((50 + ry * Math.cos(angle)) * 10) / 10,
    ] as [number, number];
  });
}

function GhostSeat({ canSit, onClick }: { canSit: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={canSit ? onClick : undefined}
      disabled={!canSit}
      className={[
        'flex flex-col items-center gap-1 group transition-opacity',
        canSit ? 'cursor-pointer opacity-55 hover:opacity-90' : 'cursor-default opacity-20 pointer-events-none',
      ].join(' ')}
    >
      <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full border-2 border-dashed flex items-center justify-center transition-colors ${canSit ? 'border-green-700 group-hover:border-green-400' : 'border-slate-600'}`}>
        <span className={`text-xs font-medium ${canSit ? 'text-green-700 group-hover:text-green-400' : 'text-slate-600'}`}>+</span>
      </div>
      {canSit && (
        <span className="text-[9px] sm:text-[10px] text-green-700 group-hover:text-green-400 font-medium transition-colors whitespace-nowrap">
          Sit Down
        </span>
      )}
    </button>
  );
}

export default function RoomPage() {
  const params = useParams();
  const code = (typeof params.code === 'string' ? params.code : '').toUpperCase();
  const router = useRouter();
  const { user, token, logout } = useAuthStore();

  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [buyInModal, setBuyInModal] = useState(false);
  const [buyIn, setBuyIn] = useState(0);
  const [sitting, setSitting] = useState(false);
  const [sitError, setSitError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [addingBot, setAddingBot] = useState(false);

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
      <div className="h-screen game-bg flex items-center justify-center">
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
      <div className="h-screen game-bg flex items-center justify-center">
        <p className="text-slate-500 text-sm animate-pulse">Loading table…</p>
      </div>
    );
  }

  const isAdmin = user.isAdmin === true;
  const minBuyIn = room.bigBlind * 20;
  const maxBuyIn = room.bigBlind * 100;
  const myChips = user.chipBalance;
  const seatedPlayer = room.roomPlayers.find(p => p.user.id === user.id) ?? null;
  const isSeated = seatedPlayer !== null;
  const playerCount = room.roomPlayers.length;
  const isFull = playerCount >= room.maxPlayers;

  const seatMap = new Map<number, Room['roomPlayers'][number]>();
  for (const p of room.roomPlayers) seatMap.set(p.seatNumber, p);
  const positions = computeSeatPositions(room.maxPlayers);

  function openBuyIn() {
    const def = Math.min(Math.max(room!.bigBlind * 40, minBuyIn), Math.min(maxBuyIn, myChips));
    setBuyIn(def);
    setSitError('');
    setBuyInModal(true);
  }

  async function handleSit() {
    if (!room) return;
    setSitting(true);
    setSitError('');
    try {
      const { data } = await api.post<Room>(`/rooms/${code}/sit`, { buyIn });
      if (data.status === 'PLAYING') {
        router.push(`/room/${code}/game`);
        return;
      }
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

  async function handleAddBot() {
    setAddingBot(true);
    try {
      const { data } = await api.post<Room>(`/rooms/${code}/add-bot`);
      if (data.status === 'PLAYING') {
        router.push(`/room/${code}/game`);
        return;
      }
      setRoom(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      alert(msg ?? 'Failed to add bot');
    } finally {
      setAddingBot(false);
    }
  }

  return (
    <div className="h-screen overflow-hidden game-bg flex flex-col select-none">

      {/* Header */}
      <header className="flex-none bg-[#0d1a10] border-b border-[#1a3320] px-3 sm:px-4 py-2 flex items-center justify-between text-sm">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button onClick={() => router.push('/lobby')} className="text-slate-500 hover:text-slate-300 transition-colors shrink-0">←</button>
          <span className="text-white font-semibold truncate max-w-32 sm:max-w-none">{room.name}</span>
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
            room.status === 'WAITING'
              ? 'bg-yellow-900/50 text-yellow-400 border border-yellow-800/50'
              : 'bg-green-900/50 text-green-400 border border-green-800/50'
          }`}>
            {room.status === 'WAITING' ? 'Waiting' : 'Playing'}
          </span>
          <span className="text-slate-500 text-xs hidden sm:inline">
            {room.smallBlind}/{room.bigBlind} blinds · {playerCount}/{room.maxPlayers} players
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-1">
            <span className="text-yellow-500">🪙</span>
            <span className="text-yellow-400 font-semibold">{user.chipBalance.toLocaleString()}</span>
          </div>
          <span className="text-slate-400 hidden sm:inline">{user.username}</span>
          <button onClick={() => { logout(); router.push('/login'); }} className="text-slate-500 hover:text-slate-300">Sign out</button>
        </div>
      </header>

      {/* Table area */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        <div className="absolute inset-0 flex items-center justify-center p-2 sm:p-4">
          <div
            className="relative w-full max-w-240"
            style={{ aspectRatio: '7/4', maxHeight: '100%' }}
          >
            {/* Wood rail */}
            <div
              className="absolute left-[5.5%] right-[5.5%] top-[2.5%] bottom-[2.5%] rounded-[50%]"
              style={{
                background: 'linear-gradient(145deg, #7a4420 0%, #4d2a0e 40%, #6b3818 70%, #3d2008 100%)',
                boxShadow: '0 0 80px rgba(0,0,0,0.85), 0 4px 40px rgba(0,0,0,0.6)',
              }}
            />
            {/* Gold ring */}
            <div
              className="absolute left-[6.5%] right-[6.5%] top-[3.5%] bottom-[3.5%] rounded-[50%]"
              style={{ background: 'linear-gradient(135deg, #c9a227 0%, #b8860b 40%, #d4a832 70%, #a07010 100%)' }}
            />
            {/* Felt */}
            <div
              className="absolute left-[7.5%] right-[7.5%] top-[4.5%] bottom-[4.5%] rounded-[50%]"
              style={{
                background: 'radial-gradient(ellipse at 50% 42%, #21663a 0%, #1a7a2e 28%, #166328 55%, #0f4d1e 78%, #0a3d18 100%)',
                boxShadow: 'inset 0 0 60px rgba(0,0,0,0.45), inset 0 0 120px rgba(0,0,0,0.25)',
              }}
            />

            {/* Center label */}
            <div className="absolute left-[7.5%] right-[7.5%] top-[4.5%] bottom-[4.5%] rounded-[50%] flex flex-col items-center justify-center gap-1 pointer-events-none">
              <span className="text-[10px] sm:text-xs text-green-900/60 font-medium tracking-widest uppercase select-none">Texas Hold&apos;em</span>
              <div className="flex items-center gap-2 text-sm select-none">
                <span className="text-slate-700">♠</span>
                <span className="text-red-900/70">♥</span>
                <span className="text-red-900/70">♦</span>
                <span className="text-slate-700">♣</span>
              </div>
              <span className="text-[10px] text-green-900/50 font-mono select-none">{room.smallBlind}/{room.bigBlind}</span>
            </div>

            {/* Seats */}
            {positions.map(([left, top], idx) => {
              const seatNum = idx + 1;
              const player = seatMap.get(seatNum) ?? null;
              const isMe = player?.user.id === user.id;

              return (
                <div
                  key={seatNum}
                  className="absolute"
                  style={{ left: `${left}%`, top: `${top}%`, transform: 'translate(-50%, -50%)' }}
                >
                  {player ? (
                    <div className={[
                      'flex flex-col items-center gap-0.5 origin-center',
                      isMe
                        ? 'scale-[0.85] sm:scale-110'
                        : 'scale-75 sm:scale-90',
                    ].join(' ')}>
                      <div className={[
                        'w-11 h-11 sm:w-13 sm:h-13 rounded-full border-2 flex items-center justify-center text-2xl bg-[#0d1a10] shadow-lg',
                        isMe
                          ? 'ring-2 ring-green-500 ring-offset-1 ring-offset-[#0f4d1e] border-green-600 shadow-green-900/50'
                          : 'border-[#2a4a30]',
                      ].join(' ')}>
                        {player.user.avatar ?? '🦁'}
                      </div>
                      <div className={[
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold shadow max-w-[72px] truncate text-center',
                        isMe ? 'bg-green-800 text-green-100' : 'bg-slate-800 text-slate-200',
                      ].join(' ')}>
                        {player.user.username}
                      </div>
                      <div className="flex items-center gap-0.5 text-xs">
                        <span className="text-yellow-500">🪙</span>
                        <span className="text-yellow-300 font-medium">{player.chips.toLocaleString()}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="scale-75 sm:scale-100 origin-center">
                      <GhostSeat canSit={!isSeated} onClick={openBuyIn} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom status bar */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 z-10">
          {isSeated ? (
            <>
              <p className="text-slate-400 text-xs whitespace-nowrap">
                {playerCount >= 2
                  ? 'Game starting…'
                  : 'Waiting for 1 more player to start…'}
              </p>
              <div className="flex gap-2">
                {isAdmin && !isFull && (
                  <button
                    onClick={handleAddBot}
                    disabled={addingBot}
                    className="px-4 py-2 rounded-xl text-sm font-semibold border border-amber-800/50 text-amber-400 hover:bg-amber-950/30 hover:border-amber-600/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {addingBot ? 'Adding…' : '+ Add Bot'}
                  </button>
                )}
                <button
                  onClick={handleLeave}
                  disabled={leaving}
                  className="px-5 py-2 rounded-xl text-sm font-semibold border border-red-900/50 text-red-400 hover:bg-red-950/30 hover:border-red-700/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {leaving ? 'Leaving…' : 'Leave Seat'}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-slate-600 text-xs whitespace-nowrap">
                {playerCount > 0
                  ? `${playerCount} player${playerCount !== 1 ? 's' : ''} seated — click any empty seat to join`
                  : 'Click any empty seat to sit down'}
              </p>
              {isAdmin && !isFull && room.status === 'WAITING' && (
                <button
                  onClick={handleAddBot}
                  disabled={addingBot}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-amber-800/50 text-amber-400 hover:bg-amber-950/30 hover:border-amber-600/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {addingBot ? 'Adding…' : '+ Add Bot'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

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
              <div className="flex justify-between text-xs text-slate-500">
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
                <span className="text-3xl font-bold text-yellow-400">🪙 {buyIn.toLocaleString()}</span>
                <p className="text-slate-500 text-xs mt-1">Remaining: 🪙 {(myChips - buyIn).toLocaleString()}</p>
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
