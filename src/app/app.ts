import { Component, inject, signal } from '@angular/core';
import { ViewportScroller } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { Header } from './shared/components/header/header';
import { Footer } from './shared/components/footer/footer';
import { AppPrompts } from './shared/components/app-prompts/app-prompts';
import { InstallGuide } from './shared/components/install-guide/install-guide';
import { Auth } from './core/services/auth';
import { PublicHours } from './core/services/public-hours';

@Component({
  imports: [RouterOutlet, Header, Footer, AppPrompts, InstallGuide],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly title = signal('offcut-frontend');

  /** Los paneles de cliente y administración tienen su propia cabecera. */
  protected readonly isPanelPage = toSignal(
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => /^\/(panel|admin)([/?#]|$)/.test(event.urlAfterRedirects)),
    ),
    { initialValue: /^\/(panel|admin)(\/|$)/.test(globalThis.location?.pathname ?? '') },
  );

  constructor() {
    // Al saltar a una sección (/#servicios, /#contacto) se deja hueco para la cabecera fija.
    inject(ViewportScroller).setOffset([0, 70]);

    // Renueva la sesión al abrir la web o la app: así no caduca mientras se use.
    inject(Auth).refreshSession();

    // Horario real de la barbería para la portada y el pie de página
    inject(PublicHours).load();
  }
}
