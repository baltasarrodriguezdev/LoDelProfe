import { CommonModule } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { debounceTime, finalize, merge } from 'rxjs';
import { Api, Auth } from '../../core/api';
import { RealtimeEvent, RealtimeService } from '../../core/realtime';
import { AsyncStatus } from '../../shared/async-state';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { AdminAgendaStore } from './admin-agenda-store';

type Booking = {
  id: number;
  clientName: string;
  clientPhone: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  playersCount: number;
  priceTotal: number;
  status: string;
  origin?: string;
  paymentStatus: string;
  amountPaid?: number;
  notes?: string;
  createdAt?: string;
  holdExpiresAt?: string | null;
  updatedAt?: string;
  createdBy?: number;
  creator?: { firstName: string; lastName: string; role: string } | null;
  user?: { firstName: string; lastName: string; phone: string | null; phoneVerified: boolean; bookingApprovedAt?: string | null } | null;
};

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ConfirmDialogComponent],
  template: `
    <section class="dashboard-page operations-dashboard">
      <header class="dashboard-heading operations-heading">
        <div>
          <span class="eyebrow">ADMINISTRACIÓN</span>
          <h1>Panel del club</h1>
          <p>Turnos de hoy y operaciones rápidas.</p>
          <strong class="operations-date">{{ formattedDate }}</strong>
        </div>
        <div class="dashboard-actions operations-actions">
          <a class="btn primary" routerLink="/admin/turno">+ Agregar turno</a>
          <a class="btn ghost" routerLink="/admin/turno" [queryParams]="{ mode: 'block' }">Bloquear horario</a>
          <a class="btn ghost" routerLink="/admin/agenda-semanal">Ver semana</a>
        </div>
      </header>

      <nav class="admin-shortcuts operations-nav" aria-label="Operaciones diarias">
        <a routerLink="/admin">Hoy</a>
        <a routerLink="/admin/agenda-diaria">Agenda</a>
        <a routerLink="/admin/turno">Agregar turno</a>
        <a routerLink="/admin/turno" [queryParams]="{ mode: 'block' }">Bloquear horario</a>
        <a routerLink="/admin/marketing/historias-instagram">Historias Instagram</a>
        @if (auth.user()?.role === 'SUPERADMIN') { <a routerLink="/admin/seguridad">Seguridad</a> }
      </nav>

      @if (auth.isAdmin() && auth.user()?.role === 'SUPERADMIN') {
        <details class="advanced-menu">
          <summary>Configuración y herramientas avanzadas</summary>
          <nav>
            <a routerLink="/admin/precios">Precios</a>
            <a routerLink="/admin/horarios">Horarios</a>
            <a routerLink="/admin/politicas">Políticas</a>
            <a routerLink="/admin/turnos-fijos">Turnos fijos</a>
            <a routerLink="/admin/clientes">Clientes</a>
            <a routerLink="/admin/seguridad">Seguridad y accesos</a>
            <a routerLink="/admin/marketing/historias-instagram">Historias Instagram</a>
            <a routerLink="/admin/caja">Caja</a>
            <a routerLink="/admin/estadisticas">Estadísticas</a>
          </nav>
        </details>
      }

      @if (notice) { <p class="notice" [class.error-notice]="noticeError">{{ notice }}</p> }

      <section class="operations-agenda">
        <div class="section-heading"><div><span class="eyebrow">WHATSAPP</span><h2>Turnos pendientes de confirmación</h2></div></div>
        <div class="operations-bookings">
          @if (pendingReservationsStatus() === 'loading') {
            <div class='empty'>Cargando turnos pendientes...</div>
          } @else if (pendingReservationsStatus() === 'error') {
            <div class='empty'>No se pudieron cargar los turnos pendientes.</div>
          } @else {
          @for (booking of pendingReservations; track booking.id) {
            <article class="operations-booking pending-hold-card">
              <time><b>{{ booking.startTime | date:'HH:mm' }}</b><small>{{ booking.startTime | date:'dd/MM' }}</small></time>
              <div class="operations-booking-main">
                <div class="operations-booking-labels">
                  <span [class]="'status-pill status-' + booking.status.toLowerCase()">Pendiente de confirmación</span>
                  <span class="hold-pill" [class.urgent]="holdRemainingSeconds(booking) <= 120">Vence en {{ holdRemainingLabel(booking) }}</span>
                  @if (booking.user && !booking.user.bookingApprovedAt) { <span class="origin-pill">Este usuario todavía no está habilitado</span> }
                </div>
                <h3>{{ booking.user ? booking.user.firstName + ' ' + booking.user.lastName : booking.clientName }}</h3>
                <p>{{ booking.user?.phone || booking.clientPhone }} · {{ booking.durationMinutes }} min · creado {{ booking.createdAt | date:'dd/MM/yyyy HH:mm' }} · se libera {{ booking.holdExpiresAt | date:'HH:mm' }}</p>
              </div>
              <div class="operations-booking-actions">
                <button type="button" class="small-action" [disabled]="isHoldExpired(booking) || bookingMutationId() !== null" (click)="confirmPending(booking)">Confirmar</button>
                @if (auth.user()?.role === 'SUPERADMIN') { <a class="small-action pay-action" routerLink="/admin/seguridad">Validar cliente</a> }
                <button type="button" class="small-action danger-action" (click)="cancelPendingReservation(booking)">Cancelar</button>
              </div>
            </article>
          } @empty { <div class="empty">No hay turnos pendientes de confirmación.</div> }
          }
        </div>
      </section>

      <section class="operations-agenda">
        <div class="section-heading"><div><span class="eyebrow">VALIDACIONES</span><h2>Usuarios pendientes de verificar</h2></div></div>
        <div class="operations-bookings">
          @if (pendingUsersStatus() === 'loading') {
            <div class='empty'>Cargando usuarios pendientes...</div>
          } @else if (pendingUsersStatus() === 'error') {
            <div class='empty'>No se pudieron cargar los usuarios pendientes.</div>
          } @else {
          @for (user of pendingUsers; track user.id) {
            <article class="operations-booking">
              <div class="operations-booking-main"><h3>{{ user.firstName }} {{ user.lastName }}</h3><p>{{ user.phone }} · {{ user.createdAt | date:'dd/MM/yyyy HH:mm' }} · {{ user._count?.bookings ?? 0 }} reservas pendientes</p></div>
              <div class="operations-booking-actions">
                @if (auth.user()?.role === 'SUPERADMIN') {
                  <a class="small-action" routerLink="/admin/seguridad">Comprobar identidad</a>
                  <button type="button" class="small-action danger-action" (click)="cancelPendingUser(user)">Cancelar</button>
                }
              </div>
            </article>
          } @empty { <div class="empty">No hay usuarios pendientes.</div> }
          }
        </div>
      </section>

      <section class="operations-summary" aria-label="Resumen de hoy">
        <article><span class="summary-label">Turnos de hoy</span><strong class="summary-value">{{ activeBookings.length }}</strong></article>
        <article><span class="summary-label">Total estimado</span><strong class="summary-value">{{ estimatedTotal | currency:'ARS':'symbol':'1.0-0' }}</strong></article>
        <article><span class="summary-label">Cobrado</span><strong class="summary-value">{{ paidTotal | currency:'ARS':'symbol':'1.0-0' }}</strong></article>
        <article><span class="summary-label">Pendiente</span><strong class="summary-value">{{ pendingTotal | currency:'ARS':'symbol':'1.0-0' }}</strong></article>
      </section>

      <section class="operations-agenda">
        <div class="section-heading operations-agenda-heading">
          <div><span class="eyebrow">HOY EN LA CANCHA</span><h2>Próximos turnos de hoy</h2></div>
          <label class="operations-date-picker">Cambiar fecha<input type="date" [(ngModel)]="selectedDate" (change)="loadAll()"></label>
        </div>

        @if (agendaStatus() === 'loading') {
          <div class="empty">Cargando agenda...</div>
        } @else if (agendaStatus() === 'success') {
          <div class="operations-bookings">
            @for (booking of bookings(); track booking.id) {
              <article class="operations-booking" [class.cancelled]="booking.status === 'CANCELLED'" [class.blocked]="booking.status === 'BLOCKED'">
                <time><b>{{ booking.startTime | date:'HH:mm' }}</b><small>a {{ booking.endTime | date:'HH:mm' }}</small></time>
                <div class="operations-booking-main">
                  <div class="operations-booking-labels">
                    <span [class]="'status-pill status-' + booking.status.toLowerCase()">{{ statusLabel(booking.status) }}</span>
                    <span class="origin-pill">{{ originLabel(booking.origin) }}</span>
                    <span [class.paid]="booking.paymentStatus === 'PAID'" class="payment-pill">{{ paymentLabel(booking.paymentStatus) }}</span>
                  </div>
                  <h3>{{ booking.status === 'BLOCKED' ? 'Horario bloqueado' : booking.clientName }}</h3>
                  <p>
                    @if (booking.status !== 'BLOCKED') { <span>{{ booking.clientPhone }} · </span> }
                    {{ booking.durationMinutes }} min
                    @if (booking.status !== 'BLOCKED') { <span> · {{ booking.playersCount }} jugadores · {{ booking.priceTotal | currency:'ARS':'symbol':'1.0-0' }}</span> }
                  </p>
                </div>
                <div class="operations-booking-actions">
                  <button type="button" class="small-action detail-action" (click)="openDetail(booking)">Ver detalle</button>
                  @if (booking.status !== 'BLOCKED' && booking.clientPhone) {
                    <a class="small-action whatsapp-action" [href]="whatsappUrl(booking.clientPhone)" target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  }
                  @if (booking.status === 'PENDING') {
                    <button type="button" class="small-action" (click)="confirmPending(booking)">Confirmar</button>
                    @if (auth.user()?.role === 'SUPERADMIN') { <a class="small-action" routerLink="/admin/seguridad">Validar cliente</a> }
                  }
                  @if (booking.status !== 'CANCELLED' && booking.status !== 'BLOCKED') {
                    <a class="small-action" routerLink="/admin/turno" [queryParams]="{ id: booking.id }">Editar</a>
                    <button type="button" class="small-action danger-action" (click)="changeStatus(booking, 'CANCELLED')">Cancelar</button>
                  }
                  @if (booking.status === 'BLOCKED') {
                    <button type="button" class="small-action" (click)="changeStatus(booking, 'CANCELLED')">Liberar horario</button>
                  }
                  @if (booking.status === 'CANCELLED' && auth.user()?.role === 'SUPERADMIN') {
                    <button type="button" class="small-action" (click)="changeStatus(booking, booking.clientName === 'Bloqueo' ? 'BLOCKED' : 'CONFIRMED')">Reactivar</button>
                    <button type="button" class="small-action danger-action" (click)="deleteCancelled(booking)">Eliminar del historial</button>
                  }
                  @if (!['CANCELLED','BLOCKED'].includes(booking.status) && booking.paymentStatus === 'PENDING') {
                    <button type="button" class="small-action" (click)="markPartial(booking)">Marcar seña</button>
                  }
                  @if (!['CANCELLED','BLOCKED'].includes(booking.status) && booking.paymentStatus !== 'PAID') {
                    <button type="button" class="small-action pay-action" (click)="markPaid(booking)">Marcar pagado</button>
                  }
                </div>
              </article>
            } @empty {
              <div class="empty">No hay turnos cargados para esta fecha.</div>
            }
          </div>
        }
      </section>

      <section class="availability-admin panel operations-availability">
        <div class="section-heading">
          <div><span class="eyebrow">DISPONIBILIDAD</span><h2>Horarios del día</h2></div>
          <div class="availability-controls">
            <label class="availability-duration">Duración
            <select [(ngModel)]="availabilityDuration" (change)="loadAvailability()">
              <option [ngValue]="60">60 min</option><option [ngValue]="90">90 min</option><option [ngValue]="120">120 min</option>
            </select>
            </label>
          </div>
        </div>
        <p class="section-help">Tocá un horario disponible para cargar un turno. Los horarios pasados y los que no encajan con la duración elegida se muestran por separado.</p>
        <div class="admin-slots operations-slots">
          @if (availabilityStatus() === 'loading') {
            <div class="empty">Cargando disponibilidad...</div>
          } @else if (availabilityStatus() === 'error') {
            <div class="empty"><strong>No se pudo cargar la disponibilidad.</strong><span>{{ availabilityError() }}</span></div>
          } @else {
          @for (slot of visibleSlots(); track slot.startTime) {
            <button type="button" [class.occupied]="!slot.available" [class.blocked]="slotState(slot) === 'Bloqueado'" [class.past]="slot.reason === 'PAST'" [class.duration-gap]="slot.reason === 'DEAD_GAP'" (click)="openSlot(slot)">
              <b class="slot-time">{{ slot.startTime }}</b><span class="slot-state">{{ slotState(slot) }}</span>
            </button>
          } @empty { <div class="empty">No hay horarios para esta fecha.</div> }
          }
        </div>
      </section>
    </section>

    @if (selectedBooking) {
      <div class="modal-backdrop" (click)="closeDetail()">
        <section class="booking-modal admin-detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title" (click)="$event.stopPropagation()">
          <button type="button" class="modal-close" aria-label="Cerrar" (click)="closeDetail()">×</button>
          <span class="eyebrow">DETALLE DEL TURNO</span>
          <h2 id="detail-title">{{ selectedBooking.status === 'BLOCKED' ? 'Horario bloqueado' : selectedBooking.clientName }}</h2>
          @if (detailLoading()) { <p>Cargando información...</p> }

          <div class="detail-status-row">
            <span [class]="'status-pill status-' + selectedBooking.status.toLowerCase()">Estado: {{ statusLabel(selectedBooking.status) }}</span>
            <span class="origin-pill">Origen: {{ originLabel(selectedBooking.origin) }}</span>
            <span [class.paid]="selectedBooking.paymentStatus === 'PAID'" class="payment-pill">Pago: {{ paymentLabel(selectedBooking.paymentStatus) }}</span>
          </div>

          <div class="booking-detail-grid">
            @if (selectedBooking.status !== 'BLOCKED') {
              <section><h3>Cliente</h3><dl><div><dt>Nombre</dt><dd>{{ clientFirstName(selectedBooking.clientName) }}</dd></div><div><dt>Apellido</dt><dd>{{ clientLastName(selectedBooking.clientName) }}</dd></div><div><dt>Teléfono</dt><dd>{{ selectedBooking.clientPhone }}</dd></div></dl></section>
            }
            <section><h3>Turno</h3><dl><div><dt>Fecha</dt><dd>{{ selectedBooking.startTime | date:'EEEE d MMMM' }}</dd></div><div><dt>Horario</dt><dd>{{ selectedBooking.startTime | date:'HH:mm' }} a {{ selectedBooking.endTime | date:'HH:mm' }}</dd></div><div><dt>Duración</dt><dd>{{ selectedBooking.durationMinutes }} minutos</dd></div>@if (selectedBooking.status !== 'BLOCKED') {<div><dt>Jugadores</dt><dd>{{ selectedBooking.playersCount }}</dd></div><div><dt>Precio</dt><dd>{{ selectedBooking.priceTotal | currency:'ARS':'symbol':'1.0-0' }}</dd></div>}</dl></section>
            <section><h3>Estado</h3><dl><div><dt>Estado del turno</dt><dd>{{ statusLabel(selectedBooking.status) }}</dd></div><div><dt>Estado del pago</dt><dd>{{ paymentLabel(selectedBooking.paymentStatus) }}</dd></div><div><dt>Origen</dt><dd>{{ originLabel(selectedBooking.origin) }}</dd></div></dl></section>
            <section><h3>Información adicional</h3><dl><div><dt>Observación</dt><dd>{{ selectedBooking.notes || 'Sin observaciones' }}</dd></div><div><dt>Creado</dt><dd>{{ selectedBooking.createdAt ? (selectedBooking.createdAt | date:'dd/MM/yyyy HH:mm') : '—' }}</dd></div><div><dt>Última modificación</dt><dd>{{ selectedBooking.updatedAt ? (selectedBooking.updatedAt | date:'dd/MM/yyyy HH:mm') : '—' }}</dd></div><div><dt>Cargado por</dt><dd>{{ selectedBooking.creator ? selectedBooking.creator.firstName + ' ' + selectedBooking.creator.lastName : selectedBooking.createdBy == null ? 'Automatización WhatsApp' : 'Usuario #' + selectedBooking.createdBy }}</dd></div></dl></section>
          </div>

          <div class="detail-actions">
            @if (selectedBooking.status !== 'BLOCKED' && selectedBooking.clientPhone) {<a class="btn ghost" [href]="whatsappUrl(selectedBooking.clientPhone)" target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            @if (!['CANCELLED','BLOCKED'].includes(selectedBooking.status)) {<a class="btn ghost" routerLink="/admin/turno" [queryParams]="{id:selectedBooking.id}">Editar</a><button type="button" class="btn danger" (click)="changeStatus(selectedBooking,'CANCELLED')">Cancelar</button>}
            @if (selectedBooking.status === 'BLOCKED') {<button type="button" class="btn ghost" (click)="changeStatus(selectedBooking,'CANCELLED')">Liberar horario</button>}
            @if (!['CANCELLED','BLOCKED'].includes(selectedBooking.status) && selectedBooking.paymentStatus === 'PENDING') {<button type="button" class="btn ghost" (click)="markPartial(selectedBooking)">Marcar seña</button>}
            @if (!['CANCELLED','BLOCKED'].includes(selectedBooking.status) && selectedBooking.paymentStatus !== 'PAID') {<button type="button" class="btn primary" (click)="markPaid(selectedBooking)">Marcar pagado</button>}
          </div>
        </section>
      </div>
    }
    @if (depositTarget; as booking) {
      <div class="modal-backdrop" (click)="closeDeposit()">
        <section class="booking-modal" role="dialog" aria-modal="true" aria-labelledby="deposit-title" (click)="$event.stopPropagation()">
          <button type="button" class="modal-close" aria-label="Cerrar" (click)="closeDeposit()">×</button>
          <span class="eyebrow">REGISTRAR SEÑA</span>
          <h2 id="deposit-title">{{ booking.clientName }}</h2>
          <p>Indicá el importe realmente cobrado. Se registrará también como ingreso en caja.</p>
          <label>Importe
            <input type="number" min="1" [max]="booking.priceTotal - 1" [(ngModel)]="depositAmount">
          </label>
          <label>Medio de pago
            <select [(ngModel)]="depositMethod"><option>EFECTIVO</option><option>TRANSFERENCIA</option><option>OTRO</option></select>
          </label>
          @if (depositError) { <p class="notice error-notice">{{ depositError }}</p> }
          <div class="detail-actions">
            <button type="button" class="btn ghost" [disabled]="paymentMutationId() !== null" (click)="closeDeposit()">Cancelar</button>
            <button type="button" class="btn primary" [disabled]="paymentMutationId() !== null" (click)="confirmPartial()">Registrar seña</button>
          </div>
        </section>
      </div>
    }
    @if (confirmDialog; as dialog) {
      <app-confirm-dialog
        [title]="dialog.title"
        [message]="dialog.message"
        [secondaryMessage]="dialog.secondaryMessage"
        [confirmText]="dialog.confirmText"
        cancelText="Volver"
        [loadingText]="dialog.loadingText"
        variant="danger"
        [loading]="confirmLoading()"
        [error]="confirmError"
        (cancel)="closeConfirmDialog()"
        (confirm)="confirmDialogConfirmed()"
      />
    }
  `
})
export class AdminDashboardPage implements OnInit, OnDestroy {
  private api = inject(Api);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private agendaStore = inject(AdminAgendaStore);
  public auth = inject(Auth);
  private realtime = inject(RealtimeService);
  private destroyRef = inject(DestroyRef);

  selectedDate = this.dateInput(new Date());
  availabilityDuration = 90;
  courtId = 0;
  bookings = this.agendaStore.bookings;
  pendingReservations: Booking[] = [];
  availability = this.agendaStore.availability;
  pendingUsers: any[] = [];
  readonly agendaStatus = this.agendaStore.agendaStatus;
  readonly agendaError = this.agendaStore.agendaError;
  readonly availabilityStatus = this.agendaStore.availabilityStatus;
  readonly availabilityError = this.agendaStore.availabilityError;
  readonly pendingReservationsStatus = signal<AsyncStatus>('idle');
  readonly pendingUsersStatus = signal<AsyncStatus>('idle');
  readonly holdClock = signal(Date.now());
  readonly bookingMutationId = signal<number | null>(null);
  readonly pendingUserMutationId = signal<number | null>(null);
  readonly paymentMutationId = signal<number | null>(null);
  depositTarget: Booking | null = null;
  depositAmount: number | null = null;
  depositMethod = 'EFECTIVO';
  depositError = '';
  notice = '';
  noticeError = false;
  selectedBooking: Booking | null = null;
  readonly detailLoading = signal(false);
  confirmDialog: { type: 'pendingUser' | 'deleteCancelled'; target: any; title: string; message: string; secondaryMessage: string; confirmText: string; loadingText: string } | null = null;
  readonly confirmLoading = signal(false);
  confirmError = '';
  private bookingsRequestId = 0;
  private detailRequestId = 0;
  private pendingReservationsRequestId = 0;
  private pendingUsersRequestId = 0;
  private pendingReservationsAbort: AbortController | null = null;
  private pendingUsersAbort: AbortController | null = null;
  private detailAbort: AbortController | null = null;
  private holdTimer: ReturnType<typeof setInterval> | null = null;
  private refreshedExpiredHolds = new Set<number>();

  get formattedDate() {
    const value = new Intl.DateTimeFormat('es-AR', {
      weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'
    }).format(new Date(`${this.selectedDate}T12:00:00Z`));
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  readonly visibleSlots = this.agendaStore.visibleSlots;
  get activeBookings() { return this.bookings().filter((item: Booking) => !['CANCELLED', 'BLOCKED'].includes(item.status)); }
  get estimatedTotal() { return this.activeBookings.reduce((total: number, item: Booking) => total + Number(item.priceTotal), 0); }
  get paidTotal() {
    return this.activeBookings.reduce(
      (total: number, item: Booking) => total + Number(item.amountPaid ?? (item.paymentStatus === 'PAID' ? item.priceTotal : 0)),
      0
    );
  }
  get pendingTotal() { return Math.max(0, this.estimatedTotal - this.paidTotal); }

  ngOnInit() {
    this.destroyRef.onDestroy(this.agendaStore.activate(true));
    const requestedDate = this.route.snapshot.queryParamMap.get('date');
    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) this.selectedDate = requestedDate;
    const requestedBookingId = Number(this.route.snapshot.queryParamMap.get('booking'));
    if (Number.isInteger(requestedBookingId) && requestedBookingId > 0) this.openBookingFromNotification(requestedBookingId);
    this.holdTimer = setInterval(() => this.tickPendingHolds(), 1000);
    this.loadCourt();
    merge(this.realtime.listen([
        'BOOKING_CREATED', 'BOOKING_UPDATED', 'BOOKING_CONFIRMED', 'BOOKING_CANCELLED',
        'BOOKING_STATUS_CHANGED', 'BOOKING_PAYMENT_CHANGED', 'SCHEDULE_BLOCKED', 'SCHEDULE_UNBLOCKED',
        'USER_CREATED', 'USER_UPDATED', 'USER_VERIFICATION_CHANGED', 'PASSWORD_RESET_CHANGED',
        'RECURRING_BOOKING_CHANGED', 'CONFIGURATION_CHANGED', 'CASH_MOVEMENT_CREATED'
      ]).pipe(debounceTime(150)), this.realtime.poll$()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(change => {
      if (typeof change === 'string') { this.ensureLoaded(true); return; }
      if (typeof change === 'object' && (change as RealtimeEvent).type === 'CONFIGURATION_CHANGED'
        && (change as RealtimeEvent).resource.resource === 'COURTS') this.loadCourt();
      this.loadPendingReservations();
      this.loadPendingUsers();
    });
  }

  private loadCourt() {
    this.api.get<any[]>('/courts', undefined, { noCache: true }).subscribe({
      next: courts => {
        this.courtId = Number(courts?.[0]?.id ?? 0);
        if (this.courtId) this.ensureLoaded(true);
        else this.showNotice('No hay una cancha activa configurada.', true);
      },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo cargar la cancha activa.', true)
    });
  }

  ngOnDestroy() {
    if (this.holdTimer) clearInterval(this.holdTimer);
    this.holdTimer = null;
    this.pendingReservationsAbort?.abort();
    this.pendingUsersAbort?.abort();
    this.detailAbort?.abort();
  }

  holdRemainingSeconds(booking: Booking) {
    const expiresAt = Date.parse(booking.holdExpiresAt ?? '');
    return Number.isFinite(expiresAt)
      ? Math.max(0, Math.ceil((expiresAt - this.holdClock()) / 1000))
      : 0;
  }

  holdRemainingLabel(booking: Booking) {
    const seconds = this.holdRemainingSeconds(booking);
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }

  isHoldExpired(booking: Booking) {
    return booking.status === 'PENDING' && (!booking.holdExpiresAt || this.holdRemainingSeconds(booking) <= 0);
  }

  loadAll() {
    this.loadBookings(true);
    this.loadAvailability(true);
  }

  ensureLoaded(force = false) {
    this.loadBookings(force);
    this.loadPendingReservations();
    this.loadPendingUsers();
    this.loadAvailability(force);
  }

  loadBookings(force = false) {
    void this.agendaStore.ensureAgendaLoaded({ date: this.selectedDate, days: 1 }, force).then(() => {
      if (this.agendaStatus() === 'error') this.showNotice(this.agendaError(), true);
    });
  }

  loadPendingReservations() {
    if (this.pendingReservationsAbort) return;
    const requestId = ++this.pendingReservationsRequestId;
    const abortController = new AbortController();
    this.pendingReservationsAbort = abortController;
    this.pendingReservationsStatus.set('loading');
    this.api.get<unknown>('/admin/reservations', { status: 'PENDING' }, { noCache: true, abortSignal: abortController.signal }).pipe(
      finalize(() => {
        if (requestId === this.pendingReservationsRequestId && this.pendingReservationsStatus() === 'loading') {
          this.pendingReservationsStatus.set('error');
        }
        if (requestId === this.pendingReservationsRequestId) this.pendingReservationsAbort = null;
      })
    ).subscribe({
      next: response => {
        if (requestId !== this.pendingReservationsRequestId) return;
        this.pendingReservations = this.normalizeList<Booking>(response, 'bookings');
        this.pendingReservationsStatus.set('success');
      },
      error: error => {
        if (requestId !== this.pendingReservationsRequestId) return;
        this.pendingReservationsStatus.set('error');
        this.showNotice(error.error?.message ?? 'No se pudieron cargar turnos pendientes.', true);
      }
    });
  }

  loadPendingUsers() {
    if (this.pendingUsersAbort) return;
    const requestId = ++this.pendingUsersRequestId;
    const abortController = new AbortController();
    this.pendingUsersAbort = abortController;
    this.pendingUsersStatus.set('loading');
    this.api.get<unknown>('/admin/users/pending-verification', undefined, { noCache: true, abortSignal: abortController.signal }).pipe(
      finalize(() => {
        if (requestId === this.pendingUsersRequestId && this.pendingUsersStatus() === 'loading') {
          this.pendingUsersStatus.set('error');
        }
        if (requestId === this.pendingUsersRequestId) this.pendingUsersAbort = null;
      })
    ).subscribe({
      next: response => {
        if (requestId !== this.pendingUsersRequestId) return;
        this.pendingUsers = this.normalizeList<any>(response, 'users');
        this.pendingUsersStatus.set('success');
      },
      error: error => {
        if (requestId !== this.pendingUsersRequestId) return;
        this.pendingUsersStatus.set('error');
        this.showNotice(error.error?.message ?? 'No se pudieron cargar usuarios pendientes.', true);
      }
    });
  }

  loadAvailability(force = false) {
    if (!this.courtId) return;
    void this.agendaStore.ensureAvailabilityLoaded({ date: this.selectedDate, duration: this.availabilityDuration, courtId: this.courtId }, force);
  }

  openDetail(booking: Booking) {
    const requestId = ++this.detailRequestId;
    this.detailAbort?.abort();
    const abortController = new AbortController();
    this.detailAbort = abortController;
    this.selectedBooking = booking;
    this.detailLoading.set(true);
    this.api.get<Booking>(`/admin/bookings/${booking.id}`, undefined, { noCache: true, abortSignal: abortController.signal }).pipe(
      finalize(() => {
        if (requestId === this.detailRequestId) this.detailLoading.set(false);
        if (requestId === this.detailRequestId) this.detailAbort = null;
      })
    ).subscribe({
      next: detail => {
        if (requestId !== this.detailRequestId) return;
        Object.assign(booking, detail);
      },
      error: error => {
        if (requestId !== this.detailRequestId) return;
        this.showNotice(error.error?.message ?? 'No se pudo cargar el detalle.', true);
      }
    });
  }

  private openBookingFromNotification(id: number) {
    this.openDetail({
      id,
      clientName: 'Turno',
      clientPhone: '',
      startTime: '',
      endTime: '',
      durationMinutes: 0,
      playersCount: 0,
      priceTotal: 0,
      status: 'PENDING',
      paymentStatus: 'PENDING'
    });
  }

  closeDetail() {
    ++this.detailRequestId;
    this.detailAbort?.abort();
    this.detailAbort = null;
    this.detailLoading.set(false);
    this.selectedBooking = null;
  }
  clientFirstName(name: string) { return name.trim().split(/\s+/)[0] ?? ''; }
  clientLastName(name: string) { return name.trim().split(/\s+/).slice(1).join(' ') || '—'; }
  changeStatus(booking: Booking, status: string) {
    if (!booking.id || this.bookingMutationId() !== null) return;
    this.bookingMutationId.set(booking.id);
    this.api.patch<any>(`/admin/bookings/${booking.id}/status`, { status }).pipe(
      finalize(() => this.bookingMutationId.set(null))
    ).subscribe({
      next: () => {
        booking.status = status;
        this.agendaStore.updateBookingStatus(booking.id, status);
        this.showNotice(status === 'CANCELLED'
          ? (booking.clientName === 'Bloqueo' ? 'Horario liberado correctamente.' : 'Turno cancelado correctamente.')
          : 'Turno reactivado correctamente.');
        this.reloadOperationalViews();
      },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo actualizar el turno.', true)
    });
  }

  verifyUser(user: any) {
    if (!user?.id || this.pendingUserMutationId() !== null) return;
    this.pendingUserMutationId.set(user.id);
    this.api.patch<any>('/admin/users/' + user.id + '/verify', {}).pipe(
      finalize(() => this.pendingUserMutationId.set(null))
    ).subscribe({
      next: () => { this.pendingUsers = this.pendingUsers.filter((item: any) => item.id !== user.id); this.showNotice('Usuario verificado.'); },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo verificar el usuario.', true)
    });
  }
  cancelPendingUser(user: any) {
    this.confirmDialog = {
      type: 'pendingUser', target: user,
      title: 'Cancelar usuario pendiente',
      message: `¿Querés cancelar el registro pendiente de ${user.firstName} ${user.lastName}?`,
      secondaryMessage: 'El número quedará disponible para que otra persona pueda registrarse.',
      confirmText: 'Sí, cancelar', loadingText: 'Cancelando...'
    };
    this.confirmError = '';
  }
  confirmPending(booking: Booking) {
    if (!booking.id || this.bookingMutationId() !== null) return;
    this.bookingMutationId.set(booking.id);
    this.api.patch<any>('/admin/reservations/' + booking.id + '/confirm', {}).pipe(
      finalize(() => this.bookingMutationId.set(null))
    ).subscribe({
      next: () => { booking.status = 'CONFIRMED'; this.agendaStore.updateBookingStatus(booking.id, 'CONFIRMED'); this.showNotice('Turno confirmado.'); this.reloadOperationalViews(); },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo confirmar el turno.', true)
    });
  }
  confirmAndVerify(booking: Booking) {
    if (!booking.id || this.bookingMutationId() !== null) return;
    this.bookingMutationId.set(booking.id);
    this.api.patch<any>('/admin/reservations/' + booking.id + '/confirm-and-verify-user', {}).pipe(
      finalize(() => this.bookingMutationId.set(null))
    ).subscribe({
      next: () => { booking.status = 'CONFIRMED'; this.agendaStore.updateBookingStatus(booking.id, 'CONFIRMED'); this.showNotice('Cliente y turno confirmados.'); this.reloadOperationalViews(); },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo confirmar y verificar.', true)
    });
  }
  cancelPendingReservation(booking: Booking) {
    if (!booking.id || this.bookingMutationId() !== null) return;
    this.bookingMutationId.set(booking.id);
    this.api.patch<any>('/admin/reservations/' + booking.id + '/cancel', {}).pipe(
      finalize(() => this.bookingMutationId.set(null))
    ).subscribe({
      next: () => { booking.status = 'CANCELLED'; this.agendaStore.updateBookingStatus(booking.id, 'CANCELLED'); this.showNotice('Turno cancelado.'); this.reloadOperationalViews(); },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo cancelar el turno.', true)
    });
  }

  deleteCancelled(booking: Booking) {
    if (booking.status !== 'CANCELLED') return;
    this.confirmDialog = {
      type: 'deleteCancelled', target: booking,
      title: 'Eliminar turno cancelado',
      message: `¿Querés eliminar definitivamente el turno cancelado de ${booking.clientName}?`,
      secondaryMessage: 'Esta acción quita el turno del historial visible.',
      confirmText: 'Sí, eliminar', loadingText: 'Eliminando...'
    };
    this.confirmError = '';
  }
  closeConfirmDialog() {
    if (this.confirmLoading()) return;
    this.confirmDialog = null;
    this.confirmError = '';
  }

  confirmDialogConfirmed() {
    if (!this.confirmDialog || this.confirmLoading()) return;
    if (this.confirmDialog.type === 'pendingUser') this.confirmCancelPendingUser(this.confirmDialog.target);
    else this.confirmDeleteCancelled(this.confirmDialog.target);
  }

  private confirmCancelPendingUser(user: any) {
    this.confirmLoading.set(true);
    this.confirmError = '';
    this.api.delete<any>('/admin/users/' + user.id + '/pending-verification').pipe(
      finalize(() => this.confirmLoading.set(false))
    ).subscribe({
      next: () => {
        this.pendingUsers = this.pendingUsers.filter((item: any) => item.id !== user.id);
        this.confirmDialog = null;
        this.showNotice('Usuario pendiente cancelado. El n\u00famero ya est\u00e1 disponible.');
        this.reloadOperationalViews();
      },
      error: () => {
        this.confirmError = 'No pudimos cancelar el usuario pendiente. Intent\u00e1 nuevamente.';
      }
    });
  }

  private confirmDeleteCancelled(booking: Booking) {
    if (!booking.id) {
      this.confirmError = 'No pudimos identificar el turno.';
      return;
    }
    this.confirmLoading.set(true);
    this.confirmError = '';
    this.api.delete<any>(`/admin/bookings/${booking.id}/permanent`).pipe(
      finalize(() => this.confirmLoading.set(false))
    ).subscribe({
      next: response => {
        this.agendaStore.removeBooking(booking.id);
        this.confirmDialog = null;
        this.showNotice(response?.message ?? 'Turno eliminado del historial.');
      },
      error: error => {
        console.error('[admin-dashboard] delete booking error', error);
        this.confirmError = error.error?.message ?? 'No se pudo eliminar el turno.';
        this.reloadOperationalViews();
      }
    });
  }
  markPartial(booking: Booking) {
    if (!booking.id || this.paymentMutationId() !== null) return;
    this.depositTarget = booking;
    this.depositAmount = null;
    this.depositMethod = 'EFECTIVO';
    this.depositError = '';
  }
  closeDeposit() {
    if (this.paymentMutationId() !== null) return;
    this.depositTarget = null;
    this.depositAmount = null;
    this.depositError = '';
  }
  confirmPartial() {
    const booking = this.depositTarget;
    const amountPaid = Number(this.depositAmount);
    if (!booking?.id || this.paymentMutationId() !== null) return;
    if (!Number.isFinite(amountPaid) || amountPaid <= 0 || amountPaid >= Number(booking.priceTotal)) {
      this.depositError = 'La seña debe ser mayor a cero y menor al total del turno.';
      return;
    }
    this.paymentMutationId.set(booking.id);
    this.api.patch<any>(`/admin/bookings/${booking.id}/payment`, {
      paymentStatus: 'PARTIAL', amountPaid, paymentMethod: this.depositMethod, createCashMovement: true
    }).pipe(finalize(() => this.paymentMutationId.set(null))).subscribe({
      next: response => {
        booking.paymentStatus = 'PARTIAL';
        booking.amountPaid = Number(response.amountPaid ?? amountPaid);
        this.closeDeposit();
        this.showNotice('Seña registrada correctamente.');
      },
      error: error => { this.depositError = error.error?.message ?? 'No se pudo registrar la seña.'; }
    });
  }
  markPaid(booking: Booking) {
    if (!booking.id || this.paymentMutationId() !== null) return;
    this.paymentMutationId.set(booking.id);
    this.api.patch<any>(`/admin/bookings/${booking.id}/payment`, {
      paymentStatus: 'PAID', paymentMethod: 'EFECTIVO', createCashMovement: true
    }).pipe(finalize(() => this.paymentMutationId.set(null))).subscribe({
      next: response => {
        booking.paymentStatus = 'PAID';
        booking.amountPaid = Number(response.amountPaid ?? booking.priceTotal);
        this.showNotice('Pago registrado correctamente.');
      },
      error: error => this.showNotice(error.error?.message ?? 'No se pudo registrar el pago.', true)
    });
  }

  openSlot(slot: any) {
    if (slot.available) {
      this.router.navigate(['/admin/turno'], {
        queryParams: { date: this.selectedDate, startTime: slot.startTime, durationMinutes: this.availabilityDuration }
      });
      return;
    }
    const booking = this.bookingAt(slot.startTime);
    if (booking?.status === 'BLOCKED') {
      this.showNotice('Este horario está bloqueado. Podés liberarlo desde la agenda.');
      return;
    }
    if (booking) this.router.navigate(['/admin/turno'], { queryParams: { id: booking.id } });
  }

  slotState(slot: any) {
    if (slot.available) return 'Disponible';
    if (slot.reason === 'PAST') return 'Ya pasó';
    const booking = this.bookingAt(slot.startTime);
    if (booking?.status === 'BLOCKED') return 'Bloqueado';
    if (booking) return 'Ocupado';
    if (slot.reason === 'DEAD_GAP') return 'No encaja';
    return 'No disponible';
  }

  whatsappUrl(phone: string) {
    const digits = phone.replace(/\D/g, '');
    const international = digits.startsWith('54') ? digits : `549${digits}`;
    return `https://wa.me/${international}`;
  }

  statusLabel(status: string) {
    return ({
      PENDING: 'Pendiente', CONFIRMED: 'Confirmado', PLAYED: 'Jugado',
      CANCELLED: 'Cancelado', NO_SHOW: 'No asistió', BLOCKED: 'Bloqueado'
    } as Record<string, string>)[status] ?? status;
  }

  originLabel(origin?: string) {
    return ({ WEB: 'Web', WHATSAPP: 'WhatsApp', MANUAL: 'Manual' } as Record<string, string>)[origin ?? 'WEB'] ?? 'Web';
  }

  paymentLabel(status: string) {
    return ({ PENDING: 'Pago pendiente', PAID: 'Pagado', PARTIAL: 'Seña pagada' } as Record<string, string>)[status] ?? 'Pago pendiente';
  }

  private reloadOperationalViews() {
    this.loadBookings(true);
    this.loadPendingReservations();
    this.loadPendingUsers();
    this.loadAvailability(true);
  }

  private tickPendingHolds() {
    this.holdClock.set(Date.now());
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    const expired = this.pendingReservations.filter(booking => this.isHoldExpired(booking) && !this.refreshedExpiredHolds.has(booking.id));
    if (!expired.length) return;
    expired.forEach(booking => this.refreshedExpiredHolds.add(booking.id));
    this.reloadOperationalViews();
  }

  private bookingAt(time: string) {
    return this.bookings().find((item: Booking) => this.bookingTime(item.startTime) === time && item.status !== 'CANCELLED');
  }

  private bookingTime(value: string) {
    return new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires'
    }).format(new Date(value));
  }

  private normalizeList<T>(response: unknown, key: string): T[] {
    const value = response as any;
    const normalized = Array.isArray(response) ? response : value?.[key] ?? value?.data?.[key] ?? [];
    return Array.isArray(normalized) ? normalized as T[] : [];
  }

  private showNotice(message: string, error = false) {
    this.notice = message;
    this.noticeError = error;
  }

  private dateInput(date: Date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
