import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export type MigrationKind = 'mail' | 'files' | 'calendars' | 'contacts';

export interface Side {
  provider: string;
  username: string;
  [field: string]: unknown;
}

export interface CreateMigrationRequest {
  name: string;
  source: Side;
  destination: Side;
  startAt?: string;
  returnUrl?: string;
  oauthAppId?: number;
}

export interface Migration {
  id: string;
  kind?: string;
  name: string;
  status: string;
  statusMessage?: string | null;
  sourceAuthorizationUrl?: string;
  destinationAuthorizationUrl?: string;
  totalMessages: number;
  messagesCopied: number;
  totalSizeBytes: number;
  sizeBytesCopied?: number | null;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  error?: string | null;
}

export const TERMINAL = new Set(['Completed', 'CompletedWithErrors', 'Failed', 'Cancelled']);

/** Calls YOUR server, never api.migrata.systems: the API key must not reach the browser. */
@Injectable({ providedIn: 'root' })
export class MigrationService {
  private readonly http = inject(HttpClient);

  create(kind: MigrationKind, request: CreateMigrationRequest): Observable<Migration> {
    return this.http.post<Migration>('/api/migrations', { kind, request });
  }

  get(id: string): Observable<Migration> {
    return this.http.get<Migration>(`/api/migrations/${encodeURIComponent(id)}`);
  }
}
