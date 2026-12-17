import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EvolucionChart, EvolutionPoint } from './evolucion-chart';
import {
  BookingResponse,
  Expense,
  ExpenseCategory,
  ExpenseRequest,
  FEE_METHOD_LABELS,
  FeeMethod,
  MembershipFee,
  MembershipPlanId,
  MonthFees,
  RecurringExpense,
  RecurringExpenseRequest,
  GymApi,
} from '../../../core/services/gym-api';
import {
  PeriodRange,
  StatisticsPeriod,
  formatPrice,
  isInRange,
  periodRange,
  roundMoney,
  toDateKey,
} from '../admin-stats';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  RENT: 'Alquiler',
  SUPPLIES: 'Suministros (luz, agua, internet)',
  PRODUCTS: 'Material y suplementos',
  SALARIES: 'Personal',
  TAXES: 'Impuestos y gestoría',
  EQUIPMENT: 'Equipamiento',
  MARKETING: 'Publicidad',
  OTHER: 'Otros',
};

/** Periodo de Finanzas: uno de los habituales o unas fechas elegidas a mano. */
type FinancePeriod = StatisticsPeriod | 'custom';

const PERIOD_NAMES: Record<FinancePeriod, string> = {
  week: 'semana',
  month: 'mes',
  quarter: 'trimestre',
  year: 'año',
  custom: 'fechas elegidas',
};

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const FMT_DAY_MONTH = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const FMT_FULL_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const FMT_WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });
const FMT_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FMT_FULL_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Las reservas del panel llegan hasta hace 13 meses; para lo anterior se pide el historial. */
const HISTORY_MONTHS = 6;

const GOAL_STORAGE_KEY = 'pulso_finance_goals';

/** Los últimos `count` trimestres (el actual primero), para exportar a la gestoría. */
function lastQuarters(count: number): { key: string; label: string; start: Date; end: Date }[] {
  const now = new Date();
  let year = now.getFullYear();
  let quarter = Math.floor(now.getMonth() / 3);
  const result = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(year, quarter * 3, 1);
    const end = new Date(year, quarter * 3 + 3, 1);
    result.push({
      key: `${year}-T${quarter + 1}`,
      label: `${quarter + 1}.º trimestre ${year}${i === 0 ? ' (en curso)' : ''}`,
      start,
      end,
    });
    quarter--;
    if (quarter < 0) {
      quarter = 3;
      year--;
    }
  }
  return result;
}

/** Activos primero y, dentro de cada grupo, por orden alfabético. */
function byActiveThenConcept(a: RecurringExpense, b: RecurringExpense): number {
  return Number(b.active) - Number(a.active) || a.concept.localeCompare(b.concept, 'es');
}

@Component({
  selector: 'app-admin-finanzas',
  imports: [FormsModule, DecimalPipe, NgTemplateOutlet, Icon, EvolucionChart],
  templateUrl: './admin-finanzas.html',
  styleUrl: './admin-finanzas.css',
})
export class AdminFinanzas {
  private readonly dialogs = inject(Dialogs);
  readonly tab = signal<'resumen' | 'cuotas' | 'gastos' | 'gestoria'>('resumen');
  private readonly api = inject(GymApi);

  readonly bookings = input<BookingResponse[]>([]);
  readonly loading = input(false);
  /** Pestaña con la que se abre (desde Inicio: «cuotas»). */
  readonly startTab = input<string | null>(null);

  readonly formatPrice = formatPrice;
  readonly categoryOptions = Object.entries(EXPENSE_CATEGORY_LABELS) as [ExpenseCategory, string][];
  readonly categoryLabels = EXPENSE_CATEGORY_LABELS;

  readonly period = signal<FinancePeriod>('month');
  /** Un día del periodo que se está viendo: con las flechas se mueve atrás o adelante. */
  private readonly anchor = signal(new Date());
  readonly customFrom = signal('');
  readonly customTo = signal('');
  readonly todayKey = toDateKey(new Date());

  readonly periodName = computed(() => PERIOD_NAMES[this.period()]);

  readonly range = computed<PeriodRange>(() => {
    const period = this.period();
    if (period !== 'custom') return periodRange(period, this.anchor());
    const day = (key: string, extra = 0) => {
      const [year, month, date] = key.split('-').map(Number);
      return new Date(year, month - 1, date + extra);
    };
    return { start: day(this.customFrom()), end: day(this.customTo(), 1) };
  });

  readonly rangeText = computed(() => {
    const { start, end } = this.range();
    return `${FMT_DAY.format(start)} – ${FMT_DAY.format(new Date(end.getTime() - 1))}`;
  });

  /** Nombre del periodo que se está viendo: «Octubre de 2026», «3.er trimestre de 2026»… */
  readonly periodTitle = computed(() => {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);
    switch (this.period()) {
      case 'month':
        return capitalize(FMT_FULL_MONTH.format(start));
      case 'quarter': {
        const quarter = Math.floor(start.getMonth() / 3) + 1;
        return `${quarter}.${quarter === 1 || quarter === 3 ? 'er' : 'º'} trimestre de ${start.getFullYear()}`;
      }
      case 'year':
        return String(start.getFullYear());
      default:
        return `${FMT_DAY_MONTH.format(start)} – ${FMT_DAY.format(last)}`;
    }
  });

  readonly isCurrent = computed(() => {
    const now = new Date();
    return now >= this.range().start && now < this.range().end;
  });

  /** Se puede ir un periodo más allá del actual, para ver lo ya reservado. */
  readonly canGoForward = computed(() => this.range().start <= new Date());

  // HISTORIAL (reservas de hace más de 13 meses; solo se pide si hace falta)
  private readonly history = signal<BookingResponse[] | null>(null);
  readonly loadingHistory = signal(false);
  readonly historyError = signal(false);

  /** Las del panel, que son las más recientes, y las antiguas del historial. */
  private readonly allBookings = computed(() => {
    const history = this.history();
    if (!history) return this.bookings();
    const current = new Set(this.bookings().map((item) => item.id));
    return [...history.filter((item) => !current.has(item.id)), ...this.bookings()];
  });

  // GASTOS
  readonly expenses = signal<Expense[]>([]);
  readonly loadingExpenses = signal(false);
  readonly expensesError = signal('');
  readonly expenseMessage = signal('');
  readonly savingExpense = signal(false);
  editingExpenseId: number | null = null;
  expenseForm = this.emptyExpenseForm();

  // GASTOS FIJOS MENSUALES
  readonly recurring = signal<RecurringExpense[]>([]);
  readonly recurringError = signal('');
  readonly recurringMessage = signal('');
  readonly savingRecurring = signal(false);
  editingRecurringId: number | null = null;
  recurringForm = this.emptyRecurringForm();

  // CUOTAS
  /** Cuotas cobradas (por fecha de cobro) alrededor del periodo. */
  readonly fees = signal<MembershipFee[]>([]);
  /** Cuotas de un mes: quién ha pagado y quién no. */
  readonly feeMonth = signal(new Date().toISOString().slice(0, 7));
  readonly monthFees = signal<MonthFees | null>(null);
  readonly loadingMonthFees = signal(false);
  readonly feeError = signal('');
  readonly processingFeeUser = signal<number | null>(null);
  readonly feeFilter = signal<'pending' | 'paid' | 'all'>('pending');
  readonly feeSearch = signal('');
  readonly feeMethodLabels = FEE_METHOD_LABELS;
  readonly feeMethods: FeeMethod[] = ['DOMICILIACION', 'TARJETA', 'EFECTIVO'];
  readonly planOrder: MembershipPlanId[] = ['ILIMITADO', 'BONO_8', 'BONO_4', 'PRUEBA'];

  // OBJETIVO
  readonly goals = signal<Partial<Record<StatisticsPeriod, number>>>(this.readGoals());
  readonly goal = computed(() => {
    const period = this.period();
    return period === 'custom' ? 0 : (this.goals()[period] ?? 0);
  });
  /** Lo que se está escribiendo (null: lo guardado). Se guarda con el botón. */
  readonly goalDraft = signal<number | null>(null);
  readonly goalDirty = computed(() => {
    const draft = this.goalDraft();
    return draft !== null && (Number(draft) || 0) !== this.goal();
  });
  readonly goalMessage = signal('');

  // ESTADÍSTICAS

  readonly periodBookings = computed(() => {
    const range = this.range();
    return this.allBookings().filter((booking) => isInRange(booking, range));
  });

  readonly completed = computed(() =>
    this.periodBookings()
      .filter((booking) => booking.status === 'COMPLETED')
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()),
  );

  /** Cuotas cobradas dentro del periodo (por la fecha en que se pagaron). */
  readonly periodFees = computed(() => {
    const { start, end } = this.range();
    return this.fees().filter((fee) => {
      const time = new Date(fee.paidAt).getTime();
      return time >= start.getTime() && time < end.getTime();
    });
  });

  readonly revenue = computed(() => roundMoney(this.periodFees().reduce((sum, fee) => sum + Number(fee.amount), 0)));

  /** Ingresos recurrentes al mes: la suma de las cuotas de todos los socios con plan de pago. */
  readonly monthlyRecurring = computed(() => this.monthFees()?.expected ?? 0);

  readonly payingMembers = computed(() => this.monthFees()?.rows.length ?? 0);

  /** Cuota media de los socios que pagan. */
  readonly averageFee = computed(() =>
    this.payingMembers() ? roundMoney(this.monthlyRecurring() / this.payingMembers()) : 0,
  );

  /** Lo que cuesta al gimnasio cada clase hecha en el periodo (gastos ÷ asistencias). */
  readonly costPerAttendance = computed(() =>
    this.completed().length ? roundMoney(this.expensesTotal() / this.completed().length) : 0,
  );

  readonly expensesTotal = computed(() =>
    roundMoney(this.expenses().reduce((sum, item) => sum + Number(item.amount || 0), 0)),
  );

  readonly netProfit = computed(() => roundMoney(this.revenue() - this.expensesTotal()));

  readonly margin = computed(() =>
    this.revenue() > 0 ? (this.netProfit() / this.revenue()) * 100 : 0,
  );

  /** Cuotas del periodo por forma de pago. */
  readonly paymentBreakdown = computed(() => {
    const revenue = this.revenue();
    return this.feeMethods.map((method) => {
      const list = this.periodFees().filter((fee) => fee.paymentMethod === method);
      const amount = roundMoney(list.reduce((sum, fee) => sum + Number(fee.amount), 0));
      return { label: FEE_METHOD_LABELS[method], amount, count: list.length, share: revenue > 0 ? (amount / revenue) * 100 : 0 };
    });
  });

  /** Socios de cada plan y lo que aporta cada plan al mes. */
  readonly planBreakdown = computed(() => {
    const month = this.monthFees();
    if (!month) return [];
    return this.planOrder
      .map((plan) => {
        const rows = month.rows.filter((row) => row.plan === plan);
        return {
          plan,
          label: rows[0]?.planLabel ?? (plan === 'PRUEBA' ? 'Prueba gratuita' : plan),
          members: month.membersByPlan[plan] ?? 0,
          amount: roundMoney(rows.reduce((sum, row) => sum + Number(row.amount), 0)),
        };
      })
      .filter((entry) => entry.members > 0);
  });

  /** Socios del mes en la pestaña «Cuotas», con el filtro y la búsqueda. */
  readonly feeRows = computed(() => {
    const month = this.monthFees();
    if (!month) return [];
    const filter = this.feeFilter();
    const query = this.feeSearch().trim().toLowerCase();
    return month.rows.filter(
      (row) =>
        (filter === 'all' || (filter === 'paid') === !!row.fee) &&
        (!query || row.name.toLowerCase().includes(query) || (row.phone ?? '').includes(query)),
    );
  });

  /**
   * Socios con alguna reserva completada en el periodo: nuevos (su primera reserva
   * completada cae en el periodo) o recurrentes (ya habían venido antes).
   * Se basa en las reservas cargadas en el panel (los últimos 13 meses).
   */
  readonly clientMix = computed(() => {
    const range = this.range();
    const firstVisit = new Map<number, number>();
    for (const item of this.allBookings()) {
      if (item.status !== 'COMPLETED') continue;
      const time = new Date(item.startTime).getTime();
      const current = firstVisit.get(item.clientId);
      if (current === undefined || time < current) firstVisit.set(item.clientId, time);
    }

    const inPeriod = new Set(this.completed().map((item) => item.clientId));
    let newClients = 0;
    for (const clientId of inPeriod) {
      if ((firstVisit.get(clientId) ?? 0) >= range.start.getTime()) newClients++;
    }
    return { newClients, returning: inPeriod.size - newClients };
  });

  /** Porcentaje de reservas cerradas (completadas o no presentadas) en las que no vino. */
  readonly noShowStats = computed(() => {
    const closed = this.periodBookings().filter(
      (item) => item.status === 'COMPLETED' || item.status === 'NO_SHOW',
    );
    const noShows = closed.filter((item) => item.status === 'NO_SHOW').length;
    return {
      total: closed.length,
      noShows,
      rate: closed.length === 0 ? 0 : Math.round((noShows / closed.length) * 1000) / 10,
    };
  });

  /**
   * Reservas no canceladas por día de la semana y hora de inicio. Las columnas son las
   * horas habituales (no horas en punto: en algunas caben dos reservas y saldrían el
   * doble de cargadas); una reserva a otra hora cuenta en la columna más cercana.
   */
  readonly demand = computed(() => {
    const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    const minutesOf = (time: string) => Number(time.substring(0, 2)) * 60 + Number(time.substring(3, 5));
    const items = this.periodBookings().filter((item) => item.status !== 'CANCELLED');

    const byTime = new Map<string, number>();
    for (const item of items) {
      const time = item.startTime.substring(11, 16);
      byTime.set(time, (byTime.get(time) ?? 0) + 1);
    }

    const ranked = [...byTime.entries()].sort((a, b) => b[1] - a[1]);
    const usual = ranked.filter(([, count]) => count * 10 >= (ranked[0]?.[1] ?? 0)).slice(0, 14);
    const times = usual.map(([time]) => time).sort();

    const byCell = new Map<string, number>();
    for (const item of items) {
      const minutes = minutesOf(item.startTime.substring(11, 16));
      const column = times.reduce((best, time) =>
        Math.abs(minutesOf(time) - minutes) < Math.abs(minutesOf(best) - minutes) ? time : best,
      );
      const key = `${(new Date(item.startTime).getDay() + 6) % 7}-${column}`;
      byCell.set(key, (byCell.get(key) ?? 0) + 1);
    }

    const max = Math.max(1, ...byCell.values());
    return {
      total: items.length,
      times,
      grouped: ranked.length > times.length,
      weekdays: names
        .map((name, day) => {
          const cells = times.map((time) => {
            const count = byCell.get(`${day}-${time}`) ?? 0;
            return {
              count,
              // Cinco tonos, del más claro al más oscuro; 0 = sin reservas
              level: Math.ceil((count / max) * 5),
              title: `${name} a las ${time}: ${count} ${count === 1 ? 'reserva' : 'reservas'}`,
            };
          });
          return { name, cells, count: cells.reduce((sum, cell) => sum + cell.count, 0) };
        })
        .filter((day, index) => day.count > 0 || index < 6),
      topHours: ranked.slice(0, 3).map(([label, count]) => ({ label, count })),
    };
  });

  readonly expenseBreakdown = computed(() => {
    const totals = new Map<ExpenseCategory, number>();
    for (const item of this.expenses()) {
      totals.set(item.category, (totals.get(item.category) ?? 0) + Number(item.amount || 0));
    }
    return [...totals.entries()]
      .map(([category, amount]) => ({ name: EXPENSE_CATEGORY_LABELS[category], amount: roundMoney(amount) }))
      .filter((entry) => entry.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  });

  /** Porcentaje de `value` sobre `total`, con tope en 100 para dibujar barras. */
  percentOf(value: number, total: number): number {
    return total > 0 ? Math.min(100, (value / total) * 100) : 0;
  }

  // EXPORTACIÓN TRIMESTRAL PARA LA GESTORÍA

  /** IVA de los servicios deportivos en España. */
  readonly vatPercent = 21;
  readonly quarterOptions = lastQuarters(6);
  exportQuarter = this.quarterOptions[0].key;
  readonly exportingQuarter = signal(false);
  readonly quarterExportNote = signal('');

  /** Socios que pagan cuota necesarios para cubrir los gastos del periodo, con la cuota media. */
  readonly breakEvenMembers = computed(() =>
    this.averageFee() > 0 ? Math.ceil(this.expensesTotal() / this.averageFee()) : null,
  );

  /** Tramos de la gráfica: días, semanas o meses, según lo largo que sea el periodo. */
  readonly chartUnit = computed<'día' | 'semana' | 'mes'>(() => {
    const { start, end } = this.range();
    const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
    return days <= 31 ? 'día' : days <= 125 ? 'semana' : 'mes';
  });

  readonly chart = computed<EvolutionPoint[]>(() => {
    const unit = this.chartUnit();
    const range = this.range();
    const lastDay = new Date(range.end.getTime() - 1);
    const sameMonth =
      range.start.getMonth() === lastDay.getMonth() && range.start.getFullYear() === lastDay.getFullYear();
    const sameYear = range.start.getFullYear() === lastDay.getFullYear();
    const weekdays = this.period() === 'week';
    const buckets: (EvolutionPoint & { end: number })[] = [];

    for (let from = range.start; from < range.end; ) {
      const [y, m, d] = [from.getFullYear(), from.getMonth(), from.getDate()];
      const next =
        unit === 'día'
          ? new Date(y, m, d + 1)
          : unit === 'semana'
            ? new Date(y, m, d + 7 - ((from.getDay() + 6) % 7))
            : new Date(y, m + 1, 1);
      const to = next < range.end ? next : range.end;

      let label: string;
      let title: string;
      if (unit === 'día') {
        label = weekdays ? FMT_WEEKDAY.format(from) : sameMonth ? String(d) : FMT_DAY_MONTH.format(from);
        title = capitalize(FMT_FULL_DAY.format(from));
      } else if (unit === 'semana') {
        label = FMT_DAY_MONTH.format(from);
        title = `${label} – ${FMT_DAY_MONTH.format(new Date(to.getTime() - 1))}`;
      } else {
        label = FMT_MONTH.format(from).substring(0, 3) + (sameYear ? '' : ` ${String(y).slice(2)}`);
        title = capitalize(FMT_FULL_MONTH.format(from));
      }

      buckets.push({ label, title, start: from.getTime(), end: to.getTime(), revenue: 0, expenses: 0 });
      from = to;
    }

    const findBucket = (time: number) =>
      buckets.find((bucket) => time >= bucket.start && time < bucket.end);

    for (const fee of this.fees()) {
      const bucket = findBucket(new Date(fee.paidAt).getTime());
      if (bucket) bucket.revenue += Number(fee.amount);
    }

    for (const expense of this.expenses()) {
      const [year, month, day] = expense.expenseDate.split('-').map(Number);
      const bucket = findBucket(new Date(year, month - 1, day).getTime());
      if (bucket) bucket.expenses += Number(expense.amount || 0);
    }

    return buckets.map((bucket) => ({
      ...bucket,
      revenue: roundMoney(bucket.revenue),
      expenses: roundMoney(bucket.expenses),
    }));
  });

  constructor() {
    effect(() => {
      const start = this.startTab();
      if (start === 'resumen' || start === 'cuotas' || start === 'gastos' || start === 'gestoria') {
        this.tab.set(start);
        if (start === 'cuotas') this.feeFilter.set('pending');
      }
    });
    this.loadExpenses();
    this.loadRecurring();
    this.loadFees();
    this.loadMonthFees();
  }

  // PERIODO

  setPeriod(period: FinancePeriod): void {
    this.goalDraft.set(null);
    this.goalMessage.set('');
    if (period === 'custom') {
      // Se parte de lo que se estaba viendo
      const { start, end } = this.range();
      this.customFrom.set(toDateKey(start));
      this.customTo.set(toDateKey(new Date(end.getTime() - 1)));
    } else if (this.period() === 'custom') {
      this.anchor.set(new Date());
    } else if (this.isCurrent()) {
      // Viendo lo actual se sigue en lo actual: del año en curso se pasa a este mes
      this.anchor.set(new Date());
    } else {
      this.anchor.set(this.range().start);
    }
    this.period.set(period);
    this.loadPeriod();
  }

  movePeriod(direction: 1 | -1): void {
    const { start, end } = this.range();
    this.anchor.set(direction === 1 ? end : new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1));
    this.loadPeriod();
  }

  goToCurrent(): void {
    this.anchor.set(new Date());
    this.loadPeriod();
  }

  setCustomDate(which: 'from' | 'to', value: string): void {
    // Una fecha a medias o imposible se ignora y se queda la anterior
    if (!/^20\d\d-\d\d-\d\d$/.test(value)) return;
    (which === 'from' ? this.customFrom : this.customTo).set(value);
    // Si se cruzan, la otra fecha se ajusta
    if (this.customFrom() > this.customTo()) {
      (which === 'from' ? this.customTo : this.customFrom).set(value);
    }
    this.loadPeriod();
  }

  private loadPeriod(): void {
    this.loadExpenses();
    this.loadFees();
    this.loadHistoryIfNeeded();
  }

  /**
   * Las reservas del panel son las de los últimos 13 meses. Para periodos más antiguos, y para
   * saber si un socio era nuevo entonces, hace falta todo el historial: se pide una vez.
   */
  loadHistoryIfNeeded(): void {
    const limit = new Date();
    limit.setMonth(limit.getMonth() - HISTORY_MONTHS);
    if (this.history() || this.loadingHistory() || this.range().start >= limit) return;

    this.loadingHistory.set(true);
    this.historyError.set(false);
    this.api.getAllBookings(null).subscribe({
      next: (bookings) => {
        this.history.set(bookings ?? []);
        this.loadingHistory.set(false);
      },
      error: () => {
        this.historyError.set(true);
        this.loadingHistory.set(false);
      },
    });
  }

  // GASTOS

  /** Al pasar rápido de un periodo a otro solo vale la última respuesta. */
  private expensesRequest = 0;

  loadExpenses(): void {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);

    // Los del periodo anterior no valen para este
    const request = ++this.expensesRequest;
    this.expenses.set([]);
    this.loadingExpenses.set(true);
    this.expensesError.set('');

    this.api.getExpenses(toDateKey(start), toDateKey(last)).subscribe({
      next: (expenses) => {
        if (request !== this.expensesRequest) return;
        this.expenses.set(expenses ?? []);
        this.loadingExpenses.set(false);
      },
      error: (error) => {
        if (request !== this.expensesRequest) return;
        this.expensesError.set(
          error.status === 401 || error.status === 403
            ? 'No tienes permisos para consultar los gastos.'
            : 'No se han podido cargar los gastos.',
        );
        this.loadingExpenses.set(false);
      },
    });
  }

  editExpense(expense: Expense): void {
    this.editingExpenseId = expense.id;
    this.expenseForm = {
      concept: expense.concept,
      category: expense.category,
      amount: Number(expense.amount),
      expenseDate: expense.expenseDate,
      notes: expense.notes ?? '',
    };
    this.expenseMessage.set('');
    this.expensesError.set('');
  }

  resetExpenseForm(): void {
    this.editingExpenseId = null;
    this.expenseForm = this.emptyExpenseForm();
  }

  saveExpense(): void {
    if (this.savingExpense()) return;

    const request: ExpenseRequest = {
      concept: this.expenseForm.concept.trim(),
      category: this.expenseForm.category,
      amount: Math.round(Number(this.expenseForm.amount) * 100) / 100,
      expenseDate: this.expenseForm.expenseDate,
      notes: this.expenseForm.notes?.trim() || null,
    };

    if (!request.concept || !request.expenseDate || !(request.amount > 0)) {
      this.expensesError.set('Indica concepto, fecha y un importe mayor que 0.');
      return;
    }

    this.savingExpense.set(true);
    this.expensesError.set('');

    const editingId = this.editingExpenseId;
    const request$ =
      editingId === null
        ? this.api.createExpense(request)
        : this.api.updateExpense(editingId, request);

    request$.subscribe({
      next: (saved) => {
        const { start, end } = this.range();
        const [year, month, day] = saved.expenseDate.split('-').map(Number);
        const time = new Date(year, month - 1, day).getTime();
        const inPeriod = time >= start.getTime() && time < end.getTime();

        // Se actualiza solo el gasto afectado, sin volver a pedir la lista.
        this.expenses.update((items) => {
          const rest = items.filter((item) => item.id !== saved.id);
          return (inPeriod ? [saved, ...rest] : rest).sort((a, b) =>
            b.expenseDate.localeCompare(a.expenseDate),
          );
        });

        this.expenseMessage.set(
          editingId === null
            ? inPeriod
              ? 'Gasto registrado.'
              : 'Gasto registrado (fuera del periodo que estás viendo).'
            : 'Gasto actualizado.',
        );
        this.savingExpense.set(false);
        this.resetExpenseForm();
      },
      error: (error) => {
        this.expensesError.set(error.error?.message ?? 'No se ha podido guardar el gasto.');
        this.savingExpense.set(false);
      },
    });
  }

  async deleteExpense(expense: Expense): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: '¿Eliminar el gasto?',
      message: `${expense.concept} · ${formatPrice(expense.amount)}`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!confirmed) {
      return;
    }

    this.api.deleteExpense(expense.id).subscribe({
      next: () => {
        this.expenses.update((items) => items.filter((item) => item.id !== expense.id));
        this.expenseMessage.set('Gasto eliminado.');
        if (this.editingExpenseId === expense.id) this.resetExpenseForm();
      },
      error: (error) =>
        this.expensesError.set(error.error?.message ?? 'No se ha podido eliminar el gasto.'),
    });
  }

  // GASTOS FIJOS MENSUALES

  loadRecurring(): void {
    this.api.getRecurringExpenses().subscribe({
      next: (items) => this.recurring.set(items ?? []),
      error: () => this.recurringError.set('No se han podido cargar los gastos fijos.'),
    });
  }

  editRecurring(item: RecurringExpense): void {
    this.editingRecurringId = item.id;
    this.recurringForm = {
      concept: item.concept,
      category: item.category,
      amount: Number(item.amount),
      dayOfMonth: item.dayOfMonth,
      startMonth: item.startMonth ?? '',
      endMonth: item.endMonth ?? '',
      notes: item.notes ?? '',
    };
    this.recurringMessage.set('');
    this.recurringError.set('');
  }

  resetRecurringForm(): void {
    this.editingRecurringId = null;
    this.recurringForm = this.emptyRecurringForm();
  }

  saveRecurring(): void {
    if (this.savingRecurring()) return;

    const form = this.recurringForm;
    const request: RecurringExpenseRequest = {
      concept: form.concept.trim(),
      category: form.category,
      amount: Math.round(Number(form.amount) * 100) / 100,
      dayOfMonth: Math.trunc(Number(form.dayOfMonth)),
      startMonth: form.startMonth || null,
      endMonth: form.endMonth || null,
      notes: form.notes?.trim() || null,
    };

    if (!request.concept || !(request.amount > 0)) {
      this.recurringError.set('Indica el concepto y un importe mayor que 0.');
      return;
    }
    if (!(request.dayOfMonth >= 1 && request.dayOfMonth <= 31)) {
      this.recurringError.set('El día de cargo tiene que estar entre 1 y 31.');
      return;
    }

    this.savingRecurring.set(true);
    this.recurringError.set('');

    const editingId = this.editingRecurringId;
    const request$ =
      editingId === null
        ? this.api.createRecurringExpense(request)
        : this.api.updateRecurringExpense(editingId, request);

    request$.subscribe({
      next: (saved) => {
        this.recurring.update((items) =>
          [saved, ...items.filter((item) => item.id !== saved.id)].sort(byActiveThenConcept),
        );
        this.recurringMessage.set(
          editingId === null
            ? `Gasto fijo añadido. ${saved.nextChargeDate ? 'Próximo cargo: ' + this.formatDay(saved.nextChargeDate) + '.' : ''}`
            : 'Gasto fijo actualizado. Los cambios se aplican a partir del próximo cargo.',
        );
        this.savingRecurring.set(false);
        this.resetRecurringForm();
        // Puede haber creado ya los gastos de este mes o de meses anteriores
        this.loadExpenses();
      },
      error: (error) => {
        this.recurringError.set(error.error?.message ?? 'No se ha podido guardar el gasto fijo.');
        this.savingRecurring.set(false);
      },
    });
  }

  async deactivateRecurring(item: RecurringExpense): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: `¿Dejar de añadir «${item.concept}» cada mes?`,
      message: 'Los gastos ya creados se conservan.',
      confirmLabel: 'Desactivar',
      danger: true,
    });
    if (!confirmed) {
      return;
    }

    this.api.deactivateRecurringExpense(item.id).subscribe({
      next: () => {
        this.recurring.update((items) =>
          items
            .map((r) => (r.id === item.id ? { ...r, active: false, nextChargeDate: null } : r))
            .sort(byActiveThenConcept),
        );
        this.recurringMessage.set(`«${item.concept}» ya no se añadirá cada mes.`);
        if (this.editingRecurringId === item.id) this.resetRecurringForm();
      },
      error: (error) =>
        this.recurringError.set(error.error?.message ?? 'No se ha podido desactivar el gasto fijo.'),
    });
  }

  reactivateRecurring(item: RecurringExpense): void {
    this.api.reactivateRecurringExpense(item.id).subscribe({
      next: (saved) => {
        this.recurring.update((items) =>
          items.map((r) => (r.id === saved.id ? saved : r)).sort(byActiveThenConcept),
        );
        this.recurringMessage.set(`«${saved.concept}» vuelve a añadirse cada mes.`);
        this.loadExpenses();
      },
      error: (error) =>
        this.recurringError.set(error.error?.message ?? 'No se ha podido reactivar el gasto fijo.'),
    });
  }

  private emptyRecurringForm() {
    return {
      concept: '',
      category: 'RENT' as ExpenseCategory,
      amount: null as number | null,
      dayOfMonth: 1 as number | null,
      startMonth: toDateKey(new Date()).slice(0, 7),
      endMonth: '',
      notes: '' as string | null,
    };
  }

  // CUOTAS

  private feesRequest = 0;

  /** Cuotas cobradas entre el mes anterior al periodo y el siguiente (se filtran por fecha de cobro). */
  loadFees(): void {
    const { start, end } = this.range();
    const month = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const from = month(new Date(start.getFullYear(), start.getMonth() - 1, 1));
    const to = month(new Date(end.getFullYear(), end.getMonth() + 1, 1));
    const request = ++this.feesRequest;
    this.api.getFees(from, to).subscribe({
      next: (fees) => {
        if (request === this.feesRequest) this.fees.set(fees);
      },
      error: () => {
        if (request === this.feesRequest) this.fees.set([]);
      },
    });
  }

  loadMonthFees(): void {
    this.loadingMonthFees.set(true);
    this.feeError.set('');
    this.api.getMonthFees(this.feeMonth()).subscribe({
      next: (month) => {
        this.monthFees.set(month);
        this.loadingMonthFees.set(false);
      },
      error: () => {
        this.feeError.set('No se han podido cargar las cuotas.');
        this.loadingMonthFees.set(false);
      },
    });
  }

  moveFeeMonth(direction: 1 | -1): void {
    const [year, month] = this.feeMonth().split('-').map(Number);
    const next = new Date(year, month - 1 + direction, 1);
    this.feeMonth.set(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
    this.loadMonthFees();
  }

  get feeMonthLabel(): string {
    const [year, month] = this.feeMonth().split('-').map(Number);
    return capitalize(FMT_FULL_MONTH.format(new Date(year, month - 1, 1)));
  }

  get canMoveFeeMonthForward(): boolean {
    return this.feeMonth() <= new Date().toISOString().slice(0, 7);
  }

  registerFee(userId: number, method: FeeMethod): void {
    if (this.processingFeeUser() !== null) return;
    this.processingFeeUser.set(userId);
    this.feeError.set('');
    this.api.registerFee(userId, this.feeMonth(), method).subscribe({
      next: () => {
        this.processingFeeUser.set(null);
        this.loadMonthFees();
        this.loadFees();
      },
      error: (error) => {
        this.feeError.set(error.error?.message ?? 'No se ha podido cobrar la cuota.');
        this.processingFeeUser.set(null);
      },
    });
  }

  async removeFee(fee: MembershipFee): Promise<void> {
    if (this.processingFeeUser() !== null) return;
    const ok = await this.dialogs.confirm({
      title: 'Anular el cobro',
      message: `¿Anular la cuota de ${fee.userName}? Volverá a salir como pendiente.`,
      confirmLabel: 'Anular',
      danger: true,
    });
    if (!ok) return;
    this.processingFeeUser.set(fee.userId);
    this.api.removeFee(fee.id).subscribe({
      next: () => {
        this.processingFeeUser.set(null);
        this.loadMonthFees();
        this.loadFees();
      },
      error: (error) => {
        this.feeError.set(error.error?.message ?? 'No se ha podido anular la cuota.');
        this.processingFeeUser.set(null);
      },
    });
  }

  // OBJETIVO

  saveGoal(): void {
    if (!this.goalDirty()) return;
    this.setGoal(this.goalDraft());
    this.goalDraft.set(null);
    this.goalMessage.set(this.goal() > 0 ? `Objetivo guardado: ${formatPrice(this.goal())} por ${this.periodName()}.` : 'Objetivo quitado.');
  }

  clearGoal(): void {
    this.setGoal(null);
    this.goalDraft.set(null);
    this.goalMessage.set('Objetivo quitado.');
  }

  setGoal(value: number | string | null): void {
    const period = this.period();
    if (period === 'custom') return;
    const amount = Number(value);
    const goals = { ...this.goals(), [period]: amount > 0 ? amount : undefined };

    this.goals.set(goals);

    try {
      localStorage.setItem(GOAL_STORAGE_KEY, JSON.stringify(goals));
    } catch {
      // El objetivo es solo una preferencia del navegador; si no se puede guardar no pasa nada.
    }
  }

  // EXPORTACIÓN

  exportCsv(): void {
    const money = (value: number) => value.toFixed(2).replace('.', ',');
    const escape = (value: string | number | null | undefined) =>
      `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows: (string | number)[][] = [
      ['PULSO - Informe financiero'],
      ['Periodo', this.rangeText()],
      [],
      ['Ingresos (cuotas cobradas)', money(this.revenue())],
      ['Gastos', money(this.expensesTotal())],
      ['Beneficio neto', money(this.netProfit())],
      ['Margen (%)', money(this.margin())],
      ['Clases hechas (asistencias)', this.completed().length],
      ['Coste por asistencia', money(this.costPerAttendance())],
      [],
      ['CUOTAS COBRADAS'],
      ['Fecha de cobro', 'Mes', 'Socio', 'Plan', 'Importe', 'Forma de pago'],
      ...this.periodFees().map((fee) => [
        fee.paidAt.substring(0, 10),
        fee.period,
        fee.userName,
        fee.planLabel,
        money(Number(fee.amount)),
        FEE_METHOD_LABELS[fee.paymentMethod],
      ]),
      [],
      ['GASTOS'],
      ['Fecha', 'Concepto', 'Categoría', 'Importe', 'Notas'],
      ...this.expenses().map((expense) => [
        expense.expenseDate,
        expense.concept,
        EXPENSE_CATEGORY_LABELS[expense.category],
        money(Number(expense.amount)),
        expense.notes ?? '',
      ]),
    ];

    // Separador «;» y BOM para que Excel en español lo abra correctamente.
    const csv = '﻿' + rows.map((row) => row.map(escape).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');

    link.href = url;
    link.download = `pulso-finanzas-${toDateKey(this.range().start)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Excel (CSV con «;») de un trimestre para la gestoría: resumen, ingresos de las
   * reservas completadas con base imponible e IVA, y gastos del trimestre.
   */
  exportQuarterCsv(): void {
    if (this.exportingQuarter()) return;
    const option = this.quarterOptions.find((q) => q.key === this.exportQuarter) ?? this.quarterOptions[0];
    const from = toDateKey(option.start);
    const to = toDateKey(new Date(option.end.getTime() - 1));

    this.exportingQuarter.set(true);
    this.quarterExportNote.set('');

    const month = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    forkJoin({
      expenses: this.api.getExpenses(from, to),
      fees: this.api.getFees(month(new Date(option.start.getFullYear(), option.start.getMonth() - 1, 1)), month(option.end)),
    }).subscribe({
      next: ({ expenses, fees }) => {
        const money = (value: number) => value.toFixed(2).replace('.', ',');
        const escape = (value: string | number | null | undefined) =>
          `"${String(value ?? '').replaceAll('"', '""')}"`;
        const factor = 1 + this.vatPercent / 100;

        const income = fees
          .filter((fee) => {
            const time = new Date(fee.paidAt).getTime();
            return time >= option.start.getTime() && time < option.end.getTime();
          })
          .sort((a, b) => a.paidAt.localeCompare(b.paidAt));
        const total = roundMoney(income.reduce((sum, fee) => sum + Number(fee.amount), 0));
        const base = roundMoney(total / factor);
        const expensesTotal = roundMoney(expenses.reduce((sum, e) => sum + Number(e.amount), 0));

        const rows: (string | number)[][] = [
          ['PULSO - Datos para la gestoría'],
          ['Trimestre', option.label],
          ['Periodo', `${from} a ${to}`],
          [],
          ['RESUMEN'],
          ['Ingresos: base imponible', money(base)],
          [`Ingresos: IVA repercutido (${this.vatPercent}%)`, money(roundMoney(total - base))],
          ['Ingresos: total cobrado', money(total)],
          ['Número de cuotas', income.length],
          ['Gastos registrados (IVA incluido)', money(expensesTotal)],
          [],
          ['INGRESOS (cuotas cobradas en el trimestre)'],
          ['Fecha de cobro', 'Mes', 'Socio', 'Plan', 'Base imponible', `IVA ${this.vatPercent}%`, 'Total', 'Forma de pago'],
          ...income.map((fee) => {
            const amount = Number(fee.amount);
            const itemBase = roundMoney(amount / factor);
            return [
              fee.paidAt.substring(0, 10),
              fee.period,
              fee.userName,
              fee.planLabel,
              money(itemBase),
              money(roundMoney(amount - itemBase)),
              money(amount),
              FEE_METHOD_LABELS[fee.paymentMethod],
            ];
          }),
          [],
          ['GASTOS'],
          ['Fecha', 'Concepto', 'Categoría', 'Importe (IVA incluido)', 'Notas'],
          ...expenses
            .slice()
            .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate))
            .map((expense) => [
              expense.expenseDate,
              expense.concept,
              EXPENSE_CATEGORY_LABELS[expense.category],
              money(Number(expense.amount)),
              expense.notes ?? '',
            ]),
        ];

        // Separador «;» y BOM para que Excel en español lo abra correctamente.
        const csv = '﻿' + rows.map((row) => row.map(escape).join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `pulso-gestoria-${option.key}.csv`;
        link.click();
        URL.revokeObjectURL(url);

        this.exportingQuarter.set(false);
        this.quarterExportNote.set(`Descargado: ${income.length} cuotas y ${expenses.length} gastos.`);
      },
      error: () => {
        this.exportingQuarter.set(false);
        this.quarterExportNote.set('No se han podido cargar las cuotas o los gastos del trimestre.');
      },
    });
  }

  exportPdf(): void {
    const report = window.open('', '_blank', 'width=900,height=1000');

    if (!report) {
      this.expensesError.set('Permite las ventanas emergentes para generar el PDF.');
      return;
    }

    const html = (value: string | number | null | undefined) =>
      String(value ?? '').replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

    const summary = [
      ['Ingresos (cuotas cobradas)', formatPrice(this.revenue())],
      ['Gastos', formatPrice(this.expensesTotal())],
      ['Beneficio neto', formatPrice(this.netProfit())],
      ['Margen', `${this.margin().toFixed(1).replace('.', ',')} %`],
      ['Clases hechas (asistencias)', String(this.completed().length)],
      ['Coste por asistencia', formatPrice(this.costPerAttendance())],
    ];

    report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
      <title>PULSO - Informe ${html(this.rangeText())}</title>
      <style>
        body{font-family:Arial,sans-serif;color:#102b40;margin:32px}
        h1{margin:0 0 4px;font-size:22px} h2{margin:28px 0 8px;font-size:15px}
        p{margin:0;color:#64748b;font-size:12px}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left}
        th{background:#f8fafc} td.n{text-align:right;font-variant-numeric:tabular-nums}
      </style></head><body>
      <h1>PULSO · Informe financiero</h1>
      <p>${html(this.rangeText())} · Generado el ${html(new Date().toLocaleString('es-ES'))}</p>
      <h2>Resumen</h2>
      <table>${summary.map(([k, v]) => `<tr><td>${html(k)}</td><td class="n">${html(v)}</td></tr>`).join('')}</table>
      <h2>Cuotas cobradas (${this.periodFees().length})</h2>
      <table><tr><th>Fecha</th><th>Socio</th><th>Plan</th><th>Forma de pago</th><th class="n">Importe</th></tr>
      ${this.periodFees()
        .map(
          (fee) =>
            `<tr><td>${html(fee.paidAt.substring(0, 10))}</td><td>${html(fee.userName)}</td><td>${html(fee.planLabel)}</td><td>${html(FEE_METHOD_LABELS[fee.paymentMethod])}</td><td class="n">${html(formatPrice(Number(fee.amount)))}</td></tr>`,
        )
        .join('')}</table>
      <h2>Gastos (${this.expenses().length})</h2>
      <table><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th class="n">Importe</th></tr>
      ${this.expenses()
        .map(
          (expense) =>
            `<tr><td>${html(expense.expenseDate)}</td><td>${html(expense.concept)}</td><td>${html(EXPENSE_CATEGORY_LABELS[expense.category])}</td><td class="n">${html(formatPrice(Number(expense.amount)))}</td></tr>`,
        )
        .join('')}</table>
      </body></html>`);
    report.document.close();
    report.focus();
    report.print();
  }

  formatDateTime(dateTime: string): string {
    const [year, month, day] = dateTime.substring(0, 10).split('-').map(Number);
    const date = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(
      new Date(year, month - 1, day),
    );

    return `${date} · ${dateTime.substring(11, 16)}`;
  }

  formatDay(date: string): string {
    const [year, month, day] = date.split('-').map(Number);
    return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(
      new Date(year, month - 1, day),
    );
  }

  private emptyExpenseForm() {
    return {
      concept: '',
      category: 'OTHER' as ExpenseCategory,
      amount: null as number | null,
      expenseDate: toDateKey(new Date()),
      notes: '' as string | null,
    };
  }

  private readGoals(): Partial<Record<StatisticsPeriod, number>> {
    try {
      return JSON.parse(localStorage.getItem(GOAL_STORAGE_KEY) ?? '{}');
    } catch {
      return {};
    }
  }
}
