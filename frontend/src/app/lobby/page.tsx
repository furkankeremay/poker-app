'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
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
  return Array.isArray(msg) ? msg[0] : (msg ?? 'Bir şeyler ters gitti');
}

export default function LobbyPage() {
  const router = useRouter();
  const { user, token, logout, setAuth } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  const [modal, setModal] = useState<'create' | 'avatar' | 'bonus' | null>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(DEFAULT_CREATE);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [buyingChips, setBuyingChips] = useState(false);

  const [pendingAvatar, setPendingAvatar] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);

  const [bonusPhrase, setBonusPhrase] = useState('');
  const [bonusResult, setBonusResult] = useState<'idle' | 'success' | 'wrong' | 'used'>('idle');

  interface BotKickModal { roomId: string; roomName: string; bots: Array<{ userId: string; username: string }>; }
  const [botKickModal, setBotKickModal] = useState<BotKickModal | null>(null);
  const [kickingBotId, setKickingBotId] = useState<string | null>(null);
  const [claimingBonus, setClaimingBonus] = useState(false);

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

  const isAdmin = user.isAdmin === true;
  const currentAvatar = user.avatar ?? '🦁';

  function openAvatarModal() {
    setPendingAvatar(currentAvatar);
    setModal('avatar');
  }

  function closeModal() {
    setModal(null);
    setError('');
    setCreateForm(DEFAULT_CREATE);
    setBonusPhrase('');
    setBonusResult('idle');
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

  async function handleDelete(code: string) {
    if (!confirm(`${code} masasını sil? Oyuncuların çipleri iade edilecek.`)) return;
    setDeletingCode(code);
    try {
      await api.delete(`/rooms/${code}`);
      setRooms(prev => prev.filter(r => r.code !== code));
    } catch (err) {
      alert(extractErrMsg(err));
    } finally {
      setDeletingCode(null);
    }
  }

  async function handleOpenBotKick(room: RoomListing) {
    try {
      const { data } = await api.get<{
        roomPlayers: Array<{ user: { id: string; username: string } }>;
      }>(`/rooms/${room.code}`);
      const bots = data.roomPlayers
        .filter(p => p.user.username.startsWith('Bot_'))
        .map(p => ({ userId: p.user.id, username: p.user.username }));
      if (bots.length === 0) { alert('Bu masada bot yok.'); return; }
      setBotKickModal({ roomId: room.id, roomName: room.name, bots });
    } catch (err) { alert(extractErrMsg(err)); }
  }

  async function handleKickBot(userId: string) {
    if (!botKickModal) return;
    setKickingBotId(userId);
    try {
      await api.delete(`/rooms/${botKickModal.roomId}/kick-bot/${userId}`);
      const remaining = botKickModal.bots.filter(b => b.userId !== userId);
      if (remaining.length === 0) setBotKickModal(null);
      else setBotKickModal(prev => prev ? { ...prev, bots: remaining } : null);
      await fetchRooms();
    } catch (err) { alert(extractErrMsg(err)); }
    finally { setKickingBotId(null); }
  }

  async function handleBuyChips() {
    setBuyingChips(true);
    try {
      const { data } = await api.post<{ chipBalance: number }>('/user/buy-chips');
      setStats(prev => prev ? { ...prev, chipBalance: data.chipBalance } : null);
    } catch (err) { alert(extractErrMsg(err)); } finally { setBuyingChips(false); }
  }

  async function handleBonusChips() {
    setClaimingBonus(true);
    try {
      const { data } = await api.post<{ chipBalance: number }>('/user/bonus-chips', { phrase: bonusPhrase });
      setStats(prev => prev ? { ...prev, chipBalance: data.chipBalance } : null);
      setBonusResult('success');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg === 'ALREADY_CLAIMED') setBonusResult('used');
      else setBonusResult('wrong');
    } finally {
      setClaimingBonus(false);
    }
  }

  const canBuyChips = (stats?.chipBalance ?? user.chipBalance) < 500;

  return (
    <div className="min-h-screen bg-[#060d08] flex flex-col">

      {/* Header */}
      <header className="bg-[#0d1a10] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
            <Image src="/logo-transparent.png" alt="91 Poker" width={40} height={40} />
            <span className="text-white font-bold text-lg">91 Poker</span>
          </Link>
          {isAdmin && (
            <span className="text-xs bg-amber-900/40 border border-amber-700/40 text-amber-400 px-2 py-0.5 rounded-full font-medium">
              Admin
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-1.5">
            <span className="text-yellow-500 text-sm">🪙</span>
            <span className="text-yellow-400 font-semibold text-sm">
              {(stats?.chipBalance ?? user.chipBalance).toLocaleString()}
            </span>
            <button
              onClick={() => setModal('bonus')}
              title="Ücretsiz çip al"
              className="ml-1 text-yellow-600 hover:text-yellow-400 text-sm font-bold leading-none transition-colors"
            >
              +
            </button>
          </div>
          <button
            onClick={openAvatarModal}
            title="Avatarı değiştir"
            className="text-xl leading-none hover:scale-110 active:scale-95 transition-transform"
          >
            {currentAvatar}
          </button>
          <span className="text-slate-400 text-sm hidden sm:block">{user.username}</span>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            Çıkış
          </button>
        </div>
      </header>

      {/* Action bar — admin only */}
      {isAdmin && (
        <div className="bg-[#0a150c] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex gap-3">
          <button
            onClick={() => setModal('create')}
            className="flex items-center gap-2 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
          >
            <span>+</span> Masa Oluştur
          </button>
        </div>
      )}

      {/* Main layout */}
      <main className="flex-1 flex gap-0 overflow-hidden">

        {/* Active Tables */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-white font-bold text-base">
              Aktif Masalar
              {rooms.length > 0 && (
                <span className="ml-2 text-xs font-normal text-slate-500">
                  ({rooms.length} masa)
                </span>
              )}
            </h2>
            <div className="text-slate-600 text-xs">
              {roomsLoading ? 'Yenileniyor…' : 'Otomatik yenileme 5s'}
            </div>
          </div>

          {rooms.length === 0 && !roomsLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="text-5xl mb-4 opacity-30 select-none">♠ ♥ ♦ ♣</div>
              <p className="text-slate-500 text-sm">Şu an aktif masa yok.</p>
              {isAdmin && <p className="text-slate-600 text-xs mt-1">Yukarıdan bir tane oluşturun!</p>}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {rooms.map(room => (
                <RoomCard
                  key={room.id}
                  room={room}
                  isAdmin={isAdmin}
                  deleting={deletingCode === room.code}
                  onView={() => router.push(`/room/${room.code}/game`)}
                  onDelete={() => handleDelete(room.code)}
                  onKickBot={() => handleOpenBotKick(room)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Stats sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 border-l border-[#1a3320] bg-[#0a150c] p-4 gap-4">
          <h2 className="text-white font-bold text-base">İstatistiklerim</h2>

          <div className="bg-[#101e13] border border-[#1a3320] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={openAvatarModal}
                title="Avatarı değiştir"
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
                  Avatarı değiştir
                </button>
              </div>
            </div>

            <div>
              <p className="text-slate-500 text-xs mb-0.5">Çip Bakiyesi</p>
              <div className="flex items-center gap-2">
                <p className="text-yellow-400 font-bold text-lg">
                  🪙 {(stats?.chipBalance ?? user.chipBalance).toLocaleString()}
                </p>
                <button
                  onClick={() => setModal('bonus')}
                  title="Ücretsiz çip al"
                  className="text-yellow-600 hover:text-yellow-400 font-bold text-base leading-none transition-colors"
                >
                  +
                </button>
              </div>
            </div>
            <div>
              <p className="text-slate-500 text-xs mb-0.5">Oynanan Eller</p>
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
            {buyingChips ? 'Çip ekleniyor…' : canBuyChips ? '+ 1.000 Ücretsiz Çip Al' : 'Bakiye Yeterli'}
          </button>
          {canBuyChips && (
            <p className="text-slate-600 text-xs text-center -mt-2">500&apos;in altındaki bakiyelerde kullanılabilir</p>
          )}

          <div className="mt-auto pt-4 border-t border-[#1a3320]">
            <p className="text-slate-600 text-xs text-center">Texas Hold&apos;em Poker</p>
          </div>
        </aside>
      </main>

      {/* ── Modals ── */}
      {modal && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 sm:p-7 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-white font-bold text-lg">
                {modal === 'create' ? 'Masa Oluştur' : 'Avatar Seç'}
              </h3>
              <button onClick={closeModal} className="text-slate-500 hover:text-slate-300 text-xl leading-none transition-colors">✕</button>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-5">
                {error}
              </div>
            )}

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
                  {savingAvatar ? 'Kaydediliyor…' : 'Avatarı Kaydet'}
                </button>
              </div>
            )}

            {modal === 'create' && (
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Masa Adı</label>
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
                    <label className="block text-sm font-medium text-slate-300">Küçük Blind</label>
                    <input type="number" value={createForm.smallBlind}
                      onChange={(e) => setCreateForm(f => ({ ...f, smallBlind: +e.target.value }))}
                      min={1} max={500} required
                      className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-300">Büyük Blind</label>
                    <input type="number" value={createForm.bigBlind}
                      onChange={(e) => setCreateForm(f => ({ ...f, bigBlind: +e.target.value }))}
                      min={2} max={1000} required
                      className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Maksimum Oyuncu</label>
                  <select value={createForm.maxPlayers}
                    onChange={(e) => setCreateForm(f => ({ ...f, maxPlayers: +e.target.value }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors">
                    {[2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>{n} oyuncu</option>)}
                  </select>
                </div>
                <button type="submit" disabled={loading}
                  className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors mt-1">
                  {loading ? 'Oluşturuluyor…' : 'Masa Oluştur'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ── Bonus çip modal ── */}
      {modal === 'bonus' && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 sm:p-7 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-white font-bold text-lg">Ücretsiz Çip Al</h3>
              <button onClick={closeModal} className="text-slate-500 hover:text-slate-300 text-xl leading-none transition-colors">✕</button>
            </div>

            {bonusResult === 'idle' && (
              <>
                <p className="text-slate-400 text-sm mb-4">
                  &quot;Furkanın taşşaklarını yalıyayım&quot; yazarsan çip hediyeni alabilirsin!
                </p>
                <div className="space-y-3">
                  <input
                    type="text"
                    value={bonusPhrase}
                    onChange={(e) => setBonusPhrase(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void handleBonusChips(); }}
                    autoFocus
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-yellow-600 focus:ring-1 focus:ring-yellow-600 transition-colors"
                  />
                  <button
                    onClick={() => void handleBonusChips()}
                    disabled={claimingBonus || bonusPhrase.trim() === ''}
                    className="w-full bg-yellow-700 hover:bg-yellow-600 active:bg-yellow-800 disabled:bg-yellow-900/40 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors"
                  >
                    {claimingBonus ? 'Kontrol ediliyor…' : 'Gönder'}
                  </button>
                </div>
              </>
            )}

            {bonusResult === 'success' && (
              <div className="text-center py-4 space-y-2">
                <p className="text-2xl">🎉</p>
                <p className="text-green-400 font-semibold">Tebrikler! 1000 çip kazandın!</p>
                <button onClick={closeModal} className="mt-3 text-slate-400 hover:text-slate-200 text-sm transition-colors">Kapat</button>
              </div>
            )}

            {bonusResult === 'wrong' && (
              <div className="space-y-3">
                <p className="text-slate-400 text-sm mb-1">
                  &quot;Furkanın taşşaklarını yalıyayım&quot; yazarsan çip hediyeni alabilirsin!
                </p>
                <p className="text-red-400 text-sm font-medium">Yanlış! Tekrar dene.</p>
                <input
                  type="text"
                  value={bonusPhrase}
                  onChange={(e) => setBonusPhrase(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleBonusChips(); }}
                  autoFocus
                  className="w-full bg-[#101e13] border border-red-900/50 rounded-lg px-4 py-3 text-slate-100 focus:outline-none focus:border-yellow-600 focus:ring-1 focus:ring-yellow-600 transition-colors"
                />
                <button
                  onClick={() => void handleBonusChips()}
                  disabled={claimingBonus || bonusPhrase.trim() === ''}
                  className="w-full bg-yellow-700 hover:bg-yellow-600 active:bg-yellow-800 disabled:bg-yellow-900/40 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors"
                >
                  {claimingBonus ? 'Kontrol ediliyor…' : 'Gönder'}
                </button>
              </div>
            )}

            {bonusResult === 'used' && (
              <div className="text-center py-4 space-y-2">
                <p className="text-2xl">⏳</p>
                <p className="text-yellow-400 font-semibold">Bugün zaten aldın! Yarın tekrar gel.</p>
                <button onClick={closeModal} className="mt-3 text-slate-400 hover:text-slate-200 text-sm transition-colors">Kapat</button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* ── Bot kick modal ── */}
      {botKickModal && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) setBotKickModal(null); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-white font-bold text-base">Botu Masadan Kaldır</h3>
                <p className="text-slate-500 text-xs mt-0.5">{botKickModal.roomName}</p>
              </div>
              <button onClick={() => setBotKickModal(null)} className="text-slate-500 hover:text-slate-300 text-xl leading-none transition-colors">✕</button>
            </div>
            <div className="space-y-2">
              {botKickModal.bots.map(bot => (
                <div key={bot.userId} className="flex items-center justify-between bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3">
                  <span className="text-slate-300 text-sm font-mono">{bot.username}</span>
                  <button
                    onClick={() => void handleKickBot(bot.userId)}
                    disabled={kickingBotId === bot.userId}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-red-900/50 hover:bg-red-800/70 border border-red-800/50 text-red-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {kickingBotId === bot.userId ? '…' : 'Kaldır'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RoomCard({ room, isAdmin, deleting, onView, onDelete, onKickBot }: {
  room: RoomListing;
  isAdmin: boolean;
  deleting: boolean;
  onView: () => void;
  onDelete: () => void;
  onKickBot: () => void;
}) {
  const isPlaying = room.status === 'PLAYING';
  const isFull = room.playerCount >= room.maxPlayers;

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
          {isPlaying ? 'Oynuyor' : 'Bekliyor'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Blind" value={`${room.smallBlind}/${room.bigBlind}`} />
        <Stat label="Oyuncular" value={`${room.playerCount}/${room.maxPlayers}`} />
        <Stat label="Buy-in" value={`${room.bigBlind * 20}–${room.bigBlind * 100}`} />
      </div>

      <div className="flex gap-2">
        <button
          onClick={onView}
          className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors bg-green-800 hover:bg-green-700 active:bg-green-900 text-white"
        >
          Masayı Aç
        </button>
        {isAdmin && (
          <button
            onClick={onKickBot}
            title="Botu kaldır"
            className="px-3 py-2 rounded-lg text-xs font-semibold text-amber-400 hover:text-amber-300 bg-amber-950/30 hover:bg-amber-950/60 border border-amber-900/40 transition-colors whitespace-nowrap"
          >
            🤖 Kick
          </button>
        )}
        {isAdmin && (
          <button
            onClick={onDelete}
            disabled={deleting}
            title="Masayı sil"
            className="px-3 py-2 rounded-lg text-sm text-red-500 hover:text-red-400 bg-red-950/30 hover:bg-red-950/60 border border-red-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {deleting ? '…' : '🗑'}
          </button>
        )}
      </div>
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
