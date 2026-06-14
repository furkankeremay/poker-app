export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank =
  | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'T' | 'J' | 'Q' | 'K' | 'A';

export interface Card {
  suit: Suit;
  rank: Rank;
}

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

export interface WinnerInfo {
  userId: string;
  username: string;
  amount: number;
  handDescription: string;
  holeCards: Card[];
}

export type GamePhase = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN' | 'RUN_IT_TWICE';

export interface PublicGameState {
  gameId: string;
  roomCode: string;
  phase: GamePhase;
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
  lastAction?: { userId: string; action: string; amount?: number };
  straddlePlayerId?: string;
  tournamentBounties?: Record<string, number>;
  allInEquities?: Record<string, number>;
}

export interface ShowdownData {
  winners: WinnerInfo[];
  players: Array<{ userId: string; username: string; holeCards: Card[]; isAllIn?: boolean }>;
  runItTwice?: boolean;
  board1?: Card[];
  board2?: Card[];
}
