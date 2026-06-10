export interface RoomUser {
  id: string;
  username: string;
  chipBalance: number;
  avatar: string;
}

export interface RoomPlayer {
  id: string;
  seatNumber: number;
  chips: number;
  isReady: boolean;
  isSittingOut: boolean;
  user: RoomUser;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  hostId: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
  status: 'WAITING' | 'PLAYING';
  gameType: string;
  createdAt: string;
  host: { id: string; username: string };
  roomPlayers: RoomPlayer[];
}
