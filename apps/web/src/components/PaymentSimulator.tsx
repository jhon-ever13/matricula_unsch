import { useEffect, useRef, useState } from 'react';
import { getStoredToken } from '../api/client.ts';

export function PaymentSimulator({ amount, onPaid }: { amount: number; onPaid: () => Promise<void> }) {
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(onPaid);
  callback.current = onPaid;
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    const path = '/payment-simulator.js';
    void import(/* @vite-ignore */ path).then(module => {
      if (!active || !host.current) return;
      cleanup = module.mountPaymentSimulator(host.current, {
        amount, onPaid: () => callback.current(),
        request: async (payload: unknown) => {
          const res = await fetch('/api/payments/simulator/checkout', {
            method: 'POST', headers: { Authorization: `Bearer ${getStoredToken()}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || 'No se pudo procesar la prueba.');
          return data;
        },
      });
    }).catch(() => setError('No se pudo cargar el formulario de prueba. Recarga la página.'));
    return () => { active = false; cleanup?.(); };
  }, [amount]);
  return <div>{error && <p role="alert">{error}</p>}<div ref={host} /></div>;
}
