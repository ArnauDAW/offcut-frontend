import { ErrorHandler, Injectable, isDevMode } from '@angular/core';

const MAX_REPORTS_PER_VISIT = 5;

/**
 * Registra los errores de la web en la consola y, en producción, los envía al
 * servidor (POST /api/client-errors) para que queden en su log: así se ve qué
 * les falla a los clientes sin que tengan que contarlo.
 *
 * Se envía con fetch (no con HttpClient) para que un fallo al informar no pase
 * por los interceptores ni genere otro error. Como mucho unos pocos por visita y
 * sin repetir el mismo mensaje.
 */
@Injectable()
export class ReportingErrorHandler implements ErrorHandler {
  private sent = 0;
  private readonly seen = new Set<string>();

  handleError(error: unknown): void {
    console.error(error);
    if (isDevMode() || typeof window === 'undefined') return;

    const err = error instanceof Error ? error : new Error(String(error));
    const message = err.message || String(error);
    if (this.sent >= MAX_REPORTS_PER_VISIT || this.seen.has(message)) return;
    this.seen.add(message);
    this.sent++;

    try {
      void fetch('/api/client-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          message: message.slice(0, 500),
          url: location.pathname.slice(0, 300),
          stack: (err.stack ?? '').slice(0, 4000),
          userAgent: navigator.userAgent.slice(0, 300),
        }),
      }).catch(() => undefined);
    } catch {
      // Sin red o sin fetch: no hay nada más que hacer
    }
  }
}
