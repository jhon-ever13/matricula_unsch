import React, { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client.ts';
import { UnschShield } from '../components/InstitutionalLayout.tsx';
import type { AdminOverview, PaymentStatus } from '../shared.ts';
import { getAllowedSeriesForMax } from '../shared.ts';

export function AdminDashboardPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFacultiesGrid, setShowFacultiesGrid] = useState(false);

  const [facultadId, setFacultadId] = useState<number>(1);
  const [escuelaId, setEscuelaId] = useState<number>(1);
  const [planId, setPlanId] = useState<number | null>(null);
  const [serieFilter, setSerieFilter] = useState<number | null>(null);
  const [planCourseSearch, setPlanCourseSearch] = useState('');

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
      if (res.data.cursos.length > 0 && !res.data.cursos.some((c) => c.id === secCursoId)) {
        setSecCursoId(res.data.cursos[0]!.id);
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
    const list = overview?.cursos ?? [];
    if (!q) return list;
    return list.filter((c) => `${c.codigo} ${c.nombre}`.toLowerCase().includes(q));
  }, [overview, planCourseSearch]);

  const handleFacultyChange = (newFacId: number) => {
    const fac = overview?.facultades.find((f) => f.id === newFacId);
    const firstSchool = fac?.escuelas[0];
    setFacultadId(newFacId);
    const nextEscId = firstSchool?.id ?? 1;
    setEscuelaId(nextEscId);
    setPlanId(null);
    setSerieFilter(null);
    setPlanCourseSearch('');
    void loadData({ facultadId: newFacId, escuelaId: nextEscId, planId: null, serie: null });
  };

  const handleSchoolChange = (newSchoolId: number) => {
    setEscuelaId(newSchoolId);
    setPlanId(null);
    setSerieFilter(null);
    setPlanCourseSearch('');
    void loadData({ facultadId, escuelaId: newSchoolId, planId: null, serie: null });
  };

  const handlePlanChange = (newPlanId: number) => {
    setPlanId(newPlanId);
    setSerieFilter(null);
    setPlanCourseSearch('');
    void loadData({ facultadId, escuelaId, planId: newPlanId, serie: null });
  };

  const handleSerieChange = (newSerie: number | null) => {
    setSerieFilter(newSerie);
    void loadData({ facultadId, escuelaId, planId, serie: newSerie });
  };

  const handleCapacityUpdate = async (seccionId: number, newCap: number) => {
    setErrorMsg(null);
    setMessage(null);
    try {
      await apiClient.updateSectionCapacity(seccionId, newCap);
      setMessage(`Capacidad actualizada a ${newCap} vacantes y caché pública invalidada.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo actualizar vacantes.');
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setMessage(null);
    try {
      await apiClient.createSection({
        cursoId: Number(secCursoId),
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
      setMessage('Sección y horario publicados en la oferta 2025-I.');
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
      <div className="max-w-7xl mx-auto px-margin py-space-xl">Cargando Panel OTI...</div>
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

  return (
    <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-lg flex flex-col gap-space-lg">
      <div className="bg-granate-deep text-on-primary rounded-xl p-space-lg shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-white/10 p-1.5 flex items-center justify-center border border-white/20 flex-shrink-0">
            <UnschShield className="w-full h-full object-contain" />
          </div>
          <div>
            <span className="font-caption uppercase tracking-widest text-secondary-fixed font-bold">
              Oficina de Tecnologías de la Información (OTI) • {overview.facultades.length}{' '}
              Facultades / {totalEscuelas} Escuelas / {totalPlans} Planes
            </span>
            <h1 className="font-headline-md font-bold mt-1">
              Panel Administrador — {overview.periodo.nombre}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowFacultiesGrid((v) => !v)}
            className="px-4 py-2 rounded-lg bg-secondary-container text-on-secondary-container text-xs font-bold"
          >
            {showFacultiesGrid ? 'Ocultar Mapa 9 Facultades' : 'Ver Mapa 9 Facultades'}
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-semibold"
          >
            Refrescar Indicadores
          </button>
        </div>
      </div>

      {message && (
        <div className="p-3 rounded-lg bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold">
          {message}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Mapa de 9 Facultades y 31 Escuelas */}
      {showFacultiesGrid && (
        <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm">
          <h2 className="font-title-md font-bold text-primary mb-3">
            Estructura Académica Completa UNSCH (9 Facultades • {totalEscuelas} Escuelas)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {overview.facultades.map((fac) => (
              <div
                key={fac.id}
                className={`p-3 rounded-lg border ${
                  fac.id === facultadId
                    ? 'border-primary-container bg-primary/5'
                    : 'border-surface-border bg-surface-container-low/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="px-2 py-0.5 rounded bg-primary text-on-primary text-[11px] font-bold">
                    {fac.codigo}
                  </span>
                  <span className="text-[11px] font-semibold text-text-muted">
                    {fac.escuelas.length} escuela(s)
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
                        void loadData({
                          facultadId: fac.id,
                          escuelaId: esc.id,
                          planId: null,
                          serie: null,
                        });
                      }}
                      className="text-left text-[11px] px-2 py-1 rounded bg-white border border-surface-border hover:border-primary flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium">
                        {esc.nombre.replace('Escuela Profesional de ', '')}
                      </span>
                      <span className="font-bold text-primary whitespace-nowrap tabular-nums">
                        {esc.totalCursos} asig. • 100–{esc.serieMaxima}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Barra Jerarquica en Cascada: Facultad -> Escuela -> Series */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title-md font-bold text-text-main">
            Explorador Jerárquico UNSCH (Facultad → Escuela → Series)
          </h2>
          {currentSchool && (
            <span className="px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-bold">
              {currentSchool.codigo} • Plan {currentPlanInfo?.planCodigo ?? currentSchool.planCodigo} •{' '}
              {currentSchool.duracionAnios} años (Series 100–{currentSchool.serieMaxima})
            </span>
          )}
        </div>

        <div
          className={`grid grid-cols-1 ${
            schoolPlans.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2'
          } gap-3`}
        >
          <div>
            <label className="text-xs font-semibold text-text-muted block mb-1">
              1. Facultad ({overview.facultades.length})
            </label>
            <select
              data-testid="admin-faculty-select"
              value={facultadId}
              onChange={(e) => handleFacultyChange(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium"
            >
              {overview.facultades.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.codigo} — {f.nombre} ({f.escuelas.length} esc.)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-text-muted block mb-1">
              2. Escuela Profesional ({currentFaculty?.escuelas.length ?? 0})
            </label>
            <select
              data-testid="admin-school-select"
              value={escuelaId}
              onChange={(e) => handleSchoolChange(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium"
            >
              {(currentFaculty?.escuelas ?? []).map((esc) => (
                <option key={esc.id} value={esc.id}>
                  {esc.codigo} — {esc.nombre} (Series 100–{esc.serieMaxima})
                </option>
              ))}
            </select>
          </div>

          {schoolPlans.length > 1 && (
            <div>
              <label className="text-xs font-semibold text-text-muted block mb-1">
                2b. Especialidad / Plan ({schoolPlans.length})
              </label>
              <select
                data-testid="admin-plan-select"
                value={planId ?? currentSchool?.planActivoId ?? ''}
                onChange={(e) => handlePlanChange(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium"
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

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-xs font-semibold text-text-muted mr-1">3. Filtrar por Serie:</span>
          <button
            type="button"
            onClick={() => handleSerieChange(null)}
            className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
              serieFilter === null
                ? 'bg-primary-container text-on-primary'
                : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
            }`}
          >
            Todas (100–{currentSchool?.serieMaxima ?? 500})
          </button>
          {allowedSeries.map((s) => (
            <button
              key={s}
              type="button"
              data-testid={`admin-series-pill-${s}`}
              onClick={() => handleSerieChange(s)}
              className={`px-3 py-1 rounded-full text-xs font-bold tabular-nums transition-colors ${
                serieFilter === s
                  ? 'bg-primary-container text-on-primary'
                  : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
              }`}
            >
              Serie {s}
            </button>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-space-md">
        <div className="bg-surface-container-lowest p-space-md rounded-xl border border-surface-border shadow-sm">
          <span className="text-xs text-text-muted font-semibold">Matrículas Confirmadas</span>
          <p className="font-headline-sm font-bold text-primary tabular-nums mt-1">
            {overview.kpis.totalMatriculados} / {overview.kpis.totalEstudiantes}
          </p>
        </div>
        <div className="bg-surface-container-lowest p-space-md rounded-xl border border-surface-border shadow-sm">
          <span className="text-xs text-text-muted font-semibold">Ocupación Global</span>
          <p className="font-headline-sm font-bold text-text-main tabular-nums mt-1">
            {overview.kpis.vacantesOcupadas} / {overview.kpis.vacantesTotales}
          </p>
        </div>
        <div className="bg-surface-container-lowest p-space-md rounded-xl border border-surface-border shadow-sm">
          <span className="text-xs text-text-muted font-semibold">
            Cursos / Secciones ({currentSchool?.codigo ?? 'Plan'})
          </span>
          <p className="font-headline-sm font-bold text-text-main tabular-nums mt-1">
            {overview.cursos.length} / {overview.secciones.length}
          </p>
        </div>
        <div className="bg-surface-container-lowest p-space-md rounded-xl border border-surface-border shadow-sm">
          <span className="text-xs text-text-muted font-semibold">Pagos Aprobados</span>
          <p className="font-headline-sm font-bold text-state-success tabular-nums mt-1">
            {overview.kpis.pagosAprobados}
          </p>
        </div>
      </div>

      {/* Formulario de apertura de seccion */}
      <form
        onSubmit={handleCreateSection}
        className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-title-md font-bold text-text-main">Abrir Nueva Sección</h2>
          <span className="text-xs font-bold text-primary">
            {currentSchool?.codigo} ({overview.cursos.length} asignaturas oficiales cargadas)
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <select
            value={secCursoId}
            onChange={(e) => setSecCursoId(Number(e.target.value))}
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm md:col-span-2"
          >
            {overview.cursos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.codigo} (S-{c.serie}) — {c.nombre}
              </option>
            ))}
          </select>
          <input
            required
            value={secCode}
            onChange={(e) => setSecCode(e.target.value)}
            placeholder="Sección (ej. C)"
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
          />
          <input
            type="number"
            min={1}
            max={200}
            value={secCap}
            onChange={(e) => setSecCap(Number(e.target.value))}
            placeholder="Capacidad"
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
          />
          <input
            required
            value={secDocente}
            onChange={(e) => setSecDocente(e.target.value)}
            placeholder="Docente"
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm md:col-span-2"
          />
          <input
            required
            value={secAula}
            onChange={(e) => setSecAula(e.target.value)}
            placeholder="Aula"
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
          />
          <select
            value={secDia}
            onChange={(e) => setSecDia(e.target.value)}
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
          >
            {['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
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
          <select
            value={secTipo}
            onChange={(e) => setSecTipo(e.target.value)}
            className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm"
          >
            {['TEORIA', 'PRACTICA', 'LABORATORIO', 'TALLER'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={overview.cursos.length === 0}
          className="h-10 rounded-lg bg-primary-container disabled:opacity-50 text-on-primary text-sm font-bold"
        >
          Publicar Sección en Oferta
        </button>
      </form>

      {/* Plan de estudios oficial por series */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-title-md font-bold text-text-main">
              Plan de Estudios Oficial por Series ({overview.cursos.length} asignaturas)
            </h2>
            <p className="text-xs text-text-muted">
              {currentPlanInfo?.programaNombre ?? currentSchool?.nombre} • Plan{' '}
              {currentPlanInfo?.planCodigo ?? currentSchool?.planCodigo}
            </p>
          </div>
          <div className="relative w-full sm:w-72 flex items-center">
            <span className="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">
              search
            </span>
            <input
              type="text"
              value={planCourseSearch}
              onChange={(e) => setPlanCourseSearch(e.target.value)}
              placeholder="Filtrar sigla o curso del plan..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-xs"
            />
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto border border-surface-border rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-surface-container-low border-b border-surface-border z-10">
              <tr>
                <th className="py-2 px-3">Código</th>
                <th className="py-2 px-3">Asignatura</th>
                <th className="py-2 px-3">Serie • Paridad (Ciclo)</th>
                <th className="py-2 px-3 text-center">Créd.</th>
                <th className="py-2 px-3">Tipo</th>
                <th className="py-2 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {visiblePlanCourses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 px-3 text-center text-text-muted">
                    No hay asignaturas que coincidan con el filtro.
                  </td>
                </tr>
              ) : (
                visiblePlanCourses.map((c) => (
                  <tr
                    key={`${c.planId}-${c.id}`}
                    className="border-b border-surface-border/60 hover:bg-surface-container-low/40"
                  >
                    <td className="py-2 px-3 font-bold text-primary tabular-nums">{c.codigo}</td>
                    <td className="py-2 px-3 font-medium">{c.nombre}</td>
                    <td className="py-2 px-3 tabular-nums">
                      Serie {c.serie} • {c.paridadSemestre} (C{c.ciclo})
                    </td>
                    <td className="py-2 px-3 text-center font-bold tabular-nums">{c.creditos}</td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded bg-surface-container-low font-semibold">
                        {c.tipo}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSecCursoId(c.id)}
                        className="px-2.5 py-1 rounded bg-surface-container-high hover:bg-primary hover:text-on-primary font-bold transition-colors"
                      >
                        Usar en Sección
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Control de vacantes */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-title-md font-bold text-text-main">
            Gestión de Secciones y Vacantes ({currentSchool?.nombre ?? 'Escuela'})
          </h2>
          <span className="text-xs font-semibold text-text-muted">
            {overview.secciones.length} sección(es) mostrada(s)
          </span>
        </div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-surface-container-low border-b border-surface-border">
              <th className="py-2 px-3">Curso</th>
              <th className="py-2 px-3">Serie</th>
              <th className="py-2 px-3">Sec.</th>
              <th className="py-2 px-3">Docente</th>
              <th className="py-2 px-3">Ocupadas / Máx.</th>
              <th className="py-2 px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {overview.secciones.map((sec) => (
              <tr key={sec.id} className="border-b border-surface-border/60">
                <td className="py-2 px-3 font-semibold text-primary tabular-nums">
                  {sec.cursoCodigo} — {sec.cursoNombre}
                </td>
                <td className="py-2 px-3">
                  <span className="px-2 py-0.5 rounded bg-surface-container-low text-xs font-bold tabular-nums">
                    Serie {sec.serie} • {sec.paridadSemestre}
                  </span>
                </td>
                <td className="py-2 px-3 font-bold tabular-nums">{sec.codigoSeccion}</td>
                <td className="py-2 px-3 text-text-muted">{sec.docente}</td>
                <td className="py-2 px-3 font-bold tabular-nums">
                  {sec.vacantesOcupadas} / {sec.capacidadMaxima}
                </td>
                <td className="py-2 px-3 text-right">
                  <button
                    type="button"
                    data-add-cap={sec.id}
                    data-testid={`add-vacancies-${sec.cursoCodigo}-${sec.codigoSeccion}`}
                    onClick={() => void handleCapacityUpdate(sec.id, sec.capacidadMaxima + 5)}
                    className="px-3 py-1 rounded bg-surface-container-high hover:bg-primary hover:text-on-primary text-xs font-bold transition-colors"
                  >
                    +5 Vacantes
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagos y Auditoria */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-md">
        <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm overflow-x-auto">
          <h2 className="font-title-md font-bold text-text-main mb-3">Control de Pagos</h2>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-border">
                <th className="py-2 px-2">Estudiante</th>
                <th className="py-2 px-2">Estado</th>
                <th className="py-2 px-2 text-right">Cambiar</th>
              </tr>
            </thead>
            <tbody>
              {overview.pagos.map((p) => (
                <tr key={p.id} className="border-b border-surface-border/60">
                  <td className="py-2 px-2">
                    <span className="font-bold">{p.codigoEstudiante}</span> {p.nombreEstudiante}
                  </td>
                  <td className="py-2 px-2 font-bold">{p.estado}</td>
                  <td className="py-2 px-2 text-right space-x-1">
                    <button
                      type="button"
                      onClick={() => void handlePaymentAdmin(p.id, 'APROBADO')}
                      className="px-2 py-0.5 rounded bg-unsch-success-bg text-state-success font-bold"
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePaymentAdmin(p.id, 'PENDIENTE')}
                      className="px-2 py-0.5 rounded bg-unsch-amber-bg text-state-warning font-bold"
                    >
                      Pendiente
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm overflow-x-auto">
          <h2 className="font-title-md font-bold text-text-main mb-3">
            Bitácora de Auditoría Reciente
          </h2>
          <div className="max-h-72 overflow-y-auto divide-y divide-surface-border/60 text-xs">
            {overview.auditoria.map((a) => (
              <div key={a.id} className="py-2 flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold text-text-main">{a.accion}</span>{' '}
                  <span className="text-text-muted">
                    ({a.entidad} {a.entidadId ?? ''})
                  </span>
                  <p className="text-[11px] text-text-muted">
                    Usuario: {a.username ?? 'Sistema'} • {a.createdAt}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-bold ${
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
      </div>
    </div>
  );
}
