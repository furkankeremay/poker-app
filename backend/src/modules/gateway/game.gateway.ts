import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { forwardRef, Inject, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisStateService } from '../game/redis-state.service';
import { BotService } from '../game/bot.service';
import { AchievementService, ACHIEVEMENT_META } from './achievement.service';
import { BLIND_LEVELS, BLIND_LEVEL_DURATION_MS, TournamentService } from '../tournament/tournament.service';
import { getLevelFromXP, XP_PLAY_HAND, XP_WIN_HAND, XP_WIN_TOURNAMENT } from '../user/xp.utils';
import { NotificationService } from '../notification/notification.service';
import {
  initGame,
  startHand,
  processAction,
  resolveRunItTwice,
} from '../game/game-engine';
import type { GameState, GamePlayer, PlayerAction, WinnerInfo } from '../game/game-engine';
import type { Card } from '../game/deck';
import { monteCarloEquity, insurancePremiumAndPayout } from '../game/equity-calculator';

export interface PublicPlayer {
  userId: string;
  username: string;
  avatar: string;
  seatNumber: number;
  chips: number;
  currentBet: number;
  totalBet: number;
  isFolded: boolean;
  isAllIn: boolean;
  isActive: boolean;
  hasActed: boolean;
  personalityEmoji?: string;
  level?: number;
}

export interface PublicGameState {
  gameId: string;
  roomCode: string;
  phase: GameState['phase'];
  players: PublicPlayer[];
  communityCards: Card[];
  pot: number;
  dealerIndex: number;
  currentPlayerIndex: number;
  smallBlind: number;
  bigBlind: number;
  currentBet: number;
  minRaise: number;
  handNumber: number;
  gameType: string;
  speed?: string;
  tournamentId?: string;
  tournamentStart?: number;
  isSpinGo?: boolean;
  spinGoMultiplier?: number;
  spinGoPrizePool?: number;
  winners?: WinnerInfo[];
  lastAction?: GameState['lastAction'];
  straddlePlayerId?: string;
  tournamentBounties?: Record<string, number>;
  allInEquities?: Record<string, number>;
}

const SPEED_TIMEOUTS: Record<string, number> = { normal: 30_000, fast: 15_000, turbo: 8_000 };
const AFK_TIMEOUT_MS = 30_000; // fallback
const TIMEBANK_CASH_MS = 60_000;
const TIMEBANK_TOURNAMENT_MS = 30_000;

@WebSocketGateway({
  cors: {
    origin: (origin: string, callback: (err: Error | null, allow?: boolean) => void) => {
      const allowed = process.env.CORS_ORIGIN
        ? process.env.CORS_ORIGIN.split(',').map(s => s.trim())
        : ['http://localhost:3000'];
      if (!origin || allowed.includes(origin) || origin.endsWith('.vercel.app')) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  },
})
export class GameGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  @WebSocketServer() server!: Server;

  // roomCode → pending AFK timeout for the current human player's turn
  private readonly humanTurnTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // userId → pending removal timer after disconnect
  private readonly disconnectRemovalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // roomCode → server-side next-hand timer (fallback if all clients disconnect during showdown)
  private readonly nextHandTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // roomCode → run-it-twice offer state
  private readonly runItTwiceOffers = new Map<string, {
    accepted: Set<string>;
    playerIds: string[];
    timer: ReturnType<typeof setTimeout>;
  }>();
  // `roomCode:userId` → pending insurance promise resolver
  private readonly pendingInsurance = new Map<string, {
    resolve: (accepted: boolean) => void;
    timer: ReturnType<typeof setTimeout>;
    premium: number;
    payout: number;
  }>();
  // roomCode → insurance payouts to apply after showdown
  private readonly pendingInsurancePayouts = new Map<string, { userId: string; premium: number; payout: number }[]>();
  // Online lobby users: userId → { username, avatar }
  private readonly lobbyOnlineUsers = new Map<string, { username: string; avatar: string }>();
  // Show/muck pending timers: `roomCode:userId` → timer
  private readonly showMuckTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Timebank: `roomCode:userId` → ms remaining; survives across hands within a session
  private readonly timebankRemaining = new Map<string, number>();
  // roomCode → active timebank countdown timer (null when regular turn timer is running)
  private readonly timebankTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // roomCode → wall-clock ms when timebank started (for deducting used time)
  private readonly timebankStart = new Map<string, number>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly redisState: RedisStateService,
    private readonly botService: BotService,
    private readonly prisma: PrismaService,
    private readonly achievementService: AchievementService,
    @Inject(forwardRef(() => TournamentService))
    private readonly tournamentService: TournamentService,
    private readonly notificationService: NotificationService,
  ) {}

  async notifyUser(userId: string, type: string, message: string): Promise<void> {
    const notif = await this.notificationService.create(userId, type, message);
    this.server.to(`user:${userId}`).emit('notification:new', notif);
  }

  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined;
    if (!token) { client.disconnect(); return; }
    try {
      const payload = this.jwtService.verify<{ sub: string; username: string; avatar?: string }>(token);
      client.data.userId = payload.sub as string;
      client.data.username = payload.username as string;
      client.data.avatar = (payload.avatar as string | undefined) ?? '🦁';
      // Cancel any pending disconnect-removal for this user
      const pending = this.disconnectRemovalTimers.get(payload.sub as string);
      if (pending) { clearTimeout(pending); this.disconnectRemovalTimers.delete(payload.sub as string); }
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('lobby:join')
  async handleLobbyJoin(client: Socket) {
    const userId = client.data.userId as string | undefined;
    const username = client.data.username as string | undefined;
    if (!userId) return;
    await client.join(`user:${userId}`);
    await client.join('lobby:global');
    // Look up avatar from DB if needed
    let avatar = client.data.avatar as string | undefined;
    if (!avatar || avatar === '🦁') {
      try {
        const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { avatar: true } });
        if (u?.avatar) avatar = u.avatar;
      } catch { /* non-critical */ }
    }
    this.lobbyOnlineUsers.set(userId, { username: username ?? '', avatar: avatar ?? '🦁' });
    this.server.to('lobby:global').emit('lobby:online-users', Array.from(this.lobbyOnlineUsers.entries()).map(([id, u]) => ({ userId: id, ...u })));
  }

  @SubscribeMessage('lobby:chat')
  handleLobbyChat(client: Socket, data: { message: string }) {
    const userId = client.data.userId as string | undefined;
    const username = client.data.username as string | undefined;
    if (!userId || !username) return;
    const raw = (typeof data?.message === 'string' ? data.message : '').trim().slice(0, 300);
    if (!raw) return;
    const payload = {
      userId,
      username,
      avatar: this.lobbyOnlineUsers.get(userId)?.avatar ?? '🦁',
      message: raw,
      timestamp: new Date().toTimeString().slice(0, 5),
    };
    this.server.to('lobby:global').emit('lobby:chat', payload);
  }

  handleDisconnect(client: Socket) {
    const roomCode = client.data.roomCode as string | undefined;
    const userId = client.data.userId as string | undefined;
    if (!userId) return;
    // Remove from online lobby users
    if (this.lobbyOnlineUsers.has(userId)) {
      this.lobbyOnlineUsers.delete(userId);
      this.server.to('lobby:global').emit('lobby:online-users', Array.from(this.lobbyOnlineUsers.entries()).map(([id, u]) => ({ userId: id, ...u })));
    }
    if (!roomCode) return;
    // 10 s grace period — fold hand if still disconnected
    setTimeout(() => void this.foldOnDisconnect(roomCode, userId), 10_000);
    // 2 min grace period — remove from table entirely if still disconnected
    const existing = this.disconnectRemovalTimers.get(userId);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => void this.removePlayerOnDisconnect(roomCode, userId), 2 * 60 * 1000);
    this.disconnectRemovalTimers.set(userId, t);
  }

  @SubscribeMessage('game:join')
  async handleJoinRoom(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    client.data.roomCode = code;
    await client.join(`room:${code}`);
    await client.join(`user:${client.data.userId as string}`);

    let state: GameState | null = null;
    try {
      state = await this.redisState.getGameState(code);
    } catch {
      client.emit('game:not-found');
      return;
    }

    if (!state) {
      // If the room is marked PLAYING in the DB but has no Redis state, the game
      // was lost (crash/Redis eviction). Reset to WAITING so the client stops
      // polling and shows the waiting room instead of "Oyun başlıyor..." forever.
      try {
        const dbRoom = await this.prisma.room.findUnique({ where: { code }, select: { status: true } });
        if (dbRoom?.status === 'PLAYING') {
          console.warn(`[handleJoinRoom] ${code} is PLAYING but has no Redis state — resetting to WAITING`);
          await this.prisma.room.update({ where: { code }, data: { status: 'WAITING' } });
        }
      } catch { /* non-fatal — just fall through to game:not-found */ }
      client.emit('game:not-found');
      return;
    }

    client.emit('game:state', this.toPublicState(state));

    const me = state.players.find(p => p.userId === (client.data.userId as string));
    if (me?.holeCards.length) {
      client.emit('game:private-cards', { holeCards: me.holeCards });
    }

    if (state.phase === 'SHOWDOWN' && state.winners) {
      client.emit('game:showdown', this.buildShowdownPayload(state));
    }

    // Send chat history to reconnecting player
    try {
      const histRaw = await this.redisState.getRaw(`chat:${code}`);
      if (histRaw) {
        const history = JSON.parse(histRaw) as object[];
        client.emit('chat:history', history);
      }
    } catch { /* non-critical */ }

    this.server.to(`room:${code}`).emit('chat:message', {
      username: 'System',
      message: `${client.data.username as string} masaya katıldı`,
      timestamp: new Date().toTimeString().slice(0, 5),
      isSystem: true,
    });

    // Send current sit-out status so joining client can render badges immediately
    const room = await this.prisma.room.findUnique({ where: { code }, select: { id: true } });
    if (room) {
      const sittingOuts = await this.prisma.roomPlayer.findMany({
        where: { roomId: room.id, isSittingOut: true },
        select: { userId: true },
      });
      if (sittingOuts.length > 0) {
        client.emit('sit-out:init', { sittingOutIds: sittingOuts.map(s => s.userId) });
      }
    }
  }

  @SubscribeMessage('game:action')
  async handleAction(
    client: Socket,
    data: { roomCode: string; action: PlayerAction; amount?: number },
  ) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;

    const state = await this.redisState.getGameState(code);
    if (!state) { client.emit('game:error', { message: 'Game not found' }); return; }

    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) {
      client.emit('game:error', { message: 'Not your turn' });
      return;
    }

    try {
      const prevPhase = state.phase;
      // Enable run-it-twice for non-tournament cash games
      if (!state.tournamentId) state.runItTwiceEnabled = true;

      // --- Insurance: offer before board runs out ---
      if (this.wouldTriggerRunout(state, userId, data.action, data.amount)) {
        const nonFolded = state.players.filter(p => p.isActive && !p.isFolded);
        if (nonFolded.length >= 2 && nonFolded.length <= 4 && state.communityCards.length < 5) {
          const equities = monteCarloEquity(
            nonFolded.map(p => p.holeCards),
            state.communityCards,
            [...state.deck],
            state.gameType ?? 'holdem',
            1000,
          );
          const payoutsForRoom: { userId: string; premium: number; payout: number }[] = [];
          for (let i = 0; i < nonFolded.length; i++) {
            const p = nonFolded[i];
            const eq = equities[i];
            if (eq >= 0.15 && eq <= 0.45 && !p.username.startsWith('Bot_')) {
              const { premium, payout } = insurancePremiumAndPayout(eq, state.pot);
              // Check player has enough chips in bankroll
              const userRow = await this.prisma.user.findUnique({ where: { id: p.userId }, select: { chipBalance: true } });
              if ((userRow?.chipBalance ?? 0) >= premium) {
                const accepted = await this.offerInsurance(code, p.userId, eq, state.pot);
                if (accepted) {
                  await this.prisma.user.update({ where: { id: p.userId }, data: { chipBalance: { decrement: premium } } });
                  payoutsForRoom.push({ userId: p.userId, premium, payout });
                  this.server.to(`user:${p.userId}`).emit('insurance:accepted', { premium, payout });
                }
              }
            }
          }
          if (payoutsForRoom.length > 0) this.pendingInsurancePayouts.set(code, payoutsForRoom);
        }
      }
      // --- End Insurance ---

      const next = processAction(state, userId, data.action, data.amount);
      await this.redisState.saveGameState(code, next);
      this.server.to(`room:${code}`).emit('game:state', this.toPublicState(next));
      // Deduct consumed timebank time (no-op if timebank wasn't active)
      this.consumeTimebank(code, userId);
      if (next.phase === 'RUN_IT_TWICE') {
        this.clearHumanTimeout(code);
        const allInPlayers = next.players.filter(p => p.isActive && !p.isFolded);
        const playerIds = allInPlayers.map(p => p.userId);
        const humanIds = playerIds.filter(id => !this.botService.isBot(next.players.find(p => p.userId === id)?.username ?? ''));
        if (humanIds.length < 2) {
          // At least one bot: auto-decline (bots don't run it twice)
          await this.completeRunItTwice(code, false);
        } else {
          const timer = setTimeout(() => {
            this.runItTwiceOffers.delete(code);
            void this.completeRunItTwice(code, false);
          }, 10_000);
          this.runItTwiceOffers.set(code, { accepted: new Set(), playerIds: humanIds, timer });
          this.server.to(`room:${code}`).emit('run-it-twice:offer', {
            playerIds: humanIds,
            board1: next.runItTwiceBoard1,
            board2: next.runItTwiceBoard2,
            timeoutMs: 10_000,
          });
        }
      } else if (next.phase === 'SHOWDOWN') {
        this.clearHumanTimeout(code);
        await this.persistShowdownResult(next);
        const isUncontested = next.winners?.[0]?.handDescription === 'Won uncontested';
        this.server.to(`room:${code}`).emit('game:showdown', this.buildShowdownPayload(next, false));
        this.emitShowMuckOptions(code, next);
        this.scheduleNextHand(code, isUncontested ? 10_000 : 8_000);
      } else {
        this.scheduleBotAction(code, this.getBotDelay(prevPhase, next.phase, 1400));
        this.scheduleNextPlayerTimeout(code, next);
      }
    } catch (err) {
      client.emit('game:error', { message: err instanceof Error ? err.message : 'Action failed' });
    }
  }

  @SubscribeMessage('game:straddle')
  async handleStraddle(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const state = await this.redisState.getGameState(code);
    if (!state) return;
    if (state.tournamentId) return; // no straddle in tournaments
    const player = state.players.find(p => p.userId === userId);
    if (!player || !player.isActive) return;
    // Toggle: if already set by this player, clear it; otherwise set
    state.straddleNextHandUserId = state.straddleNextHandUserId === userId ? undefined : userId;
    await this.redisState.saveGameState(code, state);
    client.emit('straddle:toggled', { enabled: state.straddleNextHandUserId === userId });
  }

  @SubscribeMessage('rabbit:hunt')
  async handleRabbitHunt(client: Socket, data: { roomCode: string }) {
    const RABBIT_COST = 5;
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;

    const state = await this.redisState.getGameState(code);
    if (!state) { client.emit('rabbit:result', { error: 'Game not found' }); return; }

    const player = state.players.find(p => p.userId === userId);
    if (!player) { client.emit('rabbit:result', { error: 'Not in game' }); return; }
    if (!player.isFolded) { client.emit('rabbit:result', { error: 'You have not folded' }); return; }
    if (state.phase === 'SHOWDOWN' || state.communityCards.length >= 5) {
      client.emit('rabbit:result', { error: 'Board is already complete' }); return;
    }
    if (player.chips < RABBIT_COST) { client.emit('rabbit:result', { error: 'Not enough chips' }); return; }

    // Deduct chips and reveal remaining cards from deck
    player.chips -= RABBIT_COST;
    const remaining = [...state.deck].reverse(); // deck is stored with pop() order; reverse for display
    const communityNeeded = 5 - state.communityCards.length;
    const revealedCards = remaining.slice(0, communityNeeded);

    await this.redisState.saveGameState(code, state);
    await this.prisma.roomPlayer.updateMany({
      where: { room: { code }, userId },
      data: { chips: { decrement: RABBIT_COST } },
    });

    client.emit('rabbit:result', {
      communityCards: state.communityCards,
      revealedCards,
    });
  }

  private readonly PROFANITY = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'pussy', 'cunt', 'siktir', 'orospu', 'amk', 'bok', 'göt', 'piç'];
  private filterProfanity(text: string): string {
    let result = text;
    for (const word of this.PROFANITY) {
      const re = new RegExp(word, 'gi');
      result = result.replace(re, '*'.repeat(word.length));
    }
    return result;
  }

  private async appendChatHistory(roomCode: string, msg: object): Promise<void> {
    try {
      const key = `chat:${roomCode}`;
      const raw = await this.redisState.getRaw(key);
      const history: object[] = raw ? (JSON.parse(raw) as object[]) : [];
      history.push(msg);
      if (history.length > 50) history.splice(0, history.length - 50);
      await this.redisState.setRaw(key, JSON.stringify(history), 7200);
    } catch { /* non-critical */ }
  }

  @SubscribeMessage('chat:message')
  async handleChatMessage(client: Socket, data: { roomCode: string; message: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const username = client.data.username as string | undefined;
    if (!username || !code) return;
    const raw = (data.message ?? '').trim().slice(0, 200);
    if (!raw) return;
    const message = this.filterProfanity(raw);
    const timestamp = new Date().toTimeString().slice(0, 5);

    // Private DM: /dm @username message
    const dmMatch = message.match(/^\/dm\s+@?(\S+)\s+(.+)$/i);
    if (dmMatch) {
      const targetUsername = dmMatch[1];
      const dmText = dmMatch[2];
      // Find target socket by username
      const sockets = await this.server.in(`room:${code}`).fetchSockets();
      const targetSocket = sockets.find(s => (s.data.username as string | undefined)?.toLowerCase() === targetUsername.toLowerCase());
      if (targetSocket) {
        const dmMsg = { username, message: dmText, timestamp, isSystem: false, isDM: true, dmFrom: username };
        targetSocket.emit('chat:private', dmMsg);
        client.emit('chat:private', { ...dmMsg, dmTo: targetUsername });
      } else {
        client.emit('chat:message', { username: 'System', message: `@${targetUsername} bulunamadı`, timestamp, isSystem: true });
      }
      return;
    }

    const chatMsg = { username, message, timestamp, isSystem: false };
    this.server.to(`room:${code}`).emit('chat:message', chatMsg);
    void this.appendChatHistory(code, chatMsg);
  }

  @SubscribeMessage('chat:mute')
  handleChatMute(client: Socket, data: { targetUsername: string }) {
    // Server acknowledges — actual mute is client-side
    client.emit('chat:muted', { targetUsername: data.targetUsername });
  }

  @SubscribeMessage('game:reaction')
  handleReaction(client: Socket, data: { roomCode: string; emoji: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string | undefined;
    if (!userId || !code) return;
    const allowed = ['👍','❤️','😂','😮','😢','😡'];
    const emoji = allowed.includes(data.emoji) ? data.emoji : null;
    if (!emoji) return;
    this.server.to(`room:${code}`).emit('game:reaction', { userId, emoji });
  }

  @SubscribeMessage('game:rebuy')
  async handleRebuy(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const state = await this.redisState.getGameState(code);
    if (!state) return;

    const playerIdx = state.players.findIndex(p => p.userId === userId);
    if (playerIdx < 0) return;
    if (this.botService.isBot(state.players[playerIdx].username)) return;
    if (state.players[playerIdx].chips > 0) return; // only allow when bust

    const REBUY = 1000;
    state.players[playerIdx].chips = REBUY;
    state.players[playerIdx].isActive = true;

    await this.redisState.saveGameState(code, state);

    try {
      await this.prisma.gamePlayer.updateMany({
        where: { gameId: state.gameId, userId },
        data: { chips: REBUY },
      });
    } catch (err) {
      console.error('Rebuy persistence error:', err);
    }

    this.server.to(`room:${code}`).emit('game:state', this.toPublicState(state));
  }

  @SubscribeMessage('insurance:respond')
  handleInsuranceRespond(client: Socket, data: { roomCode: string; accept: boolean }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const key = `${code}:${userId}`;
    const pending = this.pendingInsurance.get(key);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingInsurance.delete(key);
    pending.resolve(data.accept);
  }

  @SubscribeMessage('run-it-twice:respond')
  async handleRunItTwiceRespond(client: Socket, data: { roomCode: string; accept: boolean }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const offer = this.runItTwiceOffers.get(code);
    if (!offer || !offer.playerIds.includes(userId)) return;

    if (!data.accept) {
      clearTimeout(offer.timer);
      this.runItTwiceOffers.delete(code);
      await this.completeRunItTwice(code, false);
      return;
    }

    offer.accepted.add(userId);
    if (offer.accepted.size >= offer.playerIds.length) {
      clearTimeout(offer.timer);
      this.runItTwiceOffers.delete(code);
      await this.completeRunItTwice(code, true);
    }
  }

  private async completeRunItTwice(code: string, both: boolean): Promise<void> {
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase !== 'RUN_IT_TWICE') return;
    const next = resolveRunItTwice(state, both);
    await this.redisState.saveGameState(code, next);
    await this.persistShowdownResult(next);
    this.server.to(`room:${code}`).emit('game:state', this.toPublicState(next));
    this.server.to(`room:${code}`).emit('game:showdown', {
      ...this.buildShowdownPayload(next),
      runItTwice: both,
      board1: next.runItTwiceBoard1,
      board2: both ? next.runItTwiceBoard2 : undefined,
    });
    this.scheduleNextHand(code);
  }

  @SubscribeMessage('timebank:activate')
  async handleTimebankActivate(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) return;
    if (this.timebankTimers.has(code)) return; // already active
    // Cancel the regular turn timer and start timebank
    this.clearHumanTimeout(code);
    this.initTimebankIfNeeded(code, userId, !!state.tournamentId);
    this.activateTimebank(code, userId);
  }

  @SubscribeMessage('showdown:reveal')
  async handleShowdownReveal(client: Socket, data: { roomCode: string; cardIndex?: number }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const key = `${code}:${userId}`;
    const t = this.showMuckTimers.get(key);
    if (t) { clearTimeout(t); this.showMuckTimers.delete(key); }
    const state = await this.redisState.getGameState(code);
    if (!state) return;
    const player = state.players.find(p => p.userId === userId);
    if (!player?.holeCards?.length) return;
    const holeCards =
      data.cardIndex !== undefined && data.cardIndex >= 0 && data.cardIndex < player.holeCards.length
        ? [player.holeCards[data.cardIndex]]
        : player.holeCards;
    this.server.to(`room:${code}`).emit('showdown:card-reveal', { userId, holeCards, mucked: false });
  }

  @SubscribeMessage('showdown:muck')
  async handleShowdownMuck(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    const userId = client.data.userId as string;
    const key = `${code}:${userId}`;
    const t = this.showMuckTimers.get(key);
    if (t) { clearTimeout(t); this.showMuckTimers.delete(key); }
    this.server.to(`room:${code}`).emit('showdown:card-reveal', { userId, holeCards: [], mucked: true });
  }

  @SubscribeMessage('tournament:watch')
  async handleTournamentWatch(client: Socket, data: { tournamentId: string }) {
    if (data?.tournamentId) await client.join(`tournament:${data.tournamentId}`);
  }

  @SubscribeMessage('tournament:unwatch')
  async handleTournamentUnwatch(client: Socket, data: { tournamentId: string }) {
    if (data?.tournamentId) await client.leave(`tournament:${data.tournamentId}`);
  }

  @SubscribeMessage('game:next-hand')
  async handleNextHand(client: Socket, data: { roomCode: string }) {
    const code = (data?.roomCode ?? '').toUpperCase();
    console.log(`[handleNextHand] ${code} — client triggered`);
    // Cancel the server-side fallback timer — client already triggered it
    const t = this.nextHandTimers.get(code);
    if (t) { clearTimeout(t); this.nextHandTimers.delete(code); }
    try {
      await this.doNextHand(code);
    } catch (err) {
      console.error(`[handleNextHand] doNextHand threw for ${code}, scheduling retry:`, err);
      this.scheduleNextHand(code, 2000);
    }
  }

  // Schedule server-side auto-advance after a showdown.
  // If a client emits game:next-hand first, the timer is cancelled.
  private scheduleNextHand(code: string, delayMs = 5000): void {
    console.log(`[scheduleNextHand] ${code} in ${delayMs}ms`);
    const existing = this.nextHandTimers.get(code);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      console.log(`[scheduleNextHand] ${code} timer fired — calling doNextHand`);
      this.nextHandTimers.delete(code);
      void this.doNextHand(code).catch(err => {
        console.error(`[scheduleNextHand] doNextHand threw for ${code}:`, err);
        // Retry once after 3 s so a transient DB/Redis error doesn't permanently
        // freeze the game at SHOWDOWN phase.
        this.scheduleNextHand(code, 3000);
      });
    }, delayMs);
    this.nextHandTimers.set(code, t);
  }

  private async doNextHand(code: string): Promise<void> {
    console.log(`[doNextHand] ${code} — entering`);
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase !== 'SHOWDOWN') {
      console.log(`[doNextHand] ${code} — skipped (phase=${state?.phase ?? 'null'})`);
      return;
    }

    try {

    // ── Sit-out check (skipped for tournament tables) ────────────────────────
    const isTournament = !!state.tournamentId;
    const room = await this.prisma.room.findUnique({ where: { code }, select: { id: true } });
    const sittingOutPlayers = room && !isTournament
      ? await this.prisma.roomPlayer.findMany({
          where: { roomId: room.id, isSittingOut: true },
          include: { user: { select: { username: true } } },
        })
      : [];

    const TEN_MINUTES = 10 * 60 * 1000;
    const now = new Date();
    const sittingOutIds = new Set<string>();
    const autoRemovedIds = new Set<string>();

    for (const sp of sittingOutPlayers) {
      const elapsed = sp.sitOutStartTime ? now.getTime() - sp.sitOutStartTime.getTime() : 0;
      if (elapsed >= TEN_MINUTES) {
        try {
          // Use live chip count from Redis; fall back to DB value if player isn't in game state
          const livePlayer = state.players.find(p => p.userId === sp.userId);
          const chipsToReturn = livePlayer?.chips ?? sp.chips;
          await this.prisma.$transaction([
            this.prisma.user.update({ where: { id: sp.userId }, data: { chipBalance: { increment: chipsToReturn } } }),
            this.prisma.roomPlayer.delete({ where: { id: sp.id } }),
          ]);
          this.server.to(`room:${code}`).emit('player-left', { userId: sp.userId });
          this.server.to(`room:${code}`).emit('chat:message', {
            username: 'System',
            message: `${sp.user.username} hareketsizlik nedeniyle masadan kaldırıldı`,
            timestamp: now.toTimeString().slice(0, 5),
            isSystem: true,
          });
          console.log(`[doNextHand/afk-remove] ${sp.user.username} from ${code}: returned ${chipsToReturn} chips`);
          autoRemovedIds.add(sp.userId);
        } catch (err) {
          console.error(`Auto-remove sit-out error for ${sp.userId}:`, err);
        }
      } else {
        sittingOutIds.add(sp.userId);
      }
    }

    // ── waitingForBB ──────────────────────────────────────────────────────────
    const waitingForBBPlayers = room
      ? await this.prisma.roomPlayer.findMany({
          where: { roomId: room.id, waitingForBB: true },
          include: { user: { select: { username: true } } },
        })
      : [];

    const wouldBeBBIds = new Set<string>();
    for (const wfb of waitingForBBPlayers) {
      if (autoRemovedIds.has(wfb.userId)) continue;
      const nextBB = this.computeNextBBUserId(state, new Set([wfb.userId]));
      if (nextBB === wfb.userId) {
        wouldBeBBIds.add(wfb.userId);
        sittingOutIds.delete(wfb.userId);
        await this.prisma.roomPlayer.update({
          where: { id: wfb.id },
          data: { waitingForBB: false, isSittingOut: false },
        });
        this.server.to(`room:${code}`).emit('sit-out:changed', { userId: wfb.userId, isSittingOut: false });
        this.server.to(`room:${code}`).emit('chat:message', {
          username: 'System',
          message: `${wfb.user.username} büyük blind'e geldi — el oynuyor`,
          timestamp: now.toTimeString().slice(0, 5),
          isSystem: true,
        });
      }
    }

    // ── pendingPostBB ─────────────────────────────────────────────────────────
    const pendingPostBBPlayers = room
      ? await this.prisma.roomPlayer.findMany({
          where: { roomId: room.id, pendingPostBB: true },
          include: { user: { select: { username: true } } },
        })
      : [];

    const pendingPostBBIds = new Set(pendingPostBBPlayers.map(p => p.userId));
    for (const pp of pendingPostBBPlayers) {
      await this.prisma.roomPlayer.update({ where: { id: pp.id }, data: { pendingPostBB: false } });
    }

    for (const sp of sittingOutPlayers) {
      if (sittingOutIds.has(sp.userId) && !wouldBeBBIds.has(sp.userId)) {
        this.server.to(`room:${code}`).emit('chat:message', {
          username: 'System',
          message: `${sp.user.username} bu eli bekliyor`,
          timestamp: now.toTimeString().slice(0, 5),
          isSystem: true,
        });
      }
    }

    const updated: GameState = {
      ...state,
      players: state.players.map((p: GamePlayer) => ({
        ...p,
        isActive: (
          (p.isActive && p.chips > 0 && !sittingOutIds.has(p.userId) && !autoRemovedIds.has(p.userId))
          || wouldBeBBIds.has(p.userId)
          || pendingPostBBIds.has(p.userId)
        ),
        isFolded: p.isFolded || autoRemovedIds.has(p.userId),
      })),
    };

    // ── Tournament: update blind level + handle eliminations ─────────────────
    if (state.tournamentId && state.tournamentStart) {
      const elapsed = Date.now() - state.tournamentStart;
      const levelIdx = Math.min(
        Math.floor(elapsed / BLIND_LEVEL_DURATION_MS),
        BLIND_LEVELS.length - 1,
      );
      updated.smallBlind = BLIND_LEVELS[levelIdx].small;
      updated.bigBlind = BLIND_LEVELS[levelIdx].big;

      // Notify room when the blind level increases between hands
      if (updated.smallBlind !== state.smallBlind || updated.bigBlind !== state.bigBlind) {
        this.server.to(`room:${code}`).emit('tournament:blind-up', {
          level: levelIdx + 1,
          smallBlind: updated.smallBlind,
          bigBlind: updated.bigBlind,
        });
      }

      // Notify when rebuy deadline is crossed and add-on is available
      const deadline = updated.tournamentRebuyDeadlineHand ?? 0;
      if (
        updated.tournamentAddonAllowed &&
        deadline > 0 &&
        updated.handNumber > deadline &&
        !updated.tournamentAddonNotified
      ) {
        updated.tournamentAddonNotified = true;
        this.server.to(`room:${code}`).emit('tournament:addon-available', {
          tournamentId: state.tournamentId,
          addonChips: updated.tournamentAddonChips ?? 0,
        });
      }

      // Detect newly-eliminated players (were active last hand, now chips=0)
      const justEliminated = state.players.filter(
        p => p.isActive && !updated.players.find(u => u.userId === p.userId)?.isActive,
      ).map(p => p.userId);

      if (justEliminated.length > 0) {
        const remaining = updated.players.filter(p => p.isActive && p.chips > 0).length;
        // Last hand's winner is the eliminator for mystery bounty credit
        const eliminatorId = state.winners?.[0]?.userId;
        const elimResults = await this.tournamentService.handleEliminations(
          state.tournamentId, justEliminated, remaining, eliminatorId,
        );
        const totalPlayers = state.players.length;
        for (const { userId: uid, position, bountyWon, bountyGrowth } of elimResults) {
          const elim = state.players.find(p => p.userId === uid);
          if (elim) {
            this.server.to(`room:${code}`).emit('chat:message', {
              username: 'System',
              message: `${elim.username} turnuvadan elendi! (${position}. sıra)`,
              timestamp: new Date().toTimeString().slice(0, 5),
              isSystem: true,
            });
            this.server.to(`user:${uid}`).emit('tournament:eliminated', {
              position,
              totalPlayers,
            });
            if (bountyWon && eliminatorId) {
              const eliminator = state.players.find(p => p.userId === eliminatorId);
              // Update in-memory bounty for KO tournaments
              if (bountyGrowth && state.tournamentBounties) {
                state.tournamentBounties[eliminatorId] =
                  (state.tournamentBounties[eliminatorId] ?? 0) + bountyGrowth;
              }
              const isKO = !!bountyGrowth;
              this.server.to(`user:${eliminatorId}`).emit('bounty:won', {
                eliminatedUsername: elim.username,
                amount: bountyWon,
                bountyGrowth,
              });
              this.server.to(`room:${code}`).emit('chat:message', {
                username: 'System',
                message: isKO
                  ? `${eliminator?.username ?? 'Oyuncu'} ödül kazandı: 💰 +${bountyWon} çip (ödülü büyüdü: ${(state.tournamentBounties?.[eliminatorId] ?? 0)} çip)`
                  : `${eliminator?.username ?? 'Oyuncu'} gizli ödül kazandı: 🎁 +${bountyWon} çip!`,
                timestamp: new Date().toTimeString().slice(0, 5),
                isSystem: true,
              });
            }
          }
        }
        // Broadcast bracket update to lobby watchers
        if (state.tournamentId) {
          this.server.to(`tournament:${state.tournamentId}`).emit('tournament:bracket-update', { tournamentId: state.tournamentId });
        }
      }
    }

    const stillIn = updated.players.filter(p => p.isActive);
    console.log(`[doNextHand] ${code} — stillIn=${stillIn.length}, players=${updated.players.map(p => p.username).join(',')}`);
    if (stillIn.length < 2) {
      this.clearHumanTimeout(code);

      // Tournament winner — distribute prizes then close
      if (state.tournamentId && stillIn.length === 1) {
        const winner = stillIn[0];
        const payouts = await this.tournamentService.distributePrizes(state.tournamentId, winner.userId);
        if (!winner.username.startsWith('Bot_')) {
          await this.grantXP(winner.userId, XP_WIN_TOURNAMENT);
        }
        this.server.to(`room:${code}`).emit('tournament:over', {
          winner: { userId: winner.userId, username: winner.username },
          payouts,
        });
        await this.redisState.deleteGameState(code);
        await this.resetRoom(code);
        return;
      }

      await this.syncChipBalances(code, updated.players);
      if (stillIn.length === 1 && !this.botService.isBot(stillIn[0].username)) {
        this.server.to(`room:${code}`).emit('game:over', { winner: stillIn[0] });
      } else {
        this.server.to(`room:${code}`).emit('game:over', { winner: stillIn[0] ?? null });
      }
      await this.redisState.deleteGameState(code);
      await this.resetRoom(code);
      return;
    }

    console.log(`[doNextHand] ${code} — calling startHand for hand #${updated.handNumber + 1}`);
    const next = startHand(updated);

    for (const userId of pendingPostBBIds) {
      const pIdx = next.players.findIndex(p => p.userId === userId);
      if (pIdx < 0) continue;
      const p = next.players[pIdx];
      if (p.currentBet === 0 && p.chips >= next.bigBlind) {
        const postAmt = Math.min(next.bigBlind, p.chips);
        next.players[pIdx] = {
          ...p,
          chips:      p.chips - postAmt,
          currentBet: postAmt,
          totalBet:   postAmt,
          hasActed:   false,
          isAllIn:    p.chips - postAmt === 0,
        };
        next.pot += postAmt;
      }
    }

    await this.redisState.saveGameState(code, next);
    this.server.to(`room:${code}`).emit('game:state', this.toPublicState(next));

    for (const player of next.players) {
      if (player.holeCards.length > 0) {
        this.server.to(`user:${player.userId}`).emit('game:private-cards', { holeCards: player.holeCards });
      }
    }

    this.server.to(`room:${code}`).emit('chat:message', {
      username: 'System',
      message: `El #${next.handNumber} başlıyor`,
      timestamp: new Date().toTimeString().slice(0, 5),
      isSystem: true,
    });

    console.log(`[doNextHand] ${code} — hand #${next.handNumber} started, emitting game:state`);

    // 2000ms delay so all clients finish their hole-card flip animation
    this.scheduleBotAction(code, 2000);
    this.scheduleNextPlayerTimeout(code, next);

    } catch (err) {
      console.error(`[doNextHand] uncaught error in ${code}:`, err);
      throw err; // re-throw so handleNextHand can retry
    }
  }

  async initializeHand(
    roomCode: string,
    gameId: string,
    players: Array<{ userId: string; username: string; avatar: string; seatNumber: number; chips: number }>,
    smallBlind: number,
    bigBlind: number,
    gameType = 'holdem',
    tournamentId?: string,
    tournamentStart?: number,
    isSpinGo?: boolean,
    spinGoMultiplier?: number,
    spinGoPrizePool?: number,
    speed?: string,
    tournamentBounties?: Record<string, number>,
    tournamentRebuyDeadlineHand?: number,
    tournamentAddonAllowed?: boolean,
    tournamentAddonChips?: number,
  ): Promise<void> {
    const state = initGame(players, smallBlind, bigBlind, gameId, roomCode, gameType, tournamentId, tournamentStart, isSpinGo, spinGoMultiplier, spinGoPrizePool, speed, tournamentRebuyDeadlineHand, tournamentAddonAllowed, tournamentAddonChips);
    if (tournamentBounties) state.tournamentBounties = tournamentBounties;
    // Enrich player levels for display (non-critical, best-effort)
    try {
      const humanIds = players.filter(p => !p.username.startsWith('Bot_')).map(p => p.userId);
      if (humanIds.length > 0) {
        const userLevels = await this.prisma.user.findMany({ where: { id: { in: humanIds } }, select: { id: true, level: true } });
        const levelMap = new Map(userLevels.map(u => [u.id, u.level]));
        for (const p of state.players) { p.level = levelMap.get(p.userId) ?? 1; }
      }
    } catch { /* non-critical */ }
    const hand = startHand(state);
    await this.redisState.saveGameState(roomCode, hand);
    this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(hand));
    for (const player of hand.players) {
      if (player.holeCards.length > 0) {
        this.server.to(`user:${player.userId}`).emit('game:private-cards', {
          holeCards: player.holeCards,
        });
      }
    }
    // 2000ms delay so all clients finish their 1700ms hole-card flip animation
    // before the first bot action fires.
    this.scheduleBotAction(roomCode, 2000);
    this.scheduleNextPlayerTimeout(roomCode, hand);
  }

  // Called by RoomController after a mid-game player makes their BB choice.
  async addMidGamePlayer(
    roomCode: string,
    playerInfo: { userId: string; seatNumber: number; chips: number; username: string; avatar: string; choice: 'wait' | 'post' },
  ): Promise<void> {
    const state = await this.redisState.getGameState(roomCode);
    if (!state) return;

    // Don't add twice
    if (state.players.find(p => p.userId === playerInfo.userId)) {
      this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(state));
      return;
    }

    const newPlayer: GamePlayer = {
      userId: playerInfo.userId,
      username: playerInfo.username,
      avatar: playerInfo.avatar,
      seatNumber: playerInfo.seatNumber,
      chips: playerInfo.chips,
      holeCards: [],
      currentBet: 0,
      totalBet: 0,
      isFolded: false,
      isAllIn: false,
      isActive: false, // always inactive until the next hand
      hasActed: false,
    };

    const sortedPlayers = [...state.players, newPlayer].sort((a, b) => a.seatNumber - b.seatNumber);
    // After re-sorting, dealerIndex may point to the wrong player if the new
    // player's seat falls before the current dealer in seat order. Resolve by
    // finding the dealer by userId in the new sorted array.
    const dealerUserId = state.players[state.dealerIndex]?.userId;
    const fixedDealerIndex = dealerUserId
      ? sortedPlayers.findIndex(p => p.userId === dealerUserId)
      : state.dealerIndex;

    const updated: GameState = {
      ...state,
      players: sortedPlayers,
      dealerIndex: fixedDealerIndex >= 0 ? fixedDealerIndex : state.dealerIndex,
    };

    // Persist as a GamePlayer DB record so syncChipBalances works at game end
    try {
      await this.prisma.gamePlayer.create({
        data: {
          gameId: state.gameId,
          userId: playerInfo.userId,
          seatNumber: playerInfo.seatNumber,
          chips: playerInfo.chips,
          isActive: false,
        },
      });
    } catch {
      // already exists — ignore
    }

    await this.redisState.saveGameState(roomCode, updated);
    this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(updated));

    const msg = playerInfo.choice === 'wait'
      ? `${playerInfo.username} masaya katıldı — büyük blind için bekliyor`
      : `${playerInfo.username} masaya katıldı — sonraki ele giriyor`;

    this.server.to(`room:${roomCode}`).emit('chat:message', {
      username: 'System',
      message: msg,
      timestamp: new Date().toTimeString().slice(0, 5),
      isSystem: true,
    });
  }

  // Simulate one dealer advance to find which userId would be BB next hand,
  // treating extraActiveIds as temporarily active (for waitingForBB logic).
  private computeNextBBUserId(state: GameState, extraActiveIds: Set<string>): string | null {
    const players = state.players.map(p => ({
      ...p,
      isActive: (p.isActive || extraActiveIds.has(p.userId)) && p.chips > 0,
    }));

    let d = state.dealerIndex;
    if (state.handNumber > 0) {
      let tries = 0;
      do {
        d = (d + 1) % players.length;
        tries++;
      } while (!players[d].isActive && tries < players.length);
    }

    const active = players
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.isActive)
      .map(({ i }) => i);

    if (active.length < 2) return null;

    const n = active.length;
    const dealerPos = active.indexOf(d);
    if (dealerPos < 0) return null;

    const isHeadsUp = n === 2;
    const sbPos = isHeadsUp ? dealerPos : (dealerPos + 1) % n;
    const bbPos = (sbPos + 1) % n;

    return players[active[bbPos]].userId;
  }

  // Called by RoomController when a player leaves while a game is active.
  async handlePlayerLeave(roomCode: string, userId: string): Promise<void> {
    const state = await this.redisState.getGameState(roomCode);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;

    const playerIdx = state.players.findIndex(p => p.userId === userId);
    if (playerIdx < 0) return;

    if (state.players[state.currentPlayerIndex]?.userId === userId) {
      // It is their turn — fold through the engine so all transitions are handled correctly.
      try {
        const prevPhase = state.phase;
        const next = processAction(state, userId, 'fold');
        await this.redisState.saveGameState(roomCode, next);
        this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(next));
        if (next.phase === 'SHOWDOWN') {
          await this.persistShowdownResult(next);
          this.server.to(`room:${roomCode}`).emit('game:showdown', this.buildShowdownPayload(next));
          this.scheduleNextHand(roomCode);
        } else {
          this.scheduleBotAction(roomCode, this.getBotDelay(prevPhase, next.phase, 1400));
        }
      } catch (err) {
        console.error(`handlePlayerLeave (in-turn) error in room ${roomCode}:`, err);
      }
      return;
    }

    // Not their turn — mark folded/inactive directly.
    const next: GameState = {
      ...state,
      players: state.players.map((p, i) =>
        i === playerIdx ? { ...p, isFolded: true, isActive: false } : p
      ),
    };

    const nonFolded = next.players.filter(p => p.isActive && !p.isFolded);
    if (nonFolded.length === 1) {
      // Only one player left — award pot uncontested.
      const winner = nonFolded[0];
      const winnerChips = winner.chips + next.pot;
      const finalState: GameState = {
        ...next,
        players: next.players.map(p =>
          p.userId === winner.userId ? { ...p, chips: winnerChips } : p
        ),
        winners: [{
          userId: winner.userId,
          username: winner.username,
          amount: next.pot,
          handDescription: 'Won uncontested',
          holeCards: winner.holeCards,
        }],
        pot: 0,
        phase: 'SHOWDOWN',
      };
      await this.redisState.saveGameState(roomCode, finalState);
      await this.persistShowdownResult(finalState);
      this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(finalState));
      this.server.to(`room:${roomCode}`).emit('game:showdown', this.buildShowdownPayload(finalState));
      this.scheduleNextHand(roomCode);
    } else {
      await this.redisState.saveGameState(roomCode, next);
      this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(next));
      this.scheduleBotAction(roomCode, 500);
    }
  }

  // ── disconnect fold ──────────────────────────────────────────────────────────

  private async foldOnDisconnect(roomCode: string, userId: string): Promise<void> {
    // Abort if the player has reconnected with any socket in the last 10 s
    const sockets = await this.server.in(`user:${userId}`).fetchSockets();
    if (sockets.length > 0) return;

    const state = await this.redisState.getGameState(roomCode);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;

    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) return;

    try {
      const prevPhase = state.phase;
      const next = processAction(state, userId, 'fold');
      await this.redisState.saveGameState(roomCode, next);
      this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(next));
      if (next.phase === 'SHOWDOWN') {
        await this.persistShowdownResult(next);
        this.server.to(`room:${roomCode}`).emit('game:showdown', this.buildShowdownPayload(next));
        this.scheduleNextHand(roomCode);
      } else {
        this.scheduleBotAction(roomCode, this.getBotDelay(prevPhase, next.phase, 1400));
      }
    } catch (err) {
      console.error(`Disconnect fold error in room ${roomCode}:`, err);
    }
  }

  // ── disconnect removal ───────────────────────────────────────────────────────

  private async removePlayerOnDisconnect(roomCode: string, userId: string): Promise<void> {
    this.disconnectRemovalTimers.delete(userId);
    // Abort if player has reconnected
    const sockets = await this.server.in(`user:${userId}`).fetchSockets();
    if (sockets.length > 0) return;

    try {
      const seat = await this.prisma.roomPlayer.findFirst({
        where: { userId, room: { code: roomCode } },
      });
      if (!seat) return;

      // Use live Redis chip count so the refund reflects actual winnings/losses
      const gameState = await this.redisState.getGameState(roomCode).catch(() => null);
      const livePlayer = gameState?.players.find(p => p.userId === userId);
      const chipsToReturn = livePlayer?.chips ?? seat.chips;

      await this.prisma.$transaction([
        this.prisma.user.update({ where: { id: userId }, data: { chipBalance: { increment: chipsToReturn } } }),
        this.prisma.roomPlayer.delete({ where: { id: seat.id } }),
      ]);
      this.server.to(`room:${roomCode}`).emit('player-left', { userId });
      console.log(`[removePlayerOnDisconnect] removed ${userId} from ${roomCode} — returned ${chipsToReturn} chips`);

      const humanCount = await this.prisma.roomPlayer.count({
        where: { room: { code: roomCode }, user: { username: { not: { startsWith: 'Bot_' } } } },
      });
      if (humanCount === 0) await this.clearBotOnlyTable(roomCode);
    } catch (err) {
      console.error(`removePlayerOnDisconnect error for ${userId} in ${roomCode}:`, err);
    }
  }

  // ── AFK (human turn timeout) ─────────────────────────────────────────────────

  private clearHumanTimeout(code: string): void {
    const t = this.humanTurnTimers.get(code);
    if (t) { clearTimeout(t); this.humanTurnTimers.delete(code); }
  }

  private clearTimebankTimer(code: string): void {
    const t = this.timebankTimers.get(code);
    if (t) { clearTimeout(t); this.timebankTimers.delete(code); }
    this.timebankStart.delete(code);
  }

  private getTimebankKey(code: string, userId: string): string { return `${code}:${userId}`; }

  private initTimebankIfNeeded(code: string, userId: string, isTournament: boolean): void {
    const key = this.getTimebankKey(code, userId);
    if (!this.timebankRemaining.has(key)) {
      this.timebankRemaining.set(key, isTournament ? TIMEBANK_TOURNAMENT_MS : TIMEBANK_CASH_MS);
    }
  }

  private activateTimebank(code: string, userId: string): void {
    const key = this.getTimebankKey(code, userId);
    const msRemaining = this.timebankRemaining.get(key) ?? 0;
    if (msRemaining <= 0) return;
    this.timebankStart.set(code, Date.now());
    this.server.to(`room:${code}`).emit('timebank:activated', { userId, msRemaining });
    const timer = setTimeout(() => void this.handleTimebankTimeout(code, userId), msRemaining);
    this.timebankTimers.set(code, timer);
  }

  private consumeTimebank(code: string, userId: string): void {
    const startMs = this.timebankStart.get(code);
    if (startMs === undefined) return;
    const used = Date.now() - startMs;
    const key = this.getTimebankKey(code, userId);
    const prev = this.timebankRemaining.get(key) ?? 0;
    this.timebankRemaining.set(key, Math.max(0, prev - used));
    this.clearTimebankTimer(code);
  }

  private async handleTimebankTimeout(code: string, userId: string): Promise<void> {
    this.timebankTimers.delete(code);
    this.timebankStart.delete(code);
    const key = this.getTimebankKey(code, userId);
    this.timebankRemaining.set(key, 0);
    // Reuse the AFK fold logic
    await this.handleHumanAFKFold(code, userId);
  }

  // Start a turn clock for the current human player.
  // When it expires: try timebank first, then auto-fold.
  private scheduleNextPlayerTimeout(code: string, state: GameState): void {
    this.clearHumanTimeout(code);
    this.clearTimebankTimer(code);
    if (state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;
    const current = state.players[state.currentPlayerIndex];
    if (!current || this.botService.isBot(current.username)) return;
    this.initTimebankIfNeeded(code, current.userId, !!state.tournamentId);
    const timeoutMs = SPEED_TIMEOUTS[state.speed ?? 'normal'] ?? AFK_TIMEOUT_MS;
    const timer = setTimeout(() => void this.handleHumanTimeout(code, current.userId), timeoutMs);
    this.humanTurnTimers.set(code, timer);
  }

  private async handleHumanTimeout(code: string, userId: string): Promise<void> {
    this.humanTurnTimers.delete(code);
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) return;

    // If player has timebank remaining, activate it instead of folding
    const key = this.getTimebankKey(code, userId);
    const msRemaining = this.timebankRemaining.get(key) ?? 0;
    if (msRemaining > 0) {
      this.activateTimebank(code, userId);
      return;
    }

    await this.handleHumanAFKFold(code, userId);
  }

  private async handleHumanAFKFold(code: string, userId: string): Promise<void> {
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING') return;
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) return;

    // Mark sitting-out in DB
    try {
      await this.prisma.roomPlayer.updateMany({
        where: { userId, room: { code } },
        data: { isSittingOut: true, sitOutStartTime: new Date() },
      });
      this.server.to(`room:${code}`).emit('sit-out:changed', { userId, isSittingOut: true });
    } catch { /* DB error non-fatal */ }

    // Auto-fold the hand
    try {
      const prevPhase = state.phase;
      const next = processAction(state, userId, 'fold');
      await this.redisState.saveGameState(code, next);
      this.server.to(`room:${code}`).emit('game:state', this.toPublicState(next));
      this.server.to(`room:${code}`).emit('chat:message', {
        username: 'System',
        message: `${current.username} zaman aşımına uğradı — sonraki eller için beklemeye alındı`,
        timestamp: new Date().toTimeString().slice(0, 5),
        isSystem: true,
      });
      if (next.phase === 'SHOWDOWN') {
        await this.persistShowdownResult(next);
        this.server.to(`room:${code}`).emit('game:showdown', this.buildShowdownPayload(next));
        this.scheduleNextHand(code);
      } else {
        this.scheduleBotAction(code, this.getBotDelay(prevPhase, next.phase, 1400));
        this.scheduleNextPlayerTimeout(code, next);
      }
    } catch (err) {
      console.error(`AFK auto-fold error in room ${code}:`, err);
    }
  }

  // ── bot auto-play ────────────────────────────────────────────────────────────

  // delayMs = pause before the bot acts; thinking indicator fires at ~120ms
  private scheduleBotAction(code: string, delayMs = 1400): void {
    // Emit thinking indicator shortly after scheduling so the UI can show dots
    setTimeout(async () => {
      const state = await this.redisState.getGameState(code);
      if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING' || state.phase === 'RUN_IT_TWICE') return;
      const current = state.players[state.currentPlayerIndex];
      if (current && this.botService.isBot(current.username)) {
        this.server.to(`room:${code}`).emit('game:bot-thinking', { userId: current.userId });
      }
    }, 120);

    setTimeout(() => void this.executeBotAction(code), delayMs);
  }

  private async executeBotAction(code: string): Promise<void> {
    const state = await this.redisState.getGameState(code);
    if (!state || state.phase === 'SHOWDOWN' || state.phase === 'WAITING' || state.phase === 'RUN_IT_TWICE') return;

    const current = state.players[state.currentPlayerIndex];
    if (!current || !this.botService.isBot(current.username)) return;

    const { action, amount } = this.botService.decideAction(state, current.userId);
    try {
      const prevPhase = state.phase;
      if (!state.tournamentId) state.runItTwiceEnabled = true;
      const next = processAction(state, current.userId, action, amount);
      await this.redisState.saveGameState(code, next);
      this.server.to(`room:${code}`).emit('game:state', this.toPublicState(next));
      if (next.phase === 'RUN_IT_TWICE') {
        this.clearHumanTimeout(code);
        // Bot involved → auto-decline
        await this.completeRunItTwice(code, false);
      } else if (next.phase === 'SHOWDOWN') {
        this.clearHumanTimeout(code);
        await this.persistShowdownResult(next);
        this.server.to(`room:${code}`).emit('game:showdown', this.buildShowdownPayload(next));
        this.scheduleNextHand(code);
      } else {
        this.scheduleBotAction(code, this.getBotDelay(prevPhase, next.phase, 1000));
        this.scheduleNextPlayerTimeout(code, next);
      }
    } catch (err) {
      console.error(`Bot action error in room ${code}:`, err);
    }
  }

  // ── module init / periodic cleanup ──────────────────────────────────────────

  onModuleInit() {
    // Run once after startup to evict any stuck/offline players from a previous crash
    setTimeout(() => void this.cleanupBotOnlyTables(), 8_000);
    // Ongoing: every 2 minutes
    setInterval(() => void this.cleanupBotOnlyTables(), 2 * 60 * 1000);
  }

  private async cleanupBotOnlyTables(): Promise<void> {
    try {
      const rooms = await this.prisma.room.findMany({
        where: { status: { in: ['WAITING', 'PLAYING'] } },
        include: {
          roomPlayers: { include: { user: { select: { id: true, username: true } } } },
        },
      });

      const connectedSockets = await this.server.fetchSockets();
      const connectedUserIds = new Set(
        connectedSockets.map(s => (s.data as { userId?: string }).userId).filter(Boolean),
      );

      for (const room of rooms) {
        if (room.roomPlayers.length === 0) continue;

        const hasHuman = room.roomPlayers.some(p => !p.user.username.startsWith('Bot_'));
        if (!hasHuman) {
          await this.clearBotOnlyTable(room.code);
          continue;
        }

        // WAITING + PLAYING rooms: remove offline humans who have no pending timer
        for (const rp of room.roomPlayers) {
          if (rp.user.username.startsWith('Bot_')) continue;
          if (connectedUserIds.has(rp.user.id)) continue;
          // Already have a pending removal timer — don't double-remove
          if (this.disconnectRemovalTimers.has(rp.user.id)) continue;
          // Player is offline and has no pending timer — force-remove them now
          console.log(`[cleanup] removing stuck offline player ${rp.user.username} from ${room.code}`);
          await this.removePlayerOnDisconnect(room.code, rp.user.id);
        }
      }
    } catch (err) {
      console.error('cleanupBotOnlyTables error:', err);
    }
  }

  // Public so RoomController can call it after leave/kick-bot.
  async clearBotOnlyTable(roomCode: string): Promise<void> {
    const upperCode = roomCode.toUpperCase();
    try {
      const room = await this.prisma.room.findUnique({
        where: { code: upperCode },
        include: {
          roomPlayers: { include: { user: { select: { id: true, username: true } } } },
        },
      });
      if (!room) return;

      const botSeats = room.roomPlayers.filter(p => p.user.username.startsWith('Bot_'));
      if (botSeats.length > 0) {
        await this.prisma.$transaction([
          ...botSeats.map(s =>
            this.prisma.user.update({
              where: { id: s.userId },
              data: { chipBalance: { increment: s.chips } },
            }),
          ),
          ...botSeats.map(s => this.prisma.roomPlayer.delete({ where: { id: s.id } })),
        ]);
        for (const s of botSeats) {
          this.server?.to(`room:${upperCode}`).emit('player-left', { userId: s.userId });
        }
        console.log(`[clearBotOnlyTable] removed ${botSeats.length} bots from ${upperCode}`);
      }

      await this.redisState.deleteGameState(upperCode);
      await this.prisma.room.update({ where: { code: upperCode }, data: { status: 'WAITING' } });
    } catch (err) {
      console.error(`clearBotOnlyTable error for ${upperCode}:`, err);
    }
  }

  // ── room lifecycle ───────────────────────────────────────────────────────────

  private async resetRoom(code: string): Promise<void> {
    try {
      await this.prisma.roomPlayer.deleteMany({ where: { room: { code } } });
      await this.prisma.room.update({ where: { code }, data: { status: 'WAITING' } });
    } catch (err) {
      console.error(`resetRoom error for ${code}:`, err);
    }
  }

  // ── database persistence ─────────────────────────────────────────────────────

  private wouldTriggerRunout(state: GameState, userId: string, action: PlayerAction, amount?: number): boolean {
    if (action === 'fold') return false;
    if (state.communityCards.length >= 5) return false;
    try {
      const s = JSON.parse(JSON.stringify(state)) as GameState;
      s.runItTwiceEnabled = false;
      const next = processAction(s, userId, action, amount);
      return state.phase !== 'SHOWDOWN' && next.phase === 'SHOWDOWN' && !!next.winners;
    } catch { return false; }
  }

  private async offerInsurance(
    roomCode: string,
    userId: string,
    equity: number,
    pot: number,
  ): Promise<boolean> {
    const { premium, payout } = insurancePremiumAndPayout(equity, pot);
    const key = `${roomCode}:${userId}`;
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingInsurance.delete(key);
        resolve(false);
      }, 10_000);
      this.pendingInsurance.set(key, { resolve, timer, premium, payout });
      this.server.to(`user:${userId}`).emit('insurance:offer', {
        equity: Math.round(equity * 100),
        premium,
        payout,
        pot,
        timeoutMs: 10_000,
      });
    });
  }

  private async grantXP(userId: string, amount: number): Promise<void> {
    try {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { xp: true, level: true } });
      if (!user) return;
      const newXP = user.xp + amount;
      const newLevel = getLevelFromXP(newXP);
      await this.prisma.user.update({ where: { id: userId }, data: { xp: newXP, level: newLevel } });
      if (newLevel > user.level) {
        this.server.to(`user:${userId}`).emit('level:up', { level: newLevel, xp: newXP });
      }
    } catch { /* non-critical */ }
  }

  private async persistShowdownResult(state: GameState): Promise<void> {
    if (!state.winners) return;
    try {
      const winnerIds = state.winners.map(w => w.userId);
      const winnerAmounts = new Map(state.winners.map(w => [w.userId, w.amount]));
      const potTotal = state.winners.reduce((sum, w) => sum + w.amount, 0);
      const vpipSet = new Set(state.vpipPlayerIds ?? []);
      const pfrSet = new Set(state.pfrPlayerIds ?? []);

      await Promise.all([
        // Persist final chip counts on GamePlayer records
        ...state.players
          .filter(p => p.isActive)
          .map(p =>
            this.prisma.gamePlayer.updateMany({
              where: { gameId: state.gameId, userId: p.userId },
              data: { chips: p.chips },
            })
          ),
        // Keep RoomPlayer.chips in sync so any leave/disconnect refund is accurate
        ...state.players.map(p =>
          this.prisma.roomPlayer.updateMany({
            where: { room: { code: state.roomCode }, userId: p.userId },
            data: { chips: p.chips },
          })
        ),
        // Record hand history
        this.prisma.handHistory.create({
          data: {
            roomCode: state.roomCode,
            handNumber: state.handNumber,
            pot: state.pot + potTotal,
            winnerIds: JSON.stringify(winnerIds),
            winnerNames: JSON.stringify(state.winners.map(w => w.username)),
            communityCards: JSON.stringify(state.communityCards),
            smallBlind: state.smallBlind,
            bigBlind: state.bigBlind,
            players: {
              create: state.players.map((p, idx) => {
                const won = winnerAmounts.get(p.userId) ?? 0;
                const chipDelta = won > 0 ? won - p.totalBet : -p.totalBet;
                return {
                  userId: p.userId,
                  username: p.username,
                  holeCards: JSON.stringify(p.holeCards),
                  chipDelta,
                  position: idx,
                };
              }),
            },
            actions: {
              create: (state.actionLog ?? []).map(a => ({
                street: a.street,
                username: a.username,
                action: a.action,
                amount: a.amount,
                order: a.order,
              })),
            },
          },
        }),
        // Upsert PlayerStats for each active player
        ...state.players
          .filter(p => p.isActive && !p.username.startsWith('Bot_'))
          .map(p => {
            const wonAmount = winnerAmounts.get(p.userId) ?? 0;
            const isWinner = wonAmount > 0;
            const lostAmount = Math.max(0, p.totalBet - wonAmount);
            return this.prisma.playerStats.upsert({
              where: { userId: p.userId },
              create: {
                userId: p.userId,
                handsPlayed: 1,
                vpipCount: vpipSet.has(p.userId) ? 1 : 0,
                pfrCount: pfrSet.has(p.userId) ? 1 : 0,
                winCount: isWinner ? 1 : 0,
                totalWon: wonAmount,
                totalLost: lostAmount,
                biggestPot: isWinner ? potTotal : 0,
              },
              update: {
                handsPlayed: { increment: 1 },
                ...(vpipSet.has(p.userId) && { vpipCount: { increment: 1 } }),
                ...(pfrSet.has(p.userId) && { pfrCount: { increment: 1 } }),
                ...(isWinner && { winCount: { increment: 1 } }),
                ...(wonAmount > 0 && { totalWon: { increment: wonAmount } }),
                ...(lostAmount > 0 && { totalLost: { increment: lostAmount } }),
              },
            });
          }),
      ]);

      // Update biggestPot for winners where this pot exceeds their record
      if (potTotal > 0 && winnerIds.length > 0) {
        await Promise.all(
          winnerIds.map(uid =>
            this.prisma.$executeRaw`
              UPDATE "PlayerStats"
              SET "biggestPot" = ${potTotal}
              WHERE "userId" = ${uid} AND "biggestPot" < ${potTotal}
            `
          )
        );
      }

      // Check and award achievements for human players
      const isBluffWin = state.winners.length === 1 && state.winners[0].handDescription === 'Won uncontested';
      const isAllInWin = state.players.some(p => p.isAllIn && winnerIds.includes(p.userId));
      await Promise.all(
        state.players
          .filter(p => p.isActive && !p.username.startsWith('Bot_'))
          .map(async p => {
            const wonAmount = winnerAmounts.get(p.userId) ?? 0;
            const isWinner = wonAmount > 0;
            // Get updated handsPlayed count
            const statsRow = await this.prisma.playerStats.findUnique({ where: { userId: p.userId }, select: { handsPlayed: true } });
            const handsPlayed = statsRow?.handsPlayed ?? 0;
            const newAchievements = await this.achievementService.checkAndAward(p.userId, {
              isWinner,
              potAmount: isWinner ? potTotal : 0,
              isBluffWin: isWinner && isBluffWin,
              isAllInWin: isWinner && isAllInWin,
              handsPlayed,
            });
            if (newAchievements.length > 0) {
              this.server.to(`user:${p.userId}`).emit('achievement:unlocked', { types: newAchievements });
              for (const type of newAchievements) {
                const meta = ACHIEVEMENT_META[type];
                await this.notifyUser(p.userId, 'achievement', `Başarı açıldı: ${meta?.icon ?? '🎖'} ${meta?.label ?? type}`);
              }
            }
            if (isWinner && wonAmount >= 500) {
              await this.notifyUser(p.userId, 'chip_win', `${state.roomCode} masasında ${wonAmount.toLocaleString()} çip kazandın! 🎉`);
            }
            // Grant XP: 1 per hand played, +5 for winning
            const xpAmount = XP_PLAY_HAND + (isWinner ? XP_WIN_HAND : 0);
            await this.grantXP(p.userId, xpAmount);
          })
      );
      // --- Insurance payouts ---
      const insurancePays = this.pendingInsurancePayouts.get(state.roomCode);
      if (insurancePays) {
        this.pendingInsurancePayouts.delete(state.roomCode);
        for (const ins of insurancePays) {
          const lost = !winnerIds.includes(ins.userId);
          if (lost) {
            await this.prisma.user.update({ where: { id: ins.userId }, data: { chipBalance: { increment: ins.payout } } });
            this.server.to(`user:${ins.userId}`).emit('insurance:payout', { amount: ins.payout });
            const insPlayer = state.players.find(p => p.userId === ins.userId);
            this.server.to(`room:${state.roomCode}`).emit('chat:message', {
              username: 'Sistem',
              message: `🛡 ${insPlayer?.username ?? ins.userId} sigorta ödemesi aldı: +${ins.payout.toLocaleString()} 🪙`,
              timestamp: new Date().toTimeString().slice(0, 5),
              isSystem: true,
            });
          }
        }
      }
    } catch (err) {
      console.error('persistShowdownResult error:', err);
    }
  }

  // Return each player's current chip stack to their balance when the game ends naturally.
  // We check for an existing RoomPlayer record to avoid double-crediting players who already
  // left via leave/disconnect (those handlers already refunded them when they departed).
  private async syncChipBalances(roomCode: string, players: GamePlayer[]): Promise<void> {
    await Promise.all(
      players
        .filter(p => !this.botService.isBot(p.username))
        .map(async p => {
          try {
            const seat = await this.prisma.roomPlayer.findFirst({
              where: { room: { code: roomCode }, userId: p.userId },
            });
            if (!seat) {
              console.log(`[syncChipBalances] ${p.username} (${roomCode}): no seat record — already left, skipping`);
              return;
            }
            await this.prisma.user.update({
              where: { id: p.userId },
              data: { chipBalance: { increment: p.chips } },
            });
            console.log(`[syncChipBalances] ${p.username} (${roomCode}): returned ${p.chips} chips`);
          } catch (err) {
            console.error(`[syncChipBalances] error for ${p.username}:`, err);
          }
        })
    );
  }

  // ── helpers ──────────────────────────────────────────────────────────────────

  /**
   * Returns the bot-action delay in ms, accounting for card-flip animations.
   * Phase transitions need extra time so clients finish their flip sequences
   * before the next bot action fires.
   *   FLOP  : 3 cards flip at 1000/1600/2200ms → wait 3000ms
   *   TURN/RIVER: 1 card flips at 1000ms (+400ms flip) → wait 2200ms
   * withinPhaseDelay is used when the phase didn't change.
   */
  private getBotDelay(prevPhase: string, nextPhase: string, withinPhaseDelay: number): number {
    if (nextPhase === 'FLOP')  return 3000;
    if (nextPhase === 'TURN' || nextPhase === 'RIVER') return 2200;
    return withinPhaseDelay;
  }

  private toPublicState(state: GameState): PublicGameState {
    return {
      gameId: state.gameId,
      roomCode: state.roomCode,
      phase: state.phase,
      communityCards: state.communityCards,
      pot: state.pot,
      dealerIndex: state.dealerIndex,
      currentPlayerIndex: state.currentPlayerIndex,
      smallBlind: state.smallBlind,
      bigBlind: state.bigBlind,
      currentBet: state.currentBet,
      minRaise: state.minRaise,
      handNumber: state.handNumber,
      gameType: state.gameType ?? 'holdem',
      speed: state.speed,
      tournamentId: state.tournamentId,
      tournamentStart: state.tournamentStart,
      isSpinGo: state.isSpinGo,
      spinGoMultiplier: state.spinGoMultiplier,
      spinGoPrizePool: state.spinGoPrizePool,
      winners: state.winners,
      lastAction: state.lastAction,
      straddlePlayerId: state.straddlePlayerId,
      tournamentBounties: state.tournamentBounties,
      allInEquities: (() => {
        const active = state.players.filter(p => p.isActive && !p.isFolded);
        if (
          active.length >= 2 &&
          active.every(p => p.isAllIn) &&
          state.phase !== 'SHOWDOWN' &&
          state.communityCards.length < 5
        ) {
          const equities = monteCarloEquity(
            active.map(p => p.holeCards),
            state.communityCards,
            state.deck,
            state.gameType ?? 'holdem',
            600,
          );
          const result: Record<string, number> = {};
          active.forEach((p, i) => { result[p.userId] = Math.round(equities[i] * 100); });
          return result;
        }
        return undefined;
      })(),
      players: state.players.map(p => ({
        userId: p.userId,
        username: p.username,
        avatar: p.avatar,
        seatNumber: p.seatNumber,
        chips: p.chips,
        currentBet: p.currentBet,
        totalBet: p.totalBet,
        isFolded: p.isFolded,
        isAllIn: p.isAllIn,
        isActive: p.isActive,
        hasActed: p.hasActed,
        personalityEmoji: this.botService.isBot(p.username)
          ? this.botService.getPersonalityEmoji(p.userId)
          : undefined,
        level: p.level,
      })),
    };
  }

  private buildShowdownPayload(state: GameState, includeAllCards = true) {
    const winnerIds = new Set((state.winners ?? []).map(w => w.userId));
    return {
      winners: state.winners,
      players: state.players
        .filter(p => p.isActive && !p.isFolded)
        .map(p => ({
          userId: p.userId,
          username: p.username,
          // For show/muck: only reveal winner cards immediately; losers reveal optionally
          holeCards: (includeAllCards || winnerIds.has(p.userId)) ? p.holeCards : [],
        })),
    };
  }

  private emitShowMuckOptions(code: string, state: GameState): void {
    if (!state.winners?.length) return;
    const winnerIds = new Set(state.winners.map(w => w.userId));
    const isUncontested = state.winners[0]?.handDescription === 'Won uncontested';
    const activePlayers = state.players.filter(p => p.isActive && !p.isFolded);

    if (isUncontested) {
      // Only the winner gets show-option (everyone else folded)
      const winner = activePlayers.find(p => winnerIds.has(p.userId));
      if (winner && winner.holeCards.length && !this.botService.isBot(winner.username)) {
        this.sendShowOption(code, winner.userId, winner.holeCards, 'uncontested');
      }
    } else {
      // Contested showdown: losers get show-option
      activePlayers
        .filter(p => !winnerIds.has(p.userId) && p.holeCards.length && !this.botService.isBot(p.username))
        .forEach(p => this.sendShowOption(code, p.userId, p.holeCards, 'contested'));
    }
  }

  private sendShowOption(code: string, userId: string, holeCards: import('../game/deck').Card[], type: 'uncontested' | 'contested'): void {
    const key = `${code}:${userId}`;
    const existing = this.showMuckTimers.get(key);
    if (existing) clearTimeout(existing);
    this.server.to(`user:${userId}`).emit('showdown:show-option', { roomCode: code, holeCards, type, timeoutMs: 8000 });
    const t = setTimeout(() => {
      this.showMuckTimers.delete(key);
      // Auto-muck: broadcast that this player mucked (no reveal)
      if (type === 'contested') {
        this.server.to(`room:${code}`).emit('showdown:card-reveal', { userId, holeCards: [], mucked: true });
      }
    }, 8000);
    this.showMuckTimers.set(key, t);
  }

  // Called by TournamentService.rebuy() — restores a player's chips in the live game state
  async addTournamentRebuyChips(roomCode: string, userId: string, chips: number): Promise<void> {
    const state = await this.redisState.getGameState(roomCode);
    if (!state) return;

    const idx = state.players.findIndex(p => p.userId === userId);
    if (idx < 0) return;

    const updated: GameState = {
      ...state,
      players: state.players.map((p, i) =>
        i === idx ? { ...p, chips, isActive: true, isFolded: false } : p,
      ),
    };
    await this.redisState.saveGameState(roomCode, updated);
    this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(updated));
    this.server.to(`user:${userId}`).emit('tournament:rebuy-granted', { chips });
  }

  // Called by TournamentService.register() during late registration on a running tournament
  async addLateRegPlayer(roomCode: string, userId: string, chips: number): Promise<void> {
    const state = await this.redisState.getGameState(roomCode);
    if (!state) return;

    // Already in game state — just restore chips
    const existing = state.players.find(p => p.userId === userId);
    if (existing) {
      await this.addTournamentRebuyChips(roomCode, userId, chips);
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, avatar: true },
    });
    if (!user) return;

    // Assign the next available seat number
    const usedSeats = new Set(state.players.map(p => p.seatNumber));
    let seat = 1;
    while (usedSeats.has(seat)) seat++;

    const newPlayer = {
      userId,
      username: user.username,
      avatar: user.avatar ?? '🦁',
      seatNumber: seat,
      chips,
      holeCards: [] as import('../game/deck').Card[],
      currentBet: 0,
      totalBet: 0,
      isFolded: false,
      isAllIn: false,
      isActive: false, // active from next hand
      hasActed: false,
    };

    const updated: GameState = {
      ...state,
      players: [...state.players, newPlayer].sort((a, b) => a.seatNumber - b.seatNumber),
    };

    try {
      const room = await this.prisma.room.findUnique({ where: { code: roomCode }, select: { id: true } });
      if (room) {
        await this.prisma.roomPlayer.upsert({
          where: { roomId_userId: { roomId: room.id, userId } },
          create: { roomId: room.id, userId, seatNumber: seat, chips },
          update: { chips, seatNumber: seat },
        });
      }
    } catch { /* ignore */ }

    await this.redisState.saveGameState(roomCode, updated);
    this.server.to(`room:${roomCode}`).emit('game:state', this.toPublicState(updated));
  }
}
