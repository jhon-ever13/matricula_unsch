import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client.ts';
import { EnrollmentPdfButton } from '../components/EnrollmentPdfButton.tsx';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { WeeklyScheduleGrid } from '../components/WeeklyScheduleGrid.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { OfferingCourse, OfferingSection } from '../shared.ts';
import { evaluateEnrollmentEligibility, hasPendingCreditRequirement } from '../shared.ts';

export function EnrollmentWorkspacePage() {
  const { profile, payment, receipt, refreshSession } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState<OfferingCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [cicloFilter, setCicloFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [turnReason, setTurnReason] = useState<string | null>(null);
  const [offerLimits, setOfferLimits] = useState<{ creditosMaximos: number; maxElectivosPorPeriodo: number | null } | null>(null);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<OfferingSection[] | null>(null);
  const [alternativesCourse, setAlternativesCourse] = useState<string | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusUnknown, setStatusUnknown] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  const loadOfferings = async () => {
    setLoading(true);
    try {
      const res = await apiClient.getOfferings();
      setCourses(res.data.courses);
      setTurnReason(res.data.turnReason);
      setOfferLimits({
        creditosMaximos: res.data.creditosMaximos,
        maxElectivosPorPeriodo: res.data.maxElectivosPorPeriodo,
      });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'No se pudo cargar la oferta.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOfferings();
    void apiClient.getEnrollmentDraft().then(({ draft }) => {
      setSelectedIds(draft.validSeccionIds);
      setDraftVersion(draft.version);
      if (draft.unavailableSeccionIds.length) {
        setDraftMessage(`${draft.unavailableSeccionIds.length} secciones del borrador cambiaron o se agotaron.`);
      }
    }).catch(() => setDraftMessage('No se pudo consultar el borrador.'));
  }, []);

  const allSections = useMemo(() => courses.flatMap((c) => c.secciones), [courses]);

  const selectedSections = useMemo(
    () =>
      selectedIds
        .map((id) => allSections.find((s) => s.id === id))
        .filter((s): s is OfferingSection => Boolean(s)),
    [selectedIds, allSections],
  );

  const maxCredits = offerLimits?.creditosMaximos ?? profile?.creditosMaximos ?? 22;
  const maxElectives = offerLimits ? offerLimits.maxElectivosPorPeriodo : profile?.maxElectivosPorPeriodo;
  const validation = useMemo(() => {
    const approvedSet = new Set(profile?.aprobadosCursoIds ?? []);
    return evaluateEnrollmentEligibility({
      sections: selectedSections,
      approvedCourseIds: approvedSet,
      condicionAcademica: profile?.condicionAcademica ?? 'REGULAR',
      paymentStatus: payment?.estado ?? 'PENDIENTE',
      maxElectives,
      planLimits: {
        regular: maxCredits,
        excelencia: maxCredits,
        observado: maxCredits,
        minimos: 1,
      },
    });
  }, [selectedSections, profile, payment, maxCredits, maxElectives]);

  const conflictingIds = useMemo(() => {
    const set = new Set<number>();
    for (const c of validation.conflicts) {
      set.add(c.seccionAId);
      set.add(c.seccionBId);
    }
    return set;
  }, [validation.conflicts]);

  const toggleSection = (sec: OfferingSection) => {
    setServerError(null);
    setAlternatives(null);
    setIdempotencyKey(crypto.randomUUID());

    setSelectedIds((prev) => {
      if (prev.includes(sec.id)) {
        return prev.filter((id) => id !== sec.id);
      }
      const withoutSameCourse = prev.filter((id) => {
        const found = allSections.find((s) => s.id === id);
        return found ? found.cursoId !== sec.cursoId : true;
      });
      return [...withoutSameCourse, sec.id];
    });
  };

  const saveDraft = async () => {
    if (draftVersion === null) return;
    try {
      const { draft } = await apiClient.saveEnrollmentDraft(selectedIds, draftVersion);
      setDraftVersion(draft.version);
      setDraftMessage('Borrador guardado.');
    } catch (err) {
      setDraftMessage(err instanceof Error ? err.message : 'No se pudo guardar el borrador.');
    }
  };

  const checkStatus = async () => {
    setCheckingStatus(true);
    try {
      const { status } = await apiClient.getEnrollmentStatus();
      if (status.estado === 'CONFIRMADA') {
        await refreshSession();
        navigate('/constancia');
      } else {
        setServerError('La matrícula sigue sin confirmar. Puedes volver a enviar la selección.');
      }
      setStatusUnknown(false);
    } catch {
      setStatusUnknown(true);
      setServerError('El estado de tu matrícula está por verificar.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleConfirm = async () => {
    setConfirming(true);
    setServerError(null);
    try {
      await apiClient.confirmEnrollment(selectedIds, idempotencyKey);
      await refreshSession();
      setShowConfirmModal(false);
      navigate('/constancia');
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Ocurrió un error al confirmar la matrícula.';
      setServerError(msg);
      setShowConfirmModal(false);
      await loadOfferings();
      if (err instanceof ApiError && err.code === 'VACANTES_AGOTADAS') {
        const details = err.details as { issues?: Array<{ cursoId?: number }> } | undefined;
        const courseId = details?.issues?.find((issue) => issue.cursoId)?.cursoId;
        const course = selectedSections.find((section) => section.cursoId === courseId);
        if (course) {
          setAlternativesCourse(course.cursoCodigo);
          try {
            const { data } = await apiClient.getAlternativeSections(course.cursoId, selectedIds);
            setAlternatives(data.alternatives);
          } catch {
            setServerError('No se pudieron consultar las secciones alternativas.');
          }
        }
      } else if (!(err instanceof ApiError) || err.status >= 500) {
        await checkStatus();
      }
    } finally {
      setConfirming(false);
    }
  };

  const filteredCourses = courses
    .filter((c) => {
      const matchesSearch =
        search.trim() === '' ||
        `${c.codigo} ${c.nombre}`.toLowerCase().includes(search.toLowerCase());
      const matchesSerie = cicloFilter === 'ALL' || String(c.serie) === cicloFilter;
      return matchesSearch && matchesSerie;
    })
    .sort((a, b) => {
      const aHas = a.secciones.length > 0 ? 0 : 1;
      const bHas = b.secciones.length > 0 ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      if (a.serie !== b.serie) return a.serie - b.serie;
      if (a.ciclo !== b.ciclo) return a.ciclo - b.ciclo;
      return a.codigo.localeCompare(b.codigo);
    });

  const creditPct = Math.min(100, Math.round((validation.totalCredits / maxCredits) * 100));

  return (
    <>
      <StudentProcessStepper />
      <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-lg flex flex-col gap-space-lg">
        {turnReason && <p role="status" className="text-sm text-text-muted">{turnReason}</p>}
        {draftMessage && <p role="status" className="text-sm text-text-muted">{draftMessage}</p>}
        {statusUnknown && (
          <button type="button" onClick={() => void checkStatus()} disabled={checkingStatus} className="self-start underline">
            Volver a consultar el estado de la matrícula
          </button>
        )}
        {alternatives && (
          <div role="status" className="p-4 rounded-lg border border-surface-border">
            <p>{alternatives.length ? `Secciones disponibles para ${alternativesCourse}` : `No hay secciones compatibles para ${alternativesCourse}.`}</p>
            {alternatives.map((section) => (
              <button key={section.id} type="button" onClick={() => toggleSection(section)} className="mr-4 underline">
                Elegir sección {section.codigoSeccion}
              </button>
            ))}
          </div>
        )}
        {receipt && (
          <div className="p-space-md rounded-xl bg-unsch-success-bg border border-unsch-success flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-title-md font-bold text-state-success">
                Ya cuentas con matrícula confirmada ({receipt.codigoVerificacion})
              </p>
              <p className="font-body-sm text-on-surface">
                Total inscrito: {receipt.totalCreditos} créditos en {receipt.items.length} asignaturas.
              </p>
            </div>
            <Link
              to="/constancia"
              className="px-4 py-2 rounded-lg bg-state-success text-on-primary font-label-md font-semibold text-center"
            >
              Ver constancia
            </Link>
          </div>
        )}

        {/* Barra superior sticky */}
        <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-md sticky top-24 z-30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold mb-1">
                <span className="text-text-muted">Créditos Seleccionados</span>
                <span className="text-text-main tabular-nums">
                  {validation.totalCredits} / {maxCredits} cr.
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    validation.totalCredits > maxCredits ? 'bg-unsch-alert' : 'bg-primary-container'
                  }`}
                  style={{ width: `${creditPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              {validation.conflicts.length === 0 ? (
                <span
                  data-testid="schedule-status-badge"
                  className="px-3 py-1.5 rounded-lg bg-unsch-success-bg text-state-success text-xs font-bold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">check_circle</span>
                  0 Cruces en Horario
                </span>
              ) : (
                <span
                  data-testid="schedule-status-badge"
                  className="px-3 py-1.5 rounded-lg bg-unsch-alert-bg text-state-danger text-xs font-bold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">warning</span>
                  {validation.conflicts.length} Cruce(s) Detectado(s)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-text-muted font-semibold">Pago:</span>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  validation.paymentApproved
                    ? 'bg-unsch-success-bg text-state-success'
                    : 'bg-unsch-amber-bg text-state-warning'
                }`}
              >
                {validation.paymentStatus}
              </span>
              {!validation.paymentApproved && (
                <Link to="/pagos" className="text-xs font-bold text-primary underline">
                  Regularizar
                </Link>
              )}
            </div>
          </div>

          {!receipt && <EnrollmentPdfButton selectedIds={selectedIds} disabled={loading || Boolean(turnReason)} />}
          <button type="button" onClick={() => void saveDraft()}
            disabled={loading || Boolean(turnReason) || Boolean(receipt) || draftVersion === null}
            className="px-4 py-2 rounded-lg border border-surface-border text-sm font-semibold disabled:opacity-45">
            Guardar borrador
          </button>
          <button
            type="button"
            disabled={loading || Boolean(turnReason) || Boolean(receipt) || selectedIds.length === 0 || !validation.eligible}
            onClick={() => setShowConfirmModal(true)}
            className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-45 disabled:cursor-not-allowed text-on-primary font-label-md font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
          >
            <span>Confirmar Matrícula ({selectedIds.length})</span>
            <span className="material-symbols-outlined text-[18px]">task_alt</span>
          </button>
        </div>

        {(serverError || (selectedIds.length > 0 && validation.issues.length > 0)) && (
          <div
            role="alert"
            className="rounded-xl p-space-md bg-unsch-alert-bg border border-unsch-alert text-state-danger flex flex-col gap-1"
          >
            <p className="font-label-md font-bold flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]">error</span>
              Observaciones para confirmar matrícula:
            </p>
            {serverError && <p className="text-sm font-semibold">{serverError}</p>}
            {validation.issues.map((issue, idx) => (
              <p key={`${issue.code}-${idx}`} className="text-sm">
                • {issue.message}
              </p>
            ))}
          </div>
        )}

        <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="relative w-full sm:w-80 flex items-center">
            <span className="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">
              search
            </span>
            <input
              id="courseSearch"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar curso por código o nombre..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-sm focus:outline-none focus:ring-2 focus:ring-primary-container"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label htmlFor="cicloFilter" className="text-xs font-semibold text-text-muted">
              Serie UNSCH:
            </label>
            <select
              id="cicloFilter"
              value={cicloFilter}
              onChange={(e) => setCicloFilter(e.target.value)}
              className="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-container"
            >
              <option value="ALL">Todas las series</option>
              {Array.from(new Set(courses.map((c) => c.serie)))
                .sort((a, b) => a - b)
                .map((s) => (
                  <option key={s} value={String(s)}>
                    Serie {s}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter items-start">
          <div className="xl:col-span-6 flex flex-col gap-space-md">
            {loading ? (
              <div className="bg-surface-container-lowest rounded-xl p-space-lg border border-surface-border">
                Cargando oferta académica...
              </div>
            ) : (
              filteredCourses.map((course) => {
                const approved = profile?.aprobadosCursoIds.includes(course.cursoId);
                const blockedByPrereq = !course.cumplePrerrequisitos;
                const creditRequirement = course.requisitoCreditos;
                return (
                  <div
                    key={course.cursoId}
                    data-testid={`course-card-${course.codigo}`}
                    className={`bg-surface-container-lowest rounded-xl p-space-md border shadow-sm ${
                      blockedByPrereq ? 'border-unsch-amber bg-unsch-amber-bg/30' : 'border-surface-border'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-primary text-on-primary text-xs font-bold tabular-nums">
                            {course.codigo}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-surface-container-low text-text-main text-[11px] font-bold tabular-nums">
                            Serie {course.serie} • {course.paridadSemestre}
                          </span>
                          <span className="text-xs font-semibold text-text-muted tabular-nums">
                            Ciclo {course.ciclo} • {course.creditos} créditos • {course.tipo}
                          </span>
                        </div>
                        <h3 className="font-title-md font-bold text-text-main mt-1">
                          {course.nombre}
                        </h3>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${
                          blockedByPrereq
                            ? 'bg-unsch-alert-bg text-state-danger'
                            : 'bg-unsch-success-bg text-state-success'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[14px]">
                          {blockedByPrereq ? 'lock' : 'check_circle'}
                        </span>
                        {approved ? 'Ya aprobado' : blockedByPrereq ? 'Prerrequisito pendiente' : 'Elegible'}
                      </span>
                    </div>

                    {course.requisitos.length > 0 && (
                      <div className="text-xs text-text-muted mb-3">
                        Prerrequisitos:{' '}
                        {course.requisitos.map((r) => (
                          <span
                            key={r.cursoId}
                            className={`inline-block mr-2 font-semibold ${
                              r.cumplido ? 'text-state-success' : 'text-state-danger'
                            }`}
                          >
                            {r.codigo} ({r.cumplido ? 'Aprobado' : 'Falta aprobar'})
                          </span>
                        ))}
                      </div>
                    )}

                    {creditRequirement && (
                      <p className={`text-xs font-semibold mb-3 ${
                        hasPendingCreditRequirement(creditRequirement) ? 'text-state-danger' : 'text-text-muted'
                      }`}>
                        Requiere {creditRequirement.minimo} créditos aprobados.
                        {creditRequirement.aprobados !== null && ` Tienes ${creditRequirement.aprobados}.`}
                      </p>
                    )}

                    {course.secciones.length === 0 ? (
                      <p className="text-xs text-text-muted italic">
                        Sin secciones programadas para el periodo.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {course.secciones.map((sec) => {
                          const isSelected = selectedIds.includes(sec.id);
                          const noVacancies = sec.vacantesDisponibles <= 0;
                          const disabled = Boolean(receipt) || (!isSelected && (approved || blockedByPrereq || noVacancies));
                          const pctOcc = Math.round(
                            (sec.vacantesOcupadas / sec.capacidadMaxima) * 100,
                          );

                          return (
                            <div
                              key={sec.id}
                              className={`rounded-lg p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                isSelected
                                  ? 'border-primary-container bg-primary/5'
                                  : 'border-surface-border bg-surface-container-low/50'
                              }`}
                            >
                              <div className="flex flex-col gap-1 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-label-md font-bold text-text-main">
                                    Sección {sec.codigoSeccion}
                                  </span>
                                  <span className="text-xs text-text-muted">{sec.docente}</span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                                      noVacancies
                                        ? 'bg-unsch-alert-bg text-state-danger'
                                        : sec.vacantesDisponibles <= 5
                                          ? 'bg-unsch-amber-bg text-state-warning'
                                          : 'bg-unsch-success-bg text-state-success'
                                    }`}
                                  >
                                    {sec.vacantesDisponibles} / {sec.capacidadMaxima} vacantes
                                  </span>
                                </div>

                                <div className="w-36 h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      noVacancies ? 'bg-unsch-alert' : 'bg-unsch-success'
                                    }`}
                                    style={{ width: `${pctOcc}%` }}
                                  />
                                </div>

                                <div className="flex flex-wrap gap-1.5 mt-1">
                                  {sec.horarios.map((h) => (
                                    <span
                                      key={h.id}
                                      className="px-2 py-0.5 rounded text-[11px] font-medium bg-surface-container-lowest border border-surface-border tabular-nums"
                                    >
                                      {h.diaSemana.slice(0, 3)} {h.horaInicio}-{h.horaFin} (
                                      {h.tipoSesion})
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={disabled && !isSelected}
                                onClick={() => toggleSection(sec)}
                                data-testid={`select-section-${course.codigo}-${sec.codigoSeccion}`}
                                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                                  isSelected
                                    ? 'bg-primary-container text-on-primary'
                                    : disabled
                                      ? 'bg-surface-container-high text-text-muted cursor-not-allowed'
                                      : 'bg-surface-container-lowest border border-primary-container text-primary-container hover:bg-primary-container hover:text-on-primary'
                                }`}
                              >
                                {isSelected
                                  ? 'Quitar'
                                  : noVacancies
                                    ? 'Sin vacantes'
                                    : blockedByPrereq
                                      ? 'Bloqueado'
                                      : 'Seleccionar'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="xl:col-span-6 xl:sticky xl:top-44">
            <WeeklyScheduleGrid
              sections={selectedSections}
              conflictingSectionIds={conflictingIds}
            />
          </div>
        </div>

        {showConfirmModal && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-surface-container-lowest rounded-xl max-w-xl w-full p-space-lg shadow-2xl border border-surface-border">
              <div className="flex items-center gap-3 mb-1">
                <UnschShield className="h-9 w-9 object-contain" />
                <h2 className="font-headline-sm font-bold text-primary">
                  Resumen de matrícula{profile?.periodoCodigo ? ` · ${profile.periodoCodigo}` : ''}
                </h2>
              </div>
              <p className="font-body-sm text-text-muted mt-1">
                Verifica las secciones elegidas. Al confirmar, las vacantes se reservarán de forma
                atómica en base de datos.
              </p>

              <div className="mt-4 border rounded-lg divide-y divide-surface-border max-h-60 overflow-y-auto">
                {selectedSections.map((sec) => (
                  <div key={sec.id} className="p-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-bold text-text-main">
                        {sec.cursoCodigo} — {sec.cursoNombre}
                      </p>
                      <p className="text-xs text-text-muted">
                        Sección {sec.codigoSeccion} • {sec.docente}
                      </p>
                    </div>
                    <span className="font-bold text-primary tabular-nums">{sec.creditos} cr.</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 p-3 rounded-lg bg-surface-container-low text-xs space-y-1">
                <p className="font-bold text-state-success">
                  ✓ Pago verificado: {payment?.codigoOperacion} ({payment?.estado})
                </p>
                <p className="font-bold text-state-success">
                  ✓ 0 cruces de horario • Total {validation.totalCredits} créditos
                </p>
                <p className="text-text-muted tabular-nums">
                  Llave de idempotencia: {idempotencyKey.slice(0, 18)}...
                </p>
              </div>

              <div className="mt-5 flex justify-end gap-3">
                <button
                  type="button"
                  disabled={confirming}
                  onClick={() => setShowConfirmModal(false)}
                  className="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high font-label-md font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={confirming}
                  onClick={handleConfirm}
                  data-testid="confirm-enrollment-final"
                  className="px-5 py-2 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-label-md font-bold"
                >
                  {confirming ? 'Confirmando...' : 'Confirmar Inscripción Definitiva'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
