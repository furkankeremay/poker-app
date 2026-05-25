import * as path from 'path';
import * as dotenv from 'dotenv';
import * as bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const dbUrl = process.env.DATABASE_URL ?? `file:${path.resolve(__dirname, '..', 'prisma', 'dev.db')}`;
const adapter = new PrismaLibSql({ url: dbUrl });
const prisma = new PrismaClient({ adapter });

const ROOMS: Array<{
  code: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
}> = [
  { code: 'BGNR26', name: 'Beginners Table', smallBlind: 1, bigBlind: 2, maxPlayers: 6 },
  { code: 'BGNR29', name: 'Beginners Table', smallBlind: 1, bigBlind: 2, maxPlayers: 9 },
  { code: 'MDSTK6', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5, maxPlayers: 6 },
  { code: 'MDSTK9', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5, maxPlayers: 9 },
  { code: 'HSTKS6', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 6 },
  { code: 'HSTKS9', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 9 },
];

async function main() {
  console.log('Seeding database…');

  // Delete in FK-safe order: GamePlayer → Game → RoomPlayer → Room
  await prisma.gamePlayer.deleteMany({});
  await prisma.game.deleteMany({});
  await prisma.roomPlayer.deleteMany({});
  await prisma.room.deleteMany({});
  console.log('Cleared all existing rooms.');

  // Ensure a permanent house user exists to host the default tables
  const passwordHash = await bcrypt.hash('house-system-user', 10);
  const house = await prisma.user.upsert({
    where: { email: 'house@system.local' },
    update: {},
    create: {
      username: 'House',
      email: 'house@system.local',
      passwordHash,
      chipBalance: 0,
    },
  });

  // Create the 6 default lobby tables
  for (const room of ROOMS) {
    await prisma.room.create({
      data: {
        code: room.code,
        name: room.name,
        hostId: house.id,
        smallBlind: room.smallBlind,
        bigBlind: room.bigBlind,
        maxPlayers: room.maxPlayers,
        status: 'WAITING',
      },
    });
    console.log(`Created: "${room.name}" ${room.smallBlind}/${room.bigBlind} (${room.maxPlayers}p) — ${room.code}`);
  }

  console.log('Done.');
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
