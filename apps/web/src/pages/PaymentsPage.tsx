import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api/client.ts';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { IzipayCheckoutSession, PaymentStatus } from '../shared.ts';

interface IzipaySdk {
  LoadForm(options: { authorization: string; keyRSA: string; callbackResponse: (result: unknown) => void }): void | Promise<void>;
}

type IzipayConstructor = new (options: { config: IzipayCheckoutSession['config'] }) => IzipaySdk;
const sandboxScript = 'https://sandbox-checkout.izipay.pe/payments/v1/js/index.js';
let loadingIzipay: Promise<IzipayConstructor> | null = null;

function loadIzipaySdk(): Promise<IzipayConstructor> {
  const checkoutWindow = window as Window & { Izipay?: IzipayConstructor };
  if (checkoutWindow.Izipay) return Promise.resolve(checkoutWindow.Izipay);
  loadingIzipay ??= new Promise<IzipayConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = sandboxScript;
    const fail = () => {
      script.remove();
      reject(new Error('No se pudo cargar el formulario de Izipay.'));
    };
    script.onerror = fail;
    script.onload = () => {
      if (checkoutWindow.Izipay) resolve(checkoutWindow.Izipay);
      else fail();
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    loadingIzipay = null;
    throw error;
  });
  return loadingIzipay;
}

export function PaymentsPage() {
  const { payment, refreshSession } = useAuth();
  const [updating, setUpdating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const handleSimulate = async (estado: PaymentStatus, pasarela?: string) => {
    setUpdating(true);
    setFeedback(null);
    setPaymentError(null);
    try {
      await apiClient.simulatePayment(estado, pasarela);
      await refreshSession();
      setFeedback(`Estado de pago actualizado a ${estado}.`);
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Error al simular pago.');
    } finally {
      setUpdating(false);
    }
  };

  const consultPayment = async () => {
    setPaymentError(null);
    await refreshSession();
  };

  const startCheckout = async () => {
    setUpdating(true);
    setFeedback(null);
    setPaymentError(null);
    try {
      const Izipay = await loadIzipaySdk();
      const { checkout } = await apiClient.startIzipayCheckout();
      const form = new Izipay({ config: checkout.config });
      await form.LoadForm({
        authorization: checkout.authorization,
        keyRSA: checkout.keyRSA,
        callbackResponse: (result) => {
          void (async () => {
            try {
              if (result && typeof result === 'object' && 'payloadHttp' in result && 'signature' in result &&
                typeof result.payloadHttp === 'string' && typeof result.signature === 'string') {
                await apiClient.submitIzipayResult({ payloadHttp: result.payloadHttp, signature: result.signature });
              }
            } catch {
              setFeedback('Consulta el estado mientras Izipay confirma la operación.');
            } finally {
              await refreshSession();
            }
          })();
        },
      });
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'No se pudo abrir el formulario de Izipay.');
    } finally {
      await refreshSession();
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
            <div role="status" className="mt-4 p-3 rounded-lg bg-surface-container-low text-text-main text-sm">
              {feedback}
            </div>
          )}
          {paymentError && <p role="alert" className="mt-4 text-sm text-state-danger">{paymentError}</p>}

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
          </div> : (
            <div className="mt-6 flex flex-col items-start gap-3 border-t border-surface-border pt-4">
              {payment?.izipayDisponible && payment.estado !== 'APROBADO' && (
                <>
                  <p className="text-sm text-text-muted">
                    {payment.checkoutEnProceso
                      ? 'Tu orden está en proceso. Consulta su estado antes de iniciar otro pago.'
                      : 'Izipay Sandbox · Usa los datos de prueba del comercio.'}
                  </p>
                  <button
                    type="button"
                    className="rounded-lg bg-primary-container px-4 py-2 text-sm font-bold text-on-primary disabled:opacity-50"
                    disabled={updating || payment.checkoutEnProceso}
                    onClick={() => void startCheckout()}
                  >
                    {updating ? 'Abriendo Izipay…' : 'Pagar con Izipay'}
                  </button>
                </>
              )}
              {payment && !payment.izipayDisponible && <p className="text-sm text-text-muted">Izipay Sandbox aún no está configurado.</p>}
              <button type="button" className="text-sm underline" onClick={() => void consultPayment()}>Consultar estado del pago</button>
            </div>
          )}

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
