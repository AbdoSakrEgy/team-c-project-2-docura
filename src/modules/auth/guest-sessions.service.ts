import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import {
  type Database,
  type DbOrTx,
  InjectDb,
} from '../../database/database.module';
import { type BookingIntent, guestSessions } from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { hashRefreshToken } from './sessions.service';

export const GUEST_TOKEN_HEADER = 'x-guest-token';
const GUEST_TTL_DAYS = 30;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type GuestSession = typeof guestSessions.$inferSelect;
export type GuestIdentity = Pick<GuestSession, 'id' | 'deviceId'>;

export function activeGuest() {
  return and(
    isNull(guestSessions.claimedAt),
    sql`${guestSessions.expiresAt} > now()`,
  );
}

export function guestTokenHash(token?: string): string | undefined {
  return token && TOKEN_PATTERN.test(token)
    ? hashRefreshToken(token)
    : undefined;
}

@Injectable()
export class GuestSessionsService {
  constructor(@InjectDb() private readonly db: Database) {}

  async start(previousToken?: string) {
    const hash = guestTokenHash(previousToken);
    const [previous] = hash
      ? await this.db
          .select()
          .from(guestSessions)
          .where(
            and(
              eq(guestSessions.tokenHash, hash),
              sql`${guestSessions.expiresAt} > now()`,
            ),
          )
      : [];
    if (previous && !previous.claimedAt && previousToken) {
      return { guestToken: previousToken, expiresAt: previous.expiresAt };
    }

    const token = randomBytes(32).toString('base64url');
    const [session] = await this.db
      .insert(guestSessions)
      .values({
        deviceId: previous?.deviceId,
        tokenHash: hashRefreshToken(token),
        expiresAt: sql`now() + make_interval(days => ${GUEST_TTL_DAYS})`,
      })
      .returning({ expiresAt: guestSessions.expiresAt });
    return { guestToken: token, expiresAt: session.expiresAt };
  }

  async authenticate(token: string): Promise<GuestIdentity> {
    const hash = guestTokenHash(token);
    if (!hash) throw AuthErrors.invalidGuestSession();
    const [guest] = await this.db
      .select({ id: guestSessions.id, deviceId: guestSessions.deviceId })
      .from(guestSessions)
      .where(and(eq(guestSessions.tokenHash, hash), activeGuest()));
    if (!guest) throw AuthErrors.invalidGuestSession();
    return guest;
  }

  async saveBookingIntent(guestId: string, intent: BookingIntent) {
    if (Date.parse(intent.startsAt) <= Date.now())
      throw AuthErrors.slotElapsed();
    const [guest] = await this.db
      .update(guestSessions)
      .set({ bookingIntent: intent })
      .where(and(eq(guestSessions.id, guestId), activeGuest()))
      .returning({ intent: guestSessions.bookingIntent });
    if (!guest) throw AuthErrors.invalidGuestSession();
    return guest.intent;
  }

  async lockActive(db: DbOrTx, guestId: string) {
    const [guest] = await db
      .select({ id: guestSessions.id })
      .from(guestSessions)
      .where(and(eq(guestSessions.id, guestId), activeGuest()))
      .for('update');
    if (!guest) throw AuthErrors.invalidGuestSession();
  }
}
