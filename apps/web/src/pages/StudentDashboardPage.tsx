import React from 'react';
import { Link } from 'react-router-dom';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';

export function StudentDashboardPage() {
  const { profile, payment, receipt } = useAuth();

  if (!profile) {
    return (
      <div className="max-w-5xl mx-auto px-margin py-space-xl">
        <div className="bg-surface-container-lowest p-space-lg rounded-xl border border-surface-border">
          <p className="text-text-main font-semibold">Cargando ficha académica...</p>
        </div>
      </div>
    );
  }

  const paymentApproved = payment?.estado === 'APROBADO';

  return (
    <>
      <StudentProcessStepper />
      <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-lg flex flex-col gap-space-lg">
        {/* Banner Academico */}
        <div className="bg-granate-deep text-on-primary rounded-xl p-space-lg shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-white/10 p-1.5 flex items-center justify-center border border-white/20 flex-shrink-0">
              <UnschShield className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary-container text-secondary-fixed">
                  {profile.periodoCodigo ?? 'Sin periodo configurado'} · Plan {profile.planCodigo}
                </span>
                {profile.condicionAcademica === 'TERCIO_SUPERIOR' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-unsch-tercio text-on-primary">
                    Tercio Superior • Máx. {profile.creditosMaximos} créditos
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/15 text-on-primary">
                    Condición: {profile.condicionAcademica} • Máx. {profile.creditosMaximos} créditos
                  </span>
                )}
              </div>
              <h1 className="font-headline-md text-headline-md font-bold">
                {profile.nombreCompleto}
              </h1>
              <p className="font-body-md text-surface-container-high mt-1">
                {profile.escuela} ({profile.escuelaCodigo}) — {profile.facultad}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/matricula"
              className="px-4 py-2.5 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-label-md font-bold shadow-sm transition-colors"
            >
              {receipt ? 'Ver Oferta y Horarios' : 'Ir a Matricularme'}
            </Link>
            <Link
              to="/pagos"
              className="px-4 py-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-on-primary font-label-md font-semibold transition-colors"
            >
              Estado de Pago
            </Link>
          </div>
        </div>

        {profile.perfilCompleto === false && (
          <div
            role="alert"
            data-testid="profile-incomplete-alert"
            className="p-4 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm"
          >
            <div className="font-bold mb-1 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]">warning</span>
              Perfil académico incompleto — selecciones y confirmaciones nuevas bloqueadas
            </div>
            <ul className="m-0 pl-5 text-xs space-y-1">
              {(profile.perfilIncidencias ?? []).map((inc, idx) => (
                <li key={idx}>{inc}</li>
              ))}
            </ul>
          </div>
        )}

        {/* KPIs con Iconos Material */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
          <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined">badge</span>
            </div>
            <div>
              <span className="font-caption text-text-muted uppercase font-bold">
                Código UNSCH / Ingreso
              </span>
              <p className="font-headline-sm font-bold text-text-main tabular-nums">
                {profile.codigoEstudiante}
              </p>
              <p className="font-caption text-text-muted tabular-nums">
                Ingreso {profile.periodoIngreso ?? 'por registrar'}
              </p>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-secondary-container/25 text-secondary flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined">grade</span>
            </div>
            <div>
              <span className="font-caption text-text-muted uppercase font-bold">
                Promedio • Serie y Ciclo
              </span>
              <p className="font-headline-sm font-bold text-primary tabular-nums">
                {profile.promedioPonderado.toFixed(2)}
              </p>
              <p className="font-caption text-text-muted">
                {profile.serieActual !== null && profile.cicloActual !== null
                  ? `Serie ${profile.serieActual} · Ciclo ${profile.cicloActual}`
                  : 'Progresión por registrar'}
              </p>
              {profile.creditosObligatorios !== null && (
                <p className="font-caption text-text-muted">{profile.creditosObligatorios} créditos oblig.</p>
              )}
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-lg flex items-center justify-center flex-shrink-0 ${
                paymentApproved
                  ? 'bg-unsch-success-bg text-state-success'
                  : 'bg-unsch-amber-bg text-state-warning'
              }`}
            >
              <span className="material-symbols-outlined">payments</span>
            </div>
            <div>
              <span className="font-caption text-text-muted uppercase font-bold">
                Requisito Económico
              </span>
              <div className="mt-1">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    paymentApproved
                      ? 'bg-unsch-success-bg text-state-success'
                      : payment?.estado === 'RECHAZADO'
                        ? 'bg-unsch-alert-bg text-state-danger'
                        : 'bg-unsch-amber-bg text-state-warning'
                  }`}
                >
                  {payment?.estado ?? 'PENDIENTE'}
                </span>
              </div>
              <p className="font-caption text-text-muted mt-1">
                {paymentApproved ? 'Habilitado para confirmar' : 'Regularizar en /pagos'}
              </p>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md border border-surface-border shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-unsch-lab-bg text-unsch-lab-dark flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined">assignment_turned_in</span>
            </div>
            <div>
              <span className="font-caption text-text-muted uppercase font-bold">
                Matrícula {profile.periodoCodigo}
              </span>
              <div className="mt-1">
                {receipt ? (
                  <Link
                    to="/constancia"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-unsch-success-bg text-state-success hover:underline"
                  >
                    CONFIRMADA ({receipt.totalCreditos} cr.)
                  </Link>
                ) : (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold bg-surface-container text-text-muted">
                    SIN CONFIRMAR
                  </span>
                )}
              </div>
              <p className="font-caption text-text-muted mt-1 truncate max-w-[160px]">
                {receipt ? receipt.codigoVerificacion : 'Pendiente de selección'}
              </p>
            </div>
          </div>
        </div>

        {/* Kardex de Cursos Aprobados */}
        <div className="bg-surface-container-lowest rounded-xl p-space-lg border border-surface-border shadow-sm">
          <div className="flex items-center justify-between mb-space-md">
            <div>
              <h2 className="font-title-md font-bold text-text-main">
                Historial de Cursos Aprobados (Kardex)
              </h2>
              <p className="font-body-sm text-text-muted">
                Base oficial para validación automática de prerrequisitos del plan{' '}
                {profile.planCodigo}.
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg bg-surface-container-low font-label-sm font-bold text-text-main tabular-nums">
              {profile.aprobadosCursoIds.length} cursos · {profile.creditosAprobados} créditos aprobados
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-surface-border bg-surface-container-low">
                  <th className="py-2.5 px-3 font-label-sm font-bold text-text-muted">Código</th>
                  <th className="py-2.5 px-3 font-label-sm font-bold text-text-muted">Asignatura</th>
                  <th className="py-2.5 px-3 font-label-sm font-bold text-text-muted">Periodo</th>
                  <th className="py-2.5 px-3 font-label-sm font-bold text-text-muted text-right">
                    Nota Final
                  </th>
                </tr>
              </thead>
              <tbody>
                {profile.aprobadosDetalle.map((item) => (
                  <tr key={`${item.cursoId}:${item.periodoCodigo}`} className="border-b border-surface-border/60 last:border-0">
                    <td className="py-2.5 px-3 font-semibold text-primary tabular-nums">
                      {item.codigo}
                    </td>
                    <td className="py-2.5 px-3 text-text-main">{item.nombre}</td>
                    <td className="py-2.5 px-3 text-text-muted tabular-nums">
                      {item.periodoCodigo}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-state-success tabular-nums">
                      {item.nota.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
