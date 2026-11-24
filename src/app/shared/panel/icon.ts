import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Trazos de cada icono (24×24, línea de 1,75). */
const ICONS = {
  home: ['M4 11.5 12 4l8 7.5', 'M6 10v9.5h12V10'],
  calendar: ['M4.5 6.5h15v13h-15z', 'M4.5 10.5h15', 'M8.5 4v4', 'M15.5 4v4'],
  users: ['M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M2.5 20a6.5 6.5 0 0 1 13 0', 'M16 4.9a3.5 3.5 0 0 1 0 6.3', 'M18 14.3a6.5 6.5 0 0 1 3.5 5.7'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20.5a7.5 7.5 0 0 1 15 0'],
  scissors: ['M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M8.5 8 20 18', 'M8.5 16 20 6'],
  clock: ['M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17z', 'M12 7.5V12l3 2'],
  activity: ['M3 12h4l3-7 4 14 3-7h4'],
  image: ['M4 5h16v14H4z', 'm4 16 4.5-4.5 4 4 2.5-2.5 5 5', 'M15.5 9.5h.01'],
  chart: ['M4 20V4', 'M4 20h16', 'M8.5 16v-4', 'M13 16V8', 'M17.5 16v-6'],
  settings: ['M4 7h9', 'M17 7h3', 'M4 17h3', 'M11 17h9', 'M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['m6 6 12 12', 'm18 6-12 12'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  left: ['m14.5 6-6 6 6 6'],
  right: ['m9.5 6 6 6-6 6'],
  refresh: ['M19.5 11.5A7.5 7.5 0 1 0 17.6 17', 'M19.5 6v5.5H14'],
  logout: ['M10 4H5v16h5', 'M15 8l4 4-4 4', 'M19 12H10'],
  external: ['M9 5H5v14h14v-4', 'M13 5h6v6', 'm19 5-8 8'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20 20-4-4'],
  phone: ['M6 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 6 6l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4 5.700a2 2 0 0 1 2-2.200z'],
  mail: ['M3.5 5.500h17v13h-17z', 'm4 6.500 8 6.500 8-6.500'],
  lock: ['M5.500 10.500h13v9.500h-13z', 'M8 10.500V8a4 4 0 0 1 8 0v2.500'],
  alert: ['M12 4 2.800 19.500h18.400z', 'M12 10v4.500', 'M12 17h.01'],
  info: ['M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z', 'M12 11v5', 'M12 8h.01'],
  euro: ['M17.500 6.500a6.500 6.500 0 1 0 0 11', 'M4.500 10.500h8.500', 'M4.500 13.500h8.500'],
  gift: ['M4 11h16v9H4z', 'M3 7.500h18V11H3z', 'M12 7.500V20', 'M12 7.500C8 7.500 7 3.500 9.500 3.500S12 7.500 12 7.500s0-4 2.500-4 1.500 4-2.500 4z'],
  download: ['M12 4v11', 'm7.500 11 4.500 4.500 4.500-4.500', 'M4.500 19.500h15'],
  edit: ['m5 19 1-4L16.500 4.500l3 3L9 18z'],
  trash: ['M4.500 7h15', 'M9 7V4.500h6V7', 'M6.500 7l1 13h9l1-13'],
  ban: ['M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z', 'm6 6 12 12'],
  list: ['M8.500 6.500H20', 'M8.500 12H20', 'M8.500 17.500H20', 'M4.500 6.500h.01', 'M4.500 12h.01', 'M4.500 17.500h.01'],
} as const;

export type IconName = keyof typeof ICONS;

/** Icono de línea de los paneles: `<app-icon name="calendar" />`. Decorativo. */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 24 24">
      @for (d of paths(); track d) {
        <path [attr.d]="d" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: 20px;
      height: 20px;
    }

    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly paths = computed<readonly string[]>(() => ICONS[this.name()]);
}
