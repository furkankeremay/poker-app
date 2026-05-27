import * as bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PERMANENT_ROOMS: Array<{
  code: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  maxPlayers: number;
}> = [
  { code: 'BGNR26', name: 'Beginners Table', smallBlind: 1, bigBlind: 2,  maxPlayers: 6 },
  { code: 'BGNR29', name: 'Beginners Table', smallBlind: 1, bigBlind: 2,  maxPlayers: 9 },
  { code: 'MDSTK6', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5,  maxPlayers: 6 },
  { code: 'MDSTK9', name: 'Medium Stakes',   smallBlind: 2, bigBlind: 5,  maxPlayers: 9 },
  { code: 'HSTKS6', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 6 },
  { code: 'HSTKS9', name: 'High Stakes',     smallBlind: 5, bigBlind: 10, maxPlayers: 9 },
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

  const roomCount = await prisma.room.count();
  if (roomCount === 0) {
    for (const room of PERMANENT_ROOMS) {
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
  } else {
    console.log(`Rooms exist (${roomCount} total) — skipping room creation.`);
  }

  console.log('Done.');
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
