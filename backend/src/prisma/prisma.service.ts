import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import * as path from 'path';

function buildClientOptions() {
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.resolve(process.cwd(), 'prisma', 'dev.db')}`;
  if (dbUrl.startsWith('file:') || dbUrl.startsWith('libsql:')) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaLibSql } = require('@prisma/adapter-libsql') as {
      PrismaLibSql: new (opts: { url: string }) => unknown;
    };
    return { adapter: new PrismaLibSql({ url: dbUrl }) };
  }
  return { datasources: { db: { url: dbUrl } } };
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    // @ts-expect-error – options shape differs between libsql and standard client
    super(buildClientOptions());
  }

  async onModuleInit() {
    await this.$connect();
  }
}
