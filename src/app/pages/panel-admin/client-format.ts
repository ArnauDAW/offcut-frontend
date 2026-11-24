/** Iniciales para el círculo del cliente: «Pau Ferrer Mas» → «PF». */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

/** +34600111222 → 600 111 222; los de otros países se dejan como están. */
export function formatPhone(phone: string): string {
  const match = /^\+34(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return match ? `${match[1]} ${match[2]} ${match[3]}` : phone;
}
