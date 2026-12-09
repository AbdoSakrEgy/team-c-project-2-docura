/**
 * In-memory stand-in for the node-redis client, covering only the commands DOCURA uses
 * (GET, SET NX/EX, INCR, EXPIRE NX, TTL, DEL, RPUSH, MULTI). Keys expire like in Redis.
 * Set `failing = true` to simulate Redis being down.
 */
type Entry = { value: string; expiresAt?: number };
type SetOptions = {
  condition?: string;
  expiration?: { type: string; value: number };
};

export class FakeRedis {
  isOpen = true;
  failing = false;
  readonly store = new Map<string, Entry>();
  readonly lists = new Map<string, string[]>();

  private check(): void {
    if (this.failing) throw new Error('The client is offline');
  }

  private live(key: string): Entry | undefined {
    const entry = this.store.get(key);
    if (entry?.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    this.check();
    return Promise.resolve(this.live(key)?.value ?? null);
  }

  async set(key: string, value: string, options?: SetOptions) {
    this.check();
    if (options?.condition === 'NX' && this.live(key)) return null;
    this.store.set(key, {
      value: String(value),
      expiresAt: options?.expiration
        ? Date.now() + options.expiration.value * 1000
        : undefined,
    });
    return Promise.resolve('OK');
  }

  async incr(key: string): Promise<number> {
    this.check();
    const entry = this.live(key);
    const next = Number(entry?.value ?? 0) + 1;
    this.store.set(key, { value: String(next), expiresAt: entry?.expiresAt });
    return Promise.resolve(next);
  }

  async expire(key: string, seconds: number, mode?: string): Promise<number> {
    this.check();
    const entry = this.live(key);
    if (!entry || (mode === 'NX' && entry.expiresAt !== undefined)) return 0;
    entry.expiresAt = Date.now() + seconds * 1000;
    return Promise.resolve(1);
  }

  async ttl(key: string): Promise<number> {
    this.check();
    const entry = this.live(key);
    if (!entry) return -2;
    if (entry.expiresAt === undefined) return -1;
    return Promise.resolve(Math.ceil((entry.expiresAt - Date.now()) / 1000));
  }

  async del(key: string): Promise<number> {
    this.check();
    return Promise.resolve(this.store.delete(key) ? 1 : 0);
  }

  async rPush(key: string, value: string): Promise<number> {
    this.check();
    const list = this.lists.get(key) ?? [];
    list.push(value);
    this.lists.set(key, list);
    return Promise.resolve(list.length);
  }

  multi() {
    const queued: Array<() => Promise<unknown>> = [];
    const chain = {
      incr: (key: string) => {
        queued.push(() => this.incr(key));
        return chain;
      },
      expire: (key: string, seconds: number, mode?: string) => {
        queued.push(() => this.expire(key, seconds, mode));
        return chain;
      },
      set: (key: string, value: string, options?: SetOptions) => {
        queued.push(() => this.set(key, value, options));
        return chain;
      },
      exec: async () => {
        this.check();
        const results: unknown[] = [];
        for (const run of queued) results.push(await run());
        return results;
      },
    };
    return chain;
  }

  async close(): Promise<void> {
    this.isOpen = false;
    return Promise.resolve();
  }

  /** Make the 60-second resend cooldown pass at once. */
  passCooldown(email: string, purpose = 'email_verification'): void {
    this.store.delete(`docura:v1:ratelimit:otp:${purpose}:${email}:cooldown`);
  }

  /** Seconds left before `key` expires (undefined when it has no expiry or is gone). */
  secondsLeft(key: string): number | undefined {
    const expiresAt = this.live(key)?.expiresAt;
    return expiresAt === undefined
      ? undefined
      : Math.ceil((expiresAt - Date.now()) / 1000);
  }
}
