import { useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { getStoredToken } from '../api/client.ts';

type Props = { selectedIds?: number[]; disabled?: boolean };

export function EnrollmentPdfButton({ selectedIds, disabled }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kind = selectedIds ? 'proforma' : 'ficha';
  const location = useLocation();
  const navigate = useNavigate();
  const started = useRef(false);
  useEffect(() => {
    if (kind !== 'ficha' || !location.state?.descargarFicha || started.current) return;
    started.current = true;
    navigate(location.pathname, { replace: true, state: null });
    void download();
  }, [location, navigate, kind]);

  async function download() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/enrollments/${kind}.pdf`, {
        method: selectedIds ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${getStoredToken()}`, 'Content-Type': 'application/json' },
        body: selectedIds ? JSON.stringify({ seccionIds: selectedIds }) : undefined,
      });
      if (!response.ok || response.headers.get('Content-Type') !== 'application/pdf') {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.message || 'No se pudo generar el PDF.');
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `${kind}-de-matricula.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el PDF.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" disabled={busy || disabled || selectedIds?.length === 0} onClick={download}
        className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-on-primary text-sm font-bold disabled:opacity-45">
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">download</span>
        {busy ? 'Generando PDF…' : `Descargar ${kind} de matrícula (PDF)`}
      </button>
      {error && <p role="alert" className="text-state-danger text-xs mt-1">{error}</p>}
    </div>
  );
}
