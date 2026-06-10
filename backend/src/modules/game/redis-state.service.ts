import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import type { GameState } from './game-engine';

@Injectable()
export class RedisStateService implements OnModuleInit, OnModuleDestroy {
  private client!: Redis;
  private redisAvailable = false;
  private readonly memoryStore = new Map<string, string>();

  onModuleInit() {
    const redisUrl = process.env.REDIS_URL;
    this.client = redisUrl
      ? new Redis(redisUrl, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 })
      : new Redis({
          host: process.env.REDIS_HOST ?? 'localhost',
          port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
        });
    this.client.connect()
      .then(() => { this.redisAvailable = true; })
      .catch(() => {
        console.warn('Redis not available — using in-memory game state (not for production)');
      });
  }

  onModuleDestroy() {
    void this.client.quit();
  }

  async saveGameState(roomCode: string, state: GameState): Promise<void> {
    const json = JSON.stringify(state);
    if (this.redisAvailable) {
      try {
        await this.client.set(`game:${roomCode}`, json, 'EX', 7200);
        return;
      } catch {
        this.redisAvailable = false;
      }
    }
    this.memoryStore.set(`game:${roomCode}`, json);
  }

  async getGameState(roomCode: string): Promise<GameState | null> {
    if (this.redisAvailable) {
      try {
        const raw = await this.client.get(`game:${roomCode}`);
        return raw ? (JSON.parse(raw) as GameState) : null;
      } catch {
        this.redisAvailable = false;
      }
    }
    const raw = this.memoryStore.get(`game:${roomCode}`);
    return raw ? (JSON.parse(raw) as GameState) : null;
  }

  async deleteGameState(roomCode: string): Promise<void> {
    if (this.redisAvailable) {
      try {
        await this.client.del(`game:${roomCode}`);
        return;
      } catch {
        this.redisAvailable = false;
      }
    }
    this.memoryStore.delete(`game:${roomCode}`);
  }

  async getRaw(key: string): Promise<string | null> {
    if (this.redisAvailable) {
      try { return await this.client.get(key); }
      catch { this.redisAvailable = false; }
    }
    return this.memoryStore.get(key) ?? null;
  }

  async setRaw(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (this.redisAvailable) {
      try {
        if (ttlSeconds) await this.client.set(key, value, 'EX', ttlSeconds);
        else await this.client.set(key, value);
        return;
      } catch { this.redisAvailable = false; }
    }
    this.memoryStore.set(key, value);
  }

  async deleteRaw(key: string): Promise<void> {
    if (this.redisAvailable) {
      try { await this.client.del(key); return; }
      catch { this.redisAvailable = false; }
    }
    this.memoryStore.delete(key);
  }
}
