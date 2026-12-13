import React, { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client.ts';
import { EnrollmentWindowsPanel } from '../components/EnrollmentWindowsPanel.tsx';
import { UnschShield } from '../components/InstitutionalLayout.tsx';
import type { AdminOverview, PaymentStatus, SemesterParity } from '../shared.ts';
import { getAllowedSeriesForMax } from '../shared.ts';

type AdminTab = 'secciones' | 'bloques' | 'turnos' | 'plan' | 'pagos' | 'auditoria';

export function AdminDashboardPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFacultiesGrid, setShowFacultiesGrid] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('secciones');
  const [blockCohorte, setBlockCohorte] = useState<'REGULAR' | 'INGRESANTE'>('REGULAR');
  const [blockSeries, setBlockSeries] = useState<number[]>([]);
  const [blockCapA, setBlockCapA] = useState(30);
  const [blockCapB, setBlockCapB] = useState(30);
  const [periods, setPeriods] = useState<Awaited<ReturnType<typeof apiClient.listPeriods>>['periods']>([]);
  const [blockPeriod, setBlockPeriod] = useState<number | null>(null);
  const [expressIntake, setExpressIntake] = useState(false);
  const [expansionReason, setExpansionReason] = useState('');
  const [expansionCount, setExpansionCount] = useState(5);

  const [facultadId, setFacultadId] = useState<number>(1);
  const [escuelaId, setEscuelaId] = useState<number>(1);
  const [planId, setPlanId] = useState<number | null>(null);
  const [serieFilter, setSerieFilter] = useState<number | null>(null);
  const [planCourseSearch, setPlanCourseSearch] = useState('');
  const [savingCycle, setSavingCycle] = useState(false);
  const [planParity, setPlanParity] = useState<SemesterParity | 'TODOS' | 'PENDIENTE'>('TODOS');

  const [secCursoId, setSecCursoId] = useState(4);
  const [secCode, setSecCode] = useState('C');
  const [secDocente, setSecDocente] = useState('Dr. Marcos Vega Quispe');
  const [secAula, setSecAula] = useState('Pab. Sistemas S-310');
  const [secCap, setSecCap] = useState(25);
  const [secDia, setSecDia] = useState('SABADO');
  const [secInicio, setSecInicio] = useState('14:00');
  const [secFin, setSecFin] = useState('16:00');
  const [secTipo, setSecTipo] = useState('TEORIA');

  const loadData = async (nextFilters?: {
    facultadId?: number;
    escuelaId?: number;
    planId?: number | null;
    serie?: number | null;
  }) => {
    setLoading(true);
    const fId = nextFilters?.facultadId ?? facultadId;
    const eId = nextFilters?.escuelaId ?? escuelaId;
    const pId = nextFilters && 'planId' in nextFilters ? nextFilters.planId : planId;
    const sVal = nextFilters && 'serie' in nextFilters ? nextFilters.serie : serieFilter;

    try {
      const res = await apiClient.getAdminOverview({
        facultadId: fId,
        escuelaId: eId,
        planId: pId ?? null,
        serie: sVal ?? null,
      });
      setOverview(res.data);
      if (res.data.filtros.facultadId) setFacultadId(res.data.filtros.facultadId);
      if (res.data.filtros.escuelaId) setEscuelaId(res.data.filtros.escuelaId);
      if (res.data.filtros.planId) setPlanId(res.data.filtros.planId);
      const sectionCourses = res.data.cursos.filter((course) => course.ubicacionConfirmada);
      if (!sectionCourses.some((course) => course.id === secCursoId)) {
        setSecCursoId(sectionCourses[0]?.id ?? 0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando panel administrador.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData({ facultadId: 1, escuelaId: 1, serie: null });
  }, []);

  const loadPeriods = async () => {
    const result = await apiClient.listPeriods();
    setPeriods(result.periods);
  };

  useEffect(() => {
    if (activeTab === 'bloques') {
      void loadPeriods().catch((err: Error) => setErrorMsg(err.message));
    }
  }, [activeTab]);

  const currentFaculty = useMemo(
    () => overview?.facultades.find((f) => f.id === facultadId) ?? overview?.facultades[0],
    [overview, facultadId],
  );

  const currentSchool = useMemo(
    () =>
      currentFaculty?.escuelas.find((e) => e.id === escuelaId) ??
      currentFaculty?.escuelas[0],
    [currentFaculty, escuelaId],
  );

  const allowedSeries = useMemo(
    () => getAllowedSeriesForMax(currentSchool?.serieMaxima ?? 500),
    [currentSchool],
  );

  const schoolPlans = useMemo(() => currentSchool?.planes ?? [], [currentSchool]);

  const currentPlanInfo = useMemo(
    () => schoolPlans.find((p) => p.planId === (planId ?? currentSchool?.planActivoId)) ?? schoolPlans[0],
    [schoolPlans, planId, currentSchool],
  );

  const visiblePlanCourses = useMemo(() => {
    const q = planCourseSearch.trim().toLowerCase();
    return (overview?.cursos ?? []).filter((course) => {
      const placement = course.ubicacionConfirmada ? course.paridadSemestre : 'PENDIENTE';
      return (planParity === 'TODOS' || planParity === placement)
        && `${course.codigo} ${course.nombre}`.toLowerCase().includes(q);
    });
  }, [overview, planCourseSearch, planParity]);

  const handleFacultyChange = (newFacId: number) => {
    const fac = overview?.facultades.find((f) => f.id === newFacId);
    const firstSchool = fac?.escuelas[0];
    setFacultadId(newFacId);
    const nextEscId = firstSchool?.id ?? 1;
    setEscuelaId(nextEscId);
    setPlanId(null);
    setSerieFilter(null);
    setBlockSeries([]);
    setPlanCourseSearch('');
    void loadData({ facultadId: newFacId, escuelaId: nextEscId, planId: null, serie: null });
  };

  const handleSchoolChange = (newSchoolId: number) => {
    setEscuelaId(newSchoolId);
    setPlanId(null);
    setSerieFilter(null);
    setBlockSeries([]);
    setPlanCourseSearch('');
    void loadData({ facultadId, escuelaId: newSchoolId, planId: null, serie: null });
  };

  const handlePlanChange = (newPlanId: number) => {
    setPlanId(newPlanId);
    setSerieFilter(null);
    setBlockSeries([]);
    setPlanCourseSearch('');
    void loadData({ facultadId, escuelaId, planId: newPlanId, serie: null });
  };

  const handleSerieChange = (newSerie: number | null) => {
    setSerieFilter(newSerie);
    void loadData({ facultadId, escuelaId, planId, serie: newSerie });
  };

  const handleCapacityUpdate = async (seccionId: number, currentCap: number, incremento = 5) => {
    setErrorMsg(null);
    setMessage(null);
    try {
      await apiClient.expandSectionCapacity(seccionId, {
        incremento,
        expectedCapacidad: currentCap,
        motivo: expansionReason,
      });
      setMessage(
        `Capacidad ampliada a ${currentCap + incremento} vacantes (auditada con motivo y caché invalidada).`,
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo ampliar vacantes.');
    }
  };

  const handlePrepareBlock = async () => {
    if (!currentSchool) return;
    setErrorMsg(null);
    setMessage(null);
    try {
      const series =
        blockCohorte === 'INGRESANTE'
          ? [100]
          : blockSeries.length ? blockSeries : allowedSeries;
      const res = await apiClient.prepareOfferBlock({
        periodoId: blockPeriod ?? overview?.periodo.id,
        escuelaId: currentSchool.id,
        planId: planId ?? currentSchool.planActivoId,
        series,
        cohorte: blockCohorte,
        capacidadInicialA: blockCapA,
        capacidadInicialB: blockCapB,
        publicacionExpresaIngresante: expressIntake,
      });
      setMessage(
        `Bloque preparado: ${res.data.cursosPreparados} curso(s), ${res.data.seccionesAseguradas} secciones A/B listas.`,
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error preparando bloque.');
    }
  };

  const handlePublishBlock = async () => {
    if (!currentSchool || !overview) return;
    setErrorMsg(null);
    setMessage(null);
    try {
      const periodoId = blockPeriod ?? overview.periodo.id;
      const effectivePlanId = planId ?? currentSchool.planActivoId;
      const blocks = await apiClient.listOfferBlocks(periodoId, currentSchool.id, effectivePlanId);
      const series = blockCohorte === 'INGRESANTE' ? [100] : blockSeries.length ? blockSeries
        : blocks.data.filter((block) => block.cohorte === blockCohorte && block.estado === 'PREPARACION')
            .map((block) => block.serie);
      if (!series.length) throw new Error('Prepara al menos una serie antes de habilitar la matrícula.');
      const res = await apiClient.publishOfferBlocks({
        periodoId,
        escuelaId: currentSchool.id,
        planId: planId ?? currentSchool.planActivoId,
        series,
        cohorte: blockCohorte,
      });
      setMessage(
        `Matrícula habilitada en bloque (${res.data.escuelaCodigo}): series ${res.data.seriesPublicadas.join(', ')} (${res.data.totalSeccionesPublicadas} secciones).`,
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error publicando bloque.');
    }
  };

  const handleCreatePeriod = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      setErrorMsg(null);
      const response = await apiClient.createPeriod({
        codigo: String(data.get('codigo')), nombre: String(data.get('nombre')),
        fechaInicio: String(data.get('fechaInicio')), fechaFin: String(data.get('fechaFin')),
      });
      setBlockPeriod(response.data.periodId);
      await loadPeriods();
      setMessage('Periodo creado para preparar el cronograma y la oferta.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear el periodo.');
    }
  };

  const handlePeriodStatus = async (estado: 'ACTIVO' | 'CERRADO') => {
    const periodoId = blockPeriod ?? overview?.periodo.id;
    if (!periodoId) return;
    try {
      setErrorMsg(null);
      await apiClient.setPeriodStatus(periodoId, estado);
      await Promise.all([loadPeriods(), loadData()]);
      setMessage(estado === 'ACTIVO' ? 'Periodo activado.' : 'Periodo cerrado.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo actualizar el periodo.');
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setMessage(null);
    try {
      await apiClient.createSection({
        cursoId: Number(secCursoId),
        periodoId: blockPeriod ?? overview?.periodo.id,
        escuelaId: currentSchool?.id,
        codigoSeccion: secCode,
        docente: secDocente,
        aula: secAula,
        capacidadMaxima: Number(secCap),
        horarios: [
          {
            diaSemana: secDia,
            horaInicio: secInicio,
            horaFin: secFin,
            tipoSesion: secTipo,
            aulaDetalle: secAula,
          },
        ],
      });
      setMessage('Sección y horario registrados.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando sección.');
    }
  };

  const handlePaymentAdmin = async (paymentId: number, estado: PaymentStatus) => {
    setErrorMsg(null);
    try {
      await apiClient.updatePaymentAdmin(paymentId, estado);
      setMessage(`Estado de pago #${paymentId} actualizado a ${estado}.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando pago.');
    }
  };

  if (loading && !overview) {
    return (
      <div className="max-w-7xl mx-auto px-margin py-space-xl text-sm text-text-muted">
        Cargando Panel OTI...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="max-w-7xl mx-auto px-margin py-space-xl text-state-danger font-bold">
        {errorMsg ?? 'Acceso restringido.'}
      </div>
    );
  }

  const totalEscuelas = overview.facultades.reduce((acc, f) => acc + f.escuelas.length, 0);
  const totalPlans = overview.facultades.reduce(
    (acc, f) => acc + f.escuelas.reduce((a2, e) => a2 + (e.planes?.length ?? 1), 0),
    0,
  );
  const occPct =
    overview.kpis.vacantesTotales > 0
      ? Math.round((overview.kpis.vacantesOcupadas / overview.kpis.vacantesTotales) * 100)
      : 0;

  const payBadge = (estado: PaymentStatus) => {
    if (estado === 'APROBADO') return 'bg-unsch-success-bg text-state-success';
    if (estado === 'RECHAZADO') return 'bg-unsch-alert-bg text-state-danger';
    return 'bg-unsch-amber-bg text-state-warning';
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: string; count?: number }> = [
    { id: 'secciones', label: 'Secciones y Vacantes', icon: 'event_seat', count: overview.secciones.length },
    { id: 'bloques', label: 'Apertura en Bloque', icon: 'publish', count: allowedSeries.length },
    { id: 'turnos', label: 'Turnos de matrícula', icon: 'schedule' },
    { id: 'plan', label: 'Plan de Estudios', icon: 'menu_book', count: overview.cursos.length },
    { id: 'pagos', label: 'Control de Pagos', icon: 'payments', count: overview.pagos.length },
    { id: 'auditoria', label: 'Auditoría', icon: 'history', count: overview.auditoria.length },
  ];

  return (
    <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-6 flex flex-col gap-5">
      {/* Header OTI */}
      <div className="bg-gradient-to-r from-granate-deep via-primary-container to-primary text-on-primary rounded-2xl p-5 lg:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-13 h-13 rounded-xl bg-white/10 p-1.5 flex items-center justify-center border border-white/20 flex-shrink-0">
            <UnschShield className="w-10 h-10 object-contain" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[10px] font-bold uppercase tracking-wider">
                OTI UNSCH
              </span>
              <span className="text-xs text-white/80 font-medium">
                {overview.facultades.length} Facultades • {totalEscuelas} Escuelas • {totalPlans} Planes
              </span>
            </div>
            <h1 className="text-xl lg:text-2xl font-bold mt-1">
              Panel Administrador — {overview.periodo.nombre}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowFacultiesGrid((v) => !v)}
            className="px-3.5 py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">account_tree</span>
            <span>{showFacultiesGrid ? 'Ocultar Mapa' : 'Mapa 9 Facultades'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>
            <span>Refrescar</span>
          </button>
        </div>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">check_circle</span>
          <span>{message}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">error</span>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* KPIs Visuales */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest rounded-xl p-4 border border-surface-border border-t-4 border-t-primary shadow-sm flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-text-muted font-bold">
              Matrículas
            </span>
            <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">
              {overview.kpis.totalMatriculados}{' '}
              <span className="text-sm font-medium text-text-muted">/ {overview.kpis.totalEstudiantes}</span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">how_to_reg</span>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-4 border border-surface-border border-t-4 border-t-secondary shadow-sm flex items-start justify-between gap-2">
          <div className="flex-1">
            <span className="text-[11px] uppercase tracking-wider text-text-muted font-bold">
              Ocupación Global
            </span>
            <p className="text-2xl font-extrabold text-text-main tabular-nums mt-1">
              {overview.kpis.vacantesOcupadas}{' '}
              <span className="text-sm font-medium text-text-muted">/ {overview.kpis.vacantesTotales}</span>
            </p>
            <div className="w-full h-1.5 rounded-full bg-surface-container-high mt-2 overflow-hidden">
              <div className="h-full bg-secondary rounded-full" style={{ width: `${Math.min(occPct, 100)}%` }} />
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-secondary-container/25 text-secondary flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">event_seat</span>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-4 border border-surface-border border-t-4 border-t-tertiary shadow-sm flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-text-muted font-bold">
              {currentSchool?.codigo ?? 'Escuela'}
            </span>
            <p className="text-2xl font-extrabold text-text-main tabular-nums mt-1">
              {overview.cursos.length}{' '}
              <span className="text-xs font-semibold text-text-muted">cursos</span> ·{' '}
              {overview.secciones.length}{' '}
              <span className="text-xs font-semibold text-text-muted">sec.</span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-tertiary/10 text-tertiary flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">menu_book</span>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-4 border border-surface-border border-t-4 border-t-state-success shadow-sm flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-text-muted font-bold">
              Pagos Aprobados
            </span>
            <p className="text-2xl font-extrabold text-state-success tabular-nums mt-1">
              {overview.kpis.pagosAprobados}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-unsch-success-bg text-state-success flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">payments</span>
          </div>
        </div>
      </div>

      {/* Mapa 9 Facultades desplegable */}
      {showFacultiesGrid && (
        <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-primary">
              Mapa Académico UNSCH (9 Facultades • {totalEscuelas} Escuelas)
            </h2>
            <span className="text-[11px] text-text-muted">Clic en una escuela para filtrarla</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {overview.facultades.map((fac) => (
              <div
                key={fac.id}
                className={`p-3 rounded-xl border ${
                  fac.id === facultadId
                    ? 'border-primary-container bg-primary/5'
                    : 'border-surface-border bg-surface-container-low/50'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="px-2 py-0.5 rounded bg-primary text-on-primary text-[10px] font-bold">
                    {fac.codigo}
                  </span>
                  <span className="text-[11px] text-text-muted font-semibold">
                    {fac.escuelas.length} esc.
                  </span>
                </div>
                <p className="text-xs font-bold text-text-main mb-2">{fac.nombre}</p>
                <div className="flex flex-col gap-1">
                  {fac.escuelas.map((esc) => (
                    <button
                      key={esc.id}
                      type="button"
                      onClick={() => {
                        setFacultadId(fac.id);
                        setEscuelaId(esc.id);
                        setPlanId(null);
                        setSerieFilter(null);
                        setPlanCourseSearch('');
                        setShowFacultiesGrid(false);
                        void loadData({ facultadId: fac.id, escuelaId: esc.id, planId: null, serie: null });
                      }}
                      className="text-left text-[11px] px-2 py-1 rounded-lg bg-white border border-surface-border hover:border-primary flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="truncate font-medium">
                        {esc.nombre.replace('Escuela Profesional de ', '')}
                      </span>
                      <span className="font-bold text-primary whitespace-nowrap tabular-nums">
                        {esc.totalCursos} • 100–{esc.serieMaxima}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Barra de Contexto Académico */}
      <div className="bg-surface-container-lowest rounded-xl p-4 border border-surface-border border-l-4 border-l-primary shadow-sm flex flex-col gap-3">
        <div className={`grid grid-cols-1 ${schoolPlans.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3`}>
          <div>
            <label className="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">
              Facultad
            </label>
            <select
              data-testid="admin-faculty-select"
              value={facultadId}
              onChange={(e) => handleFacultyChange(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold"
            >
              {overview.facultades.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.codigo} — {f.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">
              Escuela Profesional
            </label>
            <select
              data-testid="admin-school-select"
              value={escuelaId}
              onChange={(e) => handleSchoolChange(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold"
            >
              {(currentFaculty?.escuelas ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.codigo} — {e.nombre} (100–{e.serieMaxima})
                </option>
              ))}
            </select>
          </div>
          {schoolPlans.length > 1 && (
            <div>
              <label className="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">
                Especialidad / Plan
              </label>
              <select
                data-testid="admin-plan-select"
                value={planId ?? currentSchool?.planActivoId ?? ''}
                onChange={(e) => handlePlanChange(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold"
              >
                {schoolPlans.map((p) => (
                  <option key={p.planId} value={p.planId}>
                    {p.programaNombre} ({p.totalCursos} asig.)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-border/60">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-text-muted uppercase tracking-wider mr-1">
              Serie:
            </span>
            <button
              type="button"
              onClick={() => handleSerieChange(null)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors ${
                serieFilter === null
                  ? 'bg-primary-container text-on-primary shadow-sm'
                  : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
              }`}
            >
              Todas
            </button>
            {allowedSeries.map((s) => (
              <button
                key={s}
                type="button"
                data-testid={`admin-series-pill-${s}`}
                onClick={() => handleSerieChange(s)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold tabular-nums transition-colors ${
                  serieFilter === s
                    ? 'bg-primary-container text-on-primary shadow-sm'
                    : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          {currentSchool && (
            <span className="px-2.5 py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed text-[11px] font-bold">
              Plan {currentPlanInfo?.planCodigo ?? currentSchool.planCodigo} • {currentSchool.duracionAnios} años
            </span>
          )}
        </div>
      </div>

      {/* Navegación por Pestañas OTI */}
      <div className="flex items-center gap-1.5 bg-surface-container-low p-1.5 rounded-xl border border-surface-border overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={activeTab === t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === t.id
                ? 'bg-primary-container text-on-primary shadow-sm'
                : 'text-on-surface-variant hover:bg-white hover:text-primary'
            }`}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[17px]">{t.icon}</span>
            <span>{t.label}</span>
            {t.count !== undefined && <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                activeTab === t.id ? 'bg-white/20 text-white' : 'bg-surface-container-high text-text-muted'
              }`}
            >
              {t.count}
            </span>}
          </button>
        ))}
      </div>

      {/* TAB 1: SECCIONES Y VACANTES */}
      {activeTab === 'secciones' && (
        <div className="flex flex-col gap-5">
          <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-text-main">
                  Secciones Ofertadas — {currentSchool?.nombre}
                </h2>
                <span className="text-xs text-text-muted">
                  {overview.secciones.length} sección(es) activas en el filtro actual
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-sm" aria-label="Datos para ampliar una sección llena">
                <label>Plazas adicionales
                  <input type="number" min={1} max={200} value={expansionCount}
                    onChange={(event) => setExpansionCount(Number(event.target.value))} className="block w-20 rounded border p-1" />
                </label>
                <label>Motivo de ampliación
                  <input value={expansionReason} onChange={(event) => setExpansionReason(event.target.value)}
                    className="block rounded border p-1" maxLength={240} />
                </label>
              </div>
            </div>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-surface-container-low border-b border-surface-border text-xs uppercase tracking-wider text-text-muted">
                  <th className="py-2.5 px-3">Asignatura</th>
                  <th className="py-2.5 px-3">Serie</th>
                  <th className="py-2.5 px-3 text-center">Sec.</th>
                  <th className="py-2.5 px-3">Docente</th>
                  <th className="py-2.5 px-3">Ocupación</th>
                  <th className="py-2.5 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {overview.secciones.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-text-muted">
                      No hay secciones abiertas para este filtro. Usa el formulario inferior para abrir una nueva sección.
                    </td>
                  </tr>
                ) : (
                  overview.secciones.map((s) => {
                    const ratio =
                      s.capacidadMaxima > 0 ? Math.round((s.vacantesOcupadas / s.capacidadMaxima) * 100) : 0;
                    const isFull = s.vacantesOcupadas >= s.capacidadMaxima;
                    const barColor = isFull
                      ? 'bg-state-danger'
                      : ratio >= 80
                        ? 'bg-state-warning'
                        : 'bg-state-success';
                    return (
                      <tr
                        key={s.id}
                        className="border-b border-surface-border/60 hover:bg-surface-container-low/40 transition-colors"
                      >
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-primary tabular-nums">{s.cursoCodigo}</div>
                          <div className="text-xs text-text-main">{s.cursoNombre}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-low text-[11px] font-bold tabular-nums">
                            S-{s.serie} • {s.paridadSemestre}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex w-7 h-7 items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-xs">
                            {s.codigoSeccion}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-text-muted">{s.docente}</td>
                        <td className="py-2.5 px-3 min-w-[140px]">
                          <div className="flex items-center justify-between text-xs font-bold tabular-nums mb-1">
                            <span className={isFull ? 'text-state-danger' : 'text-text-main'}>
                              {s.vacantesOcupadas} / {s.capacidadMaxima}
                            </span>
                            <span className={`text-[10px] ${isFull ? 'text-state-danger' : 'text-text-muted'}`}>
                              {isFull ? 'AGOTADA' : `${ratio}%`}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                            <div
                              className={`h-full ${barColor} rounded-full`}
                              style={{ width: `${Math.min(ratio, 100)}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {isFull && <button
                            type="button"
                            data-testid={`add-vacancies-${s.cursoCodigo}-${s.codigoSeccion}`}
                            disabled={expansionReason.trim().length < 3 || expansionCount < 1 || expansionCount > 200 || !Number.isInteger(expansionCount)}
                            onClick={() => void handleCapacityUpdate(s.id, s.capacidadMaxima, expansionCount)}
                            className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-on-primary text-xs font-bold transition-colors disabled:opacity-45"
                          >
                            Ampliar vacantes
                          </button>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <form
            id="admin-create-section-form"
            onSubmit={handleCreateSection}
            className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border border-t-2 border-t-primary/40 shadow-sm flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-text-main flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">add_circle</span>
                Abrir Nueva Sección
              </h2>
              <span className="text-xs font-semibold text-text-muted">
                {overview.cursos.length} asignaturas oficiales en {currentSchool?.codigo}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="text-[11px] font-bold text-text-muted block mb-1">
                  Asignatura del Plan
                </label>
                <select
                  value={secCursoId}
                  onChange={(e) => setSecCursoId(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-medium"
                >
                  {secCursoId === 0 && <option value={0}>No hay asignaturas con semestre confirmado</option>}
                  {overview.cursos.filter((c) => c.ubicacionConfirmada).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} (S-{c.serie} · {c.paridadSemestre}) — {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">Sección</label>
                <input
                  required
                  value={secCode}
                  onChange={(e) => setSecCode(e.target.value)}
                  placeholder="Ej. C"
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">Vacantes</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={secCap}
                  onChange={(e) => setSecCap(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-[11px] font-bold text-text-muted block mb-1">Docente</label>
                <input
                  required
                  value={secDocente}
                  onChange={(e) => setSecDocente(e.target.value)}
                  placeholder="Docente"
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">Aula</label>
                <input
                  required
                  value={secAula}
                  onChange={(e) => setSecAula(e.target.value)}
                  placeholder="Aula"
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">Día</label>
                <select
                  value={secDia}
                  onChange={(e) => setSecDia(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                >
                  {['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">
                  Horario (Inicio – Fin)
                </label>
                <div className="flex gap-2">
                  <input
                    value={secInicio}
                    onChange={(e) => setSecInicio(e.target.value)}
                    className="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                  />
                  <input
                    value={secFin}
                    onChange={(e) => setSecFin(e.target.value)}
                    className="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted block mb-1">Tipo de Sesión</label>
                <select
                  value={secTipo}
                  onChange={(e) => setSecTipo(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
                >
                  {['TEORIA', 'PRACTICA', 'LABORATORIO', 'TALLER'].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={secCursoId === 0}
                  className="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-50 text-on-primary text-sm font-bold shadow-sm transition-colors"
                >
                  Publicar Sección en Oferta
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* TAB 1b: APERTURA EN BLOQUE (CU-07 / RN-10, RN-11, RN-12) */}
      {activeTab === 'bloques' && (
        <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border border-t-2 border-t-secondary shadow-sm flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-text-main">
                Apertura Conjunta por Bloque — {currentSchool?.nombre}
              </h2>
            </div>
            <label className="text-sm">
              Periodo del bloque
              <select className="ml-2 rounded border border-surface-border p-1"
                value={blockPeriod ?? overview.periodo.id}
                onChange={(event) => setBlockPeriod(Number(event.target.value))}>
                {(periods.length ? periods : [overview.periodo]).map((period) => (
                  <option key={period.id} value={period.id}>{period.codigo} · {period.estado}</option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary className="cursor-pointer font-semibold">Gestionar periodo</summary>
            <form onSubmit={(event) => void handleCreatePeriod(event)} className="flex flex-wrap items-end gap-2 py-2 text-sm">
              <label>Código <input name="codigo" className="block rounded border p-1" placeholder="2026-2" required /></label>
              <label>Nombre <input name="nombre" className="block rounded border p-1" required /></label>
              <label>Inicio <input name="fechaInicio" type="date" className="block rounded border p-1" required /></label>
              <label>Fin <input name="fechaFin" type="date" className="block rounded border p-1" required /></label>
              <button type="submit" className="rounded border px-3 py-1">Crear periodo</button>
            </form>
            <div className="flex gap-3 text-sm">
              <button type="button" className="underline" onClick={() => void handlePeriodStatus('ACTIVO')}>Activar periodo seleccionado</button>
              <button type="button" className="underline" onClick={() => void handlePeriodStatus('CERRADO')}>Cerrar periodo seleccionado</button>
            </div>
          </details>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-bold text-text-muted block mb-1">Cohorte</label>
              <select
                value={blockCohorte}
                onChange={(e) => setBlockCohorte(e.target.value as 'REGULAR' | 'INGRESANTE')}
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold"
              >
                <option value="REGULAR">REGULAR (Series por paridad)</option>
                <option value="INGRESANTE">INGRESANTE (primer ciclo de su malla)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-text-muted block mb-1">
                Capacidad inicial Grupo A
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={blockCapA}
                onChange={(e) => setBlockCapA(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-text-muted block mb-1">
                Capacidad inicial Grupo B
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={blockCapB}
                onChange={(e) => setBlockCapB(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
              />
            </div>
            <fieldset>
              <legend className="text-[11px] font-bold text-text-muted mb-1">Series del bloque</legend>
              {blockCohorte === 'INGRESANTE' ? <p className="text-sm">Serie 100</p> : (
                <div className="flex gap-2 flex-wrap text-sm">
                  {allowedSeries.map((series) => (
                    <label key={series} className="flex gap-1 items-center">
                      <input type="checkbox" checked={blockSeries.includes(series)}
                        onChange={(event) => setBlockSeries(event.target.checked ? [...blockSeries, series] : blockSeries.filter((value) => value !== series))} />
                      {series}
                    </label>
                  ))}
                  {blockSeries.length === 0 && <p className="text-xs text-text-muted">Se incluyen todas las series del alcance.</p>}
                </div>
              )}
            </fieldset>
          </div>
          {blockCohorte === 'INGRESANTE' && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={expressIntake} onChange={(event) => setExpressIntake(event.target.checked)} />
              Autorizar cohorte ingresante en semestre par
            </label>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handlePrepareBlock()}
              className="px-4 py-2.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-text-main text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">build</span>
              <span>1. Preparar Grupos A y B</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePublishBlock()}
              className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">publish</span>
              <span>2. Habilitar Matrícula (Publicar Bloque)</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'turnos' && <EnrollmentWindowsPanel initialPeriodId={blockPeriod ?? overview.periodo.id} />}

      {/* TAB 2: PLAN DE ESTUDIOS */}
      {activeTab === 'plan' && (
        <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-text-main">
                Plan de Estudios Oficial ({overview.cursos.length} asignaturas)
              </h2>
              <p className="text-xs text-text-muted">
                {currentPlanInfo?.programaNombre ?? currentSchool?.nombre} • Plan{' '}
                {currentPlanInfo?.planCodigo ?? currentSchool?.planCodigo}
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <select
                aria-label="Semestre del plan"
                className="h-9 rounded-lg bg-surface-container-low border border-surface-border px-3 text-xs"
                value={planParity}
                onChange={(event) => {
                  const parity = event.target.value as typeof planParity;
                  setPlanParity(parity);
                  if (parity === 'PENDIENTE' && serieFilter !== null) handleSerieChange(null);
                }}
              >
                <option value="TODOS">Todos los semestres</option>
                <option value="IMPAR">Impar</option>
                <option value="PAR">Par</option>
                <option value="PENDIENTE">Sin confirmar</option>
              </select>
              <div className="relative w-full sm:w-64 flex items-center">
                <span className="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">
                  search
                </span>
                <input
                  type="text"
                  value={planCourseSearch}
                  onChange={(e) => setPlanCourseSearch(e.target.value)}
                  placeholder="Buscar código o asignatura..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-xs"
                />
              </div>
            </div>
          </div>
          <div className="max-h-[460px] overflow-y-auto border border-surface-border rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-surface-container-low border-b border-surface-border z-10 text-text-muted uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Código</th>
                  <th className="py-2.5 px-3">Asignatura</th>
                  <th className="py-2.5 px-3">Serie / Semestre / Ciclo</th>
                  <th className="py-2.5 px-3 text-center">Créd.</th>
                  <th className="py-2.5 px-3">Tipo</th>
                  <th className="py-2.5 px-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {visiblePlanCourses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-3 text-center text-text-muted">
                      No hay asignaturas que coincidan con el filtro.
                    </td>
                  </tr>
                ) : (
                  visiblePlanCourses.map((c) => (
                    <tr key={`${c.planId}-${c.id}`} className="border-b border-surface-border/60 hover:bg-surface-container-low/40">
                      <td className="py-2.5 px-3 font-bold text-primary tabular-nums">{c.codigo}</td>
                      <td className="py-2.5 px-3 font-medium text-text-main">{c.nombre}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        <span className="px-2 py-0.5 rounded-full bg-surface-container-low font-semibold">
                          {c.ubicacionConfirmada ? `S-${c.serie} · ${c.paridadSemestre} · C${c.ciclo}` : 'Sin semestre confirmado'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold tabular-nums">{c.creditos}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-surface-container-low font-semibold">
                          {c.tipo}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {!c.ubicacionConfirmada ? (
                          <form className="flex gap-2 justify-end" onSubmit={async (event) => {
                            event.preventDefault();
                            const ciclo = Number(new FormData(event.currentTarget).get('ciclo'));
                            if (!window.confirm(`¿Confirmar el ciclo ${ciclo} de ${c.codigo} · ${c.nombre} en ${currentPlanInfo?.programaNombre} según el plan oficial? Esta acción no se puede repetir.`)) return;
                            setSavingCycle(true);
                            setMessage(null);
                            setErrorMsg(null);
                            try {
                              await apiClient.confirmCourseCycle({ planId: c.planId, cursoId: c.id, ciclo });
                              setMessage(`${c.codigo} · ${c.nombre} pasó al ciclo ${ciclo}.`);
                              await loadData();
                            } catch (err) {
                              setErrorMsg(err instanceof Error ? err.message : 'No se pudo confirmar el ciclo.');
                            } finally {
                              setSavingCycle(false);
                            }
                          }}>
                            <select name="ciclo" aria-label={`Ciclo de ${c.nombre}`} required defaultValue=""
                              className="rounded-lg border border-surface-border p-1">
                              <option value="" disabled>Elegir ciclo</option>
                              {allowedSeries.flatMap((serie) => ['IMPAR', 'PAR'].map((parity, i) => {
                                const cycle = serie / 50 - 1 + i;
                                return <option key={cycle} value={cycle}>C{cycle} · S-{serie} · {parity}</option>;
                              }))}
                            </select>
                            <button disabled={loading || savingCycle || c.planId !== planId}
                              className="rounded-lg bg-primary text-on-primary px-3 py-1 font-bold disabled:opacity-50">Confirmar ciclo</button>
                          </form>
                        ) : <button
                          type="button"
                          onClick={() => {
                            setSecCursoId(c.id);
                            setActiveTab('secciones');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-on-primary font-bold transition-colors disabled:opacity-50"
                        >
                          Abrir Sección
                        </button>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CONTROL DE PAGOS */}
      {activeTab === 'pagos' && (
        <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm overflow-x-auto">
          <h2 className="text-base font-bold text-text-main mb-4">Control de Pagos de Matrícula</h2>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-border uppercase tracking-wider text-text-muted">
                <th className="py-2.5 px-3">Estudiante</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {overview.pagos.map((p) => (
                <tr key={p.id} className="border-b border-surface-border/60 hover:bg-surface-container-low/40">
                  <td className="py-2.5 px-3">
                    <span className="font-bold text-primary tabular-nums">{p.codigoEstudiante}</span> —{' '}
                    {p.nombreEstudiante}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2.5 py-0.5 rounded-full font-bold ${payBadge(p.estado)}`}>
                      {p.estado}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePaymentAdmin(p.id, 'APROBADO')}
                      className="px-2.5 py-1 rounded-lg bg-unsch-success-bg hover:opacity-80 text-state-success font-bold"
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePaymentAdmin(p.id, 'PENDIENTE')}
                      className="px-2.5 py-1 rounded-lg bg-unsch-amber-bg hover:opacity-80 text-state-warning font-bold"
                    >
                      Pendiente
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePaymentAdmin(p.id, 'RECHAZADO')}
                      className="px-2.5 py-1 rounded-lg bg-unsch-alert-bg hover:opacity-80 text-state-danger font-bold"
                    >
                      Rechazar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: AUDITORÍA */}
      {activeTab === 'auditoria' && (
        <div className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm">
          <h2 className="text-base font-bold text-text-main mb-4">Bitácora de Auditoría Reciente</h2>
          <div className="max-h-[460px] overflow-y-auto divide-y divide-surface-border/60 text-xs">
            {overview.auditoria.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-text-main">{a.accion}</span>
                    <span className="text-text-muted">
                      {a.entidad} {a.entidadId ?? ''}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-muted mt-0.5">
                    {a.username ?? 'Sistema'} • {a.createdAt}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-bold flex-shrink-0 ${
                    a.resultado === 'EXITO'
                      ? 'bg-unsch-success-bg text-state-success'
                      : 'bg-unsch-alert-bg text-state-danger'
                  }`}
                >
                  {a.resultado}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
