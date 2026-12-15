import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { EMPTY, catchError, switchMap, takeWhile, tap, timer } from 'rxjs';
import { Migration, MigrationKind, MigrationService, TERMINAL } from './migration.service';

@Component({
  selector: 'app-start-migration',
  imports: [FormsModule],
  template: `
    <h1>Start a migration</h1>
    <p class="note">This page talks to your server at <code>/api/migrations</code>. Your server holds the API key.</p>

    <form (ngSubmit)="submit()">
      <label>Kind
        <select name="kind" [(ngModel)]="form.kind">
          <option value="mail">Mailbox</option>
          <option value="files">Files</option>
          <option value="calendars">Calendar</option>
          <option value="contacts">Contacts</option>
        </select>
      </label>
      <label>Job name <input name="name" [(ngModel)]="form.name" required /></label>
      <fieldset>
        <legend>Source</legend>
        <label>Provider <input name="sourceProvider" [(ngModel)]="form.sourceProvider" required /></label>
        <label>Account <input name="sourceUser" type="email" [(ngModel)]="form.sourceUser" required /></label>
      </fieldset>
      <fieldset>
        <legend>Destination</legend>
        <label>Provider <input name="destinationProvider" [(ngModel)]="form.destinationProvider" required /></label>
        <label>Account <input name="destinationUser" type="email" [(ngModel)]="form.destinationUser" required /></label>
      </fieldset>
      <button type="submit" [disabled]="busy()">{{ busy() ? 'Creating...' : 'Create migration' }}</button>
      @if (submitError()) { <p class="error">{{ submitError() }}</p> }
    </form>

    @if (job(); as j) {
      <section aria-live="polite">
        <h2>{{ j.name || 'Migration' }} ({{ j.id }})</h2>
        <p>
          Status: <strong>{{ j.status.replaceAll('_', ' ') }}</strong>
          @if (j.totalMessages > 0) { {{ j.messagesCopied }} of {{ j.totalMessages }} }
        </p>
        @if (j.error || pollError()) { <p class="error">{{ j.error || pollError() }}</p> }
        <!-- Consent links carry no API key. The account owner signs in at the provider. -->
        @for (link of authLinks(); track link.side) {
          <a class="button" [href]="link.url" target="_blank" rel="noopener noreferrer">Authorize {{ link.side }} account</a>
        }
      </section>
    }
  `,
})
export class StartMigrationComponent {
  private readonly migrations = inject(MigrationService);
  private readonly destroyRef = inject(DestroyRef);

  form = {
    kind: 'files' as MigrationKind,
    name: 'Alice files',
    sourceProvider: 'dropbox',
    sourceUser: 'alice@example.com',
    destinationProvider: 'onedrive',
    destinationUser: 'alice@contoso.com',
  };

  readonly job = signal<Migration | null>(null);
  readonly busy = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly pollError = signal<string | null>(null);

  readonly authLinks = computed(() => {
    const j = this.job();
    if (j?.status !== 'awaiting_authorization') return [];
    return [
      { side: 'source', url: j.sourceAuthorizationUrl },
      { side: 'destination', url: j.destinationAuthorizationUrl },
    ].filter((l): l is { side: string; url: string } => !!l.url);
  });

  private stopPolling: (() => void) | null = null;

  constructor() {
    // Back from a consent page with ?id=...&status=... ? Pick the job up again.
    const returned = new URLSearchParams(window.location.search).get('id');
    if (returned) this.follow(returned);
  }

  submit(): void {
    this.busy.set(true);
    this.submitError.set(null);
    this.migrations
      .create(this.form.kind, {
        name: this.form.name,
        source: { provider: this.form.sourceProvider, username: this.form.sourceUser },
        destination: { provider: this.form.destinationProvider, username: this.form.destinationUser },
        // returnUrl: window.location.origin,  // after you register this origin on the API Keys panel
      })
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.job.set(created);
          window.history.replaceState(null, '', `?id=${encodeURIComponent(created.id)}`);
          this.follow(created.id);
        },
        error: (err: HttpErrorResponse) => {
          this.busy.set(false);
          this.submitError.set(err.error?.message ?? err.message);
        },
      });
  }

  /** Polls every 5 seconds until the job reaches a terminal status. */
  private follow(id: string): void {
    this.stopPolling?.();
    const sub = timer(0, 5000)
      .pipe(
        switchMap(() =>
          this.migrations.get(id).pipe(
            catchError((err: HttpErrorResponse) => {
              this.pollError.set(err.error?.message ?? err.message);
              return EMPTY;
            }),
          ),
        ),
        tap((j) => {
          this.pollError.set(null);
          this.job.set(j);
        }),
        takeWhile((j) => !TERMINAL.has(j.status)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
    this.stopPolling = () => sub.unsubscribe();
  }
}
