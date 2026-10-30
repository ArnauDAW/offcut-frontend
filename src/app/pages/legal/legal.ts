import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SALON_INFO, salonFullAddress } from '../../core/config/salon-info';

export type LegalDocument = 'privacidad' | 'cookies' | 'aviso-legal';

const TITLES: Record<LegalDocument, [string, string]> = {
  privacidad: ['POLÍTICA DE', 'PRIVACIDAD.'],
  cookies: ['POLÍTICA DE', 'COOKIES.'],
  'aviso-legal': ['AVISO', 'LEGAL.'],
};

/*
 * Textos legales de la web. Los datos del titular salen de SALON_INFO.
 * Son una base adaptada al funcionamiento real de la aplicación y deben
 * revisarse con un asesor antes de publicar la web.
 */
@Component({
  selector: 'app-legal',
  imports: [RouterLink],
  templateUrl: './legal.html',
  styleUrl: './legal.css',
})
export class Legal {
  readonly document = inject(ActivatedRoute).snapshot.data['document'] as LegalDocument;
  readonly title = TITLES[this.document];

  readonly salon = SALON_INFO;
  readonly legal = SALON_INFO.legal;
  readonly address = salonFullAddress();
  readonly contactEmail = SALON_INFO.email ?? '[correo electrónico de contacto]';
}
