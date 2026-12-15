import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { Business } from './business';

/** Títulos de pestaña con el nombre del negocio en lugar de «PULSO». */
@Injectable({ providedIn: 'root' })
export class BusinessTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly business = inject(Business);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const raw = this.buildTitle(snapshot) ?? 'PULSO';
    const name = this.business.name();
    let text = raw.replace(/PULSO/g, name);
    if (raw.includes('Gimnasio de clases dirigidas')) text = `${name} · ${this.business.settings().tagline}`;
    this.title.setTitle(text);
  }
}
