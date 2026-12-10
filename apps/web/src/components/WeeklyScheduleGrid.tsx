import React from 'react';
import type { DayOfWeek, OfferingSection, SessionType } from '../shared.ts';
import { parseTimeToMinutes } from '../shared.ts';

const DAYS: DayOfWeek[] = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
const DAY_LABELS: Record<DayOfWeek, string> = {
  LUNES: 'Lunes',
  MARTES: 'Martes',
  MIERCOLES: 'Miércoles',
  JUEVES: 'Jueves',
  VIERNES: 'Viernes',
  SABADO: 'Sábado',
};

const HOURS = Array.from({ length: 14 }, (_, idx) => 7 + idx); // 07:00 .. 20:00

function getSessionClasses(tipo: SessionType, isConflicting: boolean): string {
  if (isConflicting) {
    return 'bg-unsch-alert-bg border-2 border-unsch-alert text-state-danger';
  }
  if (tipo === 'TEORIA') {
    return 'bg-unsch-granate border border-unsch-granate-dark text-on-primary';
  }
  if (tipo === 'PRACTICA' || tipo === 'LABORATORIO') {
    return 'bg-unsch-lab-bg border border-unsch-lab text-unsch-lab-dark';
  }
  return 'bg-unsch-taller-bg border border-unsch-taller text-unsch-taller';
}

export function WeeklyScheduleGrid({
  sections,
  conflictingSectionIds = new Set<number>(),
}: {
  sections: Pick<OfferingSection, 'id' | 'cursoCodigo' | 'cursoNombre' | 'codigoSeccion' | 'horarios'>[];
  conflictingSectionIds?: ReadonlySet<number>;
}) {
  const blocksByDay = new Map<
    DayOfWeek,
    Array<{
      seccionId: number;
      cursoCodigo: string;
      cursoNombre: string;
      codigoSeccion: string;
      horaInicio: string;
      horaFin: string;
      tipoSesion: SessionType;
      aulaDetalle: string;
    }>
  >();

  for (const day of DAYS) {
    blocksByDay.set(day, []);
  }

  for (const sec of sections) {
    for (const h of sec.horarios) {
      blocksByDay.get(h.diaSemana)?.push({
        seccionId: sec.id,
        cursoCodigo: sec.cursoCodigo,
        cursoNombre: sec.cursoNombre,
        codigoSeccion: sec.codigoSeccion,
        horaInicio: h.horaInicio,
        horaFin: h.horaFin,
        tipoSesion: h.tipoSesion,
        aulaDetalle: h.aulaDetalle,
      });
    }
  }

  const startMinutes = 7 * 60;
  const rowHeightPx = 40;

  return (
    <div className="bg-surface-container-lowest rounded-xl border border-surface-border shadow-sm p-space-md overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-space-md">
        <div>
          <h3 className="font-title-md text-title-md font-bold text-text-main">
            Grilla Semanal de Horarios
          </h3>
          <p className="font-caption text-caption text-text-muted">
            Vista consolidada Lunes a Sábado • Bloques por tipología de sesión
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="px-2 py-1 rounded bg-unsch-granate text-on-primary">Teoría</span>
          <span className="px-2 py-1 rounded bg-unsch-lab-bg text-unsch-lab-dark border border-unsch-lab">
            Práctica / Lab
          </span>
          <span className="px-2 py-1 rounded bg-unsch-taller-bg text-unsch-taller border border-unsch-taller">
            Seminario / Taller
          </span>
        </div>
      </div>

      <div className="min-w-[680px]">
        <div className="grid grid-cols-[64px_repeat(6,minmax(0,1fr))] border-b border-surface-border pb-2 mb-1">
          <div className="font-caption text-caption text-text-muted font-semibold text-center">
            Hora
          </div>
          {DAYS.map((day) => (
            <div
              key={day}
              className="font-label-sm text-label-sm font-bold text-text-main text-center"
            >
              {DAY_LABELS[day]}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-[64px_repeat(6,minmax(0,1fr))] relative">
          {/* Columna de horas */}
          <div>
            {HOURS.map((h) => (
              <div
                key={h}
                style={{ height: `${rowHeightPx}px` }}
                className="font-caption text-caption text-text-muted tabular-nums pr-2 text-right border-t border-surface-border/50"
              >
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {/* Columnas de dias */}
          {DAYS.map((day) => {
            const blocks = blocksByDay.get(day) ?? [];
            return (
              <div
                key={day}
                className="relative border-l border-surface-border/70"
                style={{ height: `${HOURS.length * rowHeightPx}px` }}
              >
                {HOURS.map((h) => (
                  <div
                    key={h}
                    style={{ height: `${rowHeightPx}px` }}
                    className="border-t border-surface-border/40"
                  />
                ))}

                {blocks.map((block, idx) => {
                  const sMin = parseTimeToMinutes(block.horaInicio);
                  const eMin = parseTimeToMinutes(block.horaFin);
                  const top = ((sMin - startMinutes) / 60) * rowHeightPx;
                  const height = Math.max(((eMin - sMin) / 60) * rowHeightPx - 2, 24);
                  const isConflict = conflictingSectionIds.has(block.seccionId);

                  return (
                    <div
                      key={`${block.seccionId}-${block.horaInicio}-${idx}`}
                      style={{ top: `${top}px`, height: `${height}px` }}
                      className={`absolute left-1 right-1 rounded-md px-1.5 py-1 shadow-sm overflow-hidden flex flex-col justify-between ${getSessionClasses(
                        block.tipoSesion,
                        isConflict,
                      )}`}
                      title={`${block.cursoCodigo} Sec. ${block.codigoSeccion} (${block.horaInicio}-${block.horaFin})`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold leading-tight truncate tabular-nums">
                          {block.cursoCodigo} ({block.codigoSeccion})
                        </span>
                        <span className="text-[9px] font-semibold opacity-90 uppercase">
                          {block.tipoSesion.slice(0, 3)}
                        </span>
                      </div>
                      <div className="text-[10px] leading-tight truncate opacity-90 tabular-nums">
                        {block.horaInicio}–{block.horaFin} • {block.aulaDetalle}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
