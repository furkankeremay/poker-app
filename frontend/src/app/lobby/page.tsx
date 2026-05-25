'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

const AVATARS = [
  '🦁', '🐯', '🦊', '🐺', '🦝', '🐻',
  '🦈', '🐲', '👽', '🤖', '💀', '🎭',
];

interface CreateForm {
  name: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
}

interface RoomListing {
  id: string;
  code: string;
  name: string;
  status: 'WAITING' | 'PLAYING';
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
  playerCount: number;
  hostUsername: string;
}

interface UserStats {
  username: string;
  chipBalance: number;
  handsPlayed: number;
}

const DEFAULT_CREATE: CreateForm = {
  name: '',
  smallBlind: 5,
  bigBlind: 10,
  maxPlayers: 6,
};

function extractErrMsg(err: unknown): string {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Something went wrong');
}

export default function LobbyPage() {
  const router = useRouter();
  const { user, token, logout, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  const [modal, setModal] = useState<'create' | 'join' | 'avatar' | null>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(DEFAULT_CREATE);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [buyingChips, setBuyingChips] = useState(false);

  // Avatar picker state
  const [pendingAvatar, setPendingAvatar] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);

  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (mounted && !token) router.replace('/login');
  }, [mounted, token, router]);

  const fetchRooms = useCallback(async () => {
    setRoomsLoading(true);
    try {
      const { data } = await api.get<RoomListing[]>('/rooms');
      setRooms(data);
    } catch { /* silently ignore */ } finally {
      setRoomsLoading(false);
    }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const { data } = await api.get<UserStats>('/user/stats');
      setStats(data);
    } catch { /* silently ignore */ }
  }, []);

  useEffect(() => {
    if (!mounted || !token) return;
    fetchRooms();
    fetchStats();
    refreshTimerRef.current = setInterval(fetchRooms, 5000);
    return () => { if (refreshTimerRef.current) clearInterval(refreshTimerRef.current); };
  }, [mounted, token, fetchRooms, fetchStats]);

  if (!mounted || !user) return null;

  const currentAvatar = user.avatar ?? '🦁';

  function openAvatarModal() {
    setPendingAvatar(currentAvatar);
    setModal('avatar');
  }

  function closeModal() {
    setModal(null);
    setError('');
    setCreateForm(DEFAULT_CREATE);
    setJoinCode('');
  }

  async function handleSaveAvatar() {
    if (pendingAvatar === currentAvatar) { closeModal(); return; }
    setSavingAvatar(true);
    try {
      const { data } = await api.put<{ id: string; username: string; email: string; chipBalance: number; avatar: string }>('/auth/profile', { avatar: pendingAvatar });
      setAuth(data, token!);
    } catch (err) {
      setError(extractErrMsg(err));
    } finally {
      setSavingAvatar(false);
      if (!error) closeModal();
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/rooms/create', createForm);
      router.push(`/room/${data.code as string}`);
    } catch (err) {
      setError(extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (joinCode.length !== 6) { setError('Room code must be 6 characters'); return; }
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post(`/rooms/join/${joinCode.toUpperCase()}`);
      router.push(`/room/${data.code as string}`);
    } catch (err) {
      setError(extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinRoom(code: string) {
    try {
      await api.post(`/rooms/join/${code}`);
      router.push(`/room/${code}`);
    } catch (err) { alert(extractErrMsg(err)); }
  }

  async function handleBuyChips() {
    setBuyingChips(true);
    try {
      const { data } = await api.post<{ chipBalance: number }>('/user/buy-chips');
      setStats(prev => prev ? { ...prev, chipBalance: data.chipBalance } : null);
    } catch (err) { alert(extractErrMsg(err)); } finally { setBuyingChips(false); }
  }

  const canBuyChips = (stats?.chipBalance ?? user.chipBalance) < 500;

  return (
    <div className="min-h-screen bg-[#060d08] flex flex-col">

      {/* Header */}
      <header className="bg-[#0d1a10] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xl select-none">
            <span className="text-slate-200">♠</span>
            <span className="text-red-500 mx-0.5">♥</span>
            <span className="text-red-500">♦</span>
            <span className="text-slate-200 ml-0.5">♣</span>
          </span>
          <span className="text-white font-bold text-lg">Poker Room</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-1.5">
            <span className="text-yellow-500 text-sm">🪙</span>
            <span className="text-yellow-400 font-semibold text-sm">
              {(stats?.chipBalance ?? user.chipBalance).toLocaleString()}
            </span>
          </div>
          {/* Profile / avatar button */}
          <button
            onClick={openAvatarModal}
            title="Change avatar"
            className="text-xl leading-none hover:scale-110 active:scale-95 transition-transform"
          >
            {currentAvatar}
          </button>
          <span className="text-slate-400 text-sm hidden sm:block">{user.username}</span>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Action buttons */}
      <div className="bg-[#0a150c] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex gap-3">
        <button
          onClick={() => setModal('create')}
          className="flex items-center gap-2 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
        >
          <span>+</span> Create Table
        </button>
        <button
          onClick={() => setModal('join')}
          className="flex items-center gap-2 bg-[#101e13] hover:bg-[#162a1a] active:bg-[#0d1a10] border border-[#1a3320] hover:border-green-800 text-slate-300 font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
        >
          <span>🔑</span> Join by Code
        </button>
      </div>

      {/* Main layout */}
      <main className="flex-1 flex gap-0 overflow-hidden">

        {/* Active Tables */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-white font-bold text-base">
              Active Tables
              {rooms.length > 0 && (
                <span className="ml-2 text-xs font-normal text-slate-500">
                  ({rooms.length} {rooms.length === 1 ? 'table' : 'tables'})
                </span>
              )}
            </h2>
            <div className="text-slate-600 text-xs">
              {roomsLoading ? 'Refreshing…' : 'Auto-refresh 5s'}
            </div>
          </div>

          {rooms.length === 0 && !roomsLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="text-5xl mb-4 opacity-30 select-none">♠ ♥ ♦ ♣</div>
              <p className="text-slate-500 text-sm">No active tables right now.</p>
              <p className="text-slate-600 text-xs mt-1">Be the first to create one!</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {rooms.map(room => (
                <RoomCard
                  key={room.id}
                  room={room}
                  myUsername={user.username}
                  onJoin={handleJoinRoom}
                />
              ))}
            </div>
          )}
        </div>

        {/* Stats sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 border-l border-[#1a3320] bg-[#0a150c] p-4 gap-4">
          <h2 className="text-white font-bold text-base">My Stats</h2>

          <div className="bg-[#101e13] border border-[#1a3320] rounded-xl p-4 flex flex-col gap-3">
            {/* Avatar + username row */}
            <div className="flex items-center gap-3">
              <button
                onClick={openAvatarModal}
                title="Change avatar"
                className="text-3xl leading-none hover:scale-110 active:scale-95 transition-transform shrink-0"
              >
                {currentAvatar}
              </button>
              <div className="min-w-0">
                <p className="text-white font-semibold text-sm truncate">{stats?.username ?? user.username}</p>
                <button
                  onClick={openAvatarModal}
                  className="text-slate-500 text-xs hover:text-slate-300 transition-colors"
                >
                  Change avatar
                </button>
              </div>
            </div>

            <div>
              <p className="text-slate-500 text-xs mb-0.5">Chip Balance</p>
              <p className="text-yellow-400 font-bold text-lg">
                🪙 {(stats?.chipBalance ?? user.chipBalance).toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-slate-500 text-xs mb-0.5">Hands Played</p>
              <p className="text-slate-200 font-semibold text-sm">
                {stats ? stats.handsPlayed.toLocaleString() : '—'}
              </p>
            </div>
          </div>

          <button
            onClick={handleBuyChips}
            disabled={!canBuyChips || buyingChips}
            className={[
              'w-full py-2.5 rounded-lg font-semibold text-sm transition-colors',
              canBuyChips
                ? 'bg-yellow-700 hover:bg-yellow-600 active:bg-yellow-800 text-white'
                : 'bg-[#101e13] border border-[#1a3320] text-slate-600 cursor-not-allowed',
            ].join(' ')}
          >
            {buyingChips ? 'Adding chips…' : canBuyChips ? '+ Get 1,000 Free Chips' : 'Balance OK'}
          </button>
          {canBuyChips && (
            <p className="text-slate-600 text-xs text-center -mt-2">Available when balance is below 500</p>
          )}

          <div className="mt-auto pt-4 border-t border-[#1a3320]">
            <p className="text-slate-600 text-xs text-center">Texas Hold'em Poker</p>
          </div>
        </aside>
      </main>

      {/* ── Modals ──────────────────────────────────────────────────────────────── */}
      {modal && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 sm:p-7 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-white font-bold text-lg">
                {modal === 'create' ? 'Create Table'
                  : modal === 'join' ? 'Join by Code'
                  : 'Choose Avatar'}
              </h3>
              <button onClick={closeModal} className="text-slate-500 hover:text-slate-300 text-xl leading-none transition-colors">✕</button>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-5">
                {error}
              </div>
            )}

            {/* Avatar picker */}
            {modal === 'avatar' && (
              <div className="space-y-5">
                <div className="grid grid-cols-4 gap-3">
                  {AVATARS.map(av => (
                    <button
                      key={av}
                      onClick={() => setPendingAvatar(av)}
                      className={[
                        'aspect-square rounded-xl text-3xl flex items-center justify-center transition-all',
                        pendingAvatar === av
                          ? 'bg-green-800/60 border-2 border-green-500 scale-105 shadow-[0_0_12px_rgba(34,197,94,0.4)]'
                          : 'bg-[#101e13] border border-[#1a3320] hover:border-green-700/50 hover:bg-[#162a1a]',
                      ].join(' ')}
                    >
                      {av}
                    </button>
                  ))}
                </div>
                <button
                  onClick={handleSaveAvatar}
                  disabled={savingAvatar}
                  className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors"
                >
                  {savingAvatar ? 'Saving…' : 'Save Avatar'}
                </button>
              </div>
            )}

            {/* Create form */}
            {modal === 'create' && (
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Table Name</label>
                  <input
                    type="text"
                    value={createForm.name}
                    onChange={(e) => setCreateForm(f => ({ ...f, name: e.target.value }))}
                    required maxLength={30} placeholder="My Poker Table"
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-300">Small Blind</label>
                    <input type="number" value={createForm.smallBlind}
                      onChange={(e) => setCreateForm(f => ({ ...f, smallBlind: +e.target.value }))}
                      min={1} max={500} required
                      className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-300">Big Blind</label>
                    <input type="number" value={createForm.bigBlind}
                      onChange={(e) => setCreateForm(f => ({ ...f, bigBlind: +e.target.value }))}
                      min={2} max={1000} required
                      className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Max Players</label>
                  <select value={createForm.maxPlayers}
                    onChange={(e) => setCreateForm(f => ({ ...f, maxPlayers: +e.target.value }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors">
                    {[2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>{n} players</option>)}
                  </select>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors mt-1">
                  {loading ? 'Creating…' : 'Create Table'}
                </button>
              </form>
            )}

            {/* Join form */}
            {modal === 'join' && (
              <form onSubmit={handleJoin} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Room Code</label>
                  <input type="text" value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                    required placeholder="ABCDEF" maxLength={6}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 text-center text-xl tracking-[0.5em] font-mono focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors uppercase" />
                  <p className="text-xs text-slate-600 text-center">6 characters</p>
                </div>
                <button type="submit" disabled={loading || joinCode.length !== 6}
                  className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors">
                  {loading ? 'Joining…' : 'Join Table'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RoomCard({ room, myUsername, onJoin }: {
  room: RoomListing; myUsername: string; onJoin: (code: string) => void;
}) {
  const isPlaying = room.status === 'PLAYING';
  const isFull = room.playerCount >= room.maxPlayers;
  const isHost = room.hostUsername === myUsername;

  return (
    <div className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4 flex flex-col gap-3 hover:border-green-900/60 transition-colors">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-white font-semibold text-sm truncate">{room.name}</p>
          <p className="text-slate-500 text-xs font-mono mt-0.5">{room.code}</p>
        </div>
        <span className={['shrink-0 text-xs font-medium px-2 py-0.5 rounded-full',
          isPlaying
            ? 'bg-blue-900/50 border border-blue-700/40 text-blue-300'
            : 'bg-green-900/50 border border-green-700/40 text-green-300',
        ].join(' ')}>
          {isPlaying ? 'Playing' : 'Waiting'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Blinds" value={`${room.smallBlind}/${room.bigBlind}`} />
        <Stat label="Players" value={`${room.playerCount}/${room.maxPlayers}`} />
        <Stat label="Host" value={room.hostUsername} truncate />
      </div>

      <button onClick={() => onJoin(room.code)} disabled={isPlaying || isFull}
        className={['w-full py-2 rounded-lg text-sm font-semibold transition-colors',
          isPlaying || isFull
            ? 'bg-[#101e13] border border-[#1a3320] text-slate-600 cursor-not-allowed'
            : isHost
            ? 'bg-[#101e13] border border-green-800/50 text-green-400 hover:bg-green-900/20'
            : 'bg-green-800 hover:bg-green-700 active:bg-green-900 text-white',
        ].join(' ')}>
        {isPlaying ? 'In Progress' : isFull ? 'Full' : isHost ? 'Back to Table' : 'Join Table'}
      </button>
    </div>
  );
}

function Stat({ label, value, truncate }: { label: string; value: string; truncate?: boolean }) {
  return (
    <div className="bg-[#060d08] rounded-lg px-2 py-1.5">
      <p className="text-slate-600 text-[10px] mb-0.5">{label}</p>
      <p className={`text-slate-300 text-xs font-medium ${truncate ? 'truncate' : ''}`}>{value}</p>
    </div>
  );
}
