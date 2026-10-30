import { ChangeDetectorRef } from '@angular/core';
import { MonoTypeOperatorFunction, tap } from 'rxjs';

/**
 * La aplicación funciona sin zone.js (zoneless): asignar un campo normal dentro
 * de un subscribe no repinta la vista por sí solo. Este operador avisa a Angular
 * en cuanto llega la respuesta (o el error) para que los datos aparezcan a la primera.
 */
export function refreshView<T>(cdr: ChangeDetectorRef): MonoTypeOperatorFunction<T> {
  return tap({
    next: () => cdr.markForCheck(),
    error: () => cdr.markForCheck(),
  });
}
