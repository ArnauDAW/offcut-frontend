/*
 * Datos públicos del salón. Es el único sitio donde hay que cambiarlos:
 * los usan la portada (Servicios y Contacto), el pie de página y los textos legales.
 */
export const SALON_INFO = {
  name: 'OFFCUT Barbería',

  // Dirección del local (Contacto, mapa y pie de página)
  address: {
    street: 'Avinguda Don Ramon Bataller, 26',
    city: 'Rotglà i Corberà (València)',
    postalCode: '46816',
  },

  // Dirección tal como la reconoce Google Maps. Con «Don» la confunde con otro
  // negocio de la misma avenida (n.º 31). Comprobado con el Catastro.
  mapsAddress: 'Avinguda de Ramon Bataller, 26, 46816 Rotglà i Corberà, València',

  phone: '+34 675 55 51 28' as string | null,
  email: 'offcutbarberia@gmail.com' as string | null,

  // Datos del titular para el aviso legal y la política de privacidad (autónomo)
  legal: {
    owner: 'Arturo Fayos López',
    taxId: '20933452W',
    fiscalAddress: 'Calle Rafael Penalba, 8, 46816 Rotglà i Corberà (València)',
    registry: null as string | null, // Datos registrales, solo si es sociedad.
    lastUpdated: '2026-11-23', // AAAA-MM-DD
  },

  // Redes sociales: mientras la URL sea null el icono se muestra pero no es enlazable.
  social: [
    { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/offcut.st/' as string | null },
    { id: 'tiktok', label: 'TikTok', url: null as string | null },
    { id: 'whatsapp', label: 'WhatsApp', url: 'https://wa.me/34675555128' as string | null },
    { id: 'facebook', label: 'Facebook', url: null as string | null },
  ],

  // La tienda online todavía no está implementada: oculta enlaces y carrito.
  shopEnabled: false,

  hours: [
    { days: 'Lunes', time: 'Cerrado' },
    { days: 'Martes a viernes', time: '10:00 – 13:45 · 14:45 – 20:00' },
    { days: 'Sábado', time: '10:00 – 13:45' },
    { days: 'Domingo', time: 'Cerrado' },
  ],
};

/** Franjas de apertura por día de la semana (0 = domingo … 6 = sábado). */
export type OpeningRanges = Record<number, [string, string][]>;

/**
 * Horario de respaldo mientras llega el real del servidor (que el administrador
 * cambia en el panel, sección «Horario»): ver PublicHours.
 */
export const OPENING_RANGES: OpeningRanges = {
  0: [],
  1: [],
  2: [['10:00', '13:45'], ['14:45', '20:00']],
  3: [['10:00', '13:45'], ['14:45', '20:00']],
  4: [['10:00', '13:45'], ['14:45', '20:00']],
  5: [['10:00', '13:45'], ['14:45', '20:00']],
  6: [['10:00', '13:45']],
};

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface OpenStatus {
  open: boolean;
  label: string;
}

export type Translate = (text: string, params?: Record<string, string>) => string;

/** Sustituye `{clave}` sin traducir (el valor por defecto de `salonOpenStatus`). */
const fillParams: Translate = (text, params = {}) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => params[key] ?? match);

/**
 * Indica si el salón está abierto ahora y cuándo cierra o vuelve a abrir.
 * `t` traduce los textos (lo pasa `PublicHours` con el idioma elegido).
 */
export function salonOpenStatus(
  now = new Date(),
  ranges: OpeningRanges = OPENING_RANGES,
  t: Translate = fillParams,
): OpenStatus {
  const minutes = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const today = ranges[now.getDay()] ?? [];

  const openRange = today.find(([from, to]) => current >= minutes(from) && current < minutes(to));

  if (openRange) {
    return { open: true, label: t('Abierto ahora · hasta las {time}', { time: openRange[1] }) };
  }

  const laterToday = today.find(([from]) => minutes(from) > current);

  if (laterToday) {
    return { open: false, label: t('Cerrado · abrimos hoy a las {time}', { time: laterToday[0] }) };
  }

  for (let offset = 1; offset <= 7; offset++) {
    const day = (now.getDay() + offset) % 7;
    const first = (ranges[day] ?? [])[0];

    if (first) {
      return offset === 1
        ? { open: false, label: t('Cerrado · abrimos mañana a las {time}', { time: first[0] }) }
        : {
            open: false,
            label: t('Cerrado · abrimos el {day} a las {time}', { day: t(WEEKDAYS[day]), time: first[0] }),
          };
    }
  }

  return { open: false, label: t('Cerrado') };
}

export function salonFullAddress(): string {
  const { street, postalCode, city } = SALON_INFO.address;
  return [street, [postalCode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/** Abre Google Maps (la app en el móvil) con la dirección del salón. */
export function salonMapsUrl(): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(SALON_INFO.mapsAddress)}`;
}

/** Ruta hasta el salón en Google Maps. */
export function salonDirectionsUrl(): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(SALON_INFO.mapsAddress)}`;
}

/** Mapa incrustable sin clave de API. */
export function salonMapsEmbedUrl(): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(SALON_INFO.mapsAddress)}&z=17&output=embed`;
}
