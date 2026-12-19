import type { Redis } from 'ioredis';

/**
 * Un único suscriptor Redis compartido para todos los streams SSE del proceso.
 * Hace fan-out por canal con conteo de referencias (evita una conexión por cliente).
 */
export class RunEventHub {
  private readonly listeners = new Map<string, Set<(payload: string) => void>>();

  constructor(private readonly sub: Redis) {
    sub.on('message', (channel: string, payload: string) => {
      const set = this.listeners.get(channel);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(payload);
        } catch {
          // Un listener defectuoso no debe afectar al resto.
        }
      }
    });
  }

  async subscribe(channel: string, fn: (payload: string) => void): Promise<() => Promise<void>> {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
      await this.sub.subscribe(channel);
    }
    set.add(fn);
    return async () => {
      const s = this.listeners.get(channel);
      if (!s) return;
      s.delete(fn);
      if (s.size === 0) {
        this.listeners.delete(channel);
        await this.sub.unsubscribe(channel).catch(() => {});
      }
    };
  }

  get channelCount(): number {
    return this.listeners.size;
  }
}
