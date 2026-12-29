import {
  createDriveBackup,
  createGisTokenProvider,
  parseSyncExport,
  toSyncExport,
  type DriveBackupClient,
  type SyncExport,
  type SyncRecord,
} from '@chirag127/oriz-sync';
import type { Conversation } from './chat';

const KEY_PREFIX = 'chat:';
const FILE_NAME = 'oriz-chat-backup.json';

/** Build the backup file content from local conversations. Pure. */
export function conversationsToExport(convos: Conversation[], now: number): SyncExport {
  const records = new Map<string, SyncRecord>();
  for (const c of convos) {
    records.set(KEY_PREFIX + c.id, { value: c, updatedAt: c.updatedAt });
  }
  return toSyncExport(records, now);
}

function isConversation(v: unknown): v is Conversation {
  const c = v as Conversation | null;
  return (
    !!c &&
    typeof c.id === 'string' &&
    typeof c.title === 'string' &&
    typeof c.model === 'string' &&
    typeof c.updatedAt === 'number' &&
    Array.isArray(c.messages)
  );
}

/**
 * Conversations from a backup that should be written locally: new ones, and
 * ones newer than the local copy. Newer wins per conversation. Pure.
 */
export function conversationsToWrite(local: Conversation[], backup: unknown): Conversation[] {
  const parsed = parseSyncExport(backup);
  const byId = new Map(local.map(c => [c.id, c]));
  const out: Conversation[] = [];
  for (const [key, rec] of Object.entries(parsed.entries)) {
    if (!key.startsWith(KEY_PREFIX) || rec.deleted || !isConversation(rec.value)) continue;
    const mine = byId.get(rec.value.id);
    if (!mine || rec.value.updatedAt > mine.updatedAt) out.push(rec.value);
  }
  return out;
}

export interface DriveSync {
  backup(convos: Conversation[]): Promise<number>;
  restore(local: Conversation[]): Promise<Conversation[]>;
  disconnect(): Promise<void>;
}

/**
 * Opt-in backup to the visitor's own Google Drive (scope drive.file).
 * The provider API key is never part of the backup file; only conversations are.
 */
export function createChatDriveSync(clientId: string): DriveSync {
  const client: DriveBackupClient = createDriveBackup({
    tokenProvider: createGisTokenProvider({ clientId }),
    fileName: FILE_NAME,
    description: 'oriz Chat history backup. Safe to delete.',
  });
  return {
    async backup(convos) {
      const exp = conversationsToExport(convos, Date.now());
      const res = await client.backup({ export: async () => exp });
      return res.entryCount;
    },
    async restore(local) {
      let incoming: unknown = null;
      const res = await client.restore({
        import: async input => {
          incoming = input;
          return { written: 0, skipped: 0 };
        },
      });
      void res;
      return incoming ? conversationsToWrite(local, incoming) : [];
    },
    disconnect: () => client.revokeToken(),
  };
}
