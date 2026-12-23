export enum SyncOpType {
  UPSERT = 'UPSERT',
  DELETE = 'DELETE',
  CLEAR_COLLECTION = 'CLEAR_COLLECTION',
}

export enum SyncItemStatus {
  PENDING = 'PENDING',
  IN_FLIGHT = 'IN_FLIGHT',
  FAILED = 'FAILED',
  DEAD_LETTER = 'DEAD_LETTER',
}

export interface SyncOutboxItem {
  id?: number;
  clientOpId: string;
  entityType: string;
  entityKey: string;
  opType: SyncOpType;
  payload: unknown;
  schemaVersion: number;
  status: SyncItemStatus;
  retryCount: number;
  nextRetryAt: number;
  lastError: string | null;
  createdAt: number;
}

export type ConnectionState = 'LIVE' | 'SYNC' | 'OFFLINE';

export interface SyncConflictRecord {
  id: string;
  entityType: string;
  entityKey: string;
  displayKey?: string;
  localSummary: string;
  remoteSummary: string;
  localPayload: unknown;
  remotePayload: unknown;
  remoteServerUpdatedAt: number | null;
  lockedActiveDispatchId: string | null;
  createdAt: number;
}

export interface SyncSnapshot {
  connection: ConnectionState;
  pendingCount: number;
  deadLetterCount: number;
  conflictCount: number;
  pausedForAuth: boolean;
  quotaExceeded: boolean;
  isSyncing?: boolean;
  online?: boolean;
  lastSyncAt: number | null;
  deadLetters: SyncOutboxItem[];
  conflicts: SyncConflictRecord[];
}
