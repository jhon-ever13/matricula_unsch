import React, { useEffect, useState } from 'react';
import { apiClient } from '../api/client.ts';
import type { AcademicCondition, AdminEnrollmentWindow, EnrollmentCohort } from '../shared.ts';

const conditions: Record<AcademicCondition, string> = {
  REGULAR: 'Regular',
  TERCIO_SUPERIOR: 'Tercio superior',
  OBSERVADO: 'Observado',
};
const cohorts: Record<EnrollmentCohort, string> = { REGULAR: 'Regulares', INGRESANTE: 'Ingresantes' };
const windowStatuses: Record<AdminEnrollmentWindow['estado'], string> = {
  ABIERTO: 'Abierto',
  PROGRAMADO: 'Programado',
  CERRADO: 'Cerrado',
  DESHABILITADO: 'Deshabilitado',
  PENDIENTE_PERIODO: 'Periodo por activar',
};
const fieldClass = 'mt-1 block w-full min-w-0 rounded-lg border border-surface-border bg-surface-container-low px-3 py-2 text-sm';

function toLimaIso(local: string) {
  const [time = '', fraction] = local.split('.');
  const withSeconds = time.length === 16 ? `${time}:00` : time;
  return `${withSeconds}${fraction ? `.${fraction.padEnd(3, '0')}` : ''}-05:00`;
}

function limaInputValue(iso: string | undefined) {
  return iso?.replace(/-05:00$/, '') ?? '';
}

export function EnrollmentWindowsPanel({ initialPeriodId }: { initialPeriodId: number }) {
  const [periodId, setPeriodId] = useState(initialPeriodId);
  const [periods, setPeriods] = useState<Awaited<ReturnType<typeof apiClient.listPeriods>>['periods']>([]);
  const [cohort, setCohort] = useState<EnrollmentCohort>('REGULAR');
  const [condition, setCondition] = useState<AcademicCondition>('REGULAR');
  const [loaded, setLoaded] = useState<{ periodId: number; windows: AdminEnrollmentWindow[] } | null>(null);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveMessage, setSaveMessage] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    setLoaded(null);
    void Promise.all([apiClient.listPeriods(), apiClient.listEnrollmentWindows(periodId, controller.signal)])
      .then(([available, result]) => {
        if (controller.signal.aborted) return;
        setPeriods(available.periods);
        setLoaded({ periodId, windows: result.windows });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : 'No se pudieron cargar los turnos.');
        }
      });
    return () => controller.abort();
  }, [periodId, revision]);

  const windows = loaded?.periodId === periodId ? loaded.windows : null;
  const matching = windows?.find((item) => item.cohorte === cohort && item.condicionAcademica === condition);

  const toggle = async (item: AdminEnrollmentWindow) => {
    if (saving) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      await apiClient.setWindowEnabled(item.id, !item.habilitadaOti);
      setLoaded(null);
      setRevision(value => value + 1);
      setSaveMessage({ error: false, text: item.habilitadaOti
        ? 'Turno desactivado. Las matrículas confirmadas se conservan.'
        : 'Turno activado. Se respetarán las fechas programadas.' });
    } catch (error) {
      setSaveMessage({ error: true, text: error instanceof Error ? error.message : 'No se pudo cambiar el turno.' });
    } finally {
      setSaving(false);
    }
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!windows || saving) return;
    const values = new FormData(event.currentTarget);
    const start = toLimaIso(String(values.get('inicio') ?? ''));
    const end = toLimaIso(String(values.get('cierre') ?? ''));
    if (!(Date.parse(start) < Date.parse(end))) {
      setSaveMessage({ error: true, text: 'El inicio debe ser anterior al cierre.' });
      return;
    }

    setSaving(true);
    setSaveMessage(null);
    try {
      await apiClient.saveEnrollmentWindow({
        periodoId: periodId,
        cohorte: cohort,
        condicionAcademica: condition,
        inicioIso: start,
        cierreIso: end,
        habilitadaOti: values.has('habilitada'),
      });
      setLoaded(null);
      setRevision((value) => value + 1);
      setSaveMessage({ error: false, text: 'Turno guardado.' });
    } catch (error) {
      setSaveMessage({ error: true, text: error instanceof Error ? error.message : 'No se pudo guardar el turno.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex flex-col gap-5 rounded-xl border border-surface-border bg-surface-container-lowest p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-text-main">Turnos de matrícula</h2>
          <p className="mt-1 text-sm text-text-muted">
            Los horarios se guardan en hora de Lima y se aplican a todas las escuelas del periodo por cohorte y condición académica.
          </p>
          <p className="mt-1 text-sm text-text-muted">
            La matrícula abre a la hora de inicio si el periodo está activo, el turno está habilitado y el bloque del alumno está publicado.
            A la hora de cierre se bloquean las nuevas matrículas.
          </p>
          <p className="mt-1 text-sm text-text-muted">
            Desactivar cancela la apertura del turno y bloquea nuevas matrículas. Puedes volver a activarlo con las mismas fechas.
            Para cambiar la programación, pulsa Editar horario.
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg border border-surface-border px-3 py-2 text-sm font-semibold"
          disabled={saving}
          onClick={() => { setLoaded(null); setRevision((value) => value + 1); }}
        >
          Actualizar turnos
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="text-sm font-semibold">
          Periodo del turno
          <select className={fieldClass} value={periodId} disabled={saving || !periods.length}
            onChange={(event) => { setPeriodId(Number(event.target.value)); setSaveMessage(null); }}>
            {(periods.length ? periods : [{ id: initialPeriodId, codigo: 'Cargando periodos…', estado: '' }]).map((period) => (
              <option key={period.id} value={period.id}>{period.codigo}{period.estado && ` · ${period.estado}`}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Cohorte del turno
          <select className={fieldClass} value={cohort} disabled={saving}
            onChange={(event) => { setCohort(event.target.value as EnrollmentCohort); setSaveMessage(null); }}>
            {Object.entries(cohorts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Condición académica
          <select className={fieldClass} value={condition} disabled={saving}
            onChange={(event) => { setCondition(event.target.value as AcademicCondition); setSaveMessage(null); }}>
            {Object.entries(conditions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>

      {loadError && <p role="alert" className="text-sm text-state-danger">{loadError}</p>}
      {saveMessage && (
        <p role={saveMessage.error ? 'alert' : 'status'} className={saveMessage.error ? 'text-sm text-state-danger' : 'text-sm text-state-success'}>
          {saveMessage.text}
        </p>
      )}
      {!windows && !loadError && <p className="text-sm text-text-muted" role="status">Cargando turnos…</p>}
      {windows && (
        <>
          <form key={`${periodId}:${cohort}:${condition}:${revision}`} onSubmit={(event) => void save(event)}>
            <fieldset disabled={saving} className="flex flex-wrap items-end gap-3">
              <label className="min-w-0 text-sm font-semibold">
                Inicio en Lima
                <input name="inicio" type="datetime-local" step="any" required className={fieldClass}
                  defaultValue={limaInputValue(matching?.inicioIso)} />
              </label>
              <label className="min-w-0 text-sm font-semibold">
                Cierre en Lima
                <input name="cierre" type="datetime-local" step="any" required className={fieldClass}
                  defaultValue={limaInputValue(matching?.cierreIso)} />
              </label>
              <label className="flex items-center gap-2 py-2 text-sm font-semibold">
                <input type="checkbox" name="habilitada" defaultChecked={matching?.habilitadaOti ?? true} />
                Habilitar turno
              </label>
              <button type="submit" className="rounded-lg bg-primary-container px-4 py-2 text-sm font-bold text-on-primary disabled:opacity-60">
                {saving ? 'Guardando…' : 'Guardar turno'}
              </button>
            </fieldset>
          </form>

          {windows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-surface-border bg-surface-container-low text-text-muted">
                  <tr>{['Cohorte', 'Condición', 'Inicio (Lima)', 'Cierre (Lima)', 'Estado del turno', 'Acciones'].map((column) => (
                    <th key={column} scope="col" className="px-3 py-2">{column}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {windows.map((item) => (
                    <tr key={item.id} className="border-b border-surface-border">
                      <td className="px-3 py-2">{cohorts[item.cohorte]}</td>
                      <td className="px-3 py-2">{conditions[item.condicionAcademica]}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        <time dateTime={item.inicioIso}>{limaInputValue(item.inicioIso).replace('T', ' ')}</time>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        <time dateTime={item.cierreIso}>{limaInputValue(item.cierreIso).replace('T', ' ')}</time>
                      </td>
                      <td className="px-3 py-2 font-semibold">{windowStatuses[item.estado]}</td>
                      <td className="px-3 py-2">
                        <div className="flex gap-2 whitespace-nowrap">
                          <button type="button" disabled={saving}
                            aria-label={`Editar horario · ${cohorts[item.cohorte]} · ${conditions[item.condicionAcademica]}`}
                            className="rounded-lg border border-surface-border px-3 py-2 font-semibold disabled:opacity-50"
                            onClick={() => {
                              setCohort(item.cohorte);
                              setCondition(item.condicionAcademica);
                              setRevision(value => value + 1);
                              setSaveMessage(null);
                            }}>Editar horario</button>
                          <button type="button" disabled={saving}
                            aria-label={`${item.habilitadaOti ? 'Desactivar' : 'Activar'} turno · ${cohorts[item.cohorte]} · ${conditions[item.condicionAcademica]}`}
                            onClick={() => void toggle(item)}
                            className="rounded-lg bg-primary-container text-on-primary px-3 py-2 font-semibold disabled:opacity-50">
                            {saving ? 'Guardando…' : item.habilitadaOti ? 'Desactivar turno' : 'Activar turno'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-text-muted">Este periodo aún no tiene turnos guardados.</p>}
        </>
      )}
    </section>
  );
}
