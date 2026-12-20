import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Api, Auth } from '../../core/api';

@Component({
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <main class="account-page">
      <div class="account-shell">
        <header class="account-heading"><span class="account-kicker">MI CUENTA</span><h1>Mis datos</h1><p>Consultá tu información y mantené actualizado el teléfono de contacto.</p></header>
        <div class="account-layout">
          <section class="account-panel" aria-labelledby="account-summary-title">
            <div class="account-panel-heading"><span class="account-section-number">01</span><div><span class="account-kicker">PERFIL</span><h2 id="account-summary-title">Información personal</h2></div></div>
            <dl class="account-details"><div><dt>Correo electrónico</dt><dd>{{ auth.user()?.email }}</dd></div><div><dt>Teléfono actual</dt><dd>{{ auth.user()?.phone || 'Todavía no registrado' }}</dd></div></dl>
            <p class="account-status" [class.account-status-pending]="!auth.user()?.bookingApprovedAt">{{ auth.user()?.bookingApprovedAt ? 'Tu cuenta está habilitada para reservar.' : 'La cancha comprobará tu teléfono cuando solicites tu primer turno.' }}</p>
            <a class="btn ghost account-return" routerLink="/reservar">Volver a reservar <span aria-hidden="true">↗</span></a>
          </section>
          <section class="account-panel" aria-labelledby="account-phone-title">
            <div class="account-panel-heading"><span class="account-section-number">02</span><div><span class="account-kicker">SEGURIDAD</span><h2 id="account-phone-title">Cambiar teléfono</h2></div></div>
            <p class="account-explanation">Ingresá el nuevo número y tu contraseña actual. Para volver a reservar, la cancha tendrá que comprobar ese número. Tus turnos anteriores se conservan.</p>
            <form (ngSubmit)="changePhone()" class="account-form">
              <label for="account-phone-input">Nuevo teléfono</label><input id="account-phone-input" name="phone" type="tel" required inputmode="tel" autocomplete="tel-national" [(ngModel)]="phone" placeholder="Ej.: 3515551234">
              <label for="account-password-input">Contraseña actual</label><input id="account-password-input" name="password" type="password" required autocomplete="current-password" [(ngModel)]="password">
              @if (error) { <p class="account-feedback account-error" role="alert">{{ error }}</p> }
              @if (success) { <p class="account-feedback account-success" role="status">{{ success }}</p> }
              <button type="submit" class="btn primary account-submit" [disabled]="loading()">{{ loading() ? 'Guardando…' : 'Guardar teléfono' }}</button>
            </form>
          </section>
        </div>
      </div>
    </main>
  `,
  styles: [`
    :host{display:block}
    .account-page{min-height:calc(100vh - 76px);padding:clamp(40px,6vw,80px) 24px 90px;background:var(--color-brand-cream)}
    .account-shell{width:min(100%,1120px);margin:0 auto}
    .account-heading{margin-bottom:34px}
    .account-kicker{font-family:var(--font-display);font-size:.8rem;font-weight:700;letter-spacing:.12em;color:var(--color-brand-green)}
    .account-heading h1{margin:8px 0 10px;color:var(--color-brand-dark);font-family:var(--font-display);font-size:clamp(2.7rem,4.5vw,3.7rem);font-weight:700;letter-spacing:normal;line-height:1.08;text-transform:uppercase}
    .account-heading p{max-width:610px;margin:0;color:var(--color-brand-muted);font-size:1rem;line-height:1.55}
    .account-layout{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:20px;align-items:start}
    .account-panel{min-width:0;border:1px solid var(--color-brand-border);border-radius:14px;padding:clamp(23px,3vw,34px);background:var(--color-brand-paper);box-shadow:0 14px 42px rgba(34,53,38,.06)}
    .account-panel-heading{display:flex;align-items:start;gap:14px;margin-bottom:26px}
    .account-section-number{display:grid;flex:none;width:34px;height:34px;place-items:center;border-radius:9px;background:#e7f1dc;color:var(--color-brand-green);font-size:.72rem;font-weight:800}
    .account-panel-heading h2{margin:4px 0 0;color:var(--color-brand-dark);font-family:var(--font-display);font-size:1.6rem;font-weight:700;letter-spacing:normal;line-height:1.25;text-transform:uppercase}
    .account-details{display:grid;gap:0;margin:0}
    .account-details>div{display:grid;gap:5px;border-top:1px solid var(--color-brand-border);padding:16px 0}
    .account-details dt{color:var(--color-brand-muted);font-size:.75rem;font-weight:700}
    .account-details dd{margin:0;color:var(--color-brand-dark);font-size:.98rem;font-weight:700;overflow-wrap:anywhere}
    .account-status{margin:13px 0 23px;border-left:4px solid var(--color-brand-green);padding:12px 14px;background:#e7f1dc;color:var(--color-brand-green);font-size:.84rem;line-height:1.45}
    .account-status-pending{background:#fff3d9;color:#72581e}
    .account-return{display:inline-flex;align-items:center;gap:9px;font-size:.88rem;text-decoration:none}
    .account-explanation{margin:0 0 24px;color:var(--color-brand-muted);font-size:.88rem;line-height:1.6}
    .account-form{display:grid;gap:9px}
    .account-form label{margin-top:7px;color:var(--color-brand-dark);font-size:.78rem;font-weight:750}
    .account-form input{width:100%;min-height:48px;border:1px solid var(--color-brand-border);border-radius:8px;padding:11px 13px;background:var(--color-brand-paper);color:var(--color-brand-dark);font:inherit;font-size:.92rem;outline:none;transition:border-color .15s,box-shadow .15s}
    .account-form input:focus{border-color:var(--color-brand-green);box-shadow:0 0 0 3px rgba(71,99,58,.14)}
    .account-form input::placeholder{color:var(--color-brand-muted)}
    .account-submit{min-height:48px;margin-top:15px;font-size:.9rem}
    .account-feedback{margin:8px 0 0;border-radius:8px;padding:10px 12px;font-size:.82rem;line-height:1.4}
    .account-error{background:#fff0ec;color:#9d3526}
    .account-success{background:#e9f0e6;color:#355f39}
    @media(max-width:760px){.account-page{padding:34px 16px 64px}.account-heading{margin-bottom:26px}.account-layout{grid-template-columns:1fr;gap:16px}.account-panel{padding:24px}.account-heading h1{font-size:2.7rem}}
  `]
})
export class AccountPage {
  readonly auth = inject(Auth);
  private api = inject(Api);
  readonly loading = signal(false);
  phone = '';
  password = '';
  error = '';
  success = '';

  changePhone() {
    if (this.loading()) return;
    this.error = ''; this.success = '';
    this.loading.set(true);
    this.api.patch<any>('/auth/phone', { phone: this.phone, password: this.password }).pipe(finalize(() => this.loading.set(false))).subscribe({
      next: async response => { this.success = response.message; this.password = ''; await this.auth.refreshSession(true); },
      error: response => this.error = response.error?.message ?? 'No pudimos actualizar el teléfono.'
    });
  }
}
