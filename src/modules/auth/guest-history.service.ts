import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  type Database,
  type DbOrTx,
  InjectDb,
} from '../../database/database.module';
import {
  aiConversations,
  type ConversationMessage,
  recentSearches,
} from '../../database/schema';
import { GuestSessionsService } from './guest-sessions.service';

export type HistoryOwner = { userId: string } | { guestId: string };

@Injectable()
export class GuestHistoryService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly guests: GuestSessionsService,
  ) {}

  async rememberSearch(owner: HistoryOwner, input: string) {
    const term = input.trim().replace(/\s+/g, ' ');
    if (!term) return;

    await this.withOwner(owner, async (db) => {
      const ownerColumn =
        'guestId' in owner ? recentSearches.guestId : recentSearches.userId;
      await db
        .insert(recentSearches)
        .values({
          ...owner,
          term,
          normalizedTerm: term.normalize('NFKC').toLowerCase(),
        })
        .onConflictDoUpdate({
          target: [ownerColumn, recentSearches.normalizedTerm],
          set: { term, searchedAt: sql`now()` },
        });
    });
  }

  async openConversation(owner: HistoryOwner) {
    return this.withOwner(owner, async (db) => {
      const [conversation] = await db
        .insert(aiConversations)
        .values({ ...owner, messages: [] })
        .returning({ id: aiConversations.id });
      return conversation.id;
    });
  }

  async appendMessages(
    owner: HistoryOwner,
    conversationId: string,
    messages: ConversationMessage[],
  ): Promise<boolean> {
    return this.withOwner(owner, async (db) => {
      const updated = await db
        .update(aiConversations)
        .set({
          messages: sql`${aiConversations.messages} || ${JSON.stringify(messages)}::jsonb`,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(aiConversations.id, conversationId),
            this.conversationOwner(owner),
          ),
        )
        .returning({ id: aiConversations.id });
      return updated.length !== 0;
    });
  }

  async read(owner: HistoryOwner) {
    return this.withOwner(owner, async (db) => {
      const searchOwner =
        'guestId' in owner
          ? eq(recentSearches.guestId, owner.guestId)
          : eq(recentSearches.userId, owner.userId);
      const searches = await db
        .select({
          term: recentSearches.term,
          searchedAt: recentSearches.searchedAt,
        })
        .from(recentSearches)
        .where(searchOwner)
        .orderBy(desc(recentSearches.searchedAt))
        .limit(20);
      const conversations = await db
        .select({
          id: aiConversations.id,
          updatedAt: aiConversations.updatedAt,
        })
        .from(aiConversations)
        .where(this.conversationOwner(owner))
        .orderBy(desc(aiConversations.updatedAt))
        .limit(20);
      return { searches, conversations };
    });
  }

  async readConversation(owner: HistoryOwner, id: string) {
    return this.withOwner(owner, async (db) => {
      const [conversation] = await db
        .select({
          id: aiConversations.id,
          messages: aiConversations.messages,
          updatedAt: aiConversations.updatedAt,
        })
        .from(aiConversations)
        .where(and(eq(aiConversations.id, id), this.conversationOwner(owner)));
      return conversation;
    });
  }

  async transfer(db: DbOrTx, guestId: string, userId: string): Promise<void> {
    await db.execute(sql`
      INSERT INTO ${recentSearches} (user_id, term, normalized_term, searched_at)
      SELECT ${userId}::uuid, term, normalized_term, searched_at FROM ${recentSearches}
      WHERE ${recentSearches.guestId} = ${guestId}
      ON CONFLICT (user_id, normalized_term) DO NOTHING
    `);
    await db.delete(recentSearches).where(eq(recentSearches.guestId, guestId));
    await db
      .update(aiConversations)
      .set({ guestId: null, userId })
      .where(eq(aiConversations.guestId, guestId));
  }

  private conversationOwner(owner: HistoryOwner) {
    return 'guestId' in owner
      ? eq(aiConversations.guestId, owner.guestId)
      : eq(aiConversations.userId, owner.userId);
  }

  private withOwner<T>(owner: HistoryOwner, run: (db: DbOrTx) => Promise<T>) {
    if ('userId' in owner) return run(this.db);
    return this.db.transaction(async (tx) => {
      await this.guests.lockActive(tx, owner.guestId);
      return run(tx);
    });
  }
}
