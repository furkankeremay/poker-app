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

  // Grant admin to owner account if it exists
  const adminResult = await prisma.user.updateMany({
    where: { email: 'keremayfurkan@gmail.com' },
    data: { isAdmin: true },
  });
  if (adminResult.count > 0) {
    console.log('Set isAdmin=true for keremayfurkan@gmail.com');
  }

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

  // Upsert the 6 permanent lobby tables (create if missing, skip if exists)
  for (const room of PERMANENT_ROOMS) {
    const existing = await prisma.room.findUnique({ where: { code: room.code } });
    if (!existing) {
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
    } else {
      console.log(`Exists:  "${room.name}" ${room.smallBlind}/${room.bigBlind} (${room.maxPlayers}p) — ${room.code}`);
    }
  }

  console.log('Done.');
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
