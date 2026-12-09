import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type RedisClientType } from 'redis';

export const REDIS = Symbol('REDIS');
export type RedisClient = RedisClientType;

const STARTUP_CONNECT_ATTEMPTS = 5;
const MAX_RECONNECT_DELAY_MS = 5_000;

function describe(error: Error): string {
  if (error instanceof AggregateError) {
    return error.errors
      .map((inner: unknown) =>
        inner instanceof Error ? inner.message : String(inner),
      )
      .join('; ');
  }
  return error.message || error.name;
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<RedisClient> => {
        const logger = new Logger('Redis');
        let connectedOnce = false;
        const client: RedisClient = createClient({
          url: config.getOrThrow<string>('REDIS_URL'),
          disableOfflineQueue: true,
          socket: {
            reconnectStrategy: (retries: number, cause: Error) =>
              !connectedOnce && retries >= STARTUP_CONNECT_ATTEMPTS
                ? new Error(
                    `Could not connect to Redis at REDIS_URL (${describe(cause)}). Is Redis running?`,
                  )
                : Math.min(2 ** retries * 100, MAX_RECONNECT_DELAY_MS),
          },
        });
        client.on('error', (error: Error) => logger.error(describe(error)));
        client.on('ready', () => {
          connectedOnce = true;
        });
        await client.connect();
        return client;
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: RedisClient) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.isOpen) await this.redis.close();
  }
}
