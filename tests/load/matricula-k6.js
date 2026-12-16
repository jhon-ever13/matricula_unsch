import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const base = __ENV.BASE_URL || '';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Ejecutar localmente con npm run test:load');

const plan = JSON.parse(__ENV.PERFIL_K6);
const levels = plan.porcentajesLectores.map(p => Math.round(plan.poblacionReferencia * p / 100));
const reads = {
  portal: { path: '/api/public/portal', hit: new Trend('portal_hit', true), miss: new Trend('portal_miss', true) },
  oferta: { path: '/api/catalog/public-offerings?planId=1', hit: new Trend('oferta_hit', true), miss: new Trend('oferta_miss', true) },
};
const readErrors = new Rate('errores_lectura');
const technicalErrors = new Rate('errores_tecnicos');
const confirmations = new Trend('confirmacion_exitosa', true);
const conflicts = new Trend('rechazo_sin_vacante', true);
const accepted = new Counter('matriculas_confirmadas');
const rejected = new Counter('rechazos_sin_vacante');
const headers = { 'Content-Type': 'application/json' };

// Cada tramo deja dos segundos para finalizar las iteraciones iniciadas.
const scenarios = {};
const thresholds = {
  matriculas_confirmadas: [`count==${plan.cuposLimitantes}`],
  rechazos_sin_vacante: [`count==${plan.alumnos - plan.cuposLimitantes}`],
  confirmacion_exitosa: [`p(95)<=${plan.p95ConfirmacionMs}`],
  'checks{scenario:cupos}': ['rate==1'],
  errores_tecnicos: [`rate<${plan.limiteErroresLectura}`],
};
const interval = plan.segundosPorNivel + 2;
levels.forEach((vus, i) => {
  const name = `lectores_${vus}`;
  scenarios[name] = {
    executor: 'constant-vus', exec: 'consultar', vus,
    startTime: `${interval * i}s`, duration: `${plan.segundosPorNivel}s`, gracefulStop: '2s',
  };
  for (const operation of Object.keys(reads)) {
    thresholds[`${operation}_hit{scenario:${name}}`] = [`p(95)<=${plan.p95LecturaHitMs}`];
  }
  thresholds[`errores_lectura{scenario:${name}}`] = [`rate<${plan.limiteErroresLectura}`];
});
scenarios.cupos = {
  executor: 'per-vu-iterations', exec: 'confirmar', vus: plan.alumnos, iterations: 1,
  startTime: `${interval * (levels.length - 1) + Math.floor(plan.segundosPorNivel / 2)}s`,
  maxDuration: '15s',
};

export const options = {
  scenarios, thresholds, maxRedirects: 0,
  summaryTrendStats: ['count', 'avg', 'med', 'p(95)', 'p(99)', 'max'],
};

function recordResponse(response) {
  technicalErrors.add(!response.status || response.status >= 500 || response.status === 429);
}

// Preparar sesiones fuera de la ventana de medición de las confirmaciones.
export function setup() {
  const requests = Array.from({ length: plan.alumnos }, (_, i) => ({
    method: 'POST', url: base + '/api/auth/login', params: { headers, timeout: '10s' },
    body: JSON.stringify({ identifier: 'est.carga' + String(i + 1).padStart(2, '0'), password: __ENV.UNSCH_K6_PASSWORD }),
  }));
  return http.batch(requests).map((response, i) => {
    recordResponse(response);
    if (response.status !== 200 || !response.json('token')) {
      throw new Error(`No se pudo preparar el alumno sintético ${i + 1} (HTTP ${response.status})`);
    }
    return response.json('token');
  });
}

export function consultar() {
  // Distribuir las conexiones iniciales en medio segundo. La carrera sí empieza en bloque.
  if (exec.vu.iterationInScenario === 0) sleep((exec.vu.idInTest % 100) / 200);
  for (const [name, operation] of Object.entries(reads)) {
    const res = http.get(base + operation.path, { timeout: '5s', tags: { name } });
    recordResponse(res);
    const cache = res.headers['X-Cache-Status'];
    const valid = check(res, {
      [`${name} disponible con caché`]: r => r.status === 200 &&
        (cache === 'HIT' || cache === 'MISS') && r.body.includes('"ok":true'),
    });
    readErrors.add(!valid);
    if (valid) operation[cache.toLowerCase()].add(res.timings.duration);
  }
  sleep(plan.pausaSegundos);
}

export function confirmar(tokens) {
  // El identificador global del VU también cuenta lectores. Este índice solo cuenta competidores.
  const index = exec.scenario.iterationInTest;
  const res = http.post(base + '/api/enrollments/confirm', JSON.stringify({
    seccionIds: plan.secciones, idempotencyKey: `k6-competencia-alumno-${index + 1}`,
  }), {
    headers: { ...headers, Authorization: `Bearer ${tokens[index]}` },
    timeout: '10s', responseCallback: http.expectedStatuses(201, 409),
  });
  recordResponse(res);
  const ok = res.status === 201 && res.json('ok') === true && !!res.json('receipt.matriculaId');
  const full = res.status === 409 && res.json('code') === 'VACANTES_AGOTADAS';
  accepted.add(ok ? 1 : 0);
  rejected.add(full ? 1 : 0);
  if (ok) confirmations.add(res.timings.duration);
  if (full) conflicts.add(res.timings.duration);
  if (!check(res, { 'confirmación o rechazo por falta de cupo': () => ok || full })) {
    console.error(`Respuesta inesperada al confirmar (HTTP ${res.status}, ${res.status === 409 ? res.json('code') : 'error'})`);
  }
}
