import React from 'react';
import { Link } from 'react-router-dom';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { WeeklyScheduleGrid } from '../components/WeeklyScheduleGrid.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { OfferingSection } from '../shared.ts';

function QrSeal({ code }: { code: string }) {
  return (
    <svg
      width="74"
      height="74"
      viewBox="0 0 74 74"
      className="border border-surface-border rounded-lg p-1 bg-white flex-shrink-0"
      aria-label={`Sello QR ${code}`}
    >
      <rect x="4" y="4" width="20" height="20" fill="none" stroke="#490009" strokeWidth="4" />
      <rect x="10" y="10" width="8" height="8" fill="#490009" />
      <rect x="50" y="4" width="20" height="20" fill="none" stroke="#490009" strokeWidth="4" />
      <rect x="56" y="10" width="8" height="8" fill="#490009" />
      <rect x="4" y="50" width="20" height="20" fill="none" stroke="#490009" strokeWidth="4" />
      <rect x="10" y="56" width="8" height="8" fill="#490009" />
      <path
        d="M30 8h6v6h-6zM38 14h6v6h-6zM30 24h12v6H30zM8 32h10v6H8zM24 34h8v8h-8zM38 34h12v6H38zM54 32h14v8H54zM32 48h8v8h-8zM46 46h10v10H46zM60 50h10v18H60zM32 62h18v8H32z"
        fill="#6B1119"
      />
    </svg>
  );
}

export function EnrollmentReceiptPage() {
  const { receipt } = useAuth();

  if (!receipt) {
    return (
      <>
        <StudentProcessStepper />
        <div className="max-w-4xl mx-auto px-margin-mobile lg:px-margin py-space-xl">
          <div className="bg-surface-container-lowest rounded-xl p-space-lg border border-surface-border text-center">
            <h1 className="font-headline-sm font-bold text-text-main">
              Aún no cuentas con una constancia emitida
            </h1>
            <p className="font-body-md text-text-muted mt-2">
              Selecciona tus asignaturas compatibles y confirma tu matrícula para generar tu ficha
              oficial.
            </p>
            <Link
              to="/matricula"
              className="inline-block mt-4 px-5 py-2.5 rounded-lg bg-primary-container text-on-primary font-label-md font-bold"
            >
              Ir al Módulo de Matrícula
            </Link>
          </div>
        </div>
      </>
    );
  }

  const gridSections: OfferingSection[] = receipt.items.map((item) => ({
    id: item.seccionId,
    cursoId: item.seccionId,
    cursoCodigo: item.cursoCodigo,
    cursoNombre: item.cursoNombre,
    creditos: item.creditos,
    ciclo: 7,
    tipoCurso: 'OBLIGATORIO',
    codigoSeccion: item.codigoSeccion,
    docente: item.docente,
    aula: item.aula,
    capacidadMaxima: 30,
    vacantesOcupadas: 1,
    vacantesDisponibles: 29,
    activa: true,
    horarios: item.horarios,
    requisitos: [],
    cumplePrerrequisitos: true,
  }));

  return (
    <>
      <StudentProcessStepper />
      <div className="max-w-5xl mx-auto px-margin-mobile lg:px-margin py-space-lg flex flex-col gap-space-lg">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline-md font-bold text-text-main">
              Constancia Oficial de Matrícula
            </h1>
            <p className="font-body-sm text-text-muted">
              Documento electrónico verificable — Semestre {receipt.periodoCodigo}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-label-md font-bold flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">print</span>
            <span>Imprimir / Guardar PDF</span>
          </button>
        </div>

        {/* Ficha Oficial con Marca de Agua y Sello QR */}
        <div className="receipt-sheet print-sheet bg-surface-container-lowest rounded-xl p-space-lg border border-surface-border shadow-md flex flex-col gap-space-lg">
          <img src="/logo-unsch.png" alt="" className="receipt-watermark" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-primary pb-4 relative z-10">
            <div className="flex items-center gap-3">
              <UnschShield className="h-14 w-14 object-contain" />
              <div>
                <p className="font-label-md font-extrabold text-primary">
                  UNIVERSIDAD NACIONAL DE SAN CRISTÓBAL DE HUAMANGA
                </p>
                <p className="font-body-sm text-text-muted">
                  Vicerrectorado Académico • Ficha Electrónica de Matrícula (Prototipo Académico)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-left sm:text-right">
                <span className="px-2.5 py-1 rounded bg-unsch-success-bg text-state-success text-xs font-bold">
                  {receipt.estado}
                </span>
                <p
                  data-testid="receipt-verification-code"
                  className="font-mono text-xs font-bold text-text-main mt-1"
                >
                  {receipt.codigoVerificacion}
                </p>
              </div>
              <QrSeal code={receipt.codigoVerificacion} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm bg-surface-container-low p-4 rounded-lg relative z-10">
            <div>
              <span className="text-xs text-text-muted">Estudiante</span>
              <p className="font-bold text-text-main">{receipt.estudiante.nombreCompleto}</p>
              <p className="text-xs text-text-muted tabular-nums">
                Código: {receipt.estudiante.codigoEstudiante} • DNI: {receipt.estudiante.dni}
              </p>
            </div>
            <div>
              <span className="text-xs text-text-muted">Escuela / Plan</span>
              <p className="font-semibold text-text-main">{receipt.estudiante.escuela}</p>
              <p className="text-xs text-text-muted">
                Plan {receipt.estudiante.planCodigo} • {receipt.estudiante.condicionAcademica}
              </p>
            </div>
            <div>
              <span className="text-xs text-text-muted">Periodo y Créditos</span>
              <p className="font-bold text-primary">{receipt.periodoNombre}</p>
              <p className="text-xs font-semibold text-text-main tabular-nums">
                Total inscrito: {receipt.totalCreditos} créditos
              </p>
            </div>
          </div>

          <div className="overflow-x-auto relative z-10">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-primary text-on-primary">
                  <th className="py-2.5 px-3 font-semibold">Código</th>
                  <th className="py-2.5 px-3 font-semibold">Asignatura</th>
                  <th className="py-2.5 px-3 font-semibold">Sec.</th>
                  <th className="py-2.5 px-3 font-semibold">Docente</th>
                  <th className="py-2.5 px-3 font-semibold">Horario</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Cr.</th>
                </tr>
              </thead>
              <tbody>
                {receipt.items.map((item) => (
                  <tr key={item.seccionId} className="border-b border-surface-border">
                    <td className="py-2.5 px-3 font-bold text-primary tabular-nums">
                      {item.cursoCodigo}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-text-main">{item.cursoNombre}</td>
                    <td className="py-2.5 px-3 font-bold tabular-nums">{item.codigoSeccion}</td>
                    <td className="py-2.5 px-3 text-text-muted">{item.docente}</td>
                    <td className="py-2.5 px-3 text-xs tabular-nums">
                      {item.horarios
                        .map((h) => `${h.diaSemana.slice(0, 3)} ${h.horaInicio}-${h.horaFin}`)
                        .join(' / ')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      {item.creditos}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="relative z-10">
            <WeeklyScheduleGrid sections={gridSections} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-surface-border text-xs text-center text-text-muted relative z-10">
            <div>
              <div className="h-10 border-b border-dashed border-surface-border max-w-[220px] mx-auto mb-1" />
              <div>Firma Digital • Unidad de Registro Académico UNSCH</div>
            </div>
            <div>
              <div className="h-10 border-b border-dashed border-surface-border max-w-[220px] mx-auto mb-1" />
              <div>Constancia generada electrónicamente • {receipt.createdAt}</div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
