import { formatDate, registerLocaleData } from '@angular/common';
import {
  Injectable,
  Pipe,
  PipeTransform,
  computed,
  effect,
  inject,
  isDevMode,
  signal,
} from '@angular/core';

export type Lang = 'es' | 'ca';

export const LANGS: { code: Lang; label: string; name: string }[] = [
  { code: 'es', label: 'ES', name: 'Castellano' },
  { code: 'ca', label: 'CA', name: 'Català' },
];

const STORAGE_KEY = 'offcut_lang';

type Params = Record<string, string | number | null | undefined>;

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'es' || saved === 'ca') return saved;
  } catch {
    // Sin acceso a localStorage: se usa el idioma del navegador
  }
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ca')) {
    return 'ca';
  }
  return 'es';
}

/**
 * Idioma de la web (castellano o catalán).
 *
 * Los textos en castellano son la clave: `t('Reserva tu cita')` devuelve la
 * traducción del diccionario catalán (`ca.ts`) o el propio texto si falta.
 * Así un texto sin traducir nunca rompe nada: sale en castellano.
 *
 * El diccionario catalán se descarga solo cuando hace falta, para no engordar
 * la carga inicial de la portada.
 *
 * El panel de administración se queda en castellano.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly dictionary = signal<Record<string, string> | null>(null);
  private loading: Promise<void> | null = null;

  readonly lang = signal<Lang>(initialLang());
  /** Locale de Angular para fechas y números. */
  readonly locale = computed(() => (this.lang() === 'ca' && this.dictionary() ? 'ca' : 'es'));

  constructor() {
    effect(() => {
      const lang = this.lang();
      if (typeof document !== 'undefined') document.documentElement.lang = lang;
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        // Nada que hacer
      }
      if (lang === 'ca') void this.loadCatalan();
    });
  }

  set(lang: Lang): void {
    this.lang.set(lang);
  }

  /** Traduce un texto en castellano. `{nombre}` se sustituye por `params.nombre`. */
  t(text: string, params?: Params): string {
    const dictionary = this.lang() === 'ca' ? this.dictionary() : null;
    const result = dictionary?.[text] ?? text;
    if (dictionary && !(text in dictionary) && isDevMode()) this.reportMissing(text);
    if (!params) return result;
    return result.replace(/\{(\w+)\}/g, (match, key: string) =>
      key in params ? String(params[key] ?? '') : match,
    );
  }

  /** Igual que el DatePipe, pero en el idioma elegido. */
  date(value: string | number | Date | null | undefined, format: string): string {
    if (value === null || value === undefined || value === '') return '';
    const locale = this.locale();
    if (locale === 'ca') {
      // En catalán el mes ya lleva la preposición («de novembre», «d'abril»):
      // se quita el «'de'» del formato y el mes suelto usa la forma sin ella (LLL).
      format = format
        .replace(/'de' MMMM/g, 'MMMM')
        .replace(/(^|[^M])MMM(?!M)/g, '$1LLL');
    }
    return formatDate(value, format, locale);
  }

  /** Para `toLocaleString` y `Intl`: «es-ES» o «ca-ES». */
  intlLocale(): string {
    return this.lang() === 'ca' ? 'ca-ES' : 'es-ES';
  }

  /** Solo en desarrollo: `window.__i18nMissing` lista los textos sin traducir. */
  private reportMissing(text: string): void {
    if (typeof window === 'undefined' || !/[A-Za-zÀ-ÿ]/.test(text)) return;
    const w = window as unknown as { __i18nMissing?: Set<string> };
    (w.__i18nMissing ??= new Set()).add(text);
  }

  private loadCatalan(): Promise<void> {
    this.loading ??= Promise.all([import('./ca'), import('@angular/common/locales/ca')])
      .then(([dictionary, locale]) => {
        registerLocaleData(locale.default);
        this.dictionary.set(dictionary.CA);
      })
      .catch(() => {
        // Sin red: se sigue en castellano y se reintentará al volver a elegirlo
        this.loading = null;
      });
    return this.loading;
  }
}

/**
 * `{{ 'Reserva tu cita' | t }}` o `{{ 'Hola, {name}' | t: { name: userName } }}`.
 * Es impuro para que se repinte al cambiar de idioma (lee una signal).
 */
@Pipe({ name: 't', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(text: string | null | undefined, params?: Params): string {
    return text ? this.i18n.t(text, params) : '';
  }
}

/** `{{ fecha | ldate: 'EEEE d MMMM' }}`: como `date`, pero en el idioma elegido. */
@Pipe({ name: 'ldate', pure: false })
export class LocalizedDatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: string | number | Date | null | undefined, format = 'mediumDate'): string {
    return this.i18n.date(value, format);
  }
}
