'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';
import { useLang } from '@/lib/i18n';

const AVATARS = [
  '🦁', '🐯', '🦊', '🐺', '🦝', '🐻',
  '🦈', '🐲', '👽', '🤖', '💀', '🎭',
];

interface FriendEntry { id: string; username: string; avatar: string; friendshipId: string }

interface CreateForm {
  name: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
  gameType: 'holdem' | 'omaha';
  speed: 'normal' | 'fast' | 'turbo';
}

interface RoomListing {
  id: string;
  code: string;
  name: string;
  status: 'WAITING' | 'PLAYING';
  gameType: string;
  speed?: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
  playerCount: number;
  hostUsername: string;
  isSeatedHere: boolean;
  waitingCount?: number;
}

interface UserStats {
  username: string;
  chipBalance: number;
  handsPlayed: number;
  vpip: number;
  pfr: number;
  winRate: number;
  totalWon: number;
  totalLost: number;
  biggestPot: number;
  xp: number;
  level: number;
}

function getLevelBadge(level: number): string {
  if (level >= 10) return '💎';
  if (level >= 7) return '🥇';
  if (level >= 4) return '🥈';
  return '🥉';
}

interface UserAchievement {
  type: string;
  awardedAt: string;
  label: string;
  icon: string;
  description: string;
}

interface SpinGoSlot {
  buyIn: number;
  playerCount: number;
  spinGoId: string | null;
}

interface SpinGoReveal {
  spinGoId: string;
  multiplier: number;
  prizePool: number;
  buyIn: number;
  phase: 'spinning' | 'result';
  roomCode: string | null;
}

interface Tournament {
  id: string;
  name: string;
  gameType: string;
  tournamentType: string;
  status: string;
  buyIn: number;
  startingChips: number;
  maxPlayers: number;
  minPlayers: number;
  registeredCount: number;
  startTime: string;
  lateRegEndTime?: string | null;
  rebuyAllowed: boolean;
  rebuyChips: number;
  rebuyCount: number;
  rebuyDeadlineHand?: number;
  addonAllowed?: boolean;
  addonChips?: number;
  roomCode?: string;
  prizePool: number;
  isRegistered: boolean;
  prizePercentages: number[];
}

interface RoomFilters {
  stake: 'all' | 'low' | 'medium' | 'high';
  players: 'all' | 'empty' | 'partial' | 'full';
  speed: 'all' | 'normal' | 'fast' | 'turbo';
  sort: 'most-players' | 'fewest-players' | 'highest-stakes' | 'lowest-stakes';
  search: string;
}

const DEFAULT_FILTERS: RoomFilters = { stake: 'all', players: 'all', speed: 'all', sort: 'most-players', search: '' };
const FILTERS_STORAGE_KEY = 'poker-room-filters';

function loadFilters(): RoomFilters {
  try {
    const saved = localStorage.getItem(FILTERS_STORAGE_KEY);
    if (saved) return { ...DEFAULT_FILTERS, ...JSON.parse(saved) as Partial<RoomFilters> };
  } catch { /* ignore */ }
  return DEFAULT_FILTERS;
}

function applyRoomFilters(rooms: RoomListing[], filters: RoomFilters): RoomListing[] {
  let result = rooms;
  if (filters.search.trim()) {
    const q = filters.search.toLowerCase();
    result = result.filter(r => r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q));
  }
  if (filters.stake !== 'all') {
    result = result.filter(r => {
      if (filters.stake === 'low') return r.bigBlind <= 20;
      if (filters.stake === 'medium') return r.bigBlind > 20 && r.bigBlind <= 100;
      return r.bigBlind > 100;
    });
  }
  if (filters.players !== 'all') {
    result = result.filter(r => {
      if (filters.players === 'empty') return r.playerCount === 0;
      if (filters.players === 'partial') return r.playerCount > 0 && r.playerCount < r.maxPlayers;
      return r.playerCount >= r.maxPlayers;
    });
  }
  if (filters.speed !== 'all') {
    result = result.filter(r => (r.speed ?? 'normal') === filters.speed);
  }
  if (filters.sort === 'most-players') result = [...result].sort((a, b) => b.playerCount - a.playerCount);
  else if (filters.sort === 'fewest-players') result = [...result].sort((a, b) => a.playerCount - b.playerCount);
  else if (filters.sort === 'highest-stakes') result = [...result].sort((a, b) => b.bigBlind - a.bigBlind);
  else if (filters.sort === 'lowest-stakes') result = [...result].sort((a, b) => a.bigBlind - b.bigBlind);
  return result;
}

function countActiveFilters(f: RoomFilters): number {
  let n = 0;
  if (f.stake !== 'all') n++;
  if (f.players !== 'all') n++;
  if (f.speed !== 'all') n++;
  if (f.sort !== 'most-players') n++;
  if (f.search.trim()) n++;
  return n;
}

interface CreateTournamentForm {
  name: string;
  gameType: 'holdem' | 'omaha';
  tournamentType: 'normal' | 'mystery_bounty' | 'sit_and_go';
  buyIn: number;
  startingChips: number;
  maxPlayers: number;
  minPlayers: number;
  startTime: string;
  lateRegDuration: number;
  rebuyAllowed: boolean;
  rebuyChips: number;
  rebuyCount: number;
  rebuyDeadlineHand: number;
  addonAllowed: boolean;
  addonChips: number;
}

const DEFAULT_CREATE: CreateForm = {
  name: '',
  smallBlind: 5,
  bigBlind: 10,
  maxPlayers: 6,
  speed: 'normal',
  gameType: 'holdem',
};

function defaultStartTime(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now
  d.setSeconds(0, 0);
  return d.toISOString().slice(0, 16);
}

const DEFAULT_TOURNAMENT: CreateTournamentForm = {
  name: '',
  gameType: 'holdem',
  tournamentType: 'normal',
  buyIn: 500,
  startingChips: 5000,
  maxPlayers: 9,
  minPlayers: 2,
  startTime: defaultStartTime(),
  lateRegDuration: 15,
  rebuyAllowed: false,
  rebuyChips: 2500,
  rebuyCount: 1,
  rebuyDeadlineHand: 20,
  addonAllowed: false,
  addonChips: 2500,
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
  const [lang, setLang] = useLang();

  const [modal, setModal] = useState<'create' | 'create-tournament' | 'avatar' | 'bonus' | null>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(DEFAULT_CREATE);
  const [tournamentForm, setTournamentForm] = useState<CreateTournamentForm>(DEFAULT_TOURNAMENT);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);
  const [unregisteringId, setUnregisteringId] = useState<string | null>(null);

  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'holdem' | 'omaha' | 'tournaments' | 'spinGo' | 'achievements'>('holdem');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [tournamentsLoading, setTournamentsLoading] = useState(false);
  const [registeringId, setRegisteringId] = useState<string | null>(null);
  const [tournamentFilter, setTournamentFilter] = useState<'all' | 'normal' | 'mystery_bounty' | 'sit_and_go' | 'knockout'>('all');
  const [spinGoSlots, setSpinGoSlots] = useState<SpinGoSlot[]>([]);
  const [spinGoLoading, setSpinGoLoading] = useState(false);
  const [joinedSpinGo, setJoinedSpinGo] = useState<{ spinGoId: string; buyIn: number } | null>(null);
  const [spinGoReveal, setSpinGoReveal] = useState<SpinGoReveal | null>(null);
  const spinGoPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [buyingChips, setBuyingChips] = useState(false);
  const [quickSeating, setQuickSeating] = useState(false);
  const [quickSeatError, setQuickSeatError] = useState('');
  const [achievements, setAchievements] = useState<UserAchievement[]>([]);
  const [achievementsLoading, setAchievementsLoading] = useState(false);

  const [roomFilters, setRoomFilters] = useState<RoomFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [pendingAvatar, setPendingAvatar] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);

  const [bonusPhrase, setBonusPhrase] = useState('');
  const [bonusResult, setBonusResult] = useState<'idle' | 'success' | 'wrong' | 'used'>('idle');

  const [claimingBonus, setClaimingBonus] = useState(false);

  const [dailyBonusAvailable, setDailyBonusAvailable] = useState(false);
  const [dailyBonusStreak, setDailyBonusStreak] = useState(0);
  const [showDailyBonusPopup, setShowDailyBonusPopup] = useState(false);
  const [claimingDailyBonus, setClaimingDailyBonus] = useState(false);
  const [dailyBonusResult, setDailyBonusResult] = useState<{ bonus: number; streak: number } | null>(null);

  const [notifications, setNotifications] = useState<{ id: string; type: string; message: string; read: boolean; createdAt: string }[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifications.filter(n => !n.read).length;

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [pendingReceived, setPendingReceived] = useState<FriendEntry[]>([]);
  const [friendSearch, setFriendSearch] = useState('');
  const [friendSearchResults, setFriendSearchResults] = useState<{ id: string; username: string; avatar: string }[]>([]);
  const [friendSearching, setFriendSearching] = useState(false);
  const [friendTab, setFriendTab] = useState<'list' | 'requests' | 'search'>('list');

  // Social features
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [lobbyChat, setLobbyChat] = useState<{ userId: string; username: string; avatar: string; message: string; timestamp: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [playerOfDay, setPlayerOfDay] = useState<{ userId: string; username: string; avatar: string; chipBalance: number; level: number; gain: number } | null>(null);
  const [bigHands, setBigHands] = useState<{ id: string; roomCode: string; pot: number; winnerNames: string[]; communityCards: { rank: string; suit: string }[]; bigBlind: number }[]>([]);
  const [showLobbyChat, setShowLobbyChat] = useState(false);
  const lobbyChatEndRef = useRef<HTMLDivElement | null>(null);

  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const spinGoSocketRef = useRef<Socket | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const searchParams = useSearchParams();

  useEffect(() => { setMounted(true); document.title = 'Lobi | 91 Poker'; setRoomFilters(loadFilters()); }, []);
  useEffect(() => {
    try { localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(roomFilters)); } catch { /* ignore */ }
  }, [roomFilters]);

  // Auto-select tab from query param (e.g. /lobby?tab=spinGo from "Tekrar Oyna")
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'spinGo') setActiveTab('spinGo');
  }, [searchParams]);

  useEffect(() => {
    if (mounted && !token) router.replace('/login');
  }, [mounted, token, router]);

  // Socket connection for real-time Spin & Go events
  useEffect(() => {
    if (!token || !user) return;
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:3001';
    const socket = io(backendUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    spinGoSocketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('lobby:join', { userId: user.id });
    });

    socket.on('notification:new', (notif: { id: string; type: string; message: string; read: boolean; createdAt: string }) => {
      setNotifications(prev => [notif, ...prev]);
      if (notif.type === 'friend_request' || notif.type === 'friend_accepted') {
        void fetchFriends();
      }
    });

    socket.on('spin-go:starting', (data: { spinGoId: string; multiplier: number; prizePool: number; buyIn: number }) => {
      if (spinGoPollRef.current) { clearInterval(spinGoPollRef.current); spinGoPollRef.current = null; }
      setSpinGoReveal({ spinGoId: data.spinGoId, multiplier: data.multiplier, prizePool: data.prizePool, buyIn: data.buyIn, phase: 'spinning', roomCode: null });
      setTimeout(() => setSpinGoReveal(prev => prev ? { ...prev, phase: 'result' } : null), 3000);
    });

    socket.on('spin-go:room-ready', (data: { spinGoId: string; roomCode: string }) => {
      if (spinGoPollRef.current) { clearInterval(spinGoPollRef.current); spinGoPollRef.current = null; }
      setSpinGoReveal(prev => prev ? { ...prev, roomCode: data.roomCode, phase: 'result' } : null);
      setTimeout(() => {
        setJoinedSpinGo(null);
        setSpinGoReveal(null);
        router.push(`/room/${data.roomCode}/game`);
      }, 2500);
    });

    socket.on('lobby:online-users', (users: { userId: string }[]) => {
      setOnlineUserIds(new Set(users.map(u => u.userId)));
    });

    socket.on('lobby:chat', (msg: { userId: string; username: string; avatar: string; message: string; timestamp: string }) => {
      setLobbyChat(prev => [...prev.slice(-99), msg]);
      setTimeout(() => lobbyChatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    });

    return () => { socket.disconnect(); spinGoSocketRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.id]);

  useEffect(() => {
    if (!notifOpen) return;
    function handleClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [notifOpen]);

  useEffect(() => {
    const q = friendSearch.trim();
    if (q.length < 2) { setFriendSearchResults([]); return; }
    setFriendSearching(true);
    const id = setTimeout(async () => {
      try {
        const { data } = await api.get<{ id: string; username: string; avatar: string }[]>(`/friends/search?q=${encodeURIComponent(q)}`);
        setFriendSearchResults(data);
      } catch { setFriendSearchResults([]); } finally { setFriendSearching(false); }
    }, 400);
    return () => clearTimeout(id);
  }, [friendSearch]);

  const fetchRooms = useCallback(async () => {
    setRoomsLoading(true);
    try {
      const { data } = await api.get<RoomListing[]>('/rooms');
      setRooms(data);
    } catch { /* silently ignore */ } finally {
      setRoomsLoading(false);
    }
  }, []);

  const fetchNotifications = useCallback(async () => {
    try {
      const { data } = await api.get<{ id: string; type: string; message: string; read: boolean; createdAt: string }[]>('/notifications');
      setNotifications(data);
    } catch { /* silently ignore */ }
  }, []);

  const fetchFriends = useCallback(async () => {
    try {
      const [{ data: fl }, { data: pr }] = await Promise.all([
        api.get<FriendEntry[]>('/friends'),
        api.get<FriendEntry[]>('/friends/pending/received'),
      ]);
      setFriends(fl);
      setPendingReceived(pr);
    } catch { /* silently ignore */ }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const { data } = await api.get<UserStats>('/user/stats');
      setStats(data);
      // Keep auth store in sync so landing page and other pages show current balance
      if (user && token) setAuth({ ...user, chipBalance: data.chipBalance }, token);
    } catch { /* silently ignore */ }
  }, [user, token, setAuth]);

  const fetchAchievements = useCallback(async () => {
    setAchievementsLoading(true);
    try {
      const { data } = await api.get<UserAchievement[]>('/user/achievements');
      setAchievements(data);
    } catch { /* silently ignore */ } finally {
      setAchievementsLoading(false);
    }
  }, []);

  const fetchTournaments = useCallback(async () => {
    setTournamentsLoading(true);
    try {
      const { data } = await api.get<Tournament[]>('/tournaments');
      setTournaments(data);
    } catch { /* silently ignore */ } finally {
      setTournamentsLoading(false);
    }
  }, []);

  const fetchSpinGoLobby = useCallback(async () => {
    setSpinGoLoading(true);
    try {
      const { data } = await api.get<SpinGoSlot[]>('/spin-go/lobby');
      setSpinGoSlots(data);
    } catch { /* silently ignore */ } finally {
      setSpinGoLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!mounted || !token) return;
    fetchRooms();
    fetchStats();
    fetchTournaments();
    fetchSpinGoLobby();
    fetchAchievements();
    void fetchNotifications();
    void fetchFriends();
    // Social features
    api.get<{ userId: string; username: string; avatar: string; chipBalance: number; level: number; gain: number } | null>('/user/social/player-of-day')
      .then(({ data }) => setPlayerOfDay(data))
      .catch(() => {});
    api.get<{ id: string; roomCode: string; pot: number; winnerNames: string[]; communityCards: { rank: string; suit: string }[]; bigBlind: number }[]>('/user/social/big-hands')
      .then(({ data }) => setBigHands(data))
      .catch(() => {});
    // Check daily bonus availability on mount
    api.get<{ available: boolean; streak: number }>('/user/daily-bonus')
      .then(({ data }) => {
        setDailyBonusAvailable(data.available);
        setDailyBonusStreak(data.streak);
        if (data.available) setShowDailyBonusPopup(true);
      })
      .catch(() => {});
    refreshTimerRef.current = setInterval(() => {
      void fetchRooms();
      void fetchTournaments();
      if (!joinedSpinGo) void fetchSpinGoLobby();
    }, 5000);
    return () => { if (refreshTimerRef.current) clearInterval(refreshTimerRef.current); };
  }, [mounted, token, fetchRooms, fetchStats, fetchTournaments, fetchSpinGoLobby, fetchAchievements, fetchNotifications, fetchFriends, joinedSpinGo]);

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
    setTournamentForm({ ...DEFAULT_TOURNAMENT, startTime: defaultStartTime() });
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

  function sendLobbyChat() {
    const msg = chatInput.trim();
    if (!msg || !spinGoSocketRef.current) return;
    spinGoSocketRef.current.emit('lobby:chat', { message: msg });
    setChatInput('');
  }

  function renderChatMessage(text: string) {
    const parts = text.split(/(@\w+)/g);
    return parts.map((p, i) =>
      p.startsWith('@')
        ? <span key={i} className="text-yellow-300 font-semibold">{p}</span>
        : <span key={i}>{p}</span>
    );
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

  async function handleCreateTournament(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/tournaments', tournamentForm);
      await fetchTournaments();
      closeModal();
      setActiveTab('tournaments');
    } catch (err) {
      setError(extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleUnregister(tournamentId: string) {
    if (!confirm('Turnuva kaydınızı iptal etmek istiyor musunuz? Buy-in iade edilecek.')) return;
    setUnregisteringId(tournamentId);
    try {
      await api.delete(`/tournaments/${tournamentId}/register`);
      await fetchTournaments();
      await fetchStats();
    } catch (err) {
      alert(extractErrMsg(err));
    } finally {
      setUnregisteringId(null);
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

  async function handleQuickSeat() {
    setQuickSeating(true);
    setQuickSeatError('');
    try {
      const { data } = await api.post<{ code: string; midGame: boolean }>('/rooms/quick-seat');
      router.push(`/room/${data.code}/game`);
    } catch (err) {
      const msg = extractErrMsg(err);
      setQuickSeatError(msg);
      setTimeout(() => setQuickSeatError(''), 4000);
    } finally {
      setQuickSeating(false);
    }
  }

  async function handleBuyChips() {
    setBuyingChips(true);
    try {
      const { data } = await api.post<{ chipBalance: number }>('/user/buy-chips');
      setStats(prev => prev ? { ...prev, chipBalance: data.chipBalance } : null);
    } catch (err) { alert(extractErrMsg(err)); } finally { setBuyingChips(false); }
  }

  async function handleJoinSpinGo(buyIn: number) {
    try {
      const { data } = await api.post<{ spinGoId: string; playerCount: number; status: string }>('/spin-go/join', { buyIn });
      setJoinedSpinGo({ spinGoId: data.spinGoId, buyIn });
      void fetchStats();
      // Start polling for game start
      if (spinGoPollRef.current) clearInterval(spinGoPollRef.current);
      spinGoPollRef.current = setInterval(() => void pollSpinGoStatus(data.spinGoId), 1000);
    } catch (err) {
      alert(extractErrMsg(err));
    }
  }

  async function pollSpinGoStatus(spinGoId: string) {
    try {
      const { data } = await api.get<{ status: string; multiplier: number | null; prizePool: number; roomCode: string | null; buyIn: number }>(`/spin-go/status/${spinGoId}`);
      if (data.status === 'STARTING' && data.multiplier) {
        if (spinGoPollRef.current) clearInterval(spinGoPollRef.current);
        spinGoPollRef.current = null;
        setSpinGoReveal({ spinGoId, multiplier: data.multiplier, prizePool: data.prizePool, buyIn: data.buyIn, phase: 'spinning', roomCode: null });
        // After 3.5s switch to result phase
        setTimeout(() => {
          setSpinGoReveal(prev => prev ? { ...prev, phase: 'result' } : null);
        }, 3500);
      } else if (data.status === 'PLAYING' && data.roomCode) {
        if (spinGoPollRef.current) clearInterval(spinGoPollRef.current);
        spinGoPollRef.current = null;
        setSpinGoReveal(prev => prev ? { ...prev, roomCode: data.roomCode, phase: 'result' } : null);
        setTimeout(() => {
          router.push(`/room/${data.roomCode!}/game`);
          setJoinedSpinGo(null);
          setSpinGoReveal(null);
        }, 2000);
      }
    } catch { /* ignore */ }
  }

  async function handleLeaveSpinGo() {
    if (!joinedSpinGo) return;
    try {
      await api.delete(`/spin-go/leave/${joinedSpinGo.spinGoId}`);
      if (spinGoPollRef.current) clearInterval(spinGoPollRef.current);
      spinGoPollRef.current = null;
      setJoinedSpinGo(null);
      void fetchSpinGoLobby();
      void fetchStats();
    } catch (err) {
      alert(extractErrMsg(err));
    }
  }

  async function handleClaimDailyBonus() {
    setClaimingDailyBonus(true);
    try {
      const { data } = await api.post<{ bonus: number; streak: number; chipBalance: number }>('/user/daily-bonus');
      setDailyBonusResult({ bonus: data.bonus, streak: data.streak });
      setDailyBonusStreak(data.streak);
      setDailyBonusAvailable(false);
      setStats(prev => prev ? { ...prev, chipBalance: data.chipBalance } : null);
    } catch { /* ignore */ } finally {
      setClaimingDailyBonus(false);
    }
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

  async function handleRegister(tournamentId: string) {
    setRegisteringId(tournamentId);
    try {
      await api.post(`/tournaments/${tournamentId}/register`);
      await fetchTournaments();
      await fetchStats();
    } catch (err) {
      alert(extractErrMsg(err));
    } finally {
      setRegisteringId(null);
    }
  }

  const canBuyChips = (stats?.chipBalance ?? user.chipBalance) < 500;

  return (
    <div className="min-h-screen bg-[#0d1117] flex flex-col" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px)', backgroundSize: '40px 40px' }}>

      {/* Header */}
      <header className="bg-[#090d14]/95 border-b border-[#21262d] px-4 sm:px-6 py-3 flex items-center justify-between sticky top-0 z-30 backdrop-blur-md">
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
          <div className="flex items-center gap-1.5 bg-[#1c2333] border border-[#d4a01730] rounded-lg px-3 py-1.5 shadow-[0_0_12px_rgba(212,160,23,0.1)]">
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
          <button
            onClick={() => router.push('/profile')}
            className="text-slate-400 hover:text-slate-200 text-sm hidden sm:flex items-center gap-1 transition-colors"
            title="Profilim"
          >
            {stats && <span title={`Seviye ${stats.level}`}>{getLevelBadge(stats.level)}</span>}
            {user.username}
          </button>
          <button
            onClick={() => router.push('/leaderboard')}
            className="text-slate-400 hover:text-yellow-400 text-sm transition-colors"
            title="Sıralama Tablosu"
          >
            <span className="hidden sm:inline">🏆 Sıralama</span>
            <span className="sm:hidden text-lg leading-none">🏆</span>
          </button>
          <button
            onClick={() => router.push('/tournaments')}
            className="text-slate-400 hover:text-purple-400 text-sm transition-colors"
            title="Turnuva Sonuçları"
          >
            <span className="hidden sm:inline">📋 Turnuvalar</span>
            <span className="sm:hidden text-lg leading-none">📋</span>
          </button>
          {user.isAdmin && (
            <button
              onClick={() => router.push('/admin')}
              className="text-red-500 hover:text-red-400 text-sm transition-colors"
              title="Admin Paneli"
            >
              <span className="hidden sm:inline">⚙ Admin</span>
              <span className="sm:hidden text-base leading-none">⚙</span>
            </button>
          )}
          {/* Language toggle */}
          <button
            onClick={() => setLang(lang === 'tr' ? 'en' : 'tr')}
            title={lang === 'tr' ? 'Switch to English' : "Türkçe'ye geç"}
            className="text-base leading-none transition-colors text-slate-400 hover:text-slate-200"
          >
            {lang === 'tr' ? '🇬🇧' : '🇹🇷'}
          </button>
          {/* Notification bell */}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => setNotifOpen(o => !o)}
              title="Bildirimler"
              className="relative text-slate-400 hover:text-slate-200 transition-colors text-lg leading-none"
            >
              🔔
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[16px] h-4 flex items-center justify-center px-0.5 leading-none">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-8 w-80 max-h-[420px] bg-[#0e1e10] border border-[#1a3320] rounded-xl shadow-2xl z-50 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1a3320]">
                  <span className="text-slate-200 font-semibold text-sm">Bildirimler</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={async () => {
                        try {
                          await api.post('/notifications/read-all');
                          setNotifications(prev => prev.map(n => ({ ...n, read: true })));
                        } catch { /* ignore */ }
                      }}
                      className="text-emerald-400 hover:text-emerald-300 text-xs transition-colors"
                    >
                      Tümünü okundu işaretle
                    </button>
                  )}
                </div>
                <div className="overflow-y-auto flex-1">
                  {notifications.length === 0 ? (
                    <p className="text-slate-500 text-sm text-center py-6">Bildirim yok</p>
                  ) : (
                    notifications.slice(0, 50).map(n => {
                      const iconMap: Record<string, string> = {
                        achievement: '🎖',
                        chip_win: '🎉',
                        daily_bonus: '🪙',
                        tournament: '🏆',
                        table_invite: '🃏',
                      };
                      const icon = iconMap[n.type] ?? '🔔';
                      const ts = new Date(n.createdAt);
                      const timeStr = ts.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
                      const dateStr = ts.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
                      return (
                        <div
                          key={n.id}
                          className={`flex items-start gap-3 px-4 py-3 border-b border-[#1a3320] last:border-b-0 transition-colors ${n.read ? 'opacity-60' : 'bg-[#0a180c]'}`}
                        >
                          <span className="text-base mt-0.5 shrink-0">{icon}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-slate-200 text-xs leading-snug">{n.message}</p>
                            <p className="text-slate-500 text-[10px] mt-0.5">{dateStr} {timeStr}</p>
                          </div>
                          {!n.read && <span className="w-2 h-2 rounded-full bg-emerald-400 mt-1.5 shrink-0" />}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            Çıkış
          </button>
        </div>
      </header>

      {/* Quick seat bar — all users */}
      <div className="bg-[#0d1117] border-b border-[#21262d] px-4 sm:px-6 py-2.5 flex items-center gap-3">
        <button
          onClick={handleQuickSeat}
          disabled={quickSeating}
          className="flex items-center gap-2 bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-800 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm disabled:opacity-60"
        >
          ⚡ {quickSeating ? 'Oturuluyor…' : 'Hızlı Otur'}
        </button>
        {quickSeatError && <span className="text-red-400 text-xs">{quickSeatError}</span>}
      </div>

      {/* Action bar — admin only */}
      {isAdmin && (
        <div className="bg-[#0d1117] border-b border-[#21262d] px-4 sm:px-6 py-3 flex gap-3">
          <button
            onClick={() => setModal('create')}
            className="flex items-center gap-2 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
          >
            <span>+</span> Masa Oluştur
          </button>
          <button
            onClick={() => setModal('create-tournament')}
            className="flex items-center gap-2 bg-amber-700 hover:bg-amber-600 active:bg-amber-800 text-white font-semibold px-4 py-2 rounded-lg transition-colors text-sm"
          >
            <span>🏆</span> Turnuva Oluştur
          </button>
        </div>
      )}

      {/* Main layout */}
      <main className="flex-1 flex gap-0 overflow-hidden">

        {/* Active Tables */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Tabs */}
          <div className="overflow-x-auto pb-1 mb-4 -mx-1 px-1">
            <div className="flex items-center gap-1 bg-[#161b22] border border-[#21262d] rounded-xl p-1 w-max min-w-full sm:w-fit">
            <button
              onClick={() => setActiveTab('holdem')}
              className={[
                'px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap',
                activeTab === 'holdem'
                  ? 'bg-green-700 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              Hold&apos;em
            </button>
            <button
              onClick={() => setActiveTab('omaha')}
              className={[
                'px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap',
                activeTab === 'omaha'
                  ? 'bg-purple-700 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              Omaha
            </button>
            <button
              onClick={() => setActiveTab('tournaments')}
              className={[
                'px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap',
                activeTab === 'tournaments'
                  ? 'bg-amber-700 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              Turnuvalar
            </button>
            <button
              onClick={() => setActiveTab('spinGo')}
              className={[
                'px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap',
                activeTab === 'spinGo'
                  ? 'bg-rose-700 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              🎰 Spin
              {joinedSpinGo && <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse" />}
            </button>
            <button
              onClick={() => setActiveTab('achievements')}
              className={[
                'px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap',
                activeTab === 'achievements'
                  ? 'bg-yellow-700 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              🎖 Başarımlar
              {achievements.length > 0 && <span className="text-xs bg-yellow-600/60 text-yellow-200 rounded-full px-1.5 py-0.5 leading-none">{achievements.length}</span>}
            </button>
            <div className="ml-2 text-slate-600 text-xs pr-2 hidden sm:block">
              {(roomsLoading || tournamentsLoading) ? 'Yenileniyor…' : 'Otomatik 5s'}
            </div>
            </div>
          </div>

          {activeTab === 'spinGo' ? (
            <div className="space-y-4">
              <div className="bg-[#1a0a0a] border border-rose-900/40 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl">🎰</span>
                  <span className="text-white font-bold">Spin & Go</span>
                  <span className="text-rose-400 text-xs font-semibold px-2 py-0.5 bg-rose-900/30 border border-rose-800/40 rounded-full">Hyper-Turbo</span>
                </div>
                <p className="text-slate-400 text-xs">3 oyuncu · 500 çip başlangıç · Kazanan her şeyi alır · Çarpan: 2x–100x</p>
              </div>

              {joinedSpinGo ? (
                <div className="bg-[#0d1a10] border border-yellow-700/40 rounded-xl p-5 flex flex-col items-center gap-3 text-center">
                  <div className="text-4xl animate-spin" style={{ animationDuration: '2s' }}>🎰</div>
                  <p className="text-yellow-300 font-semibold">Oyuncu bekleniyor…</p>
                  <p className="text-slate-400 text-sm">Buy-in: <span className="text-yellow-400 font-bold">{joinedSpinGo.buyIn} çip</span></p>
                  <button
                    onClick={() => void handleLeaveSpinGo()}
                    className="mt-1 px-4 py-2 rounded-xl text-sm font-semibold border border-red-900/50 text-red-400 hover:bg-red-950/30 transition-colors"
                  >
                    Çıkış
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(spinGoLoading && spinGoSlots.length === 0 ? [50, 100, 250, 500].map(b => ({ buyIn: b, playerCount: 0, spinGoId: null })) : spinGoSlots).map(slot => (
                    <div key={slot.buyIn} className="bg-[#0d1a10] border border-[#1a3320] rounded-xl p-4 flex flex-col items-center gap-3 hover:border-rose-800/50 transition-colors">
                      <div className="text-3xl">🎰</div>
                      <div className="text-center">
                        <p className="text-white font-bold text-lg">{slot.buyIn} çip</p>
                        <p className="text-slate-500 text-xs">buy-in</p>
                      </div>
                      <div className="flex gap-1.5">
                        {[0, 1, 2].map(i => (
                          <div
                            key={i}
                            className={`w-3 h-3 rounded-full border ${i < slot.playerCount ? 'bg-green-500 border-green-400' : 'bg-slate-700 border-slate-600'}`}
                          />
                        ))}
                      </div>
                      <p className="text-slate-400 text-xs">{slot.playerCount}/3 oyuncu</p>
                      <button
                        onClick={() => void handleJoinSpinGo(slot.buyIn)}
                        disabled={!user || (user.chipBalance ?? 0) < slot.buyIn}
                        className="w-full py-2 rounded-lg text-sm font-bold bg-rose-700 hover:bg-rose-600 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Katıl
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'tournaments' ? (
            (() => {
              const filteredT = tournamentFilter === 'all'
                ? tournaments
                : tournamentFilter === 'normal'
                  ? tournaments.filter(t => !['mystery_bounty', 'sit_and_go', 'knockout'].includes(t.tournamentType))
                  : tournaments.filter(t => t.tournamentType === tournamentFilter);
              const featuredT = [...tournaments]
                .filter(t => t.status !== 'finished')
                .sort((a, b) => (b.prizePool || b.registeredCount) - (a.prizePool || a.registeredCount))[0];
              if (tournaments.length === 0 && !tournamentsLoading) {
                return (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="text-5xl mb-4 opacity-30 select-none">🏆</div>
                    <p className="text-slate-500 text-sm">Yaklaşan turnuva yok.</p>
                  </div>
                );
              }
              return (
                <div className="space-y-4">
                  {/* Featured tournament banner */}
                  {featuredT && (
                    <div className="relative bg-gradient-to-r from-amber-900/20 via-[#1a1f2e] to-[#0d1117] border border-amber-600/30 rounded-xl p-4 overflow-hidden hover:border-amber-500/50 transition-all">
                      <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-amber-500/80 to-transparent" />
                      <div className="absolute right-4 top-4 text-7xl opacity-[0.04] select-none pointer-events-none">🏆</div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-amber-400 text-[10px] font-bold uppercase tracking-wider mb-1">★ Öne Çıkan Turnuva</p>
                          <p className="text-white font-bold text-base truncate">{featuredT.name}</p>
                          <p className="text-slate-400 text-xs mt-0.5">{featuredT.gameType === 'omaha' ? 'Pot Limit Omaha' : "Texas Hold'em"} · {featuredT.registeredCount}/{featuredT.maxPlayers} oyuncu</p>
                        </div>
                        <div className="shrink-0 text-right">
                          {featuredT.prizePool > 0 ? (
                            <>
                              <p className="text-amber-400 font-black text-lg leading-tight">🪙 {featuredT.prizePool.toLocaleString()}</p>
                              <p className="text-slate-500 text-[10px]">Ödül Havuzu</p>
                            </>
                          ) : (
                            <p className="text-slate-400 text-sm">{featuredT.buyIn > 0 ? `🪙 ${featuredT.buyIn.toLocaleString()} buy-in` : 'Ücretsiz'}</p>
                          )}
                        </div>
                      </div>
                      <div className="mt-2.5 h-1 rounded-full bg-[#21262d] overflow-hidden">
                        <div className="h-full rounded-full bg-amber-500/60 transition-all" style={{ width: `${(featuredT.registeredCount / featuredT.maxPlayers) * 100}%` }} />
                      </div>
                    </div>
                  )}

                  {/* Type filter pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {([
                      ['all', 'Tümü'],
                      ['normal', 'Normal'],
                      ['mystery_bounty', '🎁 Mystery Bounty'],
                      ['sit_and_go', '🃏 Sit & Go'],
                      ['knockout', '💰 Knockout'],
                    ] as const).map(([v, label]) => (
                      <button key={v}
                        onClick={() => setTournamentFilter(v)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                          tournamentFilter === v
                            ? 'bg-[#1f6feb] border-[#1f6feb] text-white'
                            : 'bg-[#161b22] border-[#30363d] text-slate-400 hover:border-[#8b949e] hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Tournament cards grid */}
                  {tournamentsLoading && tournaments.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                      {Array.from({ length: 3 }, (_, i) => (
                        <div key={i} className="bg-[#161b22] border border-[#21262d] rounded-xl p-4 animate-pulse space-y-3">
                          <div className="h-4 bg-slate-700/40 rounded w-2/3" />
                          <div className="h-3 bg-slate-800/40 rounded w-1/2" />
                          <div className="grid grid-cols-3 gap-2">
                            {[0, 1, 2].map(j => <div key={j} className="h-10 bg-slate-700/30 rounded-lg" />)}
                          </div>
                          <div className="h-9 bg-slate-700/30 rounded-lg" />
                        </div>
                      ))}
                    </div>
                  ) : filteredT.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <div className="text-5xl mb-4 opacity-30 select-none">🏆</div>
                      <p className="text-slate-500 text-sm">Bu kategoride turnuva yok.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                      {filteredT.map(t => (
                        <TournamentCard
                          key={t.id}
                          tournament={t}
                          registering={registeringId === t.id}
                          unregistering={unregisteringId === t.id}
                          onRegister={() => void handleRegister(t.id)}
                          onUnregister={() => void handleUnregister(t.id)}
                          onWatch={() => t.roomCode && router.push(`/room/${t.roomCode}/game`)}
                          socket={spinGoSocketRef.current}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })()
          ) : activeTab === 'achievements' ? (
            <div className="space-y-3">
              <div className="bg-[#161b22] border border-yellow-900/30 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl">🎖</span>
                  <span className="text-white font-bold">Başarımlar</span>
                  <span className="text-yellow-400 text-xs font-semibold px-2 py-0.5 bg-yellow-900/30 border border-yellow-800/40 rounded-full">{achievements.length} / 6</span>
                </div>
                <p className="text-slate-400 text-xs">Oyun sırasında başarımları açın, rozetler profilinize eklenir.</p>
              </div>
              {achievementsLoading ? (
                <div className="flex justify-center py-16">
                  <div className="w-8 h-8 border-2 border-yellow-600 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : achievements.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="text-5xl mb-4 opacity-30 select-none">🏅</div>
                  <p className="text-slate-500 text-sm">Henüz başarım yok — oynamaya başla!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {achievements.map(a => (
                    <div key={a.type} className="bg-[#161b22] border border-yellow-800/20 rounded-xl p-4 flex items-start gap-3">
                      <div className="text-3xl leading-none mt-0.5">{a.icon}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-yellow-200 font-semibold text-sm">{a.label}</p>
                        <p className="text-slate-400 text-xs mt-0.5">{a.description}</p>
                        <p className="text-slate-600 text-xs mt-1.5">{new Date(a.awardedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            (() => {
              const byTab = rooms.filter(r => (r.gameType ?? 'holdem') === activeTab);
              const filtered = applyRoomFilters(byTab, roomFilters);
              const activeFilterCount = countActiveFilters(roomFilters);
              const featuredRooms = [...byTab].sort((a, b) => b.playerCount - a.playerCount).slice(0, 2).filter(r => r.playerCount > 0);
              return (
                <div className="space-y-4">
                  {/* GGPoker-style quick filter pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => setRoomFilters(f => ({ ...f, stake: 'all', players: 'all' }))}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                        roomFilters.stake === 'all' && roomFilters.players === 'all'
                          ? 'bg-[#1f6feb] border-[#1f6feb] text-white'
                          : 'bg-[#161b22] border-[#30363d] text-slate-400 hover:border-[#8b949e] hover:text-slate-200'
                      }`}
                    >
                      All
                    </button>
                    {(['low', 'medium', 'high'] as const).map(v => (
                      <button key={v}
                        onClick={() => setRoomFilters(f => ({ ...f, stake: v }))}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                          roomFilters.stake === v
                            ? 'bg-[#1f6feb] border-[#1f6feb] text-white'
                            : 'bg-[#161b22] border-[#30363d] text-slate-400 hover:border-[#8b949e] hover:text-slate-200'
                        }`}
                      >
                        {v === 'low' ? 'Low Stakes' : v === 'medium' ? 'Mid Stakes' : 'High Stakes'}
                      </button>
                    ))}
                    <div className="w-px h-4 bg-[#30363d] mx-0.5" />
                    {(['full', 'empty'] as const).map(v => (
                      <button key={v}
                        onClick={() => setRoomFilters(f => ({ ...f, players: f.players === v ? 'all' : v }))}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                          roomFilters.players === v
                            ? 'bg-[#1f6feb] border-[#1f6feb] text-white'
                            : 'bg-[#161b22] border-[#30363d] text-slate-400 hover:border-[#8b949e] hover:text-slate-200'
                        }`}
                      >
                        {v === 'full' ? 'Full' : 'Empty'}
                      </button>
                    ))}
                  </div>

                  {/* Search bar + expand filters + view mode toggle */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowFilters(f => !f)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors relative shrink-0 ${
                        showFilters || activeFilterCount > 0
                          ? 'bg-[#1f6feb]/20 border-[#1f6feb]/60 text-blue-300'
                          : 'bg-[#161b22] border-[#30363d] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ⚙ Filtrele
                      {activeFilterCount > 0 && (
                        <span className="bg-[#1f6feb] text-white text-[9px] font-black rounded-full min-w-[16px] h-4 flex items-center justify-center px-0.5 leading-none">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>
                    <input
                      type="text"
                      placeholder="Masa ara…"
                      value={roomFilters.search}
                      onChange={e => setRoomFilters(f => ({ ...f, search: e.target.value }))}
                      className="flex-1 bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-[#1f6feb]/60 transition-colors"
                    />
                    {activeFilterCount > 0 && (
                      <button
                        onClick={() => setRoomFilters(DEFAULT_FILTERS)}
                        className="text-xs text-slate-500 hover:text-slate-300 transition-colors px-2 shrink-0"
                      >
                        Sıfırla
                      </button>
                    )}
                    {/* Grid / List view toggle */}
                    <div className="flex items-center gap-0.5 bg-[#161b22] border border-[#30363d] rounded-lg p-0.5 shrink-0">
                      <button
                        onClick={() => setViewMode('grid')}
                        title="Grid görünüm"
                        className={`px-2 py-1 rounded text-xs transition-colors leading-none ${viewMode === 'grid' ? 'bg-[#30363d] text-white' : 'text-slate-500 hover:text-slate-300'}`}
                      >
                        ⊞
                      </button>
                      <button
                        onClick={() => setViewMode('list')}
                        title="Liste görünüm"
                        className={`px-2 py-1 rounded text-xs transition-colors leading-none ${viewMode === 'list' ? 'bg-[#30363d] text-white' : 'text-slate-500 hover:text-slate-300'}`}
                      >
                        ☰
                      </button>
                    </div>
                  </div>

                  {/* Expanded filter panel */}
                  {showFilters && (
                    <div className="bg-[#161b22] border border-[#30363d] rounded-xl p-3 space-y-3">
                      <div>
                        <p className="text-[10px] text-slate-500 font-semibold mb-1.5 uppercase tracking-wide">Limit</p>
                        <div className="flex gap-1.5 flex-wrap">
                          {(['all', 'low', 'medium', 'high'] as const).map(v => (
                            <button key={v} onClick={() => setRoomFilters(f => ({ ...f, stake: v }))}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${roomFilters.stake === v ? 'bg-[#1f6feb] text-white' : 'bg-[#0d1117] border border-[#30363d] text-slate-400 hover:text-slate-200'}`}>
                              {v === 'all' ? 'Tümü' : v === 'low' ? 'Düşük (≤20)' : v === 'medium' ? 'Orta (21-100)' : 'Yüksek (>100)'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-semibold mb-1.5 uppercase tracking-wide">Doluluk</p>
                        <div className="flex gap-1.5 flex-wrap">
                          {(['all', 'empty', 'partial', 'full'] as const).map(v => (
                            <button key={v} onClick={() => setRoomFilters(f => ({ ...f, players: v }))}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${roomFilters.players === v ? 'bg-[#1f6feb] text-white' : 'bg-[#0d1117] border border-[#30363d] text-slate-400 hover:text-slate-200'}`}>
                              {v === 'all' ? 'Tümü' : v === 'empty' ? 'Boş' : v === 'partial' ? 'Kısmen' : 'Dolu'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-semibold mb-1.5 uppercase tracking-wide">Hız</p>
                        <div className="flex gap-1.5 flex-wrap">
                          {(['all', 'normal', 'fast', 'turbo'] as const).map(v => (
                            <button key={v} onClick={() => setRoomFilters(f => ({ ...f, speed: v }))}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${roomFilters.speed === v ? 'bg-[#1f6feb] text-white' : 'bg-[#0d1117] border border-[#30363d] text-slate-400 hover:text-slate-200'}`}>
                              {v === 'all' ? 'Tümü' : v === 'normal' ? 'Normal' : v === 'fast' ? '⚡ Fast' : '⚡ Turbo'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 font-semibold mb-1.5 uppercase tracking-wide">Sırala</p>
                        <div className="flex gap-1.5 flex-wrap">
                          {([
                            ['most-players', 'En Kalabalık'],
                            ['fewest-players', 'En Az Oyuncu'],
                            ['highest-stakes', 'En Yüksek Blind'],
                            ['lowest-stakes', 'En Düşük Blind'],
                          ] as const).map(([v, label]) => (
                            <button key={v} onClick={() => setRoomFilters(f => ({ ...f, sort: v }))}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${roomFilters.sort === v ? 'bg-[#1f6feb] text-white' : 'bg-[#0d1117] border border-[#30363d] text-slate-400 hover:text-slate-200'}`}>
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Featured tables */}
                  {!showFilters && featuredRooms.length > 0 && (
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-amber-400 text-xs">★</span>
                        <span className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Öne Çıkan Masalar</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {featuredRooms.map(room => (
                          <div
                            key={room.id}
                            onClick={() => router.push(`/room/${room.code}/game`)}
                            className="relative bg-gradient-to-br from-[#1a1f2e] to-[#0d1117] border border-amber-600/30 rounded-xl p-3 cursor-pointer hover:border-amber-500/60 transition-all"
                          >
                            <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-xl bg-gradient-to-r from-transparent via-amber-500/60 to-transparent" />
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="min-w-0">
                                <p className="text-white font-semibold text-sm truncate">{room.name}</p>
                                <p className="text-slate-500 text-xs">{room.smallBlind}/{room.bigBlind} · {room.playerCount}/{room.maxPlayers} oyuncu</p>
                              </div>
                              <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-900/40 border border-amber-700/40 text-amber-300">★ Featured</span>
                            </div>
                            <div className="flex items-center gap-1">
                              {Array.from({ length: room.maxPlayers }, (_, i) => (
                                <div key={i} className={`flex-1 h-1.5 rounded-full ${i < room.playerCount ? 'bg-green-500' : 'bg-[#30363d]'}`} />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Room list */}
                  {roomsLoading && rooms.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                      {Array.from({ length: 6 }, (_, i) => <RoomCardSkeleton key={i} />)}
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                      <div className="text-5xl mb-4 opacity-30 select-none">♠ ♥ ♦ ♣</div>
                      <p className="text-slate-500 text-sm">
                        {activeFilterCount > 0 ? 'Filtreyle eşleşen masa yok.' : 'Şu an aktif masa yok.'}
                      </p>
                      {isAdmin && !activeFilterCount && <p className="text-slate-600 text-xs mt-1">Yukarıdan bir tane oluşturun!</p>}
                    </div>
                  ) : viewMode === 'list' ? (
                    <div className="bg-[#161b22] border border-[#30363d] rounded-xl overflow-hidden">
                      <div className="grid items-center px-4 py-2 border-b border-[#30363d] text-slate-500 text-[10px] font-semibold uppercase tracking-wide" style={{ gridTemplateColumns: '1fr 80px 80px 110px auto' }}>
                        <span>Masa</span>
                        <span className="text-center">Oyuncular</span>
                        <span className="text-center">Blind</span>
                        <span className="text-center">Buy-in</span>
                        <span></span>
                      </div>
                      {filtered.map(room => (
                        <ListRoomRow
                          key={room.id}
                          room={room}
                          isAdmin={isAdmin}
                          deleting={deletingCode === room.code}
                          onView={() => router.push(`/room/${room.code}/game`)}
                          onDelete={() => handleDelete(room.code)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                      {filtered.map(room => (
                        <RoomCard
                          key={room.id}
                          room={room}
                          isAdmin={isAdmin}
                          deleting={deletingCode === room.code}
                          onView={() => router.push(`/room/${room.code}/game`)}
                          onDelete={() => handleDelete(room.code)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </div>

        {/* Stats sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 border-l border-[#21262d] bg-[#090d14] p-4 gap-4">
          <h2 className="text-white font-bold text-base">İstatistiklerim</h2>

          <div className="bg-[#161b22] border border-[#21262d] rounded-xl p-4 flex flex-col gap-3">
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
            {stats && stats.handsPlayed > 0 && (
              <>
                <div>
                  <p className="text-slate-500 text-xs mb-0.5">VPIP / PFR</p>
                  <p className="text-slate-200 font-semibold text-sm font-mono">
                    {stats.vpip}% / {stats.pfr}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 text-xs mb-0.5">Kazanma Oranı</p>
                  <p className="text-slate-200 font-semibold text-sm">{stats.winRate}%</p>
                </div>
                <div>
                  <p className="text-slate-500 text-xs mb-0.5">Toplam Kazanç</p>
                  <p className="text-green-400 font-semibold text-sm">🪙 {stats.totalWon.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-slate-500 text-xs mb-0.5">En Büyük Pot</p>
                  <p className="text-yellow-400 font-semibold text-sm">🪙 {stats.biggestPot.toLocaleString()}</p>
                </div>
              </>
            )}
          </div>

          {dailyBonusAvailable && (
            <button
              onClick={() => void handleClaimDailyBonus()}
              disabled={claimingDailyBonus}
              className="w-full py-2.5 rounded-lg font-semibold text-sm bg-green-700 hover:bg-green-600 active:bg-green-800 text-white transition-colors disabled:opacity-50"
            >
              {claimingDailyBonus ? 'Yükleniyor…' : `🎁 Günlük Bonus Al${dailyBonusStreak >= 6 ? ' 🔥' : ''}`}
            </button>
          )}

          <button
            onClick={handleBuyChips}
            disabled={!canBuyChips || buyingChips}
            className={[
              'w-full py-2.5 rounded-lg font-semibold text-sm transition-colors',
              canBuyChips
                ? 'bg-yellow-700 hover:bg-yellow-600 active:bg-yellow-800 text-white'
                : 'bg-[#161b22] border border-[#21262d] text-slate-600 cursor-not-allowed',
            ].join(' ')}
          >
            {buyingChips ? 'Çip ekleniyor…' : canBuyChips ? '+ 1.000 Ücretsiz Çip Al' : 'Bakiye Yeterli'}
          </button>
          {canBuyChips && (
            <p className="text-slate-600 text-xs text-center -mt-2">500&apos;in altındaki bakiyelerde kullanılabilir</p>
          )}

          {/* ── Friends Panel ─────────────────────────────── */}
          <div className="border-t border-[#21262d] pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-slate-200 font-semibold text-sm">
                👥 Arkadaşlar
                {pendingReceived.length > 0 && (
                  <span className="ml-1.5 bg-red-500 text-white text-[10px] rounded-full px-1.5 py-0.5 font-bold">{pendingReceived.length}</span>
                )}
              </h3>
              <div className="flex gap-1">
                {(['list', 'requests', 'search'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => setFriendTab(t)}
                    className={`text-[10px] px-1.5 py-0.5 rounded transition-colors ${friendTab === t ? 'bg-emerald-700 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                  >
                    {t === 'list' ? '📋' : t === 'requests' ? '📩' : '🔍'}
                  </button>
                ))}
              </div>
            </div>

            {friendTab === 'list' && (
              <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
                {friends.length === 0 ? (
                  <p className="text-slate-600 text-xs text-center py-3">Henüz arkadaş yok</p>
                ) : friends.map(f => (
                  <div key={f.id} className="flex items-center gap-2 py-1">
                    <div className="relative shrink-0">
                      <span className="text-lg leading-none">{f.avatar}</span>
                      {onlineUserIds.has(f.id) && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-green-500 border-2 border-[#0d1a10]" />
                      )}
                    </div>
                    <span className="text-slate-200 text-xs truncate flex-1">{f.username}</span>
                    <button
                      onClick={async () => {
                        try {
                          await api.post('/friends/invite', { friendId: f.id, roomCode: '' });
                        } catch { /* ignore */ }
                      }}
                      title="Masaya Davet Et"
                      className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
                    >
                      🃏
                    </button>
                  </div>
                ))}
              </div>
            )}

            {friendTab === 'requests' && (
              <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
                {pendingReceived.length === 0 ? (
                  <p className="text-slate-600 text-xs text-center py-3">İstek yok</p>
                ) : pendingReceived.map(f => (
                  <div key={f.id} className="flex items-center gap-2 py-1">
                    <span className="text-lg leading-none shrink-0">{f.avatar}</span>
                    <span className="text-slate-200 text-xs truncate flex-1">{f.username}</span>
                    <button
                      onClick={async () => {
                        try {
                          await api.post(`/friends/${f.friendshipId}/accept`);
                          void fetchFriends();
                        } catch { /* ignore */ }
                      }}
                      className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
                    >✓</button>
                    <button
                      onClick={async () => {
                        try {
                          await api.post(`/friends/${f.friendshipId}/decline`);
                          void fetchFriends();
                        } catch { /* ignore */ }
                      }}
                      className="text-[10px] text-red-400 hover:text-red-300 transition-colors shrink-0"
                    >✕</button>
                  </div>
                ))}
              </div>
            )}

            {friendTab === 'search' && (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={friendSearch}
                  onChange={e => setFriendSearch(e.target.value)}
                  placeholder="Kullanıcı ara…"
                  className="w-full bg-[#060d08] border border-[#1a3320] rounded-lg px-2 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-green-600"
                />
                <div className="flex flex-col gap-1 max-h-36 overflow-y-auto">
                  {friendSearching && <p className="text-slate-500 text-xs text-center py-2">Aranıyor…</p>}
                  {!friendSearching && friendSearch.trim().length >= 2 && friendSearchResults.length === 0 && (
                    <p className="text-slate-600 text-xs text-center py-2">Sonuç bulunamadı</p>
                  )}
                  {friendSearchResults.map(u => {
                    const isAlready = friends.some(f => f.id === u.id);
                    return (
                      <div key={u.id} className="flex items-center gap-2 py-1">
                        <span className="text-lg leading-none shrink-0">{u.avatar}</span>
                        <span className="text-slate-200 text-xs truncate flex-1">{u.username}</span>
                        {isAlready ? (
                          <span className="text-[10px] text-emerald-500">Arkadaş</span>
                        ) : (
                          <button
                            onClick={async () => {
                              try {
                                await api.post('/friends/request', { addresseeId: u.id });
                                setFriendSearchResults(prev => prev.filter(r => r.id !== u.id));
                              } catch { /* ignore */ }
                            }}
                            className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
                          >
                            + Ekle
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Player of the Day */}
          {playerOfDay && (
            <div className="mt-4 border-t border-[#21262d] pt-4">
              <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-2">Günün Oyuncusu</p>
              <div className="flex items-center gap-2 p-2 rounded-xl" style={{ background: 'rgba(212,168,67,0.08)', border: '1px solid rgba(212,168,67,0.2)' }}>
                <span className="text-xl shrink-0">{playerOfDay.avatar}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-yellow-300 text-xs font-bold truncate">{playerOfDay.username}</p>
                  <p className="text-slate-400 text-[10px]">{playerOfDay.chipBalance.toLocaleString()} çip</p>
                </div>
                {playerOfDay.gain > 0 && (
                  <span className="text-green-400 text-[10px] font-bold shrink-0">+{playerOfDay.gain.toLocaleString()}</span>
                )}
                <span className="text-yellow-400 text-sm shrink-0">👑</span>
              </div>
            </div>
          )}

          {/* Big Hands Feed */}
          {bigHands.length > 0 && (
            <div className="mt-4 border-t border-[#21262d] pt-4">
              <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-2">Büyük Eller</p>
              <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                {bigHands.map(h => (
                  <div key={h.id} className="flex items-center gap-2 text-[10px] p-1.5 rounded-lg" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
                    <span className="text-amber-400 font-bold shrink-0">{h.pot.toLocaleString()}</span>
                    <span className="text-slate-500 shrink-0">çip</span>
                    <span className="text-slate-300 truncate flex-1">{h.winnerNames[0]}</span>
                    <span className="text-slate-600 shrink-0">{h.roomCode}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Global Lobby Chat */}
          <div className="mt-4 border-t border-[#21262d] pt-4">
            <button
              onClick={() => setShowLobbyChat(v => !v)}
              className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors text-xs font-semibold w-full"
            >
              <span>💬 Lobi Sohbeti</span>
              {lobbyChat.length > 0 && (
                <span className="ml-auto bg-slate-700 rounded-full px-1.5 py-0 text-[9px]">{lobbyChat.length}</span>
              )}
              <span className="ml-auto text-slate-600 text-[10px]">{showLobbyChat ? '▲' : '▼'}</span>
            </button>
            {showLobbyChat && (
              <div className="mt-2 flex flex-col gap-1">
                <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto pr-0.5">
                  {lobbyChat.length === 0 ? (
                    <p className="text-slate-600 text-[10px] text-center py-2">Henüz mesaj yok</p>
                  ) : lobbyChat.map((msg, i) => (
                    <div key={i} className="text-[10px] leading-snug">
                      <span className="text-slate-500">{msg.timestamp} </span>
                      <span className="text-emerald-400 font-semibold">{msg.avatar} {msg.username}</span>
                      <span className="text-slate-600">: </span>
                      <span className="text-slate-300">{renderChatMessage(msg.message)}</span>
                    </div>
                  ))}
                  <div ref={lobbyChatEndRef} />
                </div>
                <form
                  onSubmit={e => { e.preventDefault(); sendLobbyChat(); }}
                  className="flex gap-1 mt-1"
                >
                  <input
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    placeholder="Mesaj yaz..."
                    maxLength={300}
                    className="flex-1 bg-[#161b22] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-slate-200 placeholder-slate-600 focus:outline-none focus:border-emerald-700/60"
                  />
                  <button
                    type="submit"
                    className="bg-emerald-800/60 hover:bg-emerald-700/70 text-emerald-300 rounded-lg px-2 py-1 text-[10px] font-bold transition-colors"
                  >
                    Gönder
                  </button>
                </form>
              </div>
            )}
          </div>

          <div className="mt-auto pt-4 border-t border-[#1a3320]">
            <p className="text-slate-600 text-xs text-center">Texas Hold&apos;em &amp; Omaha</p>
          </div>
        </aside>
      </main>

      {/* ── Daily Bonus Popup ── */}
      {showDailyBonusPopup && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-[#0d1a10] border border-green-800/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl text-center">
            {dailyBonusResult ? (
              <>
                <div className="text-5xl mb-3">🎁</div>
                <h2 className="text-white font-bold text-xl mb-1">Günlük Bonus!</h2>
                <p className="text-green-300 font-bold text-3xl mb-2">+{dailyBonusResult.bonus.toLocaleString()} çip</p>
                <p className="text-slate-400 text-sm mb-1">Hesabınıza eklendi</p>
                {dailyBonusResult.streak > 1 && (
                  <p className="text-yellow-400 text-sm font-semibold mb-3">
                    🔥 {dailyBonusResult.streak} günlük seri!
                    {dailyBonusResult.streak >= 30 ? ' (Maks!)' : dailyBonusResult.streak >= 7 ? ' (7 gün bonusu!)' : ''}
                  </p>
                )}
                <button
                  onClick={() => setShowDailyBonusPopup(false)}
                  className="w-full bg-green-700 hover:bg-green-600 text-white font-semibold py-3 rounded-xl transition-colors mt-2"
                >
                  Harika!
                </button>
              </>
            ) : (
              <>
                <div className="text-5xl mb-3">🎁</div>
                <h2 className="text-white font-bold text-xl mb-1">Günlük Bonus!</h2>
                <p className="text-slate-400 text-sm mb-1">Ücretsiz günlük chip bonusunuzu alın</p>
                {dailyBonusStreak > 0 && (
                  <p className="text-yellow-400 text-sm font-semibold mb-1">
                    {dailyBonusStreak + 1 >= 30 ? '🔥 30 günlük seri → 10.000 çip!' :
                     dailyBonusStreak + 1 >= 7  ? '🔥 7 günlük seri → 2.000 çip!' :
                     `🔥 ${dailyBonusStreak} günlük seri`}
                  </p>
                )}
                <div className="bg-[#060d08] rounded-xl p-3 mb-4 mt-3">
                  <p className="text-slate-500 text-xs">Normal: <span className="text-white font-semibold">500 çip</span></p>
                  <p className="text-slate-500 text-xs">7 gün seri: <span className="text-yellow-400 font-semibold">2.000 çip</span></p>
                  <p className="text-slate-500 text-xs">30 gün seri: <span className="text-green-400 font-semibold">10.000 çip</span></p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => void handleClaimDailyBonus()}
                    disabled={claimingDailyBonus}
                    className="flex-1 bg-green-700 hover:bg-green-600 text-white font-semibold py-3 rounded-xl transition-colors disabled:opacity-50"
                  >
                    {claimingDailyBonus ? 'Yükleniyor…' : 'Bonus Al!'}
                  </button>
                  <button
                    onClick={() => setShowDailyBonusPopup(false)}
                    className="px-4 border border-[#1a3320] text-slate-400 py-3 rounded-xl hover:border-slate-600 transition-colors"
                  >
                    Sonra
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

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
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Oyun Türü</label>
                  <select value={createForm.gameType}
                    onChange={(e) => setCreateForm(f => ({ ...f, gameType: e.target.value as 'holdem' | 'omaha' }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors">
                    <option value="holdem">Texas Hold&apos;em</option>
                    <option value="omaha">Omaha</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Hız</label>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { value: 'normal', label: 'Normal', sub: '30s', color: 'green' },
                      { value: 'fast',   label: 'Fast',   sub: '15s', color: 'yellow' },
                      { value: 'turbo',  label: 'Turbo',  sub: '8s',  color: 'red' },
                    ] as const).map(opt => (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => setCreateForm(f => ({ ...f, speed: opt.value }))}
                        className={[
                          'py-2 rounded-lg border text-xs font-semibold transition-colors flex flex-col items-center gap-0.5',
                          createForm.speed === opt.value
                            ? opt.color === 'green' ? 'bg-green-800/60 border-green-500 text-white'
                              : opt.color === 'yellow' ? 'bg-yellow-800/60 border-yellow-500 text-white'
                              : 'bg-red-800/60 border-red-500 text-white'
                            : 'bg-[#101e13] border-[#1a3320] text-slate-400 hover:border-slate-500',
                        ].join(' ')}
                      >
                        <span>{opt.label}</span>
                        <span className="text-[10px] opacity-60">{opt.sub}</span>
                      </button>
                    ))}
                  </div>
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

      {/* ── Create Tournament modal ── */}
      {modal === 'create-tournament' && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 sm:p-7 w-full max-w-md shadow-2xl my-4">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-white font-bold text-lg">🏆 Turnuva Oluştur</h3>
              <button onClick={closeModal} className="text-slate-500 hover:text-slate-300 text-xl leading-none transition-colors">✕</button>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-5">
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateTournament(e)} className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-300">Turnuva Adı</label>
                <input
                  type="text"
                  value={tournamentForm.name}
                  onChange={(e) => setTournamentForm(f => ({ ...f, name: e.target.value }))}
                  required maxLength={40} placeholder="Sunday Million"
                  className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Oyun Türü</label>
                  <select value={tournamentForm.gameType}
                    onChange={(e) => setTournamentForm(f => ({ ...f, gameType: e.target.value as 'holdem' | 'omaha' }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors">
                    <option value="holdem">Texas Hold&apos;em</option>
                    <option value="omaha">Omaha</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Turnuva Türü</label>
                  <select value={tournamentForm.tournamentType}
                    onChange={(e) => setTournamentForm(f => ({ ...f, tournamentType: e.target.value as 'normal' | 'mystery_bounty' | 'sit_and_go' }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors">
                    <option value="normal">Normal</option>
                    <option value="mystery_bounty">🎁 Mystery Bounty</option>
                    <option value="sit_and_go">🃏 Sit &amp; Go</option>
                    <option value="knockout">💰 Knockout (KO)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Buy-in (çip)</label>
                  <input type="number" value={tournamentForm.buyIn}
                    onChange={(e) => setTournamentForm(f => ({ ...f, buyIn: +e.target.value }))}
                    min={0} max={100000} required
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Başlangıç Çipi</label>
                  <input type="number" value={tournamentForm.startingChips}
                    onChange={(e) => setTournamentForm(f => ({ ...f, startingChips: +e.target.value }))}
                    min={100} max={100000} required
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-300">Maks. Oyuncu</label>
                  <select value={tournamentForm.maxPlayers}
                    onChange={(e) => setTournamentForm(f => ({ ...f, maxPlayers: +e.target.value }))}
                    className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors">
                    {tournamentForm.tournamentType === 'sit_and_go'
                      ? [6, 9].map(n => <option key={n} value={n}>{n} oyuncu</option>)
                      : [2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>{n} oyuncu</option>)
                    }
                  </select>
                </div>
                {tournamentForm.tournamentType !== 'sit_and_go' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-slate-300">Min. Başlangıç</label>
                      <select value={tournamentForm.minPlayers}
                        onChange={(e) => setTournamentForm(f => ({ ...f, minPlayers: +e.target.value }))}
                        className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors">
                        {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n} oyuncu</option>)}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-slate-300">Geç Kayıt (dk)</label>
                      <input type="number" value={tournamentForm.lateRegDuration}
                        onChange={(e) => setTournamentForm(f => ({ ...f, lateRegDuration: +e.target.value }))}
                        min={0} max={60}
                        className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                    </div>
                  </>
                )}
              </div>

              {tournamentForm.tournamentType === 'sit_and_go' ? (
                <div className="bg-[#060d08] border border-blue-900/30 rounded-xl p-3 text-xs text-slate-400">
                  🃏 Sit &amp; Go: Tüm koltuğlar dolduğunda otomatik başlar. Rebuy ve geç kayıt yoktur.
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-300">Başlangıç Zamanı</label>
                    <input type="datetime-local" value={tournamentForm.startTime}
                      onChange={(e) => setTournamentForm(f => ({ ...f, startTime: e.target.value }))}
                      required
                      className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2.5 text-slate-100 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                  </div>
                  <div className="bg-[#060d08] rounded-xl p-3 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox"
                        checked={tournamentForm.rebuyAllowed}
                        onChange={(e) => setTournamentForm(f => ({ ...f, rebuyAllowed: e.target.checked }))}
                        className="w-4 h-4 accent-amber-500"
                      />
                      <span className="text-sm font-medium text-slate-300">Rebuy İzin Ver</span>
                    </label>
                    {tournamentForm.rebuyAllowed && (
                      <div className="grid grid-cols-2 gap-2 mt-1">
                        <div className="space-y-1">
                          <label className="block text-xs text-slate-400">Rebuy Çipi</label>
                          <input type="number" value={tournamentForm.rebuyChips}
                            onChange={(e) => setTournamentForm(f => ({ ...f, rebuyChips: +e.target.value }))}
                            min={100} max={100000}
                            className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-xs text-slate-400">Maks. Rebuy (0=sınırsız)</label>
                          <input type="number" value={tournamentForm.rebuyCount}
                            onChange={(e) => setTournamentForm(f => ({ ...f, rebuyCount: +e.target.value }))}
                            min={0} max={10}
                            className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                        </div>
                        <div className="space-y-1 col-span-2">
                          <label className="block text-xs text-slate-400">Rebuy Bitiş Eli (0=sınırsız)</label>
                          <input type="number" value={tournamentForm.rebuyDeadlineHand}
                            onChange={(e) => setTournamentForm(f => ({ ...f, rebuyDeadlineHand: +e.target.value }))}
                            min={0} max={100} placeholder="20"
                            className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                        </div>
                        <div className="col-span-2 pt-1 border-t border-[#1a3320] space-y-1">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox"
                              checked={tournamentForm.addonAllowed}
                              onChange={(e) => setTournamentForm(f => ({ ...f, addonAllowed: e.target.checked }))}
                              className="w-3.5 h-3.5 accent-amber-500"
                            />
                            <span className="text-xs text-slate-300">Add-on İzin Ver (rebuy bitince bir kez)</span>
                          </label>
                          {tournamentForm.addonAllowed && (
                            <div className="space-y-1">
                              <label className="block text-xs text-slate-400">Add-on Çipi</label>
                              <input type="number" value={tournamentForm.addonChips}
                                onChange={(e) => setTournamentForm(f => ({ ...f, addonChips: +e.target.value }))}
                                min={100} max={100000}
                                className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition-colors" />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              <button type="submit" disabled={loading}
                className="w-full bg-amber-700 hover:bg-amber-600 disabled:bg-amber-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors mt-1">
                {loading ? 'Oluşturuluyor…' : 'Turnuva Oluştur'}
              </button>
            </form>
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

      {/* ── Spin & Go Multiplier Reveal Overlay ── */}
      {spinGoReveal && <SpinGoRevealOverlay reveal={spinGoReveal} />}
    </div>
  );
}

function RoomCardSkeleton() {
  return (
    <div className="bg-[#161b22] border border-[#21262d] rounded-xl p-4 flex flex-col gap-3 animate-pulse">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="h-4 bg-slate-700/40 rounded w-3/4 mb-1.5" />
          <div className="h-3 bg-slate-800/40 rounded w-1/3" />
        </div>
        <div className="h-5 bg-slate-700/40 rounded-full w-16 shrink-0" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map(i => (
          <div key={i} className="bg-[#0d1117] rounded-lg px-2 py-1.5 flex flex-col items-center gap-1">
            <div className="h-3 bg-slate-800/40 rounded w-full" />
            <div className="h-4 bg-slate-700/40 rounded w-2/3" />
          </div>
        ))}
      </div>
      <div className="h-1 bg-slate-700/30 rounded-full" />
      <div className="h-9 bg-slate-700/30 rounded-lg" />
    </div>
  );
}

function RoomCard({ room, isAdmin, deleting, onView, onDelete }: {
  room: RoomListing;
  isAdmin: boolean;
  deleting: boolean;
  onView: () => void;
  onDelete: () => void;
}) {
  const isFull = room.playerCount >= room.maxPlayers;
  const fillPct = room.playerCount / room.maxPlayers;

  return (
    <div
      className="relative bg-[#0d1117] border border-[#21262d] rounded-xl flex flex-col overflow-hidden transition-all duration-200 hover:border-amber-600/50 hover:shadow-[0_0_20px_rgba(212,160,23,0.08)] group cursor-pointer"
      onClick={onView}
    >
      {/* Gold accent line on hover */}
      <div className="h-0.5 w-full bg-gradient-to-r from-transparent via-amber-500/0 to-transparent group-hover:via-amber-500/70 transition-all duration-300" />

      <div className="p-4 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-white font-semibold text-sm truncate group-hover:text-amber-100 transition-colors">{room.name}</p>
            <p className="text-slate-600 text-xs font-mono mt-0.5">{room.code}</p>
          </div>
          <div className="flex gap-1.5 items-center shrink-0">
            {room.speed && room.speed !== 'normal' && (
              <span className={[
                'text-[10px] font-bold px-2 py-0.5 rounded-full border',
                room.speed === 'turbo'
                  ? 'bg-red-900/40 border-red-700/40 text-red-300'
                  : 'bg-yellow-900/40 border-yellow-700/40 text-yellow-300',
              ].join(' ')}>
                {room.speed === 'turbo' ? '⚡ Turbo' : '⚡ Fast'}
              </span>
            )}
            <span className={[
              'text-[10px] font-semibold px-2 py-0.5 rounded-full border',
              room.gameType === 'omaha'
                ? 'bg-purple-900/40 border-purple-700/40 text-purple-300'
                : 'bg-blue-900/30 border-blue-700/30 text-blue-400',
            ].join(' ')}>
              {room.gameType === 'omaha' ? 'Omaha' : "Hold'em"}
            </span>
          </div>
        </div>

        {/* Seat preview — visible on hover */}
        <div className="hidden group-hover:flex items-center gap-1 h-5 transition-all">
          {Array.from({ length: room.maxPlayers }, (_, i) => (
            <div key={i} className={`flex-1 h-2 rounded-full ${i < room.playerCount ? 'bg-green-500' : 'bg-[#30363d]'}`} />
          ))}
          <span className="text-slate-500 text-[10px] ml-1.5 shrink-0">{room.playerCount}/{room.maxPlayers}</span>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { label: 'Blind', value: `${room.smallBlind}/${room.bigBlind}` },
            { label: 'Oyuncular', value: `${room.playerCount}/${room.maxPlayers}` },
            { label: 'Buy-in', value: `${room.bigBlind * 20}–${room.bigBlind * 100}` },
          ].map(({ label, value }) => (
            <div key={label} className="bg-[#161b22] rounded-lg px-2 py-1.5">
              <p className="text-slate-600 text-[10px] mb-0.5">{label}</p>
              <p className="text-slate-300 text-xs font-medium">{value}</p>
            </div>
          ))}
        </div>

        {/* Fill bar */}
        <div className="h-1 rounded-full bg-[#21262d] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${fillPct * 100}%`,
              background: isFull ? '#ef4444' : fillPct > 0.5 ? '#f59e0b' : fillPct > 0 ? '#22c55e' : 'transparent',
            }}
          />
        </div>

        {/* Buttons */}
        <div className="flex gap-2" onClick={e => e.stopPropagation()}>
          <button
            onClick={onView}
            className={[
              'flex-1 py-2 rounded-lg text-sm font-semibold transition-colors',
              room.isSeatedHere
                ? 'bg-amber-700 hover:bg-amber-600 active:bg-amber-800 text-white'
                : isFull
                  ? 'bg-slate-800 hover:bg-slate-700 active:bg-slate-800 text-slate-300'
                  : 'bg-[#1f6feb] hover:bg-[#388bfd] active:bg-[#1f6feb]/80 text-white',
            ].join(' ')}
          >
            {room.isSeatedHere ? '↩ Masaya Dön' : isFull ? `⏳ Bekleme Listesi${room.waitingCount ? ` (${room.waitingCount})` : ''}` : 'Masayı Aç'}
          </button>
          {isAdmin && (
            <button
              onClick={e => { e.stopPropagation(); onDelete(); }}
              disabled={deleting}
              title="Masayı sil"
              className="px-3 py-2 rounded-lg text-sm text-red-500 hover:text-red-400 bg-red-950/30 hover:bg-red-950/60 border border-red-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {deleting ? '…' : '🗑'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ListRoomRow({ room, isAdmin, deleting, onView, onDelete }: {
  room: RoomListing;
  isAdmin: boolean;
  deleting: boolean;
  onView: () => void;
  onDelete: () => void;
}) {
  const isFull = room.playerCount >= room.maxPlayers;
  return (
    <div
      className="grid items-center px-4 py-3 border-b border-[#21262d] last:border-b-0 hover:bg-[#161b22]/60 transition-colors cursor-pointer group"
      style={{ gridTemplateColumns: '1fr 80px 80px 110px auto' }}
      onClick={onView}
    >
      <div className="min-w-0 pr-3">
        <p className="text-white text-sm font-medium truncate group-hover:text-amber-300 transition-colors">{room.name}</p>
        <div className="flex items-center gap-2 mt-0.5">
          <p className="text-slate-600 text-xs font-mono">{room.code}</p>
          {room.speed && room.speed !== 'normal' && (
            <span className="text-[9px] font-bold text-yellow-400">⚡{room.speed.toUpperCase()}</span>
          )}
          <span className={`text-[9px] font-semibold ${room.gameType === 'omaha' ? 'text-purple-400' : 'text-blue-400'}`}>
            {room.gameType === 'omaha' ? 'Omaha' : "Hold'em"}
          </span>
        </div>
      </div>
      <div className="text-center">
        <p className="text-slate-300 text-xs font-medium">{room.playerCount}/{room.maxPlayers}</p>
        <div className="flex gap-0.5 justify-center mt-1">
          {Array.from({ length: Math.min(room.maxPlayers, 9) }, (_, i) => (
            <div key={i} className={`w-1.5 h-1.5 rounded-full ${i < room.playerCount ? (isFull ? 'bg-red-400' : 'bg-green-400') : 'bg-[#30363d]'}`} />
          ))}
        </div>
        {isFull && (room.waitingCount ?? 0) > 0 && (
          <p className="text-amber-500 text-[9px] mt-0.5">⏳ {room.waitingCount} bekliyor</p>
        )}
      </div>
      <div className="text-center text-slate-400 text-xs font-mono">{room.smallBlind}/{room.bigBlind}</div>
      <div className="text-center text-slate-500 text-xs">{(room.bigBlind * 20).toLocaleString()}–{(room.bigBlind * 100).toLocaleString()}</div>
      <div className="flex items-center gap-1.5 pl-2" onClick={e => e.stopPropagation()}>
        <button
          onClick={onView}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${room.isSeatedHere ? 'bg-amber-700 hover:bg-amber-600 text-white' : isFull ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' : 'bg-[#1f6feb] hover:bg-[#388bfd] text-white'}`}
        >
          {room.isSeatedHere ? '↩ Dön' : isFull ? '⏳ Liste' : 'Gir'}
        </button>
        {isAdmin && (
          <button
            onClick={e => { e.stopPropagation(); onDelete(); }}
            disabled={deleting}
            className="px-2 py-1.5 rounded-lg text-xs text-red-500 hover:text-red-400 bg-red-950/30 hover:bg-red-950/60 border border-red-900/40 transition-colors disabled:opacity-50"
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

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  registering: { label: 'Kayıt Açık',   cls: 'bg-amber-900/40 border-amber-700/40 text-amber-300' },
  upcoming:    { label: 'Yakında',       cls: 'bg-blue-900/40  border-blue-700/40  text-blue-300'  },
  running:     { label: 'Devam Ediyor',  cls: 'bg-green-900/40 border-green-700/40 text-green-300' },
  finished:    { label: 'Bitti',         cls: 'bg-slate-800/60 border-slate-700/40 text-slate-400' },
};
const PLACE_MEDALS = ['🥇', '🥈', '🥉'];

interface BracketPlayer {
  userId: string;
  username: string;
  avatar: string;
  status: string;
  currentChips: number;
  finishPosition: number | null;
  prizeWon: number;
}
interface BracketData {
  tournamentId: string;
  name: string;
  status: string;
  prizePool: number;
  maxPlayers: number;
  registeredCount: number;
  prizePercentages: number[];
  players: BracketPlayer[];
}

function TournamentBracket({ tournamentId, socket }: { tournamentId: string; socket: Socket | null }) {
  const [bracket, setBracket] = useState<BracketData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchBracket = useCallback(async () => {
    try {
      const { data } = await api.get<BracketData>(`/tournaments/${tournamentId}/bracket`);
      setBracket(data);
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [tournamentId]);

  useEffect(() => {
    void fetchBracket();
  }, [fetchBracket]);

  useEffect(() => {
    if (!socket) return;
    socket.emit('tournament:watch', { tournamentId });
    const handler = (d: { tournamentId: string }) => {
      if (d.tournamentId === tournamentId) void fetchBracket();
    };
    socket.on('tournament:bracket-update', handler);
    socket.on('tournament:over', () => void fetchBracket());
    return () => {
      socket.off('tournament:bracket-update', handler);
      socket.off('tournament:over');
      socket.emit('tournament:unwatch', { tournamentId });
    };
  }, [socket, tournamentId, fetchBracket]);

  if (loading) return <div className="py-6 text-center text-slate-500 text-sm">Yükleniyor…</div>;
  if (!bracket) return <div className="py-6 text-center text-slate-500 text-sm">Bracket yüklenemedi.</div>;

  const active = bracket.players
    .filter(p => p.status === 'active')
    .sort((a, b) => b.currentChips - a.currentChips);
  const eliminated = bracket.players
    .filter(p => p.status === 'eliminated')
    .sort((a, b) => (a.finishPosition ?? 99) - (b.finishPosition ?? 99));

  const totalPlayers = bracket.registeredCount;
  const prizeForPosition = (pos: number) => {
    const pct = bracket.prizePercentages[pos - 1] ?? 0;
    return pct > 0 ? Math.floor(bracket.prizePool * pct) : 0;
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Active players */}
      {active.length > 0 && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-green-500/70 mb-2">Devam Ediyor ({active.length} oyuncu)</p>
          <div className="flex flex-col gap-1.5">
            {active.map((p, i) => (
              <div key={p.userId} className="flex items-center gap-2.5 bg-green-900/10 border border-green-800/30 rounded-lg px-3 py-2">
                <span className="text-base w-6 text-center">{p.avatar}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-green-200 text-sm font-medium truncate">{p.username}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-amber-400 text-xs font-mono font-semibold">{p.currentChips.toLocaleString()} çip</p>
                  {i === 0 && <p className="text-green-500/70 text-[9px]">Chip Lideri</p>}
                </div>
                <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse shrink-0" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bracket tree for eliminated */}
      {eliminated.length > 0 && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">Elenenler</p>
          <div className="relative flex flex-col gap-0">
            {eliminated.map((p, idx) => {
              const pos = p.finishPosition ?? (totalPlayers - idx);
              const prize = p.prizeWon > 0 ? p.prizeWon : prizeForPosition(pos);
              const medal = pos === 1 ? '🥇' : pos === 2 ? '🥈' : pos === 3 ? '🥉' : null;
              const isChamp = pos === 1;
              return (
                <div key={p.userId} className="relative flex items-stretch">
                  {/* Bracket line */}
                  <div className="flex flex-col items-center w-6 shrink-0 mr-1">
                    {idx > 0 && <div className="w-px flex-1 bg-slate-700/50" />}
                    <div className={`w-2.5 h-2.5 rounded-full border-2 shrink-0 my-1 ${isChamp ? 'border-amber-400 bg-amber-400/20' : 'border-slate-600 bg-slate-800'}`} />
                    {idx < eliminated.length - 1 && <div className="w-px flex-1 bg-slate-700/50" />}
                  </div>
                  <div className={`flex-1 flex items-center gap-2 rounded-lg px-2.5 py-1.5 mb-1 ${isChamp ? 'bg-amber-900/20 border border-amber-700/30' : 'bg-slate-800/30 border border-slate-700/20'}`}>
                    <span className="text-sm w-5 text-center shrink-0">{medal ?? `${pos}.`}</span>
                    <span className="text-base shrink-0">{p.avatar}</span>
                    <p className={`flex-1 text-sm truncate ${isChamp ? 'text-amber-200 font-semibold' : 'text-slate-400'}`}>{p.username}</p>
                    {prize > 0 && (
                      <span className={`text-xs font-mono shrink-0 ${isChamp ? 'text-amber-400' : 'text-slate-500'}`}>🪙 {prize.toLocaleString()}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {bracket.status === 'running' && active.length === 0 && (
        <p className="text-center text-slate-500 text-xs py-4">Turnuva tamamlandı</p>
      )}
    </div>
  );
}

function TournamentCard({ tournament: t, registering, unregistering, onRegister, onUnregister, onWatch, socket }: {
  tournament: Tournament;
  registering: boolean;
  unregistering: boolean;
  onRegister: () => void;
  onUnregister: () => void;
  onWatch: () => void;
  socket: Socket | null;
}) {
  const [countdown, setCountdown] = useState('');
  const [detailTab, setDetailTab] = useState<'info' | 'bracket'>('info');
  const [lateRegCountdown, setLateRegCountdown] = useState('');
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    if (!['registering', 'upcoming'].includes(t.status)) { setCountdown(''); return; }
    function update() {
      const diff = new Date(t.startTime).getTime() - Date.now();
      if (diff <= 0) { setCountdown('Başlıyor…'); return; }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setCountdown(h > 0 ? `${h}s ${m}d ${s}s` : m > 0 ? `${m}d ${s}s` : `${s}s`);
    }
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [t.startTime, t.status]);

  useEffect(() => {
    if (t.status !== 'running' || !t.lateRegEndTime) return;
    function updateLate() {
      const diff = new Date(t.lateRegEndTime!).getTime() - Date.now();
      if (diff <= 0) { setLateRegCountdown(''); return; }
      const m = Math.floor(diff / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setLateRegCountdown(`${m}:${String(s).padStart(2, '0')}`);
    }
    updateLate();
    const id = setInterval(updateLate, 1000);
    return () => clearInterval(id);
  }, [t.status, t.lateRegEndTime]);

  const badge = STATUS_BADGE[t.status] ?? { label: t.status, cls: 'bg-slate-800 border-slate-700 text-slate-400' };
  const canRegister = ['registering', 'upcoming'].includes(t.status) && !t.isRegistered;
  const canUnregister = ['registering', 'upcoming'].includes(t.status) && t.isRegistered;
  const isLateReg = t.status === 'running' && !!lateRegCountdown;
  const pool = t.prizePool;
  const fillPct = t.registeredCount / t.maxPlayers;

  const TYPE_BADGE: Record<string, { label: string; cls: string }> = {
    mystery_bounty: { label: '🎁 Mystery Bounty', cls: 'bg-purple-900/50 border-purple-700/50 text-purple-300' },
    sit_and_go:     { label: '🃏 Sit & Go',        cls: 'bg-blue-900/50 border-blue-700/50 text-blue-300' },
    knockout:       { label: '💰 Knockout',         cls: 'bg-red-900/50 border-red-700/50 text-red-300' },
  };
  const typeBadge = TYPE_BADGE[t.tournamentType];

  return (
    <>
      <div className="relative bg-[#0d1117] border border-[#21262d] rounded-xl flex flex-col overflow-hidden transition-all duration-200 hover:border-amber-600/40 hover:shadow-[0_0_16px_rgba(212,160,23,0.06)] group">
        <div className="h-0.5 w-full bg-gradient-to-r from-transparent via-amber-500/0 to-transparent group-hover:via-amber-500/60 transition-all duration-300" />
        <div className="p-4 flex flex-col gap-3">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                {t.isRegistered && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-900/50 border border-amber-700/50 text-amber-300">✓ Kayıtlı</span>
                )}
                {typeBadge && (
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${typeBadge.cls}`}>{typeBadge.label}</span>
                )}
                {t.rebuyAllowed && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-violet-900/50 border border-violet-700/50 text-violet-300">Re-buy</span>
                )}
              </div>
              <p className="text-white font-semibold text-sm truncate group-hover:text-amber-100 transition-colors">{t.name}</p>
              <p className="text-slate-500 text-xs mt-0.5">{t.gameType === 'omaha' ? 'Pot Limit Omaha' : "Texas Hold'em"}</p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.label}</span>
              {isLateReg && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-900/50 border border-orange-700/50 text-orange-300 animate-pulse">
                  ⏳ Geç Kayıt {lateRegCountdown}
                </span>
              )}
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: 'Buy-in', value: t.buyIn > 0 ? `🪙 ${t.buyIn.toLocaleString()}` : 'Ücretsiz' },
              { label: 'Oyuncular', value: `${t.registeredCount}/${t.maxPlayers}` },
              { label: 'Ödül Havuzu', value: pool > 0 ? `🪙 ${pool.toLocaleString()}` : '—' },
            ].map(({ label, value }) => (
              <div key={label} className="bg-[#161b22] rounded-lg px-2 py-1.5">
                <p className="text-slate-600 text-[10px] mb-0.5">{label}</p>
                <p className="text-slate-300 text-xs font-medium truncate">{value}</p>
              </div>
            ))}
          </div>

          {/* Fill bar */}
          <div className="h-1 rounded-full bg-[#21262d] overflow-hidden">
            <div className="h-full rounded-full transition-all duration-300"
              style={{ width: `${fillPct * 100}%`, background: fillPct >= 1 ? '#ef4444' : fillPct > 0.7 ? '#f59e0b' : '#22c55e' }}
            />
          </div>

          {/* Sit & Go fill indicator OR countdown */}
          {['registering', 'upcoming'].includes(t.status) && (
            t.tournamentType === 'sit_and_go' ? (
              <p className="text-center text-blue-400/70 text-[10px]">🃏 Tüm koltuğlar dolduğunda başlar</p>
            ) : countdown ? (
              <div className="text-center text-amber-400/70 text-xs font-mono">⏱ {countdown}</div>
            ) : null
          )}

          {/* Actions */}
          <div className="flex gap-2">
            <button
              onClick={() => { setShowDetail(true); setDetailTab('info'); }}
              className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-slate-200 border border-[#30363d] hover:border-[#8b949e] bg-[#161b22] transition-colors"
            >
              Detay
            </button>
            {canRegister && (
              <button onClick={onRegister} disabled={registering}
                className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors bg-amber-700 hover:bg-amber-600 disabled:bg-amber-900/40 disabled:cursor-not-allowed text-white"
              >
                {registering ? 'Kaydediliyor…' : t.buyIn > 0 ? `Kayıt Ol — 🪙 ${t.buyIn.toLocaleString()}` : 'Kayıt Ol'}
              </button>
            )}
            {canUnregister && (
              <button onClick={onUnregister} disabled={unregistering}
                className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors bg-[#21262d] hover:bg-[#30363d] disabled:opacity-50 text-white"
              >
                {unregistering ? 'İptal…' : 'Kayıttan Çık'}
              </button>
            )}
            {(t.status === 'running' || isLateReg) && t.roomCode && (
              <button onClick={onWatch}
                className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors bg-[#1f6feb] hover:bg-[#388bfd] text-white"
              >
                {t.isRegistered ? 'Masaya Dön' : 'İzle'}
              </button>
            )}
            {isLateReg && !t.isRegistered && (
              <button onClick={onRegister} disabled={registering}
                className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors bg-orange-700 hover:bg-orange-600 text-white"
              >
                {registering ? 'Kaydediliyor…' : 'Geç Kayıt'}
              </button>
            )}
            {t.status === 'finished' && (
              <div className="flex-1 py-2 rounded-lg text-sm font-semibold text-center text-slate-600 bg-[#161b22]">Bitti</div>
            )}
          </div>
        </div>
      </div>

      {/* Detail modal */}
      {showDetail && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setShowDetail(false)}>
          <div className="bg-[#161b22] border border-[#21262d] rounded-2xl w-full max-w-md shadow-2xl flex flex-col gap-0 overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Modal header */}
            <div className="relative bg-gradient-to-r from-amber-900/20 to-[#161b22] border-b border-[#21262d] px-5 py-4">
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-amber-500/60 to-transparent" />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-white font-bold text-base truncate">{t.name}</p>
                  <p className="text-slate-400 text-sm mt-0.5">{t.gameType === 'omaha' ? 'Pot Limit Omaha' : "Texas Hold'em"}</p>
                </div>
                <button onClick={() => setShowDetail(false)} className="text-slate-500 hover:text-slate-300 transition-colors text-xl leading-none mt-0.5">×</button>
              </div>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.label}</span>
                {typeBadge && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${typeBadge.cls}`}>{typeBadge.label}</span>}
                {isLateReg && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-900/50 border border-orange-700/50 text-orange-300">⏳ Geç Kayıt {lateRegCountdown}</span>}
              </div>
            </div>

            {/* Tab bar — show Bracket tab for small running/finished tournaments */}
            {['running', 'finished'].includes(t.status) && t.maxPlayers <= 8 && (
              <div className="flex border-b border-[#21262d]">
                {(['info', 'bracket'] as const).map(tab => (
                  <button key={tab} onClick={() => setDetailTab(tab)}
                    className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${detailTab === tab ? 'text-amber-400 border-b-2 border-amber-500' : 'text-slate-500 hover:text-slate-300'}`}
                  >
                    {tab === 'info' ? '📋 Detaylar' : '🏆 Bracket'}
                  </button>
                ))}
              </div>
            )}

            {/* Modal body */}
            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {detailTab === 'bracket' && ['running', 'finished'].includes(t.status) && t.maxPlayers <= 8 ? (
                <TournamentBracket tournamentId={t.id} socket={socket} />
              ) : (
                <>
              {/* Info grid */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Buy-in', value: t.buyIn > 0 ? `🪙 ${t.buyIn.toLocaleString()}` : 'Ücretsiz' },
                  { label: 'Oyuncular', value: `${t.registeredCount} / ${t.maxPlayers}` },
                  { label: 'Başlangıç Çip', value: t.startingChips.toLocaleString() },
                  { label: 'Ödül Havuzu', value: pool > 0 ? `🪙 ${pool.toLocaleString()}` : '—' },
                  { label: 'Başlangıç', value: new Date(t.startTime).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) },
                  { label: 'Re-buy', value: t.rebuyAllowed ? `✓ ${t.rebuyCount}x / ${t.rebuyChips.toLocaleString()} çip${t.rebuyDeadlineHand ? ` (el ${t.rebuyDeadlineHand}'e kadar)` : ''}` : 'Yok' },
                  ...(t.addonAllowed ? [{ label: 'Add-on', value: `✓ ${(t.addonChips ?? 0).toLocaleString()} çip` }] : []),
                ].map(({ label, value }) => (
                  <div key={label} className="bg-[#0d1117] rounded-xl px-3 py-2.5">
                    <p className="text-slate-600 text-[10px] font-semibold uppercase tracking-wide mb-0.5">{label}</p>
                    <p className="text-slate-200 text-sm font-medium">{value}</p>
                  </div>
                ))}
              </div>

              {/* Fill bar */}
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span>Doluluk</span>
                  <span>{t.registeredCount}/{t.maxPlayers}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#21262d] overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${fillPct * 100}%`, background: fillPct >= 1 ? '#ef4444' : '#f59e0b' }} />
                </div>
              </div>

              {/* Prize structure */}
              {t.prizePercentages && t.prizePercentages.length > 0 && (
                <div>
                  <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide mb-2">Ödül Yapısı</p>
                  <div className="bg-[#0d1117] rounded-xl overflow-hidden">
                    {t.prizePercentages.map((pct, i) => {
                      const amount = pool > 0 ? Math.floor(pool * pct) : null;
                      return (
                        <div key={i} className="flex items-center justify-between px-3 py-2 border-b border-[#21262d] last:border-b-0">
                          <span className="text-slate-400 text-sm">{PLACE_MEDALS[i] ?? `${i + 1}.`} {i + 1}. sıra</span>
                          <span className="text-amber-400 font-mono text-sm">
                            {(pct * 100).toFixed(0)}%
                            {amount !== null && <span className="text-slate-500 ml-1.5 text-xs">({amount.toLocaleString()})</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Action */}
              <div className="flex gap-2">
                {canRegister && (
                  <button onClick={() => { onRegister(); setShowDetail(false); }} disabled={registering}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-amber-700 hover:bg-amber-600 text-white transition-colors disabled:opacity-50"
                  >
                    {registering ? 'Kaydediliyor…' : t.buyIn > 0 ? `Kayıt Ol — 🪙 ${t.buyIn.toLocaleString()}` : 'Kayıt Ol'}
                  </button>
                )}
                {canUnregister && (
                  <button onClick={() => { onUnregister(); setShowDetail(false); }} disabled={unregistering}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-[#21262d] hover:bg-[#30363d] text-white transition-colors disabled:opacity-50"
                  >
                    {unregistering ? 'İptal…' : 'Kayıttan Çık'}
                  </button>
                )}
                {t.status === 'running' && t.roomCode && (
                  <button onClick={() => { onWatch(); setShowDetail(false); }}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-[#1f6feb] hover:bg-[#388bfd] text-white transition-colors"
                  >
                    {t.isRegistered ? 'Masaya Dön' : 'İzle'}
                  </button>
                )}
              </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ── Spin & Go animated reveal overlay ──────────────────────────────────────────

const SPIN_MULTIPLIERS = [2, 5, 10, 100, 2, 5, 2, 10, 5, 2];

function SpinGoRevealOverlay({ reveal }: { reveal: SpinGoReveal }) {
  const [slotIndex, setSlotIndex] = useState(0);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (reveal.phase !== 'spinning') {
      setSettled(true);
      return;
    }
    setSettled(false);
    setSlotIndex(0);
    let idx = 0;
    // Accelerate then decelerate through multipliers
    const delays = [60, 70, 80, 90, 100, 120, 150, 200, 260, 340];
    let t: ReturnType<typeof setTimeout>;
    function tick(i: number) {
      if (i >= delays.length) { setSettled(true); return; }
      idx = (idx + 1) % SPIN_MULTIPLIERS.length;
      setSlotIndex(idx);
      t = setTimeout(() => tick(i + 1), delays[i]);
    }
    t = setTimeout(() => tick(0), delays[0]);
    return () => clearTimeout(t);
  }, [reveal.phase]);

  const displayMult = settled ? reveal.multiplier : SPIN_MULTIPLIERS[slotIndex];
  const multColor =
    reveal.multiplier === 100 ? 'text-rose-400' :
    reveal.multiplier === 10  ? 'text-yellow-400' :
    reveal.multiplier === 5   ? 'text-orange-400' :
                                'text-green-400';

  return (
    <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#1a0a0a] border border-rose-800/60 rounded-2xl p-8 flex flex-col items-center gap-5 shadow-2xl w-full max-w-xs mx-4 text-center">
        <p className="text-rose-300 text-xs font-semibold uppercase tracking-[0.2em]">🎰 Spin &amp; Go</p>
        <p className="text-slate-400 text-sm">Buy-in: {reveal.buyIn} çip × 3 oyuncu</p>

        {/* Slot machine window */}
        <div className="relative w-36 h-24 bg-black border-2 border-rose-700/60 rounded-xl overflow-hidden flex items-center justify-center shadow-inner">
          {/* Scanline effect */}
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: 'repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(0,0,0,0.08) 3px, rgba(0,0,0,0.08) 4px)' }} />
          {/* Top/bottom shadow */}
          <div className="absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-black/60 to-transparent z-10 pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/60 to-transparent z-10 pointer-events-none" />

          <div
            className={`font-black text-6xl transition-none select-none leading-none ${settled ? multColor : 'text-white opacity-80'}`}
            style={{ fontVariantNumeric: 'tabular-nums', textShadow: settled ? `0 0 24px currentColor` : 'none' }}
          >
            {displayMult}x
          </div>
        </div>

        {settled ? (
          <div className="space-y-1 animate-fade-in">
            <p className={`font-black text-4xl ${multColor}`}>{reveal.multiplier}x</p>
            <p className="text-white font-bold text-2xl">{reveal.prizePool.toLocaleString()} 🪙</p>
            <p className="text-slate-400 text-xs">ödül havuzu</p>
          </div>
        ) : (
          <p className="text-yellow-500 text-sm font-semibold animate-pulse">Çarpan belirleniyor…</p>
        )}

        <p className="text-slate-500 text-xs animate-pulse">
          {reveal.roomCode ? 'Masaya yönlendiriliyorsunuz…' : settled ? 'Oyun hazırlanıyor…' : ''}
        </p>
      </div>
    </div>
  );
}
