'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';
import type { Room } from '@/types/room';

const MIN_PLAYERS = 1;

export default function RoomPage() {
  const params = useParams();
  const code = (typeof params.code === 'string' ? params.code : '').toUpperCase();
  const router = useRouter();
  const { user, token, logout } = useAuthStore();

  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  const [addingBot, setAddingBot] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
      setError('Room not found or you do not have access.');
    }
  }, [code, router]);

  useEffect(() => {
    if (!token || !code) return;
    fetchRoom();
    intervalRef.current = setInterval(fetchRoom, 3000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchRoom, token, code]);

  async function handleCopy() {
    await navigator.clipboard.writeText(`${window.location.origin}/room/${code}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleAddBot() {
    setAddingBot(true);
    try {
      const { data } = await api.post<Room>(`/rooms/${code}/add-bot`);
      setRoom(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      setError(msg ?? 'Failed to add bot');
    } finally {
      setAddingBot(false);
    }
  }

  async function handleStartGame() {
    setStarting(true);
    try {
      const { data } = await api.patch<Room>(`/rooms/${code}/start`);
      setRoom(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      setError(msg ?? 'Failed to start game');
    } finally {
      setStarting(false);
    }
  }

  if (!user) return null;

  if (error) {
    return (
      <div className="min-h-screen bg-[#060d08] flex items-center justify-center p-4">
        <div className="text-center">
          <p className="text-red-400 mb-4">{error}</p>
          <button
            onClick={() => router.push('/lobby')}
            className="text-green-500 hover:text-green-400 text-sm transition-colors"
          >
            ← Back to lobby
          </button>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen bg-[#060d08] flex items-center justify-center">
        <div className="text-slate-500 text-sm animate-pulse">Loading room…</div>
      </div>
    );
  }

  const isHost = user.id === room.hostId;
  const playerCount = room.roomPlayers.length;
  const canStart = isHost && playerCount >= MIN_PLAYERS && room.status === 'WAITING';
  const canAddBot = isHost && room.status === 'WAITING' && playerCount < room.maxPlayers;

  return (
    <div className="min-h-screen bg-[#060d08] flex flex-col">

      {/* Header */}
      <header className="bg-[#0d1a10] border-b border-[#1a3320] px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={() => router.push('/lobby')}
            className="text-slate-500 hover:text-slate-300 transition-colors shrink-0"
            aria-label="Back to lobby"
          >
            ←
          </button>
          <span className="text-white font-bold truncate max-w-[120px] sm:max-w-xs">{room.name}</span>
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
            room.status === 'WAITING'
              ? 'bg-yellow-900/50 text-yellow-400 border border-yellow-800/50'
              : 'bg-green-900/50 text-green-400 border border-green-800/50'
          }`}>
            {room.status}
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 bg-[#101e13] border border-[#1a3320] rounded-lg px-2 sm:px-3 py-1.5">
            <span className="text-yellow-500 text-sm">🪙</span>
            <span className="text-yellow-400 font-semibold text-sm">
              {user.chipBalance.toLocaleString()}
            </span>
          </div>
          <span className="text-slate-400 text-sm hidden sm:block">{user.username}</span>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 flex flex-col items-center py-6 sm:py-10 px-4 gap-5 sm:gap-6 max-w-xl mx-auto w-full">

        {/* Room code card */}
        <div className="w-full bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6">
          <p className="text-slate-500 text-xs uppercase tracking-widest mb-2 font-medium">
            Room Code
          </p>
          <div className="flex items-center justify-between gap-4">
            <span className="text-white font-mono text-3xl font-bold tracking-[0.3em]">
              {room.code}
            </span>
            <button
              onClick={handleCopy}
              className={`flex items-center gap-2 text-sm px-4 py-2.5 min-h-11 rounded-lg border transition-all ${
                copied
                  ? 'bg-green-900/40 border-green-700 text-green-400'
                  : 'bg-[#101e13] border-[#1a3320] text-slate-400 hover:text-slate-200 hover:border-slate-600'
              }`}
            >
              {copied ? '✓ Copied!' : '⎘ Copy Link'}
            </button>
          </div>
          <p className="text-slate-600 text-xs mt-3">
            Blinds: {room.smallBlind}/{room.bigBlind} · Max {room.maxPlayers} players ·
            Host: {room.host.username}
          </p>
        </div>

        {/* Players list */}
        <div className="w-full bg-[#0d1a10] border border-[#1a3320] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a3320] flex items-center justify-between">
            <h3 className="text-white font-semibold">Players</h3>
            <span className="text-slate-500 text-sm">
              {playerCount} / {room.maxPlayers}
            </span>
          </div>

          <ul className="divide-y divide-[#1a3320]">
            {room.roomPlayers.map((p) => (
              <li key={p.id} className="px-6 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-slate-600 text-xs w-14">Seat {p.seatNumber}</span>
                  <span className="text-lg leading-none select-none">{p.user.avatar ?? '🦁'}</span>
                  <span className="text-slate-200 font-medium">{p.user.username}</span>
                  {p.user.id === room.hostId && (
                    <span className="text-xs text-amber-500 border border-amber-800/50 bg-amber-900/20 px-1.5 py-0.5 rounded">
                      Host
                    </span>
                  )}
                  {p.user.id === user.id && (
                    <span className="text-xs text-slate-500">(you)</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-yellow-500 text-xs">🪙</span>
                  <span className="text-yellow-400 text-sm font-medium">
                    {p.chips.toLocaleString()}
                  </span>
                </div>
              </li>
            ))}

            {/* Empty seat slots */}
            {Array.from({ length: room.maxPlayers - playerCount }).map((_, i) => (
              <li key={`empty-${i}`} className="px-6 py-4 flex items-center gap-3">
                <span className="text-slate-700 text-xs w-14">Seat {playerCount + i + 1}</span>
                <span className="text-slate-700 text-sm italic">Waiting for player…</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Host controls */}
        {isHost && (
          <div className="w-full space-y-2">
            {canAddBot && (
              <button
                onClick={handleAddBot}
                disabled={addingBot}
                className="w-full min-h-12 bg-slate-700 hover:bg-slate-600 active:bg-slate-800 disabled:bg-slate-800 disabled:cursor-not-allowed text-slate-200 font-semibold py-3 rounded-xl text-sm transition-colors border border-slate-600"
              >
                {addingBot ? 'Adding…' : '+ Add Bot Player'}
              </button>
            )}
            <button
              onClick={handleStartGame}
              disabled={!canStart || starting}
              className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/40 disabled:cursor-not-allowed text-white font-bold py-3.5 rounded-xl text-lg transition-colors"
            >
              {starting ? 'Starting…' : 'Start Game'}
            </button>
          </div>
        )}

        {!isHost && room.status === 'WAITING' && (
          <p className="text-slate-600 text-sm text-center">
            Waiting for the host to start the game…
          </p>
        )}
      </main>
    </div>
  );
}
