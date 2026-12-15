import { I18n, TranslatePipe } from '../../core/i18n/i18n';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { GYM_INFO, gymFullAddress } from '../../core/config/gym-info';

export type LegalDocument = 'privacidad' | 'cookies' | 'aviso-legal';

const TITLES: Record<LegalDocument, [string, string]> = {
  privacidad: ['Política de', 'privacidad'],
  cookies: ['Política de', 'cookies'],
  'aviso-legal': ['Aviso', 'legal'],
};

/*
 * Textos legales de la web. Los datos del titular salen de GYM_INFO.
 * Son una base adaptada al funcionamiento real de la aplicación y deben
 * revisarse con un asesor antes de publicar la web.
 */
@Component({
  selector: 'app-legal',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './legal.html',
  styleUrl: './legal.css',
})
export class Legal {
  readonly document = inject(ActivatedRoute).snapshot.data['document'] as LegalDocument;
  readonly title = TITLES[this.document];

  readonly gym = GYM_INFO;
  readonly legal = GYM_INFO.legal;
  readonly address = gymFullAddress();
  readonly contactEmail = GYM_INFO.email ?? '[correo electrónico de contacto]';

  private readonly i18n = inject(I18n);

  /** «23 de noviembre de 2026» / «23 de novembre de 2026». */
  lastUpdated(): string {
    return this.i18n.date(`${this.legal.lastUpdated}T12:00:00`, "d 'de' MMMM 'de' y");
  }
}
