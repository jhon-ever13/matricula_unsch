import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function collectTsFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

function extractImports(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const imports = [];
  const regex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = regex.exec(content)) !== null) {
    imports.push(m[1]);
  }
  return imports;
}

function resolveRelativeImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function check() {
  const errors = [];
  const apiSrc = resolve(rootDir, 'apps/api/src');
  const sharedSrc = resolve(rootDir, 'packages/shared/src');
  const allFiles = [...collectTsFiles(apiSrc), ...collectTsFiles(sharedSrc)];

  const graph = new Map();
  for (const file of allFiles) {
    const specs = extractImports(file);
    const deps = [];
    for (const spec of specs) {
      // 1. Verificar aislamiento puro de packages/shared (RNF-09)
      if (file.startsWith(sharedSrc)) {
        if (spec.startsWith('node:') || spec.includes('apps/')) {
          errors.push(`[RNF-09] packages/shared no puede importar "${spec}" en ${relative(rootDir, file)}`);
        }
      }
      const target = resolveRelativeImport(file, spec);
      if (target) {
        deps.push(target);
      }
    }
    graph.set(file, { specs, deps });
  }

  // 2. Detección de ciclos de dependencias (DFS)
  const visited = new Set();
  const stack = new Set();
  function dfsCycle(node, trail) {
    if (stack.has(node)) {
      const cycleStart = trail.indexOf(node);
      const cyclePath = [...trail.slice(cycleStart), node]
        .map((f) => relative(rootDir, f))
        .join(' -> ');
      errors.push(`[RNF-09] Dependencia cíclica detectada: ${cyclePath}`);
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    stack.add(node);
    const info = graph.get(node);
    if (info) {
      for (const dep of info.deps) {
        dfsCycle(dep, [...trail, node]);
      }
    }
    stack.delete(node);
  }

  for (const file of allFiles) {
    dfsCycle(file, []);
  }

  // 3. Verificar grafo alcanzable desde Cloudflare Worker entry (apps/api/src/worker.ts)
  // Garantiza cero imports de node:* o adaptadores locales en el bundle de Cloudflare Workers
  const workerEntry = resolve(apiSrc, 'worker.ts');
  const workerReachable = new Set();
  const queue = [workerEntry];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || workerReachable.has(cur)) continue;
    workerReachable.add(cur);
    const info = graph.get(cur);
    if (!info) continue;
    for (const spec of info.specs) {
      if (spec.startsWith('node:') || spec === 'sqlite' || spec === 'fs' || spec === 'http') {
        errors.push(
          `[Cloudflare Workers] Import incompatible "${spec}" alcanzable desde worker.ts en ${relative(rootDir, cur)}`,
        );
      }
    }
    for (const dep of info.deps) {
      if (dep.endsWith('d1-sqlite-adapter.ts') || dep.endsWith('node-server.ts')) {
        errors.push(
          `[Cloudflare Workers] Adaptador local "${relative(rootDir, dep)}" importado en grafo del Worker desde ${relative(rootDir, cur)}`,
        );
      }
      queue.push(dep);
    }
  }

  // 4. Verificar cero ciclos entre módulos lógicos de negocio (apps/api/src/modules/*)
  const moduleGraph = new Map();
  const getModuleName = (f) => {
    const rel = relative(resolve(apiSrc, 'modules'), f).replace(/\\/g, '/');
    if (rel.startsWith('..')) return null;
    return rel.split('/')[0] ?? null;
  };

  for (const [file, info] of graph.entries()) {
    const modA = getModuleName(file);
    if (!modA) continue;
    if (!moduleGraph.has(modA)) moduleGraph.set(modA, new Set());
    for (const dep of info.deps) {
      const modB = getModuleName(dep);
      if (modB && modB !== modA) {
        moduleGraph.get(modA).add(modB);
      }
    }
  }

  const modVisited = new Set();
  const modStack = new Set();
  function dfsMod(mod, trail) {
    if (modStack.has(mod)) {
      const start = trail.indexOf(mod);
      errors.push(`[RNF-09] Ciclo entre módulos de negocio: ${[...trail.slice(start), mod].join(' -> ')}`);
      return;
    }
    if (modVisited.has(mod)) return;
    modVisited.add(mod);
    modStack.add(mod);
    for (const next of moduleGraph.get(mod) ?? []) {
      dfsMod(next, [...trail, mod]);
    }
    modStack.delete(mod);
  }
  for (const mod of moduleGraph.keys()) {
    dfsMod(mod, []);
  }

  if (errors.length > 0) {
    console.error('Fallo en verificación de límites de módulos / compatibilidad Cloudflare:');
    for (const err of errors) console.error(' -', err);
    process.exit(1);
  }

  const modSummary = Object.fromEntries(
    Array.from(moduleGraph.entries()).map(([k, v]) => [k, Array.from(v).sort()]),
  );
  console.log(
    JSON.stringify({
      ok: true,
      archivosAnalizados: allFiles.length,
      archivosEnGrafoWorker: workerReachable.size,
      ciclosDetectados: 0,
      dependenciasIncompatiblesCloudflare: 0,
      grafoModulos: modSummary,
    }),
  );
}

check();
