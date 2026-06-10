import * as bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PERMANENT_ROOMS: Array<{
  code: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
  gameType: string;
}> = [
  // Texas Hold'em
  { code: 'BGNR26', name: 'Beginners Table', smallBlind: 1, bigBlind: 2,  maxPlayers: 6, gameType: 'holdem' },
  { code: 'BGNR29', name: 'Beginners Table', smallBlind: 1, bigBlind: 2,  maxPlayers: 9, gameType: 'holdem' },
  { code: 'MDSTK6', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5,  maxPlayers: 6, gameType: 'holdem' },
  { code: 'MDSTK9', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5,  maxPlayers: 9, gameType: 'holdem' },
  { code: 'HSTKS6', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 6, gameType: 'holdem' },
  { code: 'HSTKS9', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 9, gameType: 'holdem' },
  // Omaha
  { code: 'OMH126', name: 'Beginners Omaha', smallBlind: 1, bigBlind: 2,  maxPlayers: 6, gameType: 'omaha' },
  { code: 'OMH129', name: 'Beginners Omaha', smallBlind: 1, bigBlind: 2,  maxPlayers: 9, gameType: 'omaha' },
  { code: 'OMH256', name: 'Medium Omaha',    smallBlind: 2, bigBlind: 5,  maxPlayers: 6, gameType: 'omaha' },
  { code: 'OMH259', name: 'Medium Omaha',    smallBlind: 2, bigBlind: 5,  maxPlayers: 9, gameType: 'omaha' },
  { code: 'OMHH16', name: 'High Omaha',      smallBlind: 5, bigBlind: 10, maxPlayers: 6, gameType: 'omaha' },
  { code: 'OMHH19', name: 'High Omaha',      smallBlind: 5, bigBlind: 10, maxPlayers: 9, gameType: 'omaha' },
];

async function main() {
  console.log('Seeding database…');

  const adminPasswordHash = await bcrypt.hash('fafa14601460fafa', 10);

  const admin = await prisma.user.upsert({
    where: { email: 'keremayfurkan@gmail.com' },
    update: { isAdmin: true },
    create: {
      email: 'keremayfurkan@gmail.com',
      username: 'Allah',
      passwordHash: adminPasswordHash,
      chipBalance: 100000,
      isAdmin: true,
    },
  });

  console.log(`Admin ready: ${admin.username} (${admin.email})`);

  const housePasswordHash = await bcrypt.hash('house-system-user', 10);
  const house = await prisma.user.upsert({
    where: { email: 'house@system.local' },
    update: {},
    create: {
      username: 'House',
      email: 'house@system.local',
      passwordHash: housePasswordHash,
      chipBalance: 0,
    },
  });

  for (const { code, name, smallBlind: sb, bigBlind: bb, maxPlayers: mp, gameType: gt } of PERMANENT_ROOMS) {
    const exists = await prisma.room.findFirst({
      where: { name, smallBlind: sb, bigBlind: bb, maxPlayers: mp, gameType: gt },
    });
    if (!exists) {
      await prisma.room.create({
        data: { code, name, hostId: house.id, smallBlind: sb, bigBlind: bb, maxPlayers: mp, status: 'WAITING', gameType: gt },
      });
      console.log(`Created: "${name}" ${sb}/${bb} (${mp}p) [${gt}] — ${code}`);
    } else {
      console.log(`Already exists: "${name}" ${sb}/${bb} (${mp}p) [${gt}] — skipping`);
    }
  }

  console.log('Done.');
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
