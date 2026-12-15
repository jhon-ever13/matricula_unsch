import { PaymentSimulator } from '../components/PaymentSimulator.tsx';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api/client.ts';
import { EnrollmentBill } from '../components/EnrollmentBill.tsx';
import { StudentProcessStepper, UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { IzipayCheckoutSession } from '../shared.ts';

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
  const { payment, receipt, refreshSession } = useAuth();
  const [updating, setUpdating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const consultPayment = async () => {
    setPaymentError(null);
    await refreshSession();
  };

  const startCheckout = async () => {
    setUpdating(true);
    setFeedback(null);
    setPaymentError(null);
    try {
      if (!payment) return;
      const Izipay = await loadIzipaySdk();
      const { checkout } = await apiClient.startIzipayCheckout(payment.monto);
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
                {payment ? `S/ ${payment.monto.toFixed(2)}` : 'Por consultar'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-xs text-text-muted">Pasarela / Canal</span>
              <p className="font-semibold text-text-main">
                {payment?.pasarela ?? 'Por consultar'}
              </p>
            </div>
          </div>

          {payment && !receipt && <EnrollmentBill payment={payment} />}
          {feedback && (
            <div role="status" className="mt-4 p-3 rounded-lg bg-surface-container-low text-text-main text-sm">
              {feedback}
            </div>
          )}
          {paymentError && <p role="alert" className="mt-4 text-sm text-state-danger">{paymentError}</p>}

          {payment?.simulacionDisponible ? (
            payment.estado === "APROBADO"
              ? <p role="status" className="mt-4 text-state-success">Pago de prueba aprobado. Ya puedes revisar y confirmar tu matrícula.</p>
              : <PaymentSimulator amount={payment.monto} onPaid={refreshSession} />
          ) : (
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
                to={receipt ? '/constancia' : '/matricula'}
                className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-label-md font-bold"
              >
                {receipt ? 'Descargar ficha de matrícula' : 'Revisar y confirmar matrícula →'}
              </Link>
            </div>
          )}
        </div>

      </div>
    </>
  );
}
