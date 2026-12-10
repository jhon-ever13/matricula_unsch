import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api/client.ts';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { PaymentStatus } from '../shared.ts';

export function PaymentsPage() {
  const { payment, refreshSession } = useAuth();
  const [updating, setUpdating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSimulate = async (estado: PaymentStatus, pasarela?: string) => {
    setUpdating(true);
    setFeedback(null);
    try {
      await apiClient.simulatePayment(estado, pasarela);
      await refreshSession();
      setFeedback(`Estado de pago actualizado a ${estado}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al simular pago.');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <>
      <StudentProcessStepper />
      <div className="max-w-4xl mx-auto px-margin-mobile lg:px-margin py-space-lg flex flex-col gap-space-lg">
        <div className="bg-surface-container-lowest rounded-xl p-space-lg border border-surface-border shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-border pb-4">
            <div className="flex items-center gap-3">
              <UnschShield className="h-11 w-11 object-contain" />
              <div>
                <span className="font-caption uppercase font-bold text-primary tracking-wider">
                  Tesorería Universitaria
                </span>
                <h1 className="font-headline-md font-bold text-text-main mt-0.5">
                  Estado de pago {payment?.periodoCodigo}
                </h1>
              </div>
            </div>

            <span
              data-testid="payment-status-badge"
              className={`px-3 py-1.5 rounded-full text-xs font-bold self-start ${
                payment?.estado === 'APROBADO'
                  ? 'bg-unsch-success-bg text-state-success'
                  : payment?.estado === 'RECHAZADO'
                    ? 'bg-unsch-alert-bg text-state-danger'
                    : 'bg-unsch-amber-bg text-state-warning'
              }`}
            >
              {payment?.estado ?? 'PENDIENTE'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 text-sm">
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-xs text-text-muted">Concepto</span>
              <p className="font-semibold text-text-main">
                {payment?.concepto ?? 'Derecho de matrícula'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-xs text-text-muted">Código de Operación</span>
              <p className="font-semibold text-text-main tabular-nums">
                {payment?.codigoOperacion ?? '---'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-xs text-text-muted">Importe</span>
              <p className="font-bold text-primary text-lg tabular-nums">
                S/ {(payment?.monto ?? 120).toFixed(2)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-xs text-text-muted">Pasarela / Canal</span>
              <p className="font-semibold text-text-main">
                {payment?.pasarela ?? 'Por consultar'}
              </p>
            </div>
          </div>

          {feedback && (
            <div className="mt-4 p-3 rounded-lg bg-unsch-success-bg text-state-success text-sm font-semibold">
              {feedback}
            </div>
          )}

          {payment?.simulacionDisponible ? <div className="mt-6 pt-4 border-t border-surface-border">
            <p className="font-label-md font-bold text-text-main mb-2">
              Simulador de Estados de Pago (Pruebas de Reglas Académicas)
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={updating}
                onClick={() => handleSimulate('APROBADO')}
                data-testid="simulate-pay-approved"
                className="px-4 py-2 rounded-lg bg-state-success hover:opacity-90 text-on-primary text-sm font-bold"
              >
                Simular Pago APROBADO
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={() => handleSimulate('PENDIENTE')}
                className="px-4 py-2 rounded-lg bg-unsch-amber hover:opacity-90 text-on-primary text-sm font-bold"
              >
                Simular PENDIENTE
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={() => handleSimulate('RECHAZADO')}
                className="px-4 py-2 rounded-lg bg-unsch-alert hover:opacity-90 text-on-primary text-sm font-bold"
              >
                Simular RECHAZADO
              </button>
            </div>
          </div> : <button type="button" className="mt-4 text-sm underline" onClick={() => void refreshSession()}>Consultar estado del pago</button>}

          {payment?.estado === 'APROBADO' && (
            <div className="mt-5 flex justify-end">
              <Link
                to="/matricula"
                className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-label-md font-bold"
              >
                Continuar a Matrícula →
              </Link>
            </div>
          )}
        </div>

      </div>
    </>
  );
}
