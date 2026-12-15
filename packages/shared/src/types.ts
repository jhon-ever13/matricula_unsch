export type Role = 'ESTUDIANTE' | 'ADMIN';

export type AcademicCondition = 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';

export type EnrollmentCohort = 'REGULAR' | 'INGRESANTE';

export interface EnrollmentWindowInput {
  periodoId: number;
  condicionAcademica: AcademicCondition;
  cohorte: EnrollmentCohort;
  inicioIso: string;
  cierreIso: string;
  habilitadaOti: boolean;
}

export interface AdminEnrollmentWindow extends EnrollmentWindowInput {
  id: number;
  estado: 'PROGRAMADO' | 'ABIERTO' | 'CERRADO' | 'DESHABILITADO' | 'PENDIENTE_PERIODO';
  updatedAt: string;
}

export interface PublicEnrollmentWindow {
  id: number;
  cohorte: EnrollmentCohort;
  condicionAcademica: AcademicCondition;
  inicioIso: string;
  cierreIso: string;
}

export interface PublicPortalInfo {
  periodo: {
    id: number;
    codigo: string;
    nombre: string;
    fecha_inicio: string;
    fecha_fin: string;
    estado: string;
    fase: string;
  } | null;
  estadisticas: { totalCursos: number; totalSecciones: number; vacantesDisponibles: number };
  turnos: PublicEnrollmentWindow[];
}

export type PaymentStatus = 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';

export type SessionType = 'TEORIA' | 'PRACTICA' | 'LABORATORIO' | 'TALLER';

export type DayOfWeek =
  | 'LUNES'
  | 'MARTES'
  | 'MIERCOLES'
  | 'JUEVES'
  | 'VIERNES'
  | 'SABADO';

export type CourseType = 'OBLIGATORIO' | 'ELECTIVO';

export type CourseSeries = 100 | 200 | 300 | 400 | 500 | 600 | 700;

export type SemesterParity = 'IMPAR' | 'PAR';

export interface ScheduleBlock {
  id: number;
  seccionId: number;
  diaSemana: DayOfWeek;
  horaInicio: string;
  horaFin: string;
  tipoSesion: SessionType;
  aulaDetalle: string;
}

export interface PrerequisiteInfo {
  cursoId: number;
  codigo: string;
  nombre: string;
  notaMinima: number;
  cumplido?: boolean;
}

export interface ApprovedCreditsRequirement {
  minimo: number;
  aprobados: number | null;
}

export interface OfferingSection {
  id: number;
  cursoId: number;
  cursoCodigo: string;
  cursoNombre: string;
  creditos: number;
  ciclo: number;
  serie: CourseSeries;
  paridadSemestre: SemesterParity;
  tipoCurso: CourseType;
  escuelaId?: number | null;
  escuelaCodigo?: string | null;
  escuelaNombre?: string | null;
  codigoSeccion: string;
  docente: string;
  aula: string;
  capacidadMaxima: number;
  vacantesOcupadas: number;
  vacantesDisponibles: number;
  activa: boolean;
  horarios: ScheduleBlock[];
  requisitos: PrerequisiteInfo[];
  requisitoCreditos: ApprovedCreditsRequirement | null;
  cumplePrerrequisitos: boolean;
}

export interface OfferingCourse {
  cursoId: number;
  codigo: string;
  nombre: string;
  ciclo: number;
  serie: CourseSeries;
  paridadSemestre: SemesterParity;
  creditos: number;
  tipo: CourseType;
  horasTeoria: number;
  horasPractica: number;
  horasLaboratorio: number;
  requisitos: PrerequisiteInfo[];
  requisitoCreditos: ApprovedCreditsRequirement | null;
  cumplePrerrequisitos: boolean;
  secciones: OfferingSection[];
}

export interface SchoolPlanSummary {
  planId: number;
  programaId: number;
  programaCodigo: string;
  programaNombre: string;
  planCodigo: string;
  anio: number;
  totalCursos: number;
}

export interface SchoolStructureItem {
  id: number;
  facultadId: number;
  codigo: string;
  codigoNumerico?: string | null;
  nombre: string;
  prefijoCurso: string;
  duracionAnios: number;
  serieMaxima: CourseSeries;
  planActivoId: number;
  planCodigo: string;
  totalCursos: number;
  totalSecciones: number;
  vacantesDisponibles: number;
  planes?: SchoolPlanSummary[];
}

export interface FacultyStructureItem {
  id: number;
  codigo: string;
  nombre: string;
  escuelas: SchoolStructureItem[];
}

export type KardexActStatus = 'DEFINITIVO' | 'PROVISIONAL' | 'ANULADO';

export interface SchoolPrefixEntry {
  prefijo: string;
  escuelaId: number;
  escuelaCodigo: string;
  escuelaNombre: string;
  programaId: number | null;
  programaNombre: string | null;
}

export interface ParsedStudentCode {
  raw: string;
  prefijoEscuela: string;
  anioIngresoDosDigitos: string;
  anioIngreso: number;
  correlativo: string;
}

export interface StudentApprovedCourse {
  cursoId: number;
  codigo: string;
  nombre: string;
  periodoCodigo: string;
  nota: number;
  estadoActa?: KardexActStatus;
  planId?: number | null;
  aprobadoDefinitivo?: boolean;
}

export interface StudentProfile {
  estudianteId: number;
  usuarioId: number;
  username: string;
  nombreCompleto: string;
  email: string;
  codigoEstudiante: string;
  dni: string;
  facultad: string;
  escuela: string;
  escuelaCodigo: string;
  escuelaCodigoNumerico?: string | null;
  programaId?: number | null;
  programa: string;
  planId?: number | null;
  planCodigo: string;
  anioIngreso: number | null;
  periodoIngreso: string | null;
  periodoCodigo: string | null;
  creditosObligatorios: number | null;
  creditosAprobados: number;
  maxElectivosPorPeriodo: number | null;
  invictoAcreditado: boolean;
  serieActual: CourseSeries | null;
  cicloActual: number | null;
  promedioPonderado: number;
  condicionAcademica: AcademicCondition;
  creditosMinimos: number;
  creditosMaximos: number;
  perfilCompleto: boolean;
  perfilIncidencias: string[];
  aprobadosCursoIds: number[];
  aprobadosDetalle: StudentApprovedCourse[];
  kardexHistorial?: StudentApprovedCourse[];
}

export interface EnrollmentFee {
  concepto: string;
  centimos: number;
  cursoId?: number;
  enBorrador?: boolean;
}

export interface PaymentRecord {
  tarifas?: EnrollmentFee[];
  simulacionDisponible?: boolean;
  izipayDisponible?: boolean;
  checkoutEnProceso?: boolean;
  id: number;
  estudianteId: number;
  periodoId: number;
  periodoCodigo: string;
  codigoOperacion: string;
  concepto: string;
  monto: number;
  estado: PaymentStatus;
  pasarela: string;
  updatedAt: string;
}

export interface IzipayCheckoutSession {
  authorization: string;
  keyRSA: string;
  config: {
    transactionId: string;
    action: 'pay';
    merchantCode: string;
    order: {
      orderNumber: string;
      currency: string;
      amount: string;
      processType: 'AT';
      merchantBuyerId: string;
      dateTimeTransaction: string;
    };
    billing: IzipaySandboxAddress;
    shipping: IzipaySandboxAddress;
    urlIPN?: string;
    render: { typeForm: 'pop-up' };
  };
}

interface IzipaySandboxAddress {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  street: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  documentType: string;
  document: string;
}

export interface UserSession {
  usuarioId: number;
  username: string;
  email: string;
  nombreCompleto: string;
  rol: Role;
  estudianteId: number | null;
}

export interface ScheduleConflict {
  tipo: 'CURSO_DUPLICADO';
  seccionAId: number;
  seccionACodigo: string;
  cursoACodigo: string;
  cursoANombre: string;
  seccionBId: number;
  seccionBCodigo: string;
  cursoBCodigo: string;
  cursoBNombre: string;
  mensaje: string;
}

export interface PrerequisiteViolation {
  cursoId: number;
  cursoCodigo: string;
  cursoNombre: string;
  faltantes: Array<{
    cursoId: number;
    codigo: string;
    nombre: string;
  }>;
}

export interface ValidationIssue {
  code: string;
  message: string;
  seccionId?: number;
  cursoId?: number;
}

export interface ValidationResult {
  eligible: boolean;
  totalCredits: number;
  maxCredits: number;
  minCredits: number;
  paymentApproved: boolean;
  paymentStatus: PaymentStatus;
  conflicts: ScheduleConflict[];
  prerequisiteViolations: PrerequisiteViolation[];
  issues: ValidationIssue[];
}

export interface EnrollmentReceiptItem {
  seccionId: number;
  cursoCodigo: string;
  cursoNombre: string;
  codigoSeccion: string;
  docente: string;
  aula: string;
  creditos: number;
  vezMatricula: number;
  horarios: ScheduleBlock[];
}

export interface EnrollmentReceipt {
  matriculaId: number;
  codigoVerificacion: string;
  estado: 'CONFIRMADA' | 'ANULADA';
  totalCreditos: number;
  createdAt: string;
  periodoCodigo: string;
  periodoNombre: string;
  estudiante: {
    codigoEstudiante: string;
    nombreCompleto: string;
    dni: string;
    facultad: string;
    escuela: string;
    programa: string;
    planCodigo: string;
    condicionAcademica: AcademicCondition;
  };
  items: EnrollmentReceiptItem[];
}

export interface AuditLogEntry {
  id: number;
  usuarioId: number | null;
  username: string | null;
  accion: string;
  entidad: string;
  entidadId: string | null;
  resultado: 'EXITO' | 'RECHAZO' | 'ERROR';
  detalleJson: string;
  ipOrigen: string;
  createdAt: string;
}

export interface AdminOverview {
  periodo: {
    id: number;
    codigo: string;
    nombre: string;
    fase: string;
    estado: string;
  };
  kpis: {
    totalEstudiantes: number;
    totalMatriculados: number;
    totalSecciones: number;
    vacantesTotales: number;
    vacantesOcupadas: number;
    pagosAprobados: number;
    pagosPendientes: number;
  };
  facultades: FacultyStructureItem[];
  filtros: {
    facultadId: number | null;
    escuelaId: number | null;
    planId: number | null;
    serie: number | null;
  };
  cursos: Array<{
    id: number;
    codigo: string;
    nombre: string;
    creditos: number;
    ciclo: number | null;
    serie: CourseSeries | null;
    paridadSemestre: SemesterParity | null;
    ubicacionConfirmada: boolean;
    tipo: CourseType;
    areaCurricular: string;
    esNoExonerable: boolean;
    creditosRequisito: number;
    planId: number;
  }>;
  secciones: OfferingSection[];
  pagos: Array<
    PaymentRecord & {
      codigoEstudiante: string;
      nombreEstudiante: string;
    }
  >;
  auditoria: AuditLogEntry[];
}
