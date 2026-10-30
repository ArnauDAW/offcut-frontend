/*
 * Datos públicos del salón. Es el único sitio donde hay que cambiarlos:
 * los usan la portada (Servicios y Contacto), el pie de página y los textos legales.
 */
export const SALON_INFO = {
  name: 'OFFCUT Barbería',

  // TODO(OFFCUT): sustituir por la dirección real del salón.
  address: {
    street: 'Dirección del salón',
    city: 'Ciudad',
    postalCode: '',
  },

  phone: null as string | null,
  email: null as string | null,

  // TODO(OFFCUT): datos del titular para el aviso legal y la política de privacidad.
  legal: {
    owner: '[Nombre y apellidos o razón social del titular]',
    taxId: '[NIF / CIF]',
    registry: null as string | null, // Datos registrales, solo si es sociedad.
    lastUpdated: '30 de octubre de 2026',
  },

  // Redes sociales: mientras la URL sea null el icono se muestra pero no es enlazable.
  social: [
    { id: 'instagram', label: 'Instagram', url: null as string | null },
    { id: 'tiktok', label: 'TikTok', url: null as string | null },
    { id: 'whatsapp', label: 'WhatsApp', url: null as string | null },
    { id: 'facebook', label: 'Facebook', url: null as string | null },
  ],

  // Cuando la PWA esté publicada, poner aquí su URL para activar el botón.
  pwaUrl: null as string | null,

  // La tienda online todavía no está implementada: oculta enlaces y carrito.
  shopEnabled: false,

  hours: [
    { days: 'Lunes a viernes', time: '09:00 – 14:00 · 16:00 – 20:00' },
    { days: 'Sábado', time: '10:00 – 14:00' },
    { days: 'Domingo', time: 'Cerrado' },
  ],
};

/**
 * Franjas de apertura por día de la semana (0 = domingo … 6 = sábado).
 * Debe coincidir con `hours` y con el horario que valida el backend.
 */
const OPENING_RANGES: Record<number, [string, string][]> = {
  0: [],
  1: [['09:00', '14:00'], ['16:00', '20:00']],
  2: [['09:00', '14:00'], ['16:00', '20:00']],
  3: [['09:00', '14:00'], ['16:00', '20:00']],
  4: [['09:00', '14:00'], ['16:00', '20:00']],
  5: [['09:00', '14:00'], ['16:00', '20:00']],
  6: [['10:00', '14:00']],
};

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface OpenStatus {
  open: boolean;
  label: string;
}

/** Indica si el salón está abierto ahora y cuándo cierra o vuelve a abrir. */
export function salonOpenStatus(now = new Date()): OpenStatus {
  const minutes = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const today = OPENING_RANGES[now.getDay()];

  const openRange = today.find(([from, to]) => current >= minutes(from) && current < minutes(to));

  if (openRange) {
    return { open: true, label: `Abierto ahora · hasta las ${openRange[1]}` };
  }

  const laterToday = today.find(([from]) => minutes(from) > current);

  if (laterToday) {
    return { open: false, label: `Cerrado · abrimos hoy a las ${laterToday[0]}` };
  }

  for (let offset = 1; offset <= 7; offset++) {
    const day = (now.getDay() + offset) % 7;
    const first = OPENING_RANGES[day][0];

    if (first) {
      const when = offset === 1 ? 'mañana' : `el ${WEEKDAYS[day]}`;
      return { open: false, label: `Cerrado · abrimos ${when} a las ${first[0]}` };
    }
  }

  return { open: false, label: 'Cerrado' };
}

export function salonFullAddress(): string {
  const { street, postalCode, city } = SALON_INFO.address;
  return [street, [postalCode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/** Abre Google Maps (la app en el móvil) con la dirección del salón. */
export function salonMapsUrl(): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${SALON_INFO.name}, ${salonFullAddress()}`,
  )}`;
}

/** Mapa incrustable sin clave de API. */
export function salonMapsEmbedUrl(): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(salonFullAddress())}&z=16&output=embed`;
}
