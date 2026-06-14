import { freshDeck } from './deck';
import type { Card } from './deck';
import { evaluateBestHand, evaluateBestHandOmaha } from './hand-evaluator';

export type GamePhase = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN' | 'RUN_IT_TWICE';
export type PlayerAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export interface GamePlayer {
  userId: string;
  username: string;
  avatar: string;
  seatNumber: number;
  chips: number;
  holeCards: Card[];
  currentBet: number;
  totalBet: number;
  isFolded: boolean;
  isAllIn: boolean;
  isActive: boolean;
  hasActed: boolean;
  level?: number;
}

export interface SidePot {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface WinnerInfo {
  userId: string;
  username: string;
  amount: number;
  handDescription: string;
  holeCards: Card[];
}

export interface GameState {
  gameId: string;
  roomCode: string;
  phase: GamePhase;
  players: GamePlayer[];
  communityCards: Card[];
  deck: Card[];
  pot: number;
  dealerIndex: number;
  currentPlayerIndex: number;
  smallBlind: number;
  bigBlind: number;
  currentBet: number;
  minRaise: number;
  handNumber: number;
  gameType: string;
  tournamentId?: string;
  tournamentStart?: number;
  tournamentRebuyDeadlineHand?: number;
  tournamentAddonAllowed?: boolean;
  tournamentAddonChips?: number;
  tournamentAddonNotified?: boolean;
  speed?: string;
  isSpinGo?: boolean;
  spinGoMultiplier?: number;
  spinGoPrizePool?: number;
  winners?: WinnerInfo[];
  lastAction?: { userId: string; action: PlayerAction; amount?: number };
  actionLog?: { street: string; username: string; action: string; amount: number; order: number }[];
  vpipPlayerIds?: string[];
  pfrPlayerIds?: string[];
  runItTwiceEnabled?: boolean;
  runItTwiceBoard1?: Card[];
  runItTwiceBoard2?: Card[];
  straddleNextHandUserId?: string;
  straddlePlayerId?: string;
  tournamentBounties?: Record<string, number>;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function initGame(
  players: Array<{ userId: string; username: string; avatar: string; seatNumber: number; chips: number }>,
  smallBlind: number,
  bigBlind: number,
  gameId: string,
  roomCode: string,
  gameType = 'holdem',
  tournamentId?: string,
  tournamentStart?: number,
  isSpinGo?: boolean,
  spinGoMultiplier?: number,
  spinGoPrizePool?: number,
  speed?: string,
  tournamentRebuyDeadlineHand?: number,
  tournamentAddonAllowed?: boolean,
  tournamentAddonChips?: number,
): GameState {
  return {
    gameId,
    roomCode,
    gameType,
    speed,
    tournamentId,
    tournamentStart,
    isSpinGo,
    spinGoMultiplier,
    spinGoPrizePool,
    tournamentRebuyDeadlineHand,
    tournamentAddonAllowed,
    tournamentAddonChips,
    phase: 'WAITING',
    players: [...players]
      .sort((a, b) => a.seatNumber - b.seatNumber)
      .map(p => ({
        userId: p.userId,
        username: p.username,
        avatar: p.avatar,
        seatNumber: p.seatNumber,
        chips: p.chips,
        holeCards: [],
        currentBet: 0,
        totalBet: 0,
        isFolded: false,
        isAllIn: false,
        isActive: true,
        hasActed: false,
      })),
    communityCards: [],
    deck: [],
    pot: 0,
    dealerIndex: 0,
    currentPlayerIndex: 0,
    smallBlind,
    bigBlind,
    currentBet: 0,
    minRaise: bigBlind,
    handNumber: 0,
  };
}

export function startHand(state: GameState): GameState {
  const s = clone(state);

  // Advance dealer button (skip inactive / broke players)
  s.handNumber += 1;
  if (s.handNumber > 1) {
    let d = s.dealerIndex;
    let tries = 0;
    do {
      d = (d + 1) % s.players.length;
      tries++;
    } while ((!s.players[d].isActive || s.players[d].chips <= 0) && tries < s.players.length);
    s.dealerIndex = d;
  }

  // Reset per-hand state
  for (const p of s.players) {
    p.holeCards = [];
    p.currentBet = 0;
    p.totalBet = 0;
    p.isFolded = false;
    p.isAllIn = false;
    p.hasActed = false;
    p.isActive = p.isActive && p.chips > 0;
  }
  s.communityCards = [];
  s.deck = freshDeck();
  s.pot = 0;
  s.currentBet = 0;
  s.minRaise = s.bigBlind;
  s.winners = undefined;
  s.lastAction = undefined;
  s.actionLog = [];
  s.vpipPlayerIds = [];
  s.pfrPlayerIds = [];

  const active = s.players
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.isActive)
    .map(({ i }) => i);

  if (active.length < 1) throw new Error('Not enough active players');

  // Solo mode (for testing) — no blinds, deal cards, let player check through rounds
  if (active.length === 1) {
    const soloIdx = active[0];
    const holesToDeal = s.gameType === 'omaha' ? 4 : 2;
    s.players[soloIdx].holeCards = Array.from({ length: holesToDeal }, () => s.deck.pop()!);
    s.phase = 'PREFLOP';
    s.currentBet = 0;
    s.currentPlayerIndex = soloIdx;
    return s;
  }

  const n = active.length;
  const dealerPos = active.indexOf(s.dealerIndex);
  const isHeadsUp = n === 2;
  const sbPos = isHeadsUp ? dealerPos : (dealerPos + 1) % n;
  const bbPos = (sbPos + 1) % n;
  const utgPos = (bbPos + 1) % n;

  const sbIdx = active[sbPos];
  const bbIdx = active[bbPos];

  // Post blinds
  const sbPlayer = s.players[sbIdx];
  const bbPlayer = s.players[bbIdx];

  const sbAmt = Math.min(s.smallBlind, sbPlayer.chips);
  sbPlayer.chips -= sbAmt;
  sbPlayer.currentBet = sbAmt;
  sbPlayer.totalBet = sbAmt;
  if (sbPlayer.chips === 0) sbPlayer.isAllIn = true;

  const bbAmt = Math.min(s.bigBlind, bbPlayer.chips);
  bbPlayer.chips -= bbAmt;
  bbPlayer.currentBet = bbAmt;
  bbPlayer.totalBet = bbAmt;
  if (bbPlayer.chips === 0) bbPlayer.isAllIn = true;

  s.pot = sbAmt + bbAmt;
  s.currentBet = bbAmt;

  // Straddle: UTG posts 2×BB (only with 3+ players, not heads-up)
  let straddleApplied = false;
  s.straddlePlayerId = undefined;
  if (s.straddleNextHandUserId && n >= 3 && !isHeadsUp) {
    const utgIdx = active[utgPos];
    const utgPlayer = s.players[utgIdx];
    if (utgPlayer.userId === s.straddleNextHandUserId && utgPlayer.chips > 0) {
      const straddleAmt = Math.min(s.bigBlind * 2, utgPlayer.chips);
      utgPlayer.chips -= straddleAmt;
      utgPlayer.currentBet = straddleAmt;
      utgPlayer.totalBet = straddleAmt;
      if (utgPlayer.chips === 0) utgPlayer.isAllIn = true;
      s.pot += straddleAmt;
      s.currentBet = straddleAmt;
      s.straddlePlayerId = utgPlayer.userId;
      straddleApplied = true;
    }
    s.straddleNextHandUserId = undefined;
  }

  // Deal hole cards — 4 for Omaha, 2 for Hold'em
  const holesToDeal = s.gameType === 'omaha' ? 4 : 2;
  for (const idx of active) {
    s.players[idx].holeCards = Array.from({ length: holesToDeal }, () => s.deck.pop()!);
  }

  s.phase = 'PREFLOP';

  // UTG acts first preflop; if straddle: player after UTG acts first; heads-up: SB
  if (straddleApplied) {
    const afterUtgPos = (utgPos + 1) % n;
    s.currentPlayerIndex = active[afterUtgPos];
  } else {
    s.currentPlayerIndex = isHeadsUp ? sbIdx : active[utgPos];
  }

  // Edge case: everyone instantly all-in
  const canAct = s.players.filter(p => p.isActive && !p.isAllIn);
  if (canAct.length <= 1) return runOutBoard(s);

  return s;
}

export function processAction(
  state: GameState,
  userId: string,
  action: PlayerAction,
  amount?: number,
): GameState {
  const s = clone(state);

  const playerIdx = s.players.findIndex(p => p.userId === userId);
  if (playerIdx === -1) throw new Error('Player not in game');
  if (playerIdx !== s.currentPlayerIndex) throw new Error('Not your turn');

  const player = s.players[playerIdx];
  if (player.isFolded) throw new Error('You have already folded');
  if (player.isAllIn) throw new Error('You are already all-in');

  switch (action) {
    case 'fold': {
      player.isFolded = true;
      player.hasActed = true;
      break;
    }

    case 'check': {
      if (player.currentBet < s.currentBet)
        throw new Error(`Cannot check — ${s.currentBet - player.currentBet} to call`);
      player.hasActed = true;
      break;
    }

    case 'call': {
      const toCall = Math.min(s.currentBet - player.currentBet, player.chips);
      amount = toCall; // expose for lastAction badge
      player.chips -= toCall;
      player.currentBet += toCall;
      player.totalBet += toCall;
      s.pot += toCall;
      if (player.chips === 0) player.isAllIn = true;
      player.hasActed = true;
      break;
    }

    case 'raise': {
      if (amount === undefined) throw new Error('Raise amount required');
      // Pot-limit cap for Omaha: max raise = current_bet + (pot + call_amount)
      if (s.gameType === 'omaha') {
        const callAmt = s.currentBet - player.currentBet;
        const potAfterCall = s.pot + callAmt;
        const potLimitCap = s.currentBet + potAfterCall;
        if (amount > potLimitCap) amount = potLimitCap;
      }
      const raiseIncrease = amount - s.currentBet;
      if (raiseIncrease < s.minRaise)
        throw new Error(`Minimum raise to ${s.currentBet + s.minRaise}`);
      const chipsNeeded = amount - player.currentBet;
      if (chipsNeeded > player.chips) throw new Error('Not enough chips');
      const prevBet = s.currentBet;
      player.chips -= chipsNeeded;
      player.currentBet = amount;
      player.totalBet += chipsNeeded;
      s.pot += chipsNeeded;
      if (player.chips === 0) player.isAllIn = true;
      s.minRaise = amount - prevBet;
      s.currentBet = amount;
      for (const p of s.players) {
        if (p.userId !== userId && p.isActive && !p.isFolded && !p.isAllIn) {
          p.hasActed = false;
        }
      }
      player.hasActed = true;
      break;
    }

    case 'allin': {
      const chips = player.chips;
      amount = chips; // expose for lastAction badge
      player.chips = 0;
      player.currentBet += chips;
      player.totalBet += chips;
      s.pot += chips;
      player.isAllIn = true;
      player.hasActed = true;
      if (player.currentBet > s.currentBet) {
        const raiseBy = player.currentBet - s.currentBet;
        if (raiseBy >= s.minRaise) s.minRaise = raiseBy;
        s.currentBet = player.currentBet;
        for (const p of s.players) {
          if (p.userId !== userId && p.isActive && !p.isFolded && !p.isAllIn) {
            p.hasActed = false;
          }
        }
      }
      break;
    }
  }

  s.lastAction = { userId, action, amount };

  // Append to action log for hand history
  if (!s.actionLog) s.actionLog = [];
  s.actionLog.push({
    street: s.phase,
    username: player.username,
    action,
    amount: amount ?? 0,
    order: s.actionLog.length,
  });

  // Track VPIP / PFR for stats (preflop voluntary actions only)
  if (s.phase === 'PREFLOP') {
    if (action === 'call' || action === 'raise' || action === 'allin') {
      if (!s.vpipPlayerIds) s.vpipPlayerIds = [];
      if (!s.vpipPlayerIds.includes(userId)) s.vpipPlayerIds.push(userId);
    }
    if (action === 'raise') {
      if (!s.pfrPlayerIds) s.pfrPlayerIds = [];
      if (!s.pfrPlayerIds.includes(userId)) s.pfrPlayerIds.push(userId);
    }
    if (action === 'allin') {
      // allin counts as PFR only when it raises above the current bet
      const wasRaise = s.players[playerIdx].currentBet > state.currentBet;
      if (wasRaise) {
        if (!s.pfrPlayerIds) s.pfrPlayerIds = [];
        if (!s.pfrPlayerIds.includes(userId)) s.pfrPlayerIds.push(userId);
      }
    }
  }

  // Last player standing?
  const nonFolded = s.players.filter(p => p.isActive && !p.isFolded);
  if (nonFolded.length === 1) {
    const winner = nonFolded[0];
    winner.chips += s.pot;
    s.winners = [{
      userId: winner.userId,
      username: winner.username,
      amount: s.pot,
      handDescription: 'Won uncontested',
      holeCards: winner.holeCards,
    }];
    s.pot = 0;
    s.phase = 'SHOWDOWN';
    return s;
  }

  if (isBettingRoundComplete(s)) return advancePhase(s);

  const nextIdx = nextActingPlayer(s, playerIdx);
  if (nextIdx === -1) return advancePhase(s);
  s.currentPlayerIndex = nextIdx;

  return s;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isBettingRoundComplete(state: GameState): boolean {
  const acting = state.players.filter(p => p.isActive && !p.isFolded && !p.isAllIn);
  if (acting.length === 0) return true;
  return acting.every(p => p.hasActed && p.currentBet === state.currentBet);
}

function nextActingPlayer(state: GameState, fromIndex: number): number {
  const n = state.players.length;
  for (let i = 1; i < n; i++) {
    const idx = (fromIndex + i) % n;
    const p = state.players[idx];
    if (p.isActive && !p.isFolded && !p.isAllIn) return idx;
  }
  return -1;
}

function firstActingAfterDealer(s: GameState): number {
  const n = s.players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (s.dealerIndex + offset) % n;
    const p = s.players[idx];
    if (p.isActive && !p.isFolded && !p.isAllIn) return idx;
  }
  return -1;
}

function advancePhase(state: GameState): GameState {
  const s = clone(state);

  for (const p of s.players) {
    p.currentBet = 0;
    p.hasActed = false;
  }
  s.currentBet = 0;
  s.minRaise = s.bigBlind;

  const order: GamePhase[] = ['PREFLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN'];
  s.phase = order[order.indexOf(s.phase) + 1];

  if (s.phase === 'SHOWDOWN') return resolveShowdown(s);

  if (s.phase === 'FLOP') {
    s.communityCards = [s.deck.pop()!, s.deck.pop()!, s.deck.pop()!];
  } else {
    s.communityCards.push(s.deck.pop()!);
  }

  const canAct = s.players.filter(p => p.isActive && !p.isFolded && !p.isAllIn);
  if (canAct.length <= 1) return runOutBoard(s);

  const first = firstActingAfterDealer(s);
  s.currentPlayerIndex = first === -1 ? 0 : first;

  return s;
}

function runOutBoard(state: GameState): GameState {
  const s = clone(state);

  // Run-it-twice: offer both boards when enabled and exactly 2 all-in players remain
  const nonFolded = s.players.filter(p => p.isActive && !p.isFolded);
  if (s.runItTwiceEnabled && nonFolded.length === 2 && s.communityCards.length < 5) {
    const shared = [...s.communityCards];
    const board1 = [...shared];
    const deck1 = [...s.deck];
    while (board1.length < 5) board1.push(deck1.pop()!);
    const board2 = [...shared];
    const deck2 = [...deck1];
    for (let i = deck2.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck2[i], deck2[j]] = [deck2[j], deck2[i]];
    }
    while (board2.length < 5) board2.push(deck2.pop()!);
    s.runItTwiceBoard1 = board1;
    s.runItTwiceBoard2 = board2;
    s.phase = 'RUN_IT_TWICE';
    return s;
  }

  while (s.communityCards.length < 5) s.communityCards.push(s.deck.pop()!);
  return resolveShowdown(s);
}

export function resolveRunItTwice(state: GameState, both: boolean): GameState {
  const s = clone(state);
  const board1 = s.runItTwiceBoard1!;
  const board2 = s.runItTwiceBoard2!;
  const nonFolded = s.players.filter(p => p.isActive && !p.isFolded);

  const potHalf1 = Math.floor(s.pot / 2);
  const potHalf2 = s.pot - potHalf1;

  function resolveBoard(board: Card[], potAmt: number): WinnerInfo[] {
    const handOf = new Map(
      nonFolded.map(p => [
        p.userId,
        s.gameType === 'omaha'
          ? evaluateBestHandOmaha(p.holeCards, board)
          : evaluateBestHand([...p.holeCards, ...board]),
      ]),
    );
    const scored = nonFolded.map(p => ({ p, score: handOf.get(p.userId)?.score ?? 0, desc: handOf.get(p.userId)?.description ?? '' }));
    const best = Math.max(...scored.map(x => x.score));
    const winners = scored.filter(x => x.score === best);
    const share = Math.floor(potAmt / winners.length);
    const remainder = potAmt - share * winners.length;
    return winners.map((w, i) => ({
      userId: w.p.userId,
      username: w.p.username,
      amount: share + (i === 0 ? remainder : 0),
      handDescription: w.desc,
      holeCards: w.p.holeCards,
    }));
  }

  const winners1 = resolveBoard(board1, potHalf1);
  const winners2 = both ? resolveBoard(board2, potHalf2) : resolveBoard(board1, s.pot);

  // Combine: accumulate chips per player
  const combined = new Map<string, number>();
  for (const w of winners1) combined.set(w.userId, (combined.get(w.userId) ?? 0) + w.amount);
  if (both) {
    for (const w of winners2) combined.set(w.userId, (combined.get(w.userId) ?? 0) + w.amount);
  }

  // Award chips
  for (const [uid, amt] of combined) {
    const p = s.players.find(pl => pl.userId === uid);
    if (p) p.chips += amt;
  }

  // Build winners array (deduplicated, total amounts)
  s.winners = [...combined.entries()].map(([uid, amt]) => {
    const p = nonFolded.find(pl => pl.userId === uid)!;
    return { userId: uid, username: p.username, amount: amt, handDescription: resolveBoard(both ? board1 : board1, 0).find(w => w.userId === uid)?.handDescription ?? '', holeCards: p.holeCards };
  });

  s.pot = 0;
  s.phase = 'SHOWDOWN';
  s.communityCards = board1; // show first board as primary
  s.runItTwiceBoard1 = board1;
  s.runItTwiceBoard2 = both ? board2 : undefined;
  return s;
}

function computeSidePots(players: GamePlayer[]): SidePot[] {
  const contributors = players.filter(p => p.totalBet > 0);
  if (!contributors.some(p => p.isAllIn)) return [];

  const sorted = [...contributors].sort((a, b) => a.totalBet - b.totalBet);
  const pots: SidePot[] = [];
  let prev = 0;

  for (const player of sorted) {
    const level = player.totalBet;
    if (level <= prev) continue;
    const count = contributors.filter(c => c.totalBet >= level).length;
    const amount = (level - prev) * count;
    const eligible = players
      .filter(p => !p.isFolded && p.totalBet >= level)
      .map(p => p.userId);
    if (amount > 0) pots.push({ amount, eligiblePlayerIds: eligible });
    prev = level;
  }
  return pots;
}

function resolveShowdown(state: GameState): GameState {
  const s = clone(state);
  s.phase = 'SHOWDOWN';

  const nonFolded = s.players.filter(p => p.isActive && !p.isFolded);

  if (nonFolded.length === 1) {
    const w = nonFolded[0];
    w.chips += s.pot;
    s.winners = [{ userId: w.userId, username: w.username, amount: s.pot, handDescription: 'Won uncontested', holeCards: w.holeCards }];
    s.pot = 0;
    return s;
  }

  const handOf = new Map(
    nonFolded.map(p => [
      p.userId,
      s.gameType === 'omaha'
        ? evaluateBestHandOmaha(p.holeCards, s.communityCards)
        : evaluateBestHand([...p.holeCards, ...s.communityCards]),
    ]),
  );

  const distribute = (potAmt: number, eligible: GamePlayer[]) => {
    const scored = eligible.map(p => ({ p, score: handOf.get(p.userId)?.score ?? 0, desc: handOf.get(p.userId)?.description ?? '' }));
    const best = Math.max(...scored.map(x => x.score));
    const winners = scored.filter(x => x.score === best);
    const share = Math.floor(potAmt / winners.length);
    const remainder = potAmt - share * winners.length;
    winners.forEach((w, i) => {
      const won = share + (i === 0 ? remainder : 0);
      w.p.chips += won;
      s.winners!.push({ userId: w.p.userId, username: w.p.username, amount: won, handDescription: w.desc, holeCards: w.p.holeCards });
    });
  };

  s.winners = [];
  const sidePots = computeSidePots(s.players.filter(p => p.isActive));

  if (sidePots.length > 0) {
    for (const sp of sidePots) {
      const eligible = nonFolded.filter(p => sp.eligiblePlayerIds.includes(p.userId));
      if (eligible.length > 0) distribute(sp.amount, eligible);
    }
  } else {
    distribute(s.pot, nonFolded);
  }
  s.pot = 0;

  return s;
}
