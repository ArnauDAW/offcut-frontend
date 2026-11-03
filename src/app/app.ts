import { Component, inject, signal } from '@angular/core';
import { ViewportScroller } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { Header } from './shared/components/header/header';
import { Footer } from './shared/components/footer/footer';
import { AppPrompts } from './shared/components/app-prompts/app-prompts';

@Component({
  imports: [RouterOutlet, Header, Footer, AppPrompts],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly title = signal('offcut-frontend');

  constructor() {
    // Al saltar a una sección (/#servicios, /#contacto) se deja hueco para la cabecera fija.
    inject(ViewportScroller).setOffset([0, 70]);
  }
}
