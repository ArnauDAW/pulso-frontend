import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { VerificationResponse } from './auth';

// La API se sirve en el mismo dominio que la web: en local la reenvía ng serve (proxy.conf.json).
export const API_BASE_URL = '';

// ----- Catálogo del gimnasio -----

export type Goal = 'PERDER_PESO' | 'GANAR_MUSCULO' | 'RESISTENCIA' | 'FLEXIBILIDAD' | 'BIENESTAR';
export type Level = 'PRINCIPIANTE' | 'INTERMEDIO' | 'AVANZADO';
export type BodyZone = 'RODILLA' | 'ESPALDA' | 'HOMBRO' | 'MUNECA' | 'TOBILLO' | 'CADERA';
export type TimeBand = 'MANANA' | 'MEDIODIA' | 'TARDE' | 'NOCHE';
export type Impact = 'BAJO' | 'MEDIO' | 'ALTO';
export type DayName =
  | 'MONDAY'
  | 'TUESDAY'
  | 'WEDNESDAY'
  | 'THURSDAY'
  | 'FRIDAY'
  | 'SATURDAY'
  | 'SUNDAY';
export type ClassCategory =
  | 'FUERZA'
  | 'HIIT'
  | 'CARDIO'
  | 'CICLO'
  | 'YOGA'
  | 'PILATES'
  | 'BOXEO'
  | 'BAILE'
  | 'MOVILIDAD'
  /** Tipo escrito por el admin que no está en la lista (su nombre llega en categoryLabel). */
  | 'OTRA';

export const GOAL_LABELS: Record<Goal, string> = {
  PERDER_PESO: 'Perder peso',
  GANAR_MUSCULO: 'Ganar músculo',
  RESISTENCIA: 'Mejorar resistencia',
  FLEXIBILIDAD: 'Ganar flexibilidad',
  BIENESTAR: 'Bienestar y salud',
};

export type Sex = 'HOMBRE' | 'MUJER' | 'OTRO';
export type Experience = 'NUNCA' | 'MENOS_6_MESES' | 'HASTA_2_ANOS' | 'MAS_2_ANOS';

export const SEX_LABELS: Record<Sex, string> = {
  HOMBRE: 'Hombre',
  MUJER: 'Mujer',
  OTRO: 'Prefiero no decirlo',
};

export const EXPERIENCE_LABELS: Record<Experience, string> = {
  NUNCA: 'Nunca he entrenado',
  MENOS_6_MESES: 'Menos de 6 meses',
  HASTA_2_ANOS: 'Entre 6 meses y 2 años',
  MAS_2_ANOS: 'Más de 2 años',
};

/** Nivel que corresponde a cada experiencia (el mismo que usa el backend). */
export const EXPERIENCE_LEVEL: Record<Experience, Level> = {
  NUNCA: 'PRINCIPIANTE',
  MENOS_6_MESES: 'PRINCIPIANTE',
  HASTA_2_ANOS: 'INTERMEDIO',
  MAS_2_ANOS: 'AVANZADO',
};

export const LEVEL_LABELS: Record<Level, string> = {
  PRINCIPIANTE: 'Principiante',
  INTERMEDIO: 'Intermedio',
  AVANZADO: 'Avanzado',
};

export const ZONE_LABELS: Record<BodyZone, string> = {
  RODILLA: 'Rodilla',
  ESPALDA: 'Espalda',
  HOMBRO: 'Hombro',
  MUNECA: 'Muñeca',
  TOBILLO: 'Tobillo',
  CADERA: 'Cadera',
};

export const BAND_LABELS: Record<TimeBand, string> = {
  MANANA: 'Mañana (6–12 h)',
  MEDIODIA: 'Mediodía (12–16 h)',
  TARDE: 'Tarde (16–20 h)',
  NOCHE: 'Noche (desde 20 h)',
};

export const DAY_LABELS: Record<DayName, string> = {
  MONDAY: 'Lunes',
  TUESDAY: 'Martes',
  WEDNESDAY: 'Miércoles',
  THURSDAY: 'Jueves',
  FRIDAY: 'Viernes',
  SATURDAY: 'Sábado',
  SUNDAY: 'Domingo',
};

export const DAY_NAMES: DayName[] = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];

export const CATEGORY_LABELS: Record<ClassCategory, string> = {
  FUERZA: 'Fuerza',
  HIIT: 'HIIT',
  CARDIO: 'Cardio',
  CICLO: 'Ciclo indoor',
  YOGA: 'Yoga',
  PILATES: 'Pilates',
  BOXEO: 'Boxeo',
  BAILE: 'Baile',
  MOVILIDAD: 'Movilidad',
  OTRA: 'Otra',
};

export const IMPACT_LABELS: Record<Impact, string> = {
  BAJO: 'Bajo impacto',
  MEDIO: 'Impacto medio',
  ALTO: 'Alto impacto',
};

/** Clase del gimnasio (se mantiene el nombre GymClass para reutilizar el código base). */
/** Cuánta gente comparte la sesión. */
export type ClassFormat = 'GRUPAL' | 'REDUCIDO' | 'PERSONAL';

export const FORMAT_LABELS: Record<ClassFormat, string> = {
  GRUPAL: 'En grupo',
  REDUCIDO: 'Grupo reducido',
  PERSONAL: 'Entrenamiento personal',
};

/** Explicación corta de cada formato (formulario del admin y filtros de reservar). */
export const FORMAT_HINTS: Record<ClassFormat, string> = {
  GRUPAL: 'Clase con monitor para muchas personas a la vez.',
  REDUCIDO: 'Hasta 8 personas: el entrenador corrige a cada uno.',
  PERSONAL: 'Sesión con un entrenador para 1 persona (o 2, en pareja).',
};

/** Aforo máximo por sesión de cada formato (el backend valida lo mismo). */
export const FORMAT_MAX_CAPACITY: Record<ClassFormat, number> = { GRUPAL: 200, REDUCIDO: 8, PERSONAL: 2 };
export const FORMAT_DEFAULT_CAPACITY: Record<ClassFormat, number> = { GRUPAL: 20, REDUCIDO: 6, PERSONAL: 1 };

export interface GymClass {
  id: number;
  name: string;
  description: string | null;
  category: ClassCategory;
  categoryLabel: string;
  intensity: number;
  level: Level;
  goals: Goal[];
  impact: Impact;
  stressedZones: BodyZone[];
  durationMinutes: number;
  active?: boolean;
  format?: ClassFormat;
  formatLabel?: string;
  maxCapacity?: number;
  defaultCapacity?: number;
}

export interface GymClassRequest {
  name: string;
  description: string | null;
  category: ClassCategory;
  /** Tipo escrito a mano: uno de la lista o uno nuevo («WOD», «Halterofilia»…). */
  categoryName?: string;
  format?: ClassFormat;
  intensity: number;
  level: Level;
  goals: Goal[];
  impact: Impact;
  stressedZones: BodyZone[];
  durationMinutes: number;
}

// ----- Horario de clases -----

/** Hueco semanal fijo de una clase (1 = lunes … 7 = domingo). */
/** Ocupación media de una sesión semanal en las últimas semanas (admin). */
export interface SlotOccupancy {
  slotId: number;
  sessions: number;
  averageBooked: number;
  capacity: number;
  /** 0–1 */
  occupancy: number;
  attended: number;
  noShows: number;
}

export interface ClassSlot {
  id: number;
  classId: number;
  className: string;
  category: string;
  dayOfWeek: number;
  startTime: string;
  durationMinutes: number;
  coach: string;
  room: string;
  capacity: number;
  format?: ClassFormat;
}

export interface ClassSlotRequest {
  classId: number;
  dayOfWeek: number;
  startTime: string;
  coach: string;
  room: string;
  capacity: number;
}

/** Sesión concreta de una clase en una fecha, con sus plazas. */
export interface ClassSession {
  slotId: number;
  classId: number;
  className: string;
  category: string;
  intensity: number;
  level: string;
  coach: string;
  room: string;
  startTime: string;
  endTime: string;
  capacity: number;
  booked: number;
  free: number;
  suspended: boolean;
  format?: ClassFormat;
}

/** Turno de apertura: inicio y fin en formato HH:mm(:ss). */
export interface SchedulePeriod {
  start: string;
  end: string;
}

export interface BlockedSlot {
  id: number;
  startTime: string;
  endTime: string;
  /** Reservas canceladas al suspender (solo en la respuesta al crearlo). */
  cancelledBookings?: number;
  reason: string | null;
}

export interface DaySchedule {
  date: string;
  closed: boolean;
  /** Cerrado por festivo o vacaciones (no por ser un día que no abre). */
  holiday?: boolean;
  closedReason: string | null;
  periods: SchedulePeriod[];
  blocked: BlockedSlot[];
}

/** Horario de un día de la semana (1 = lunes … 7 = domingo); null = ese turno no abre. */
export interface DayHours {
  dayOfWeek: number;
  morningStart: string | null;
  morningEnd: string | null;
  afternoonStart: string | null;
  afternoonEnd: string | null;
}

export interface ClosedPeriod {
  id: number;
  startDate: string;
  endDate: string;
  /** Reservas canceladas al cerrar (solo en la respuesta al crearlo). */
  cancelledBookings?: number;
  reason: string | null;
}

export interface AdminSchedule {
  weeklyHours: DayHours[];
  closures: ClosedPeriod[];
  blockedSlots: BlockedSlot[];
}

// ----- Reservas -----

export interface CreateBookingRequest {
  classId: number;
  startTime: string;
  notes?: string;
}

export interface CreateAdminBookingRequest {
  clientId: number;
  classId: number;
  startTime: string;
  notes?: string;
}

/** Un socio esperando plaza en una sesión completa; position 1 = el siguiente en entrar. */
export interface WaitlistEntry {
  id: number;
  classId: number;
  className: string;
  startTime: string;
  position: number;
  clientId: number;
  clientName: string;
}

export interface BookingResponse {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string | null;
  clientEmail?: string;
  classId: number;
  className: string;
  category?: string;
  startTime: string;
  endTime: string;
  notes: string | null;
  status: string;
  createdAt?: string;
  coach?: string | null;
  room?: string | null;
  /** Valoración del socio (1–5) tras asistir. */
  rating?: number | null;
  /** Cancelada por el socio con menos de 2 h de antelación: gasta la clase del plan. */
  lateCancellation?: boolean;
  /** Cancelada porque el gimnasio suspendió la sesión: no gasta clase del plan. */
  cancelledByGym?: boolean;
  /** Clase particular a la carta (el socio eligió actividad, día y hora). */
  privateSession?: boolean;
  /** Reserva hecha por un grupo de entreno y respuesta del socio (null: sin responder). */
  groupId?: number | null;
  groupName?: string | null;
  attendanceConfirmed?: boolean | null;
}

/** Actividad que se puede pedir como clase particular. */
export interface PrivateActivity {
  classId: number;
  className: string;
  category: string;
  durationMinutes: number;
  coaches: string[];
}

/** Hora libre para una clase particular y el monitor que la daría. */
/** Grupo de entreno fijo: mismos socios, mismas sesiones semanales, entre dos fechas. */
export interface GroupSlot {
  id: number;
  classId: number;
  className: string;
  dayOfWeek: number;
  startTime: string;
  coach: string;
  room: string;
  capacity: number;
}

export interface GroupMember {
  id: number;
  name: string;
  email: string;
  /** «Ilimitado», «Bono 8»… o «Por clase» si no tiene plan mensual. */
  plan: string;
}

export interface GroupGuest {
  bookingId: number;
  userId: number;
  name: string;
  startTime: string;
  plan: string;
}

export interface GroupAnswers {
  going: number;
  notGoing: number;
  pending: number;
}

export interface TrainingGroup {
  id: number;
  name: string;
  startDate: string;
  endDate: string;
  active: boolean;
  slots: GroupSlot[];
  members: GroupMember[];
  guests: GroupGuest[];
  upcomingSessions: number;
  nextSession: string | null;
  nextAnswers: GroupAnswers;
  upcomingAnswers: GroupAnswers;
}

/** Al crear, ampliar o añadir: plazas reservadas y sesiones que no se pudieron. */
export interface GroupScheduleResult {
  group: TrainingGroup;
  created: number;
  skipped: number;
}

export interface PrivateFreeTime {
  time: string;
  coach: string;
}

// ----- Recomendador -----

// ----- Entrenamiento: ejercicios, rutinas y entrenos -----

export type MuscleGroup =
  | 'PECHO'
  | 'ESPALDA'
  | 'HOMBROS'
  | 'BICEPS'
  | 'TRICEPS'
  | 'CUADRICEPS'
  | 'ISQUIOS'
  | 'GLUTEOS'
  | 'GEMELOS'
  | 'CORE'
  | 'CARDIO';

export type Equipment = 'BARRA' | 'MANCUERNAS' | 'MAQUINA' | 'POLEA' | 'PESO_CORPORAL' | 'KETTLEBELL' | 'CARDIO';

export interface Exercise {
  id: number;
  name: string;
  muscleGroup: MuscleGroup;
  muscleLabel: string;
  region: string;
  secondaryMuscles: MuscleGroup[];
  equipment: Equipment;
  equipmentLabel: string;
  mechanics: 'COMPUESTO' | 'AISLAMIENTO';
  level: Level;
  levelLabel: string;
  impact: 'BAJO' | 'MEDIO' | 'ALTO';
  stressedZones: BodyZone[];
  usesWeight: boolean;
  description: string | null;
}

export interface RoutineExercise {
  id?: number;
  exerciseId: number;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  muscleLabel: string;
  equipmentLabel: string;
  usesWeight: boolean;
  position?: number;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  targetWeightKg: number | null;
}

export interface Routine {
  id: number;
  name: string;
  description: string | null;
  goal: Goal;
  goalLabel: string;
  level: Level;
  levelLabel: string;
  daysPerWeek: number;
  template: boolean;
  templateId: number | null;
  templateName: string | null;
  active: boolean;
  exercises: RoutineExercise[];
  totalSets: number;
  muscles: string[];
  workouts: number;
  lastWorkoutAt: string | null;
  /** Solo en plantillas: socios que la usan. */
  members: number;
  updatedAt: string;
}

export interface RoutineRequest {
  name: string;
  description: string | null;
  goal: Goal;
  level: Level;
  daysPerWeek: number;
  exercises: {
    exerciseId: number;
    sets: number;
    repsMin: number;
    repsMax: number;
    restSeconds: number;
    targetWeightKg: number | null;
  }[];
}

export interface WorkoutSetRequest {
  exerciseId: number;
  setNumber: number;
  weightKg: number;
  reps: number;
}

export interface WorkoutRequest {
  routineId: number | null;
  name?: string;
  startedAt: string;
  finishedAt: string;
  notes?: string;
  sets: WorkoutSetRequest[];
}

export interface WorkoutSet {
  setNumber: number;
  weightKg: number;
  reps: number;
}

/** Trabajo de un grupo muscular: 1 por serie como principal, 0,5 como secundario. */
export interface MuscleLoad {
  muscle: MuscleGroup;
  label: string;
  sets: number;
}

export interface WeekDay {
  date: string;
  workouts: number;
  sets: number;
  volumeKg: number;
  minutes: number;
  names: string[];
}

export interface WeekTotals {
  workouts: number;
  sets: number;
  volumeKg: number;
  minutes: number;
}

/** Registro semanal del socio (de lunes a domingo). */
export interface WeekSummary {
  weekStart: string;
  current: boolean;
  days: WeekDay[];
  totals: WeekTotals;
  previous: WeekTotals;
  muscles: MuscleLoad[];
  records: string[];
  goalDays: number | null;
  workouts: Workout[];
}

export interface WorkoutExercise {
  exerciseId: number;
  name: string;
  muscleLabel: string;
  usesWeight: boolean;
  sets: WorkoutSet[];
  bestSet: string;
}

export interface Workout {
  id: number;
  routineId: number | null;
  routineName: string | null;
  name: string;
  startedAt: string;
  finishedAt: string;
  durationMinutes: number;
  notes: string | null;
  totalSets: number;
  totalReps: number;
  volumeKg: number;
  exercises: WorkoutExercise[];
  /** Ejercicios en los que el entreno ha batido el récord (solo al guardarlo). */
  records: string[];
  /** Músculos trabajados en el entreno (para el mapa del cuerpo). */
  muscles: MuscleLoad[];
}

export interface LastSets {
  exerciseId: number;
  date: string;
  sets: WorkoutSet[];
  /** Mejor 1RM estimado de siempre en este ejercicio. */
  bestOneRepMax: number;
}

/** Lo que el socio ha hecho en un ejercicio (pestaña «Ejercicios»). */
export interface ExerciseHistory {
  exerciseId: number;
  sessions: number;
  sets: number;
  bestOneRepMax: number | null;
  bestWeightKg: number | null;
  bestReps: number | null;
  maxReps: number;
  lastDate: string;
}

/** Una sesión en la gráfica de progreso de un ejercicio. */
export interface ProgressPoint {
  date: string;
  oneRepMax: number;
  bestWeightKg: number;
  bestReps: number;
  volumeKg: number;
  sets: number;
}

export interface TrainingStats {
  totalWorkouts: number;
  thisWeek: number;
  weekStreak: number;
  totalVolumeKg: number;
  weeks: { weekStart: string; workouts: number; volumeKg: number }[];
  records: { exerciseId: number; name: string; weightKg: number; reps: number; oneRepMax: number; date: string }[];
  muscles30d: { muscle: string; sets: number }[];
}

// ----- Recomendador de rutinas -----

export type AdjustmentKind = 'SUBIR_PESO' | 'BAJAR_PESO' | 'CAMBIAR_EJERCICIO' | 'ANADIR_EJERCICIO' | 'AJUSTAR_REPETICIONES';

export interface RoutineAdjustment {
  key: string;
  kind: AdjustmentKind;
  kindLabel: string;
  routineId: number;
  routineName: string;
  exerciseId: number | null;
  exerciseName: string | null;
  title: string;
  reasons: string[];
  newWeight: number | null;
  newExerciseName: string | null;
  repsMin: number | null;
  repsMax: number | null;
}

export interface RoutineSuggestion {
  templateId: number;
  key: string;
  name: string;
  description: string | null;
  goal: Goal;
  goalLabel: string;
  level: Level;
  levelLabel: string;
  daysPerWeek: number;
  score: number;
  contentScore: number;
  collaborativeScore: number | null;
  neighborsUsed: number;
  reasons: string[];
  warnings: string[];
  exercises: string[];
  totalSets: number;
  /** La plantilla ya adaptada al tipo de cliente del socio. */
  plan: PlanItem[];
  estimatedMinutes: number;
  adaptations: string[];
}

export interface PlanItem {
  exerciseId: number;
  name: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  /** Ejercicio de la plantilla al que sustituye (si se ha cambiado). */
  replaces: string | null;
  /** En cardio, repsMin/repsMax son minutos. */
  cardio: boolean;
}

/** Tipo de cliente según la encuesta y su pauta de entrenamiento. */
export interface ClientType {
  code: string;
  label: string;
  description: string;
  maxSets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  maxImpact: Impact;
  maxLevel: string;
  sessionMinutes: number;
  why: string[];
  tips: string[];
}

export interface TrainingRecommendations {
  hasProfile: boolean;
  profileComplete: boolean;
  bmi: number | null;
  bmiLabel: string | null;
  alpha: number;
  workouts: number;
  coldStartWorkouts: number;
  coldStart: boolean;
  neighborsFound: number;
  adjustments: RoutineAdjustment[];
  routines: RoutineSuggestion[];
  clientType: ClientType | null;
}

export interface SportProfile {
  goal: Goal;
  level: Level;
  preferredIntensity: number;
  availableDays: DayName[];
  timeBands: TimeBand[];
  injuries: BodyZone[];
  heightCm: number | null;
  weightKg: number | null;
  age: number | null;
  sex: Sex | null;
  experience: Experience | null;
  sessionMinutes: number | null;
  updatedAt?: string | null;
}

export interface RecommenderSettings {
  alphaBase: number;
  coldStartInteractions: number;
  neighbors: number;
  minCommon: number;
  maxPerCategory: number;
}

export interface RecommenderMetrics {
  settings: RecommenderSettings;
  days: number;
  members: number;
  profiles: number;
  profilesWithBody: number;
  activeRoutines: number;
  routinesFromTemplates: number;
  workoutsInPeriod: number;
  workoutsPerActiveMemberWeek: number;
  suggestions: { kind: string; label: string; applied: number; dismissed: number }[];
  acceptanceRate: number;
  templates: { templateId: number; name: string; members: number; workoutsPerWeek: number; progressionPercent: number }[];
}

// ----- Gastos -----

export type ExpenseCategory =
  | 'RENT'
  | 'SUPPLIES'
  | 'PRODUCTS'
  | 'SALARIES'
  | 'TAXES'
  | 'EQUIPMENT'
  | 'MARKETING'
  | 'OTHER';

export interface ExpenseRequest {
  concept: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  notes: string | null;
}

export interface Expense extends ExpenseRequest {
  id: number;
  createdAt: string;
  /** Gasto fijo que lo creó automáticamente (null si se añadió a mano). */
  recurringExpenseId?: number | null;
}

/** Gasto fijo mensual: cada mes, el día indicado, se crea el gasto solo. */
export interface RecurringExpenseRequest {
  concept: string;
  category: ExpenseCategory;
  amount: number;
  dayOfMonth: number;
  /** AAAA-MM; si se omite, desde el mes actual. */
  startMonth: string | null;
  /** AAAA-MM; opcional. */
  endMonth: string | null;
  notes: string | null;
}

export interface RecurringExpense extends RecurringExpenseRequest {
  id: number;
  active: boolean;
  nextChargeDate: string | null;
}

export interface ActivityEvent {
  id: number;
  eventType: string;
  description: string;
  createdAt: string;
  bookingId: number | null;
  actorName: string | null;
}

// ----- Planes y cuotas -----

export type MembershipPlanId = 'PRUEBA' | 'BONO_4' | 'BONO_8' | 'ILIMITADO';
export type FeeMethod = 'DOMICILIACION' | 'TARJETA' | 'EFECTIVO';

/** Horas antes de la clase hasta las que se puede cancelar sin gastarla (igual que el backend). */
export const LATE_CANCEL_HOURS = 2;

export interface MembershipPlan {
  id: MembershipPlanId;
  label: string;
  monthlyPrice: number;
  /** null: sin límite */
  classesPerMonth: number | null;
  summary: string;
}

export interface MembershipFee {
  id: number;
  userId: number;
  userName: string;
  /** AAAA-MM */
  period: string;
  plan: MembershipPlanId;
  planLabel: string;
  amount: number;
  paymentMethod: FeeMethod;
  paidAt: string;
}

/** El plan del socio en «Mi cuenta». */
export interface MyMembership {
  plan: MembershipPlan | null;
  usedClasses: number;
  includedClasses: number | null;
  remainingClasses: number | null;
  currentFeePaid: boolean;
  fees: MembershipFee[];
}

export interface FeeRow {
  userId: number;
  name: string;
  phone: string | null;
  plan: MembershipPlanId;
  planLabel: string;
  amount: number;
  usedClasses: number;
  includedClasses: number | null;
  fee: MembershipFee | null;
}

export interface MonthFees {
  month: string;
  rows: FeeRow[];
  expected: number;
  collected: number;
  paidCount: number;
  pendingCount: number;
  membersByPlan: Partial<Record<MembershipPlanId, number>>;
}

export const FEE_METHOD_LABELS: Record<FeeMethod, string> = {
  DOMICILIACION: 'Domiciliación',
  TARJETA: 'Tarjeta',
  EFECTIVO: 'Efectivo',
};

export interface AdminClient {
  id: number;
  name: string;
  phone: string | null;
  email: string;
  registrationSource: 'WEB' | 'IN_PERSON';
  plan?: MembershipPlanId | null;
  planLabel?: string | null;
  active: boolean;
  emailVerified: boolean;
  /** Bloqueado por el administrador: no puede iniciar sesión ni reservar. */
  blocked?: boolean;
  blockedAt?: string | null;
  /** El administrador fijó el nombre: el socio ya no puede cambiarlo. */
  nameLocked?: boolean;
  /** Clases a las que no se presentó. */
  noShowCount?: number;
  createdAt: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateProfileRequest {
  name: string;
  email: string;
  phone: string | null;
}

export interface AuthResponse {
  token: string;
  id: number;
  name: string;
  phone: string | null;
  email: string;
  role: string;
  nameLocked?: boolean;
}

/** Fecha AAAA-MM-DD en hora local. */
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** Fecha AAAA-MM-DD del día 1 de hace `months` meses. */
function monthsAgoKey(months: number): string {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - months);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

@Injectable({
  providedIn: 'root',
})
export class GymApi {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = `${API_BASE_URL}/api/classes`;
  private readonly bookingsUrl = `${API_BASE_URL}/api/bookings`;
  private readonly accountUrl = `${API_BASE_URL}/api/account`;

  private readonly activityUrl = `${API_BASE_URL}/api/admin/activity`;
  private readonly adminClientsUrl = `${API_BASE_URL}/api/admin/clients`;
  private readonly expensesUrl = `${API_BASE_URL}/api/admin/expenses`;
  private readonly recurringExpensesUrl = `${API_BASE_URL}/api/admin/recurring-expenses`;

  // Clases

  getClasses(): Observable<GymClass[]> {
    return this.http.get<GymClass[]>(this.apiUrl);
  }

  getAdminClasses(): Observable<GymClass[]> {
    return this.http.get<GymClass[]>(`${this.apiUrl}/admin/all`);
  }

  createClass(request: GymClassRequest): Observable<GymClass> {
    return this.http.post<GymClass>(this.apiUrl, request);
  }

  updateClass(id: number, request: GymClassRequest): Observable<GymClass> {
    return this.http.put<GymClass>(`${this.apiUrl}/${id}`, request);
  }

  deactivateClass(id: number): Observable<void> {
    return this.http.patch<void>(`${this.apiUrl}/${id}/deactivate`, {});
  }

  reactivateClass(id: number): Observable<GymClass> {
    return this.http.patch<GymClass>(`${this.apiUrl}/${id}/reactivate`, {});
  }

  /** De lo más reciente a lo más antiguo, de 100 en 100. */
  getAdminActivity(page = 0): Observable<ActivityEvent[]> {
    const params = new HttpParams().set('page', page);
    return this.http.get<ActivityEvent[]>(this.activityUrl, { params });
  }

  // Horario de clases y sesiones

  getWeeklyClasses(): Observable<ClassSlot[]> {
    return this.http.get<ClassSlot[]>(`${API_BASE_URL}/api/schedule/classes`);
  }

  /** Sesiones entre dos fechas (AAAA-MM-DD) con plazas libres. */
  getSessions(from: string, to: string): Observable<ClassSession[]> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<ClassSession[]>(`${API_BASE_URL}/api/schedule/sessions`, { params });
  }

  createSlot(request: ClassSlotRequest): Observable<ClassSlot> {
    return this.http.post<ClassSlot>(`${API_BASE_URL}/api/admin/schedule/slots`, request);
  }

  updateSlot(id: number, request: ClassSlotRequest): Observable<ClassSlot> {
    return this.http.put<ClassSlot>(`${API_BASE_URL}/api/admin/schedule/slots/${id}`, request);
  }

  getSlotOccupancy(weeks = 4): Observable<SlotOccupancy[]> {
    return this.http.get<SlotOccupancy[]>(`${API_BASE_URL}/api/admin/schedule/occupancy`, {
      params: new HttpParams().set('weeks', weeks),
    });
  }

  deleteSlot(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/schedule/slots/${id}`);
  }

  // Horario de apertura

  /** Turnos de apertura de un día (vacío si cierra) y horas suspendidas. */
  getDaySchedule(date: string): Observable<DaySchedule> {
    return this.http.get<DaySchedule>(`${API_BASE_URL}/api/schedule/day`, {
      params: new HttpParams().set('date', date),
    });
  }

  getWeekSchedule(): Observable<DayHours[]> {
    return this.http.get<DayHours[]>(`${API_BASE_URL}/api/schedule/week`);
  }

  getAdminSchedule(): Observable<AdminSchedule> {
    return this.http.get<AdminSchedule>(`${API_BASE_URL}/api/admin/schedule`);
  }

  updateWeeklyHours(days: DayHours[]): Observable<DayHours[]> {
    return this.http.put<DayHours[]>(`${API_BASE_URL}/api/admin/schedule/hours`, days);
  }

  addClosure(request: {
    startDate: string;
    endDate: string | null;
    reason: string | null;
  }): Observable<ClosedPeriod> {
    return this.http.post<ClosedPeriod>(`${API_BASE_URL}/api/admin/schedule/closures`, request);
  }

  deleteClosure(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/schedule/closures/${id}`);
  }

  addBlockedSlot(request: {
    startTime: string;
    endTime: string;
    reason: string | null;
  }): Observable<BlockedSlot> {
    return this.http.post<BlockedSlot>(`${API_BASE_URL}/api/admin/schedule/blocked`, request);
  }

  deleteBlockedSlot(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/schedule/blocked/${id}`);
  }

  // Reservas

  /** Cambia la fecha y hora de una reserva (el socio las suyas; el admin, cualquiera). */
  rescheduleBooking(id: number, startTime: string): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${id}/reschedule`, {
      startTime,
    });
  }

  createBooking(request: CreateBookingRequest): Observable<BookingResponse> {
    return this.http.post<BookingResponse>(this.bookingsUrl, request);
  }

  /** Actividades que se pueden pedir como clase particular. */
  getPrivateActivities(): Observable<PrivateActivity[]> {
    return this.http.get<PrivateActivity[]>(`${this.bookingsUrl}/private/activities`);
  }

  /** Horas libres de esa actividad ese día (YYYY-MM-DD). */
  getPrivateFreeTimes(classId: number, date: string): Observable<PrivateFreeTime[]> {
    const params = new HttpParams().set('classId', classId).set('date', date);
    return this.http.get<PrivateFreeTime[]>(`${this.bookingsUrl}/private/free`, { params });
  }

  /** El socio pide una clase particular a esa hora. */
  createPrivateBooking(request: { classId: number; startTime: string; notes?: string }): Observable<BookingResponse> {
    return this.http.post<BookingResponse>(`${this.bookingsUrl}/private`, request);
  }

  getMyBookings(): Observable<BookingResponse[]> {
    return this.http.get<BookingResponse[]>(`${this.bookingsUrl}/my`);
  }

  /** Reservas para el panel de admin: por defecto desde hace 13 meses en adelante. */
  getAllBookings(from: string | null = monthsAgoKey(13)): Observable<BookingResponse[]> {
    const params = from ? new HttpParams().set('from', from) : undefined;
    return this.http.get<BookingResponse[]>(this.bookingsUrl, { params });
  }

  cancelBooking(id: number): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${id}/cancel`, {});
  }

  completeBooking(id: number): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${id}/complete`, {});
  }

  markNoShow(id: number): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${id}/no-show`, {});
  }

  createAdminBooking(request: CreateAdminBookingRequest): Observable<BookingResponse> {
    return this.http.post<BookingResponse>(`${this.bookingsUrl}/admin`, request);
  }

  // ----- Grupos de entreno -----

  getGroups(): Observable<TrainingGroup[]> {
    return this.http.get<TrainingGroup[]>(`${API_BASE_URL}/api/admin/groups`);
  }

  createGroup(request: { name: string; slotIds: number[]; memberIds: number[]; startDate: string; endDate: string }): Observable<GroupScheduleResult> {
    return this.http.post<GroupScheduleResult>(`${API_BASE_URL}/api/admin/groups`, request);
  }

  extendGroup(id: number, endDate: string): Observable<GroupScheduleResult> {
    return this.http.post<GroupScheduleResult>(`${API_BASE_URL}/api/admin/groups/${id}/extend`, { endDate });
  }

  addGroupMember(id: number, userId: number): Observable<GroupScheduleResult> {
    return this.http.post<GroupScheduleResult>(`${API_BASE_URL}/api/admin/groups/${id}/members`, { userId });
  }

  addGroupGuest(id: number, userId: number, startTime: string): Observable<GroupScheduleResult> {
    return this.http.post<GroupScheduleResult>(`${API_BASE_URL}/api/admin/groups/${id}/guests`, { userId, startTime });
  }

  removeGroupMember(id: number, userId: number): Observable<TrainingGroup> {
    return this.http.delete<TrainingGroup>(`${API_BASE_URL}/api/admin/groups/${id}/members/${userId}`);
  }

  endGroup(id: number): Observable<TrainingGroup> {
    return this.http.post<TrainingGroup>(`${API_BASE_URL}/api/admin/groups/${id}/end`, {});
  }

  /** El socio dice si va a una sesión de su grupo. */
  answerAttendance(bookingId: number, going: boolean): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${bookingId}/attendance`, { going });
  }

  // LISTA DE ESPERA

  joinWaitlist(classId: number, startTime: string): Observable<WaitlistEntry> {
    return this.http.post<WaitlistEntry>(`${API_BASE_URL}/api/waitlist`, { classId, startTime });
  }

  leaveWaitlist(id: number): Observable<WaitlistEntry> {
    return this.http.delete<WaitlistEntry>(`${API_BASE_URL}/api/waitlist/${id}`);
  }

  getMyWaitlist(): Observable<WaitlistEntry[]> {
    return this.http.get<WaitlistEntry[]>(`${API_BASE_URL}/api/waitlist/my`);
  }

  /** Todas las colas de sesiones futuras (administrador). */
  getAdminWaitlist(): Observable<WaitlistEntry[]> {
    return this.http.get<WaitlistEntry[]>(`${API_BASE_URL}/api/admin/waitlist`);
  }

  /** Clase particular apuntada en recepción, a una hora libre de un monitor. */
  createAdminPrivateBooking(request: CreateAdminBookingRequest): Observable<BookingResponse> {
    return this.http.post<BookingResponse>(`${this.bookingsUrl}/admin/private`, request);
  }

  // ----- Planes y cuotas -----

  getPlans(): Observable<MembershipPlan[]> {
    return this.http.get<MembershipPlan[]>(`${API_BASE_URL}/api/memberships/plans`);
  }

  getMyMembership(): Observable<MyMembership> {
    return this.http.get<MyMembership>(`${API_BASE_URL}/api/memberships/me`);
  }

  getMonthFees(month: string): Observable<MonthFees> {
    return this.http.get<MonthFees>(`${API_BASE_URL}/api/admin/memberships`, { params: new HttpParams().set('month', month) });
  }

  getFees(from: string, to: string): Observable<MembershipFee[]> {
    return this.http.get<MembershipFee[]>(`${API_BASE_URL}/api/admin/memberships/fees`, {
      params: new HttpParams().set('from', from).set('to', to),
    });
  }

  registerFee(userId: number, month: string, method: FeeMethod): Observable<MembershipFee> {
    return this.http.post<MembershipFee>(`${API_BASE_URL}/api/admin/memberships/fees`, { userId, month, method });
  }

  removeFee(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/memberships/fees/${id}`);
  }

  changePlan(userId: number, plan: MembershipPlanId): Observable<MembershipPlan> {
    return this.http.put<MembershipPlan>(`${API_BASE_URL}/api/admin/memberships/${userId}/plan`, { plan });
  }

  /** El socio valora (1–5) una clase a la que asistió. */
  rateBooking(id: number, rating: number): Observable<BookingResponse> {
    return this.http.patch<BookingResponse>(`${this.bookingsUrl}/${id}/rating`, { rating });
  }

  // Entrenamiento

  getExercises(): Observable<Exercise[]> {
    return this.http.get<Exercise[]>(`${API_BASE_URL}/api/exercises`);
  }

  getTemplates(): Observable<Routine[]> {
    return this.http.get<Routine[]>(`${API_BASE_URL}/api/routines/templates`);
  }

  getMyRoutines(): Observable<Routine[]> {
    return this.http.get<Routine[]>(`${API_BASE_URL}/api/routines`);
  }

  getRoutine(id: number): Observable<Routine> {
    return this.http.get<Routine>(`${API_BASE_URL}/api/routines/${id}`);
  }

  createRoutine(request: RoutineRequest): Observable<Routine> {
    return this.http.post<Routine>(`${API_BASE_URL}/api/routines`, request);
  }

  updateRoutine(id: number, request: RoutineRequest): Observable<Routine> {
    return this.http.put<Routine>(`${API_BASE_URL}/api/routines/${id}`, request);
  }

  setRoutineActive(id: number, active: boolean): Observable<Routine> {
    return this.http.patch<Routine>(`${API_BASE_URL}/api/routines/${id}/active`, { active });
  }

  deleteRoutine(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/routines/${id}`);
  }

  /** `recommended`: se añade desde las recomendaciones (cuenta en las métricas). */
  copyTemplate(templateId: number, recommended = false): Observable<Routine> {
    return this.http.post<Routine>(`${API_BASE_URL}/api/routines/from-template/${templateId}`, null, {
      params: new HttpParams().set('recommended', recommended),
    });
  }

  logWorkout(request: WorkoutRequest): Observable<Workout> {
    return this.http.post<Workout>(`${API_BASE_URL}/api/workouts`, request);
  }

  getWorkouts(limit = 20): Observable<Workout[]> {
    return this.http.get<Workout[]>(`${API_BASE_URL}/api/workouts`, {
      params: new HttpParams().set('limit', limit),
    });
  }

  deleteWorkout(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/workouts/${id}`);
  }

  getLastSets(): Observable<LastSets[]> {
    return this.http.get<LastSets[]>(`${API_BASE_URL}/api/workouts/last-sets`);
  }

  /** Mejor 1RM estimado, mejor serie y volumen de un ejercicio en cada entreno. */
  getExerciseHistory(): Observable<ExerciseHistory[]> {
    return this.http.get<ExerciseHistory[]>(`${API_BASE_URL}/api/workouts/exercises`);
  }

  getExerciseProgress(exerciseId: number): Observable<ProgressPoint[]> {
    return this.http.get<ProgressPoint[]>(`${API_BASE_URL}/api/workouts/progress`, {
      params: new HttpParams().set('exerciseId', exerciseId),
    });
  }

  /** Registro de la semana que contiene la fecha (AAAA-MM-DD); sin fecha, la actual. */
  getWeekSummary(start?: string): Observable<WeekSummary> {
    const params = start ? new HttpParams().set('start', start) : undefined;
    return this.http.get<WeekSummary>(`${API_BASE_URL}/api/workouts/week`, { params });
  }

  getTrainingStats(): Observable<TrainingStats> {
    return this.http.get<TrainingStats>(`${API_BASE_URL}/api/workouts/stats`);
  }

  getTrainingRecommendations(limit = 4): Observable<TrainingRecommendations> {
    return this.http.get<TrainingRecommendations>(`${API_BASE_URL}/api/training/recommendations`, {
      params: new HttpParams().set('limit', limit),
    });
  }

  applySuggestion(key: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/api/training/suggestions/apply`, { key });
  }

  dismissSuggestion(key: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/api/training/suggestions/dismiss`, { key });
  }

  /** null si aún no lo ha rellenado (el backend responde 204). */
  getSportProfile(): Observable<SportProfile | null> {
    return this.http.get<SportProfile | null>(`${API_BASE_URL}/api/profile/sport`);
  }

  saveSportProfile(profile: SportProfile): Observable<SportProfile> {
    return this.http.put<SportProfile>(`${API_BASE_URL}/api/profile/sport`, profile);
  }

  // Administración del entrenamiento

  createTemplate(request: RoutineRequest): Observable<Routine> {
    return this.http.post<Routine>(`${API_BASE_URL}/api/admin/routines/templates`, request);
  }

  updateTemplate(id: number, request: RoutineRequest): Observable<Routine> {
    return this.http.put<Routine>(`${API_BASE_URL}/api/admin/routines/templates/${id}`, request);
  }

  deleteTemplate(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/routines/templates/${id}`);
  }

  getRecommenderMetrics(days = 30): Observable<RecommenderMetrics> {
    return this.http.get<RecommenderMetrics>(`${API_BASE_URL}/api/admin/recommender/metrics`, {
      params: new HttpParams().set('days', days),
    });
  }

  updateRecommenderSettings(settings: RecommenderSettings): Observable<RecommenderSettings> {
    return this.http.put<RecommenderSettings>(`${API_BASE_URL}/api/admin/recommender/settings`, settings);
  }

  /** `alphaBase`: simulación con otro α base (no se guarda). */
  getClientRecommendations(userId: number, limit = 4, alphaBase?: number): Observable<TrainingRecommendations> {
    let params = new HttpParams().set('limit', limit);
    if (alphaBase !== undefined) params = params.set('alphaBase', alphaBase);
    return this.http.get<TrainingRecommendations>(`${API_BASE_URL}/api/admin/recommender/users/${userId}`, { params });
  }

  getClientSportProfile(userId: number): Observable<SportProfile | null> {
    return this.http.get<SportProfile | null>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/profile`);
  }

  getClientRoutines(userId: number): Observable<Routine[]> {
    return this.http.get<Routine[]>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/routines`);
  }

  /** El gimnasio aplica en la rutina del socio un cambio propuesto. */
  applyClientSuggestion(userId: number, key: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/suggestions/apply`, { key });
  }

  dismissClientSuggestion(userId: number, key: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/suggestions/dismiss`, { key });
  }

  /** Le pone al socio una rutina del gimnasio, adaptada a su perfil. */
  assignTemplateToClient(userId: number, templateId: number, recommended = false): Observable<Routine> {
    return this.http.post<Routine>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/routines/from-template/${templateId}`, null, {
      params: new HttpParams().set('recommended', recommended),
    });
  }

  setClientRoutineActive(userId: number, routineId: number, active: boolean): Observable<Routine> {
    return this.http.patch<Routine>(`${API_BASE_URL}/api/admin/recommender/users/${userId}/routines/${routineId}/active`, { active });
  }

  // Gastos del gimnasio

  getExpenses(from?: string, to?: string): Observable<Expense[]> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<Expense[]>(this.expensesUrl, { params });
  }

  createExpense(request: ExpenseRequest): Observable<Expense> {
    return this.http.post<Expense>(this.expensesUrl, request);
  }

  updateExpense(id: number, request: ExpenseRequest): Observable<Expense> {
    return this.http.put<Expense>(`${this.expensesUrl}/${id}`, request);
  }

  deleteExpense(id: number): Observable<void> {
    return this.http.delete<void>(`${this.expensesUrl}/${id}`);
  }

  // Cuenta del socio

  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http.patch<void>(`${this.accountUrl}/password`, request);
  }

  updateProfile(request: UpdateProfileRequest): Observable<AuthResponse> {
    return this.http.patch<AuthResponse>(`${this.accountUrl}/profile`, request);
  }


  // Socios (panel de administración)

  getAdminClients(search = ''): Observable<AdminClient[]> {
    let params = new HttpParams();
    if (search.trim()) {
      params = params.set('search', search.trim());
    }
    return this.http.get<AdminClient[]>(this.adminClientsUrl, { params });
  }

  /** Alta en recepción: queda pendiente de activar con un código. */
  createInPersonClient(name: string, email: string, phone: string | null): Observable<AdminClient> {
    return this.http.post<AdminClient>(this.adminClientsUrl, { name, email, phone });
  }

  getAdminClient(id: number): Observable<AdminClient> {
    return this.http.get<AdminClient>(`${this.adminClientsUrl}/${id}`);
  }

  getAdminClientBookings(id: number): Observable<BookingResponse[]> {
    return this.http.get<BookingResponse[]>(`${this.adminClientsUrl}/${id}/bookings`);
  }

  renameAdminClient(id: number, name: string): Observable<AdminClient> {
    return this.http.patch<AdminClient>(`${this.adminClientsUrl}/${id}/name`, { name });
  }

  setAdminClientBlocked(id: number, blocked: boolean): Observable<AdminClient> {
    return this.http.patch<AdminClient>(
      `${this.adminClientsUrl}/${id}/${blocked ? 'block' : 'unblock'}`,
      {},
    );
  }

  /** Borra los datos personales del socio y cancela sus reservas futuras. */
  deleteAdminClient(id: number): Observable<{ cancelledBookings: number }> {
    return this.http.delete<{ cancelledBookings: number }>(`${this.adminClientsUrl}/${id}`);
  }

  // Gastos fijos mensuales

  getRecurringExpenses(): Observable<RecurringExpense[]> {
    return this.http.get<RecurringExpense[]>(this.recurringExpensesUrl);
  }

  createRecurringExpense(request: RecurringExpenseRequest): Observable<RecurringExpense> {
    return this.http.post<RecurringExpense>(this.recurringExpensesUrl, request);
  }

  updateRecurringExpense(
    id: number,
    request: RecurringExpenseRequest,
  ): Observable<RecurringExpense> {
    return this.http.put<RecurringExpense>(`${this.recurringExpensesUrl}/${id}`, request);
  }

  deactivateRecurringExpense(id: number): Observable<void> {
    return this.http.delete<void>(`${this.recurringExpensesUrl}/${id}`);
  }

  reactivateRecurringExpense(id: number): Observable<RecurringExpense> {
    return this.http.patch<RecurringExpense>(`${this.recurringExpensesUrl}/${id}/reactivate`, {});
  }
}
