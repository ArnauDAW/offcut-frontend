import { Injectable, signal } from '@angular/core';

/** Evento de Chrome/Edge/Android para mostrar el diálogo de instalación cuando queramos. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Cómo se puede instalar la app en este dispositivo:
 * - prompt: Android/Chrome/Edge, con el diálogo del navegador.
 * - ios: iPhone/iPad, desde Safari con «Añadir a pantalla de inicio».
 * - installed: ya se está usando como app instalada.
 * - manual: otros navegadores (Firefox, Samsung Internet sin evento...): desde su menú.
 */
export type InstallMode = 'prompt' | 'ios' | 'installed' | 'manual';

/**
 * Estado de instalación de la PWA, compartido por el aviso flotante y la sección
 * de Contacto. Se crea al arrancar la app para no perder el evento
 * beforeinstallprompt, que el navegador lanza una sola vez.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstall {
  private installEvent: BeforeInstallPromptEvent | null = null;

  readonly mode = signal<InstallMode>('manual');

  constructor() {
    if (typeof window === 'undefined') return;

    if (isStandalone()) {
      this.mode.set('installed');
      return;
    }
    if (isIos()) {
      this.mode.set('ios');
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installEvent = event as BeforeInstallPromptEvent;
      this.mode.set('prompt');
    });
    window.addEventListener('appinstalled', () => {
      this.installEvent = null;
      this.mode.set('installed');
    });
  }

  /** Abre el diálogo de instalación. Devuelve si el usuario la ha instalado. */
  async install(): Promise<boolean> {
    const event = this.installEvent;
    if (!event) return false;

    this.installEvent = null;
    await event.prompt();
    const { outcome } = await event.userChoice;

    // El evento solo sirve una vez; si lo rechaza, Chrome lo volverá a lanzar más adelante.
    this.mode.set(outcome === 'accepted' ? 'installed' : 'manual');
    return outcome === 'accepted';
  }
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}
