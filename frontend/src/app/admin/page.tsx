'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Stats {
  userCount: number;
  activeRooms: number;
  activeTournaments: number;
  totalChipsInCirculation: number;
  handsDealt: number;
}

interface AdminUser {
  id: string;
  username: string;
  email: string;
  avatar: string;
  chipBalance: number;
  isAdmin: boolean;
  createdAt: string;
  handsPlayed: number;
  winCount: number;
  achievementCount: number;
  isBot: boolean;
}

interface UserPage {
  users: AdminUser[];
  total: number;
  page: number;
  pages: number;
}

interface AdminRoom {
  id: string;
  code: string;
  name: string;
  status: string;
  host: string;
  playerCount: number;
  maxPlayers: number;
  smallBlind: number;
  bigBlind: number;
  gameType: string;
  players: { userId: string; username: string; avatar: string; chips: number; seat: number }[];
}

interface AdminTournament {
  id: string;
  name: string;
  status: string;
  buyIn: number;
  prizePool: number;
  registeredCount: number;
  maxPlayers: number;
  startTime: string;
  gameType: string;
  tournamentType: string;
  roomCode: string | null;
}

interface LogEntry {
  id: string;
  handNumber: number;
  roomCode: string;
  pot: number;
  winnerNames: string[];
  createdAt: string;
}

type Tab = 'overview' | 'users' | 'rooms' | 'tournaments' | 'logs';

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  PLAYING: 'text-green-400',
  WAITING: 'text-slate-400',
  registering: 'text-blue-400',
  running: 'text-green-400',
  finished: 'text-slate-500',
};

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4">
      <p className="text-slate-500 text-xs mb-1">{label}</p>
      <p className="text-white font-bold text-xl">{typeof value === 'number' ? value.toLocaleString() : value}</p>
      {sub && <p className="text-slate-600 text-xs mt-0.5">{sub}</p>}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function AdminPage() {
  const router = useRouter();
  const { user, token } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('overview');

  // Data
  const [stats, setStats] = useState<Stats | null>(null);
  const [userPage, setUserPage] = useState<UserPage | null>(null);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [tournaments, setTournaments] = useState<AdminTournament[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Loading/error
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // User tab state
  const [userSearch, setUserSearch] = useState('');
  const [userPageNum, setUserPageNum] = useState(1);
  const [chipDeltas, setChipDeltas] = useState<Record<string, string>>({});
  const [expandedUser, setExpandedUser] = useState<string | null>(null);

  // Room tab state
  const [expandedRoom, setExpandedRoom] = useState<string | null>(null);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (mounted && !token) { router.replace('/login'); return; }
    if (mounted && token && user && !user.isAdmin) { router.replace('/lobby'); }
  }, [mounted, token, user, router]);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const fetchStats = useCallback(async () => {
    const { data } = await api.get<Stats>('/admin/stats');
    setStats(data);
  }, []);

  const fetchUsers = useCallback(async (search = '', page = 1) => {
    const { data } = await api.get<UserPage>('/admin/users', { params: { search, page, limit: 20 } });
    setUserPage(data);
  }, []);

  const fetchRooms = useCallback(async () => {
    const { data } = await api.get<AdminRoom[]>('/admin/rooms');
    setRooms(data);
  }, []);

  const fetchTournaments = useCallback(async () => {
    const { data } = await api.get<AdminTournament[]>('/admin/tournaments');
    setTournaments(data);
  }, []);

  const fetchLogs = useCallback(async () => {
    const { data } = await api.get<LogEntry[]>('/admin/logs');
    setLogs(data);
  }, []);

  useEffect(() => {
    if (!token || !user?.isAdmin) return;
    setLoading(true);
    setError('');
    const tasks: Promise<unknown>[] = [fetchStats()];
    if (activeTab === 'users') tasks.push(fetchUsers(userSearch, userPageNum));
    if (activeTab === 'rooms') tasks.push(fetchRooms());
    if (activeTab === 'tournaments') tasks.push(fetchTournaments());
    if (activeTab === 'logs') tasks.push(fetchLogs());
    Promise.all(tasks)
      .catch(() => setError('Veri yüklenemedi'))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, token]);

  const handleUserSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchUsers(userSearch, 1);
    setUserPageNum(1);
  };

  async function handleAdjustChips(userId: string) {
    const raw = chipDeltas[userId];
    const delta = parseInt(raw ?? '', 10);
    if (isNaN(delta) || delta === 0) return;
    try {
      const { data } = await api.patch<{ username: string; chipBalance: number }>(`/admin/users/${userId}/chips`, { delta });
      showToast(`${data.username}: ${delta > 0 ? '+' : ''}${delta} çip uygulandı → ${data.chipBalance.toLocaleString()}`);
      setChipDeltas(d => ({ ...d, [userId]: '' }));
      void fetchUsers(userSearch, userPageNum);
    } catch { setError('Çip ayarlaması başarısız'); }
  }

  async function handleToggleAdmin(userId: string) {
    try {
      const { data } = await api.patch<{ username: string; isAdmin: boolean }>(`/admin/users/${userId}/admin`);
      showToast(`${data.username}: admin=${data.isAdmin}`);
      void fetchUsers(userSearch, userPageNum);
    } catch { setError('Admin durumu değiştirilemedi'); }
  }

  async function handleCloseRoom(code: string) {
    if (!confirm(`${code} masasını kapat? Çipler iade edilecek.`)) return;
    try {
      await api.delete(`/admin/rooms/${code}`);
      showToast(`${code} masası kapatıldı`);
      void fetchRooms();
    } catch { setError('Masa kapatılamadı'); }
  }

  async function handleCancelTournament(id: string, name: string) {
    if (!confirm(`"${name}" turnuvasını iptal et? Buy-in'ler iade edilecek.`)) return;
    try {
      const { data } = await api.delete<{ refunded: number }>(`/admin/tournaments/${id}`);
      showToast(`Turnuva iptal edildi, ${data.refunded} oyuncuya iade yapıldı`);
      void fetchTournaments();
    } catch { setError('Turnuva iptal edilemedi'); }
  }

  if (!mounted || !user) return null;
  if (!user.isAdmin) return null;

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Genel Bakış' },
    { id: 'users', label: 'Kullanıcılar' },
    { id: 'rooms', label: 'Masalar' },
    { id: 'tournaments', label: 'Turnuvalar' },
    { id: 'logs', label: 'Aktivite Logu' },
  ];

  return (
    <div className="min-h-screen bg-[#060d08] text-white">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-[#060d08]/95 backdrop-blur-sm border-b border-[#1a3320] px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push('/lobby')} className="text-slate-400 hover:text-slate-200 text-sm">← Lobi</button>
          <span className="text-slate-600">|</span>
          <h1 className="text-red-400 font-bold text-lg">⚙ Admin Paneli</h1>
        </div>
        <span className="text-slate-500 text-xs">{user.username}</span>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-green-900/90 border border-green-700/60 text-green-300 text-sm px-4 py-2 rounded-xl shadow-xl">
          {toast}
        </div>
      )}
      {error && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-red-900/90 border border-red-700/60 text-red-300 text-sm px-4 py-2 rounded-xl shadow-xl"
          onClick={() => setError('')}>
          {error}
        </div>
      )}

      <main className="max-w-5xl mx-auto px-4 py-5 space-y-5">
        {/* Tab bar */}
        <div className="overflow-x-auto pb-1 -mx-1 px-1">
          <div className="flex gap-1 bg-[#0d1a10] border border-[#1a3320] rounded-xl p-1 w-max min-w-full sm:w-fit">
            {tabs.map(t => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={[
                  'px-3 sm:px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap',
                  activeTab === t.id ? 'bg-red-900/70 text-red-300' : 'text-slate-400 hover:text-slate-200',
                ].join(' ')}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="flex justify-center py-8">
            <div className="w-6 h-6 border-2 border-red-600 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* ── Overview ─────────────────────────────────────────────────────── */}
        {activeTab === 'overview' && stats && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label="Toplam Kullanıcı" value={stats.userCount} sub="botlar hariç" />
              <StatCard label="Aktif Masalar" value={stats.activeRooms} />
              <StatCard label="Aktif Turnuvalar" value={stats.activeTournaments} />
              <StatCard label="Toplam Çip (Dolaşımda)" value={`🪙 ${stats.totalChipsInCirculation.toLocaleString()}`} />
              <StatCard label="Oynanan El" value={stats.handsDealt} sub="tüm zamanlar" />
            </div>
            <div className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4 text-center">
              <p className="text-slate-500 text-sm">
                Yönetmek istediğiniz bölümü üstteki sekmelerden seçin.
              </p>
            </div>
          </div>
        )}

        {/* ── Users ────────────────────────────────────────────────────────── */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <form onSubmit={handleUserSearch} className="flex gap-2">
              <input
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Kullanıcı adı veya e-posta ara…"
                className="flex-1 bg-[#0d1a10] border border-[#1a3320] focus:border-red-700/50 rounded-xl px-3 py-2 text-white text-sm outline-none"
              />
              <button type="submit" className="bg-red-900/60 hover:bg-red-800/60 text-red-300 font-semibold px-4 py-2 rounded-xl text-sm transition-colors">
                Ara
              </button>
            </form>

            {userPage && (
              <>
                <p className="text-slate-500 text-xs">{userPage.total} kullanıcı · Sayfa {userPage.page}/{userPage.pages}</p>
                <div className="space-y-2">
                  {userPage.users.map(u => (
                    <div key={u.id} className={`bg-[#0d1a10] border rounded-xl overflow-hidden transition-colors ${u.isBot ? 'border-slate-800/50 opacity-60' : 'border-[#1a3320]'}`}>
                      <div
                        className="px-4 py-3 flex items-center gap-3 cursor-pointer"
                        onClick={() => setExpandedUser(expandedUser === u.id ? null : u.id)}
                      >
                        <span className="text-2xl shrink-0">{u.avatar}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-white font-semibold text-sm truncate">{u.username}</p>
                            {u.isAdmin && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-900/50 border border-red-700/50 text-red-300">Admin</span>}
                            {u.isBot && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">Bot</span>}
                          </div>
                          <p className="text-slate-500 text-xs truncate">{u.email}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-yellow-400 font-bold text-sm">🪙 {u.chipBalance.toLocaleString()}</p>
                          <p className="text-slate-600 text-xs">{u.handsPlayed} el</p>
                        </div>
                        <span className="text-slate-600 text-xs ml-1">{expandedUser === u.id ? '▲' : '▼'}</span>
                      </div>

                      {expandedUser === u.id && !u.isBot && (
                        <div className="border-t border-[#1a3320] px-4 py-3 space-y-3 bg-[#080f09]">
                          {/* Chip adjustment */}
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              placeholder="Çip delta (örn. +500 veya -200)"
                              value={chipDeltas[u.id] ?? ''}
                              onChange={e => setChipDeltas(d => ({ ...d, [u.id]: e.target.value }))}
                              className="flex-1 bg-[#0d1a10] border border-[#1a3320] rounded-lg px-3 py-1.5 text-white text-sm outline-none"
                            />
                            <button
                              onClick={() => void handleAdjustChips(u.id)}
                              className="bg-yellow-900/50 hover:bg-yellow-800/60 text-yellow-300 font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors"
                            >
                              Uygula
                            </button>
                          </div>
                          {/* Admin toggle */}
                          <button
                            onClick={() => void handleToggleAdmin(u.id)}
                            className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
                          >
                            {u.isAdmin ? '🔓 Admin yetkisini al' : '🔐 Admin yap'}
                          </button>
                          <p className="text-slate-600 text-xs">
                            Kayıt: {new Date(u.createdAt).toLocaleDateString('tr-TR')} ·{' '}
                            {u.winCount}/{u.handsPlayed} galibiyet · {u.achievementCount} başarım
                          </p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Pagination */}
                {userPage.pages > 1 && (
                  <div className="flex items-center justify-center gap-2">
                    <button
                      disabled={userPage.page === 1}
                      onClick={() => { const p = userPageNum - 1; setUserPageNum(p); void fetchUsers(userSearch, p); }}
                      className="text-sm text-slate-400 hover:text-slate-200 disabled:opacity-30 transition-colors"
                    >
                      ← Önceki
                    </button>
                    <span className="text-slate-500 text-sm">{userPage.page} / {userPage.pages}</span>
                    <button
                      disabled={userPage.page === userPage.pages}
                      onClick={() => { const p = userPageNum + 1; setUserPageNum(p); void fetchUsers(userSearch, p); }}
                      className="text-sm text-slate-400 hover:text-slate-200 disabled:opacity-30 transition-colors"
                    >
                      Sonraki →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ── Rooms ────────────────────────────────────────────────────────── */}
        {activeTab === 'rooms' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-slate-500 text-xs">{rooms.length} aktif masa</p>
              <button onClick={() => void fetchRooms()} className="text-xs text-slate-500 hover:text-slate-300 transition-colors">↻ Yenile</button>
            </div>
            {rooms.length === 0 && !loading && (
              <div className="text-center py-12 text-slate-500 text-sm">Aktif masa yok.</div>
            )}
            {rooms.map(r => (
              <div key={r.id} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl overflow-hidden">
                <div
                  className="px-4 py-3 flex items-center gap-3 cursor-pointer"
                  onClick={() => setExpandedRoom(expandedRoom === r.id ? null : r.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-white font-semibold text-sm">{r.name}</p>
                      <span className="font-mono text-xs text-slate-500">{r.code}</span>
                      <span className={`text-xs font-semibold ${STATUS_COLORS[r.status] ?? 'text-slate-400'}`}>{r.status}</span>
                    </div>
                    <p className="text-slate-500 text-xs">
                      Host: {r.host} · {r.playerCount}/{r.maxPlayers} oyuncu · {r.smallBlind}/{r.bigBlind} blinds · {r.gameType}
                    </p>
                  </div>
                  <button
                    onClick={e => { e.stopPropagation(); void handleCloseRoom(r.code); }}
                    className="text-xs text-red-500 hover:text-red-400 font-semibold transition-colors shrink-0"
                  >
                    Kapat
                  </button>
                  <span className="text-slate-600 text-xs">{expandedRoom === r.id ? '▲' : '▼'}</span>
                </div>
                {expandedRoom === r.id && r.players.length > 0 && (
                  <div className="border-t border-[#1a3320] px-4 py-3 bg-[#080f09]">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {r.players.map(p => (
                        <div key={p.userId} className="flex items-center gap-2 text-xs">
                          <span>{p.avatar}</span>
                          <span className="text-slate-300 truncate">{p.username}</span>
                          <span className="text-yellow-500 ml-auto shrink-0">{p.chips.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Tournaments ──────────────────────────────────────────────────── */}
        {activeTab === 'tournaments' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-slate-500 text-xs">{tournaments.length} turnuva</p>
              <button onClick={() => void fetchTournaments()} className="text-xs text-slate-500 hover:text-slate-300 transition-colors">↻ Yenile</button>
            </div>
            {tournaments.length === 0 && !loading && (
              <div className="text-center py-12 text-slate-500 text-sm">Turnuva yok.</div>
            )}
            {tournaments.map(t => (
              <div key={t.id} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-white font-semibold text-sm truncate">{t.name}</p>
                    <span className={`text-xs font-semibold ${STATUS_COLORS[t.status] ?? 'text-slate-400'}`}>{t.status}</span>
                  </div>
                  <p className="text-slate-500 text-xs">
                    Buy-in: {t.buyIn} · Pool: {t.prizePool.toLocaleString()} · {t.registeredCount}/{t.maxPlayers} · {new Date(t.startTime).toLocaleString('tr-TR')}
                    {t.roomCode && <span className="ml-1 font-mono text-slate-600">[{t.roomCode}]</span>}
                  </p>
                </div>
                {t.status !== 'finished' && (
                  <button
                    onClick={() => void handleCancelTournament(t.id, t.name)}
                    className="text-xs text-red-500 hover:text-red-400 font-semibold transition-colors shrink-0"
                  >
                    İptal
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Activity Log ─────────────────────────────────────────────────── */}
        {activeTab === 'logs' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-slate-500 text-xs">Son 30 el</p>
              <button onClick={() => void fetchLogs()} className="text-xs text-slate-500 hover:text-slate-300 transition-colors">↻ Yenile</button>
            </div>
            {logs.length === 0 && !loading && (
              <div className="text-center py-12 text-slate-500 text-sm">Log yok.</div>
            )}
            <div className="space-y-1.5">
              {logs.map(l => (
                <div key={l.id} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl px-4 py-2.5 flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-slate-300 text-xs">
                      <span className="font-mono text-slate-500">{l.roomCode}</span>
                      {' '}·{' '}
                      El #{l.handNumber}
                      {l.winnerNames.length > 0 && (
                        <span className="text-green-400 ml-2">Kazanan: {l.winnerNames.join(', ')}</span>
                      )}
                    </p>
                    <p className="text-slate-600 text-xs">{new Date(l.createdAt).toLocaleString('tr-TR')}</p>
                  </div>
                  <p className="text-yellow-500 font-mono text-xs shrink-0">{l.pot.toLocaleString()} 🪙</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
