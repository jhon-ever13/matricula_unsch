import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const SOURCE_MD = resolve(rootDir, 'planes_estudio_unsch_por_series.md');
const TARGET_SQL = resolve(rootDir, 'database/seed/0002_seed_estructura_unsch.sql');

// Planes detallados oficiales por escuela (Plan # -> ruta del .md con tablas completas de prerrequisitos y áreas).
// Para agregar el plan detallado de otra escuela (ej. Civil #11, Minas #10, Derecho #31, Medicina #35),
// basta añadir su archivo .md en la raíz o en docs/planes/ y registrarlo aquí.
const DETAILED_PLAN_OVERRIDES = {
  12: resolve(rootDir, 'plan_estudios_ingenieria_sistemas_unsch_2018r.md'),
};

// Facultades 3..9 (1=FIMGC y 2=FCEAC ya están en 0001_seed_unsch.sql)
const FACULTADES_EXTRA = [
  { id: 3, codigo: 'FCA', nombre: 'Facultad de Ciencias Agrarias' },
  { id: 4, codigo: 'FCB', nombre: 'Facultad de Ciencias Biológicas' },
  { id: 5, codigo: 'FCE', nombre: 'Facultad de Ciencias de la Educación' },
  { id: 6, codigo: 'FCS', nombre: 'Facultad de Ciencias de la Salud' },
  { id: 7, codigo: 'FCSOC', nombre: 'Facultad de Ciencias Sociales' },
  { id: 8, codigo: 'FDCP', nombre: 'Facultad de Derecho y Ciencias Políticas' },
  { id: 9, codigo: 'FIQM', nombre: 'Facultad de Ingeniería Química y Metalurgia' },
];

// Escuelas 3..31 con codigo_numerico oficial (codigo_escuelas.md), duracion_anios y serie_maxima reales
// (1=EPIS '27' y 2=EPAE '07' ya están en 0001_seed_unsch.sql; el prefijo '25' queda sin asignar en la referencia oficial)
const ESCUELAS_EXTRA = [
  // FIMGC (1)
  { id: 3, facId: 1, codigo: 'EPIM', codNum: '15', nombre: 'Escuela Profesional de Ingeniería de Minas', prefijo: 'MI', anios: 5, maxSerie: 500 },
  { id: 4, facId: 1, codigo: 'EPIC', codNum: '16', nombre: 'Escuela Profesional de Ingeniería Civil', prefijo: 'IC', anios: 5, maxSerie: 500 },
  { id: 5, facId: 1, codigo: 'EPCFM', codNum: '26', nombre: 'Escuela Profesional de Ciencias Físico-Matemáticas', prefijo: 'FM', anios: 5, maxSerie: 500 },
  { id: 6, facId: 1, codigo: 'EPARQ', codNum: '30', nombre: 'Escuela Profesional de Arquitectura', prefijo: 'AR', anios: 5, maxSerie: 500 },
  // FCEAC (2)
  { id: 7, facId: 2, codigo: 'EPCA', codNum: '08', nombre: 'Escuela Profesional de Contabilidad y Auditoría', prefijo: 'CO', anios: 5, maxSerie: 500 },
  { id: 8, facId: 2, codigo: 'EPEC', codNum: '09', nombre: 'Escuela Profesional de Economía', prefijo: 'EC', anios: 5, maxSerie: 500 },
  // FCA (3)
  { id: 9, facId: 3, codigo: 'EPAG', codNum: '01', nombre: 'Escuela Profesional de Agronomía', prefijo: 'AG', anios: 5, maxSerie: 500 },
  { id: 10, facId: 3, codigo: 'EPIA', codNum: '21', nombre: 'Escuela Profesional de Ingeniería Agrícola', prefijo: 'IA', anios: 5, maxSerie: 500 },
  { id: 11, facId: 3, codigo: 'EPMV', codNum: '24', nombre: 'Escuela Profesional de Medicina Veterinaria', prefijo: 'MV', anios: 6, maxSerie: 600 },
  { id: 12, facId: 3, codigo: 'EPIAF', codNum: '28', nombre: 'Escuela Profesional de Ingeniería Agroforestal', prefijo: 'AF', anios: 5, maxSerie: 500 },
  // FCB (4)
  { id: 13, facId: 4, codigo: 'EPBI', codNum: '02', nombre: 'Escuela Profesional de Biología', prefijo: 'BI', anios: 5, maxSerie: 500 },
  // FCE (5)
  { id: 14, facId: 5, codigo: 'EPEI', codNum: '03', nombre: 'Escuela Profesional de Educación Inicial', prefijo: 'EI', anios: 5, maxSerie: 500 },
  { id: 15, facId: 5, codigo: 'EPEP', codNum: '04', nombre: 'Escuela Profesional de Educación Primaria', prefijo: 'EP', anios: 5, maxSerie: 500 },
  { id: 16, facId: 5, codigo: 'EPES', codNum: '05', nombre: 'Escuela Profesional de Educación Secundaria', prefijo: 'ES', anios: 5, maxSerie: 500 },
  { id: 17, facId: 5, codigo: 'EPEF', codNum: '06', nombre: 'Escuela Profesional de Educación Física', prefijo: 'EF', anios: 5, maxSerie: 500 },
  // FCS (6)
  { id: 18, facId: 6, codigo: 'EPOB', codNum: '18', nombre: 'Escuela Profesional de Obstetricia', prefijo: 'OB', anios: 6, maxSerie: 600 },
  { id: 19, facId: 6, codigo: 'EPEN', codNum: '14', nombre: 'Escuela Profesional de Enfermería', prefijo: 'EN', anios: 5, maxSerie: 500 },
  { id: 20, facId: 6, codigo: 'EPFB', codNum: '20', nombre: 'Escuela Profesional de Farmacia y Bioquímica', prefijo: 'FB', anios: 6, maxSerie: 600 },
  { id: 21, facId: 6, codigo: 'EPMH', codNum: '29', nombre: 'Escuela Profesional de Medicina Humana', prefijo: 'MH', anios: 7, maxSerie: 700 },
  { id: 22, facId: 6, codigo: 'EPPS', codNum: '31', nombre: 'Escuela Profesional de Psicología', prefijo: 'PS', anios: 5, maxSerie: 500 },
  // FCSOC (7)
  { id: 23, facId: 7, codigo: 'EPAS', codNum: '10', nombre: 'Escuela Profesional de Antropología Social', prefijo: 'AS', anios: 5, maxSerie: 500 },
  { id: 24, facId: 7, codigo: 'EPAH', codNum: '11', nombre: 'Escuela Profesional de Arqueología e Historia', prefijo: 'AH', anios: 5, maxSerie: 500 },
  { id: 25, facId: 7, codigo: 'EPTS', codNum: '12', nombre: 'Escuela Profesional de Trabajo Social', prefijo: 'TS', anios: 5, maxSerie: 500 },
  { id: 26, facId: 7, codigo: 'EPCC', codNum: '23', nombre: 'Escuela Profesional de Ciencias de la Comunicación', prefijo: 'CC', anios: 5, maxSerie: 500 },
  // FDCP (8)
  { id: 27, facId: 8, codigo: 'EPDE', codNum: '13', nombre: 'Escuela Profesional de Derecho', prefijo: 'DE', anios: 6, maxSerie: 600 },
  // FIQM (9)
  { id: 28, facId: 9, codigo: 'EPIQ', codNum: '17', nombre: 'Escuela Profesional de Ingeniería Química', prefijo: 'IQ', anios: 5, maxSerie: 500 },
  { id: 29, facId: 9, codigo: 'EPIIA', codNum: '19', nombre: 'Escuela Profesional de Ingeniería en Industrias Alimentarias', prefijo: 'II', anios: 5, maxSerie: 500 },
  { id: 30, facId: 9, codigo: 'EPIAI', codNum: '22', nombre: 'Escuela Profesional de Ingeniería Agroindustrial', prefijo: 'AI', anios: 5, maxSerie: 500 },
  { id: 31, facId: 9, codigo: 'EPIAM', codNum: '32', nombre: 'Escuela Profesional de Ingeniería Ambiental', prefijo: 'AM', anios: 5, maxSerie: 500 },
];

// Mapeo exacto de los 39 encabezados `### N.` del markdown oficial
const PLAN_MAPPING = {
  1:  { escId: 28, escCod: 'EPIQ',  progId: 28, progCod: 'P-EPIQ',      progNom: 'Ingeniería Química', grado: 'Ingeniero Químico', planId: 28, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  2:  { escId: 29, escCod: 'EPIIA', progId: 29, progCod: 'P-EPIIA',     progNom: 'Ingeniería en Industrias Alimentarias', grado: 'Ingeniero en Industrias Alimentarias', planId: 29, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  3:  { escId: 30, escCod: 'EPIAI', progId: 30, progCod: 'P-EPIAI',     progNom: 'Ingeniería Agroindustrial', grado: 'Ingeniero Agroindustrial', planId: 30, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  4:  { escId: 31, escCod: 'EPIAM', progId: 31, progCod: 'P-EPIAM',     progNom: 'Ingeniería Ambiental', grado: 'Ingeniero Ambiental', planId: 31, planCod: '2026', anio: 2026, maxSerie: 500, seeded: false },
  5:  { escId: 25, escCod: 'EPTS',  progId: 25, progCod: 'P-EPTS',      progNom: 'Trabajo Social', grado: 'Licenciado en Trabajo Social', planId: 25, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  6:  { escId: 23, escCod: 'EPAS',  progId: 23, progCod: 'P-EPAS',      progNom: 'Antropología Social', grado: 'Licenciado en Antropología Social', planId: 23, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  7:  { escId: 26, escCod: 'EPCC',  progId: 26, progCod: 'P-EPCC',      progNom: 'Ciencias de la Comunicación', grado: 'Licenciado en Ciencias de la Comunicación', planId: 26, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  8:  { escId: 24, escCod: 'EPAH',  progId: 24, progCod: 'P-EPAH-ARQ',  progNom: 'Arqueología e Historia (Arqueología)', grado: 'Licenciado en Arqueología', planId: 24, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  9:  { escId: 24, escCod: 'EPAH',  progId: 32, progCod: 'P-EPAH-HIS',  progNom: 'Arqueología e Historia (Historia)', grado: 'Licenciado en Historia', planId: 32, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  10: { escId: 3,  escCod: 'EPIM',  progId: 3,  progCod: 'P-EPIM',      progNom: 'Ingeniería de Minas', grado: 'Ingeniero de Minas', planId: 3, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  11: { escId: 4,  escCod: 'EPIC',  progId: 4,  progCod: 'P-EPIC',      progNom: 'Ingeniería Civil', grado: 'Ingeniero Civil', planId: 4, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  12: { escId: 1,  escCod: 'EPIS',  progId: 1,  progCod: 'P-EPIS',      progNom: 'Ingeniería de Sistemas', grado: 'Ingeniero de Sistemas', planId: 1, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: true },
  13: { escId: 6,  escCod: 'EPARQ', progId: 6,  progCod: 'P-EPARQ',     progNom: 'Arquitectura', grado: 'Arquitecto', planId: 6, planCod: '2026', anio: 2026, maxSerie: 500, seeded: false },
  14: { escId: 5,  escCod: 'EPCFM', progId: 5,  progCod: 'P-EPCFM-FIS', progNom: 'Ciencias Físico-Matemáticas (Física)', grado: 'Licenciado en Física', planId: 5, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  15: { escId: 5,  escCod: 'EPCFM', progId: 33, progCod: 'P-EPCFM-MAT', progNom: 'Ciencias Físico-Matemáticas (Matemática)', grado: 'Licenciado en Matemática', planId: 33, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  16: { escId: 5,  escCod: 'EPCFM', progId: 34, progCod: 'P-EPCFM-EST', progNom: 'Ciencias Físico-Matemáticas (Estadística)', grado: 'Licenciado en Estadística', planId: 34, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  17: { escId: 13, escCod: 'EPBI',  progId: 13, progCod: 'P-EPBI-MIC',  progNom: 'Biología (Microbiología)', grado: 'Biólogo Microbiólogo', planId: 13, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  18: { escId: 13, escCod: 'EPBI',  progId: 35, progCod: 'P-EPBI-BIO',  progNom: 'Biología (Biotecnología)', grado: 'Biólogo Biotecnólogo', planId: 35, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  19: { escId: 13, escCod: 'EPBI',  progId: 36, progCod: 'P-EPBI-ECO',  progNom: 'Biología (Ecología y Recursos Naturales)', grado: 'Biólogo Ecólogo', planId: 36, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  20: { escId: 14, escCod: 'EPEI',  progId: 14, progCod: 'P-EPEI',      progNom: 'Educación Inicial', grado: 'Licenciado en Educación Inicial', planId: 14, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  21: { escId: 15, escCod: 'EPEP',  progId: 15, progCod: 'P-EPEP',      progNom: 'Educación Primaria', grado: 'Licenciado en Educación Primaria', planId: 15, planCod: '2018', anio: 2018, maxSerie: 500, seeded: false },
  22: { escId: 16, escCod: 'EPES',  progId: 16, progCod: 'P-EPES-LEL',  progNom: 'Educación Secundaria (Lengua Española y Literatura)', grado: 'Licenciado en Educación Secundaria', planId: 16, planCod: '2018', anio: 2018, maxSerie: 500, seeded: false },
  23: { escId: 16, escCod: 'EPES',  progId: 37, progCod: 'P-EPES-MFI',  progNom: 'Educación Secundaria (Matemática, Física e Informática)', grado: 'Licenciado en Educación Secundaria', planId: 37, planCod: '2018', anio: 2018, maxSerie: 500, seeded: false },
  24: { escId: 16, escCod: 'EPES',  progId: 38, progCod: 'P-EPES-ILE',  progNom: 'Educación Secundaria (Inglés y Lengua Española)', grado: 'Licenciado en Educación Secundaria', planId: 38, planCod: '2018', anio: 2018, maxSerie: 500, seeded: false },
  25: { escId: 16, escCod: 'EPES',  progId: 39, progCod: 'P-EPES-CSF',  progNom: 'Educación Secundaria (Ciencias Sociales y Filosofía)', grado: 'Licenciado en Educación Secundaria', planId: 39, planCod: '2018', anio: 2018, maxSerie: 500, seeded: false },
  26: { escId: 17, escCod: 'EPEF',  progId: 17, progCod: 'P-EPEF',      progNom: 'Educación Física', grado: 'Licenciado en Educación Física', planId: 17, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  27: { escId: 9,  escCod: 'EPAG',  progId: 9,  progCod: 'P-EPAG',      progNom: 'Agronomía', grado: 'Ingeniero Agrónomo', planId: 9, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  28: { escId: 10, escCod: 'EPIA',  progId: 10, progCod: 'P-EPIA',      progNom: 'Ingeniería Agrícola', grado: 'Ingeniero Agrícola', planId: 10, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  29: { escId: 11, escCod: 'EPMV',  progId: 11, progCod: 'P-EPMV',      progNom: 'Medicina Veterinaria', grado: 'Médico Veterinario', planId: 11, planCod: '2018-R', anio: 2018, maxSerie: 600, seeded: false },
  30: { escId: 12, escCod: 'EPIAF', progId: 12, progCod: 'P-EPIAF',     progNom: 'Ingeniería Agroforestal', grado: 'Ingeniero Agroforestal', planId: 12, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  31: { escId: 27, escCod: 'EPDE',  progId: 27, progCod: 'P-EPDE',      progNom: 'Derecho', grado: 'Abogado', planId: 27, planCod: '2018', anio: 2018, maxSerie: 600, seeded: false },
  32: { escId: 18, escCod: 'EPOB',  progId: 18, progCod: 'P-EPOB',      progNom: 'Obstetricia', grado: 'Obstetra', planId: 18, planCod: '2018-R', anio: 2018, maxSerie: 600, seeded: false },
  33: { escId: 19, escCod: 'EPEN',  progId: 19, progCod: 'P-EPEN',      progNom: 'Enfermería', grado: 'Licenciado en Enfermería', planId: 19, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  34: { escId: 20, escCod: 'EPFB',  progId: 20, progCod: 'P-EPFB',      progNom: 'Farmacia y Bioquímica', grado: 'Químico Farmacéutico', planId: 20, planCod: '2018-R', anio: 2018, maxSerie: 600, seeded: false },
  35: { escId: 21, escCod: 'EPMH',  progId: 21, progCod: 'P-EPMH',      progNom: 'Medicina Humana', grado: 'Médico Cirujano', planId: 21, planCod: '2018-R', anio: 2018, maxSerie: 700, regCreds: 24, excCreds: 28, seeded: false },
  36: { escId: 22, escCod: 'EPPS',  progId: 22, progCod: 'P-EPPS',      progNom: 'Psicología', grado: 'Psicólogo', planId: 22, planCod: '2026', anio: 2026, maxSerie: 500, seeded: false },
  37: { escId: 2,  escCod: 'EPAE',  progId: 2,  progCod: 'P-EPAE',      progNom: 'Administración de Empresas', grado: 'Licenciado en Administración', planId: 2, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: true },
  38: { escId: 7,  escCod: 'EPCA',  progId: 7,  progCod: 'P-EPCA',      progNom: 'Contabilidad y Auditoría', grado: 'Contador Público', planId: 7, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
  39: { escId: 8,  escCod: 'EPEC',  progId: 8,  progCod: 'P-EPEC',      progNom: 'Economía', grado: 'Economista', planId: 8, planCod: '2018-R', anio: 2018, maxSerie: 500, seeded: false },
};

// Cursos base existentes en 0001_seed_unsch.sql.
const PRE_EXISTING_COURSES = [
  { id: 13, codigo: 'AD-201' },
  { id: 14, codigo: 'AD-202' },
];

const SCHOOL_METADATA = new Map([
  [1, { id: 1, facId: 1, codigo: 'EPIS', nombre: 'Escuela Profesional de Ingeniería de Sistemas', prefijo: 'IS', anios: 5, maxSerie: 500 }],
  [2, { id: 2, facId: 2, codigo: 'EPAE', nombre: 'Escuela Profesional de Administración de Empresas', prefijo: 'AD', anios: 5, maxSerie: 500 }],
  ...ESCUELAS_EXTRA.map((e) => [e.id, e]),
]);

function sqlStr(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function seriesToCycle(serie, paridad) {
  return (serie / 100 - 1) * 2 + (paridad === 'IMPAR' ? 1 : 2);
}

function normalizeCourseCode(rawCode, planNumber, name, itemIdx) {
  const c = rawCode.trim().toUpperCase();
  if (c === 'ELECTIVO' || c === 'ELECTIVA') return null;

  if (c === 'PS-561*') return 'PS-561E';
  if (c === 'IEN') return 'AI-IEN';
  if (c === 'PP1') return 'AI-PP1';
  if (c === 'PP2') return 'AI-PP2';
  if (c === 'AEA') return 'AI-AEA';
  if (c === 'RSU') return 'MI-RSU';
  if (c === 'PPP') return 'MI-PPP';
  if (c === 'AEIA') return 'IA-AEI';
  if (c === 'INBQ') return 'IA-INQ';
  if (c === 'IDIOMA') return 'EF-ID2';
  if (c === 'IN-382/QE-382') return 'EF-ID1';
  if (c === 'IN-482/QE-482') return 'EF-ID3';
  if (c === 'IN-582/QE-582') return 'EF-ID4';
  if (c === 'IN-281/QE-281') return 'MV-ID1';
  if (c === 'IN-380/QE-380') return 'MV-ID2';

  if (c === 'S/S') {
    const lower = name.toLowerCase();
    if (planNumber === 7) return lower.includes('servicio') ? 'CC-SSU' : 'CC-PPP';
    if (planNumber === 12) return lower.includes('servicio') ? 'IS-SSU' : 'IS-PPP';
    return `SS-${planNumber}-${itemIdx}`;
  }

  const compactMatch = c.match(/^([A-Z]{2,4})(\d{3})$/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}`;
  }

  return c;
}

function parseCredits(rawCredits) {
  const c = rawCredits.trim().toUpperCase();
  if (c === 'S/C' || c === 'REQ.') return 0;
  const parsed = Number.parseFloat(c);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
    throw new Error(`Créditos fuera de rango: "${rawCredits}"`);
  }
  return Math.round(parsed);
}

function readParity(label) {
  const value = label.toUpperCase();
  return value === 'II' || value === 'PAR' ? 'PAR' : 'IMPAR';
}

function readSeriesBlock(label) {
  const match = label.match(/^(?:Serie|Semestre)\s+([1-7]00)[\s-]+(Impar|Par|II?)\b/i);
  return match ? { serie: Number(match[1]), paridad: readParity(match[2]) } : null;
}

const romanCycles = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV'];

function inferCoursePlacement(blockHeader, rawName, normCode, maxSerie, electiveSlots) {
  const block = readSeriesBlock(blockHeader);
  const elective = /\belectiv[oa]s?\b/i.test(blockHeader) || Boolean(block && /\belectiv[oa]\b/i.test(rawName));
  const tipo = elective ? 'ELECTIVO' : 'OBLIGATORIO';
  const explicit = rawName.match(/\(([1-7]00)[\s-]+(Impar|Par|II?)\)\s*$/i);
  const roman = rawName.match(/\((?:[^()]*?[-–]\s*)?([IVX]+)\)\s*$/i);
  const cycle = roman ? romanCycles.indexOf(roman[1].toUpperCase()) + 1 : 0;
  const parityLabel = rawName.match(/\((Impar|Par)\)\s*$/i);
  const digits = normCode.match(/(\d{3})[A-Z*]?$/)?.[1];
  const codeSeries = digits && /^[1-7]/.test(digits) ? Number(digits[0]) * 100 : null;
  const codeParity = digits ? (Number(digits[2]) % 2 === 0 ? 'PAR' : 'IMPAR') : null;
  const declaredSeries = blockHeader.match(/\ben serie\s+([1-7]00)\b/i);
  const matchingSlots = elective ? electiveSlots.filter((slot) => slot.paridad === codeParity) : [];
  const uniqueSlot = matchingSlots.length === 1 ? matchingSlots[0] : matchingSlots.find((slot) => slot.serie === codeSeries);

  let known = block;
  if (!known && explicit) known = { serie: Number(explicit[1]), paridad: readParity(explicit[2]) };
  if (!known && cycle) known = { serie: Math.ceil(cycle / 2) * 100, paridad: cycle % 2 === 0 ? 'PAR' : 'IMPAR' };
  if (!known && parityLabel && codeSeries) known = { serie: codeSeries, paridad: readParity(parityLabel[1]) };
  if (!known && declaredSeries && codeParity) known = { serie: Number(declaredSeries[1]), paridad: codeParity };
  if (!known && elective && digits?.startsWith('8') && uniqueSlot) known = uniqueSlot;
  if (known && known.serie > maxSerie) {
    throw new Error(`La serie ${known.serie} de ${normCode} supera la serie máxima del plan (${maxSerie}).`);
  }

  // La ubicación provisional se conserva para compatibilidad con el esquema.
  // El catálogo publicado solo utiliza filas con ubicación confirmada.
  const fallbackSeries = codeSeries ?? (digits?.startsWith('84') ? 400 : 500);
  const serie = known?.serie ?? Math.min(fallbackSeries, maxSerie);
  const paridad = known?.paridad ?? codeParity ?? 'IMPAR';
  return { serie, paridad, ciclo: seriesToCycle(serie, paridad), tipo, ubicacionConfirmada: Boolean(known) };
}

function estimateHours(creditos) {
  if (creditos === 0) return { ht: 0, hp: 2, hl: 0 };
  if (creditos >= 6) return { ht: 2, hp: Math.max(2, creditos * 2 - 4), hl: 0 };
  const ht = Math.max(1, Math.ceil(creditos / 2));
  const hp = Math.max(0, creditos - ht);
  return { ht, hp, hl: 0 };
}

function formatInsertChunks(header, rows, chunkSize = 200) {
  const chunks = [];
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    chunks.push(`${header}\n${slice.join(',\n')};`);
  }
  return chunks.join('\n\n');
}

const GENERAL_STUDIES_PREFIXES = new Set(['LE', 'MD', 'BI', 'MA', 'FI', 'CS', 'HI', 'AD', 'PS']);

function inferAreaCurricular(serie, codigo) {
  const prefix = codigo.split('-')[0];
  if (serie === 100 && GENERAL_STUDIES_PREFIXES.has(prefix)) {
    return 'Estudios generales';
  }
  if (serie <= 200) return 'Estudios específicos';
  return 'Estudios de especialidad';
}

/**
 * Parsea un archivo Markdown detallado de plan de estudios oficial UNSCH
 * con encabezados `### Serie 100 — Impar (Ciclo I)` y tablas:
 * | Sigla | Asignatura | Créditos | Tipo | Área curricular | Prerrequisitos |
 */
function parseDetailedPlanMarkdown(filePath, maxSerie) {
  const raw = readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  let creditosGrado = null;
  const gradoMatch = raw.match(/Total mínimo para el grado de bachiller:\*\*\s*(\d+)\s*créditos/i);
  if (gradoMatch) {
    creditosGrado = Number(gradoMatch[1]);
  }

  let currentSerie = null;
  let currentParidad = null;
  const items = [];

  for (const line of lines) {
    const headerMatch = line.match(/^###\s+Serie\s+([1-7]00)\s+[—–-]\s+(Impar|Par)\b/i);
    if (headerMatch) {
      currentSerie = Number(headerMatch[1]);
      if (currentSerie > maxSerie) throw new Error(`Serie fuera del plan en ${filePath}: ${currentSerie}`);
      currentParidad = headerMatch[2].toUpperCase() === 'PAR' ? 'PAR' : 'IMPAR';
      continue;
    }

    // Detener lectura de asignaturas cuando empiezan secciones de resumen
    if (/^##\s+(Resumen de Créditos|Asignaturas Electivas|Requisitos de Grado)/i.test(line)) {
      currentSerie = null;
      currentParidad = null;
      continue;
    }

    if (currentSerie && currentParidad && line.startsWith('| **')) {
      const cols = line.split('|').map((c) => c.trim());
      // cols: ['', '**LE-181**', 'Comunicación Oral y Escrita', '3', 'Obligatorio', 'Estudios generales', 'Ninguno', '']
      if (cols.length < 7) continue;

      const codigo = cols[1].replace(/\*\*/g, '').trim().toUpperCase();
      const nombre = cols[2].replace(/\s+/g, ' ').trim();
      const creditos = parseCredits(cols[3]);
      const rawTipo = cols[4];
      const areaCurricular = cols[5].replace(/\s+/g, ' ').trim() || inferAreaCurricular(currentSerie, codigo);
      const rawPrereq = cols[6];

      const tipo = /electiv/i.test(rawTipo) ? 'ELECTIVO' : 'OBLIGATORIO';
      const esNoExonerable = /no\s+exonerable/i.test(rawTipo) ? 1 : 0;

      let creditosRequisito = 0;
      const credReqMatch = rawPrereq.match(/(?:>=|≥|>0)\s*(\d+)\s*cr[eé]ditos/i);
      if (credReqMatch) {
        creditosRequisito = Number(credReqMatch[1]);
      }

      const prereqCodigos = [];
      if (!/^ninguno$/i.test(rawPrereq.trim())) {
        const codeMatches = rawPrereq.matchAll(/\b([A-Z]{2,4}-\d{3}[A-Z]?)\b/g);
        for (const cm of codeMatches) {
          const pc = cm[1].toUpperCase();
          if (pc !== codigo && !prereqCodigos.includes(pc)) {
            prereqCodigos.push(pc);
          }
        }
      }

      items.push({
        codigo,
        nombre,
        creditos,
        serie: currentSerie,
        paridad: currentParidad,
        ciclo: seriesToCycle(currentSerie, currentParidad),
        tipo,
        areaCurricular,
        esNoExonerable,
        creditosRequisito,
        prereqCodigos,
      });
    }
  }

  return { creditosGrado, items };
}

function generate() {
  const md = readFileSync(SOURCE_MD, 'utf8');
  const lines = md.split(/\r?\n/);

  const parsedPlans = [];
  let curPlan = null;

  for (const line of lines) {
    if (line.startsWith('### ')) {
      const m = line.match(/^###\s+(\d+)\.\s+(.+)$/);
      if (!m) continue;
      const planNum = Number(m[1]);
      curPlan = { planNum, title: m[2].trim(), rows: [] };
      parsedPlans.push(curPlan);
    } else if (curPlan && line.startsWith('| **')) {
      const cols = line.split('|').map((c) => c.trim());
      if (cols.length >= 4) {
        curPlan.rows.push({ block: cols[1].replace(/\*\*/g, ''), rawItems: cols[3] });
      }
    }
  }

  if (parsedPlans.length !== 39) {
    throw new Error(`Se esperaban 39 planes en ${SOURCE_MD}, pero se encontraron ${parsedPlans.length}.`);
  }

  const courseRegistry = new Map();
  for (const existing of PRE_EXISTING_COURSES) {
    courseRegistry.set(existing.codigo, { id: existing.id, existing: true });
  }
  let nextCourseId = 101;

  const newCourses = [];
  const planCourses = [];
  const planPrereqLinks = [];
  const planDegreeUpdates = [];
  let nextPlanCourseId = 101;
  let totalParsedItems = 0;
  let skippedPlaceholders = 0;

  for (const plan of parsedPlans) {
    const meta = PLAN_MAPPING[plan.planNum];
    if (!meta) throw new Error(`Falta mapeo para plan #${plan.planNum}`);

    const seenInPlan = new Set();
    const overridePath = DETAILED_PLAN_OVERRIDES[plan.planNum];

    if (overridePath && existsSync(overridePath)) {
      const detailed = parseDetailedPlanMarkdown(overridePath, meta.maxSerie);
      if (detailed.creditosGrado) {
        planDegreeUpdates.push({ planId: meta.planId, creditosGrado: detailed.creditosGrado });
      }
      const planCourseIdByCode = new Map();
      const namesInPlan = new Map();

      for (const item of detailed.items) {
        totalParsedItems++;
        if (seenInPlan.has(item.codigo)) {
          throw new Error(`Colisión inesperada de código ${item.codigo} dentro del plan detallado #${plan.planNum}`);
        }
        seenInPlan.add(item.codigo);
        const normalizedName = item.nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const previousCode = namesInPlan.get(normalizedName);
        if (previousCode) {
          throw new Error(`Asignatura repetida en el plan #${plan.planNum}: ${previousCode} y ${item.codigo} (${item.nombre}).`);
        }
        namesInPlan.set(normalizedName, item.codigo);

        let reg = courseRegistry.get(item.codigo);
        if (!reg) {
          const cid = nextCourseId++;
          const hrs = estimateHours(item.creditos);
          reg = { id: cid, existing: false };
          courseRegistry.set(item.codigo, reg);
          newCourses.push({
            id: cid,
            codigo: item.codigo,
            nombre: item.nombre,
            ht: hrs.ht,
            hp: hrs.hp,
            hl: hrs.hl,
          });
        }

        const pcId = nextPlanCourseId++;
        planCourseIdByCode.set(item.codigo, { pcId, cursoId: reg.id });
        planCourses.push({
          id: pcId,
          planId: meta.planId,
          escId: meta.escId,
          cursoId: reg.id,
          codigo: item.codigo,
          nombreAsignatura: item.nombre,
          ciclo: item.ciclo,
          serie: item.serie,
          paridad: item.paridad,
          creditos: item.creditos,
          tipo: item.tipo,
          areaCurricular: item.areaCurricular,
          esNoExonerable: item.esNoExonerable,
          creditosRequisito: item.creditosRequisito,
          ubicacionConfirmada: true,
        });
      }

      for (const item of detailed.items) {
        const target = planCourseIdByCode.get(item.codigo);
        for (const reqCode of item.prereqCodigos) {
          const reqEntry = planCourseIdByCode.get(reqCode);
          if (!reqEntry) {
            throw new Error(`El prerrequisito ${reqCode} de ${item.codigo} no existe en el plan #${plan.planNum}.`);
          }
          planPrereqLinks.push({
            planCursoId: target.pcId,
            cursoRequisitoId: reqEntry.cursoId,
            notaMinima: 11.0,
          });
        }
      }
      continue;
    }

    const electiveSlots = plan.rows.flatMap((row) => {
      const block = readSeriesBlock(row.block);
      return block && /\*\*Electiv[oa]\*\*/i.test(row.rawItems) ? [block] : [];
    });
    for (const row of plan.rows) {
      const parts = row.rawItems.split(/<br>/i);
      let itemIdx = 0;
      for (const rawPart of parts) {
        itemIdx++;
        const pt = rawPart.trim();
        if (!pt) continue;

        const match = pt.match(/^\*\*(.+?)\*\*\s*[–-]\s*(.+)\s*\(([^()]+)\)\s*$/);
        if (!match) {
          throw new Error(`Formato no reconocido en Plan ${plan.planNum}: ${pt}`);
        }
        totalParsedItems++;

        const rawCode = match[1].trim();
        const rawName = match[2].trim();
        const rawCred = match[3].trim();

        const normCode = normalizeCourseCode(rawCode, plan.planNum, rawName, itemIdx);
        if (!normCode) {
          skippedPlaceholders++;
          continue;
        }

        const creditos = parseCredits(rawCred);
        const placement = inferCoursePlacement(row.block, rawName, normCode, meta.maxSerie, electiveSlots);
        const sourceCode = rawCode.toUpperCase();
        const hasSourceAlias = normCode !== sourceCode && normCode.replace('-', '') !== sourceCode;

        // Limpiar etiquetas de ubicación entre paréntesis al final de electivos cuando ya están en serie/paridad si se desea,
        // preservando el nombre oficial legible.
        const cleanName = rawName.replace(/\s+/g, ' ').trim();

        if (seenInPlan.has(normCode)) {
          throw new Error(`Colisión inesperada de código ${normCode} dentro de Plan ${plan.planNum}`);
        }
        seenInPlan.add(normCode);

        let reg = courseRegistry.get(normCode);
        if (!reg) {
          const cid = nextCourseId++;
          const hrs = estimateHours(creditos);
          reg = { id: cid, existing: false };
          courseRegistry.set(normCode, reg);
          newCourses.push({
            id: cid,
            codigo: normCode,
            nombre: cleanName,
            ht: hrs.ht,
            hp: hrs.hp,
            hl: hrs.hl,
          });
        }

        planCourses.push({
          id: nextPlanCourseId++,
          planId: meta.planId,
          escId: meta.escId,
          cursoId: reg.id,
          codigo: normCode,
          nombreAsignatura: cleanName,
          ciclo: placement.ciclo,
          serie: placement.serie,
          paridad: placement.paridad,
          creditos,
          tipo: placement.tipo,
          areaCurricular: inferAreaCurricular(placement.serie, normCode),
          esNoExonerable: 0,
          creditosRequisito: 0,
          ubicacionConfirmada: placement.ubicacionConfirmada,
          siglaFuente: hasSourceAlias ? sourceCode : null,
        });
      }
    }
  }

  // Generar secciones activas representativas para el periodo 2025-I (periodo_id = 2)
  // Cubriendo todas las series permitidas (100..serieMaxima) de cada una de las 31 escuelas
  const SECTION_SLOTS = [
    [
      { dia: 'LUNES', hi: '08:00', hf: '10:00', tipo: 'TEORIA' },
      { dia: 'MIERCOLES', hi: '08:00', hf: '10:00', tipo: 'PRACTICA' },
    ],
    [
      { dia: 'MARTES', hi: '08:00', hf: '10:00', tipo: 'TEORIA' },
      { dia: 'JUEVES', hi: '08:00', hf: '10:00', tipo: 'LABORATORIO' },
    ],
    [
      { dia: 'LUNES', hi: '10:00', hf: '12:00', tipo: 'TEORIA' },
      { dia: 'MIERCOLES', hi: '10:00', hf: '12:00', tipo: 'PRACTICA' },
    ],
    [
      { dia: 'MARTES', hi: '10:00', hf: '12:00', tipo: 'TEORIA' },
      { dia: 'JUEVES', hi: '10:00', hf: '12:00', tipo: 'TALLER' },
    ],
    [
      { dia: 'VIERNES', hi: '08:00', hf: '10:00', tipo: 'TEORIA' },
      { dia: 'VIERNES', hi: '14:00', hf: '16:00', tipo: 'PRACTICA' },
    ],
    [
      { dia: 'MARTES', hi: '15:00', hf: '17:00', tipo: 'TEORIA' },
      { dia: 'JUEVES', hi: '15:00', hf: '17:00', tipo: 'PRACTICA' },
    ],
    [
      { dia: 'SABADO', hi: '08:00', hf: '12:00', tipo: 'TALLER' },
    ],
  ];

  const DOCENTES_POOL = [
    'Dr. Hugo Huamaní Quispe',
    'Mg. Carmen Palomino Ayala',
    'Dr. César Bellido Gutiérrez',
    'Ing. Rosa Flores Cárdenas',
    'Mg. Wilfredo Castro Mendoza',
    'Dra. Silvia Pariona Rojas',
    'Dr. Raúl Paredes Luján',
    'Mg. Marisol Tineo Sulca',
    'Dr. Javier Alarcón Bautista',
    'Mg. Gladys Oré Quispe',
    'Dr. Alfredo Cárdenas Prado',
    'Mg. Nancy Vega Ramírez',
  ];

  const planCoursesByPlan = new Map();
  for (const pc of planCourses) {
    const arr = planCoursesByPlan.get(pc.planId) ?? [];
    arr.push(pc);
    planCoursesByPlan.set(pc.planId, arr);
  }

  // Generar secciones activas representativas para el periodo 2025-I (periodo_id = 2)
  // Cubriendo todas las series permitidas (100..serieMaxima) de las 31 escuelas y los 39 planes/especialidades
  const usedCourseInSchool = new Set([
    '2:13', '2:14',
  ]);
  const sections = [];
  const horarios = [];
  let nextSecId = 201;
  let nextHorarioId = 201;
  const allPlansMeta = Object.values(PLAN_MAPPING).sort((a, b) => a.planId - b.planId);

  for (const planMeta of allPlansMeta) {
    const school = SCHOOL_METADATA.get(planMeta.escId);
    const coursesOfPlan = planCoursesByPlan.get(planMeta.planId) ?? [];
    const seriesList = [100, 200, 300, 400, 500, 600, 700].filter((s) => s <= school.maxSerie);
    const isSecondarySpecialty = planMeta.planId > 31;

    for (let sIdx = 0; sIdx < seriesList.length; sIdx++) {
      const serie = seriesList[sIdx];
      // La semilla de demostración de EPIS carga las secciones de las series 300 y 400.
      if (planMeta.escId === 1 && (serie === 300 || serie === 400)) continue;
      // En especialidades secundarias (planes 32..39), abrir secciones en series de especialidad (300..500)
      if (isSecondarySpecialty && serie < 300) continue;

      const candidates = coursesOfPlan.filter(
        (c) => c.serie === serie && !usedCourseInSchool.has(`${planMeta.escId}:${c.cursoId}`),
      );
      if (candidates.length === 0) continue;

      // Preferir curso propio de la escuela (cuyo prefijo coincida) sobre Estudios Generales
      const preferred =
        candidates.find((c) => c.codigo.startsWith(`${school.prefijo}-`)) ??
        candidates[candidates.length - 1] ??
        candidates[0];

      usedCourseInSchool.add(`${planMeta.escId}:${preferred.cursoId}`);

      const secId = nextSecId++;
      const docente = DOCENTES_POOL[(planMeta.planId * 7 + sIdx) % DOCENTES_POOL.length];
      const aulaBase = `Pab. ${school.codigo} ${serie / 100}0${((sIdx + planMeta.planId) % 5) + 1}`;
      const ocupadas = 10 + ((planMeta.planId * 3 + sIdx * 5) % 15);

      sections.push({
        id: secId,
        cursoId: preferred.cursoId,
        periodoId: 2,
        escuelaId: planMeta.escId,
        codigoSeccion: 'A',
        docente,
        aula: aulaBase,
        capacidad: 35,
        ocupadas,
      });

      const slot = SECTION_SLOTS[(sIdx + (isSecondarySpecialty ? 2 : 0)) % SECTION_SLOTS.length];
      for (const blk of slot) {
        horarios.push({
          id: nextHorarioId++,
          seccionId: secId,
          dia: blk.dia,
          hi: blk.hi,
          hf: blk.hf,
          tipo: blk.tipo,
          aula: aulaBase,
        });
      }
    }
  }

  // Construcción del SQL final compatible con Cloudflare D1 (sin BEGIN / COMMIT)
  const parts = [];
  parts.push('-- Semilla 0002: Catálogo Oficial Íntegro UNSCH (9 Facultades, 31 Escuelas, 39 Planes, Series 100-700)');
  parts.push('-- Generado automáticamente desde planes_estudio_unsch_por_series.md mediante scripts/generate-curriculos-seed.mjs');
  parts.push('-- D1 administra la transacción de la carga.');
  parts.push('');

  parts.push('-- 1. Facultades restantes (3..9)');
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO facultades (id, codigo, nombre, activa) VALUES',
      FACULTADES_EXTRA.map((f) => `  (${f.id}, ${sqlStr(f.codigo)}, ${sqlStr(f.nombre)}, 1)`),
    ),
  );
  parts.push('');

  parts.push('-- 2. Escuelas Profesionales restantes (3..31) con codigo_numerico oficial UNSCH (01..32, 25 sin asignar)');
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO escuelas (id, facultad_id, codigo, codigo_numerico, nombre, prefijo_curso, duracion_anios, serie_maxima, activa) VALUES',
      ESCUELAS_EXTRA.map(
        (e) =>
          `  (${e.id}, ${e.facId}, ${sqlStr(e.codigo)}, ${sqlStr(e.codNum)}, ${sqlStr(e.nombre)}, ${sqlStr(e.prefijo)}, ${e.anios}, ${e.maxSerie}, 1)`,
      ),
    ),
  );
  parts.push('');

  const extraPrograms = Object.values(PLAN_MAPPING)
    .filter((m) => !m.seeded)
    .sort((a, b) => a.progId - b.progId);

  parts.push('-- 3. Programas y Especialidades Oficiales (3..39)');
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO programas (id, escuela_id, codigo, nombre, grado) VALUES',
      extraPrograms.map(
        (m) => `  (${m.progId}, ${m.escId}, ${sqlStr(m.progCod)}, ${sqlStr(m.progNom)}, ${sqlStr(m.grado)})`,
      ),
    ),
  );
  parts.push('');

  const codNumBySchoolId = new Map([
    [1, '27'],
    [2, '07'],
    ...ESCUELAS_EXTRA.map((e) => [e.id, e.codNum]),
  ]);

  const prefixRows = extraPrograms
    .map((m) => ({
      prefijo: codNumBySchoolId.get(m.escId),
      escId: m.escId,
      progId: m.progId,
      descripcion: m.progNom,
    }))
    .filter((p) => Boolean(p.prefijo));

  parts.push('-- 3b. Catalogo de Prefijos de Codigo Estudiantil UNSCH (incluye 11 compartido por Arqueologia e Historia; 25 sin asignar)');
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO prefijos_escuela (prefijo, escuela_id, programa_id, descripcion, activo) VALUES',
      prefixRows.map(
        (p) => `  (${sqlStr(p.prefijo)}, ${p.escId}, ${p.progId}, ${sqlStr(p.descripcion)}, 1)`,
      ),
    ),
  );
  parts.push('');

  parts.push('-- 4. Planes de Estudio Oficiales (3..39)');
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO planes_estudio (id, programa_id, codigo, anio, creditos_regulares, creditos_excelencia, creditos_minimos, activo) VALUES',
      extraPrograms.map(
        (m) =>
          `  (${m.planId}, ${m.progId}, ${sqlStr(m.planCod)}, ${m.anio}, ${m.regCreds ?? 22}, ${m.excCreds ?? 26}, 12, 1)`,
      ),
    ),
  );
  parts.push('');

  parts.push(`-- 5. Catálogo Único de Cursos Oficiales (${newCourses.length} cursos nuevos, id >= 101)`);
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO cursos (id, codigo, nombre, horas_teoria, horas_practica, horas_laboratorio, activo) VALUES',
      newCourses.map(
        (c) => `  (${c.id}, ${sqlStr(c.codigo)}, ${sqlStr(c.nombre)}, ${c.ht}, ${c.hp}, ${c.hl}, 1)`,
      ),
    ),
  );
  parts.push('');

  parts.push(`-- 6. Malla Curricular por Plan y Series (${planCourses.length} asignaturas en 39 planes)`);
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO plan_cursos (id, plan_id, curso_id, nombre_asignatura, ciclo, serie, paridad_semestre, creditos, tipo, area_curricular, es_no_exonerable, creditos_requisito) VALUES',
      planCourses.map(
        (pc) =>
          `  (${pc.id}, ${pc.planId}, ${pc.cursoId}, ${sqlStr(pc.nombreAsignatura)}, ${pc.ciclo}, ${pc.serie}, ${sqlStr(pc.paridad)}, ${pc.creditos}, ${sqlStr(pc.tipo)}, ${sqlStr(pc.areaCurricular)}, ${pc.esNoExonerable}, ${pc.creditosRequisito})`,
      ),
    ),
  );
  for (const pc of planCourses.filter((course) => !course.ubicacionConfirmada || course.siglaFuente)) {
    const expectedCode = sqlStr(pc.codigo);
    parts.push(
      `UPDATE plan_cursos SET ubicacion_confirmada = ${pc.ubicacionConfirmada ? 1 : 0}, sigla_fuente = ${pc.siglaFuente ? sqlStr(pc.siglaFuente) : 'NULL'}` +
      ` WHERE plan_id = ${pc.planId} AND curso_id = (SELECT id FROM cursos WHERE codigo = ${expectedCode});`,
    );
  }
  parts.push('');

  if (planDegreeUpdates.length > 0) {
    parts.push(`-- 6b. Actualizacion de creditos de grado para planes oficiales detallados`);
    for (const upd of planDegreeUpdates) {
      parts.push(
        `UPDATE planes_estudio SET creditos_grado = ${upd.creditosGrado}, creditos_ingles = 6, eventos_academicos_min = 5 WHERE id = ${upd.planId};`,
      );
    }
    parts.push('');
  }

  if (planPrereqLinks.length > 0) {
    parts.push(`-- 6c. Prerrequisitos Oficiales de Planes Detallados (${planPrereqLinks.length} vinculos)`);
    parts.push(
      formatInsertChunks(
        'INSERT OR IGNORE INTO prerrequisitos (plan_curso_id, curso_requisito_id, nota_minima) VALUES',
        planPrereqLinks.map((pr) => `  (${pr.planCursoId}, ${pr.cursoRequisitoId}, ${pr.notaMinima})`),
      ),
    );
    parts.push('');
  }

  parts.push(`-- 7. Secciones Ofertadas 2025-I por Escuela y Serie (${sections.length} secciones, id >= 201)`);
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO secciones (id, curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa) VALUES',
      sections.map(
        (s) =>
          `  (${s.id}, ${s.cursoId}, ${s.periodoId}, ${s.escuelaId}, ${sqlStr(s.codigoSeccion)}, ${sqlStr(s.docente)}, ${sqlStr(s.aula)}, ${s.capacidad}, ${s.ocupadas}, 1)`,
      ),
    ),
  );
  parts.push('');

  parts.push(`-- 8. Horarios por Sección (${horarios.length} bloques, id >= 201)`);
  parts.push(
    formatInsertChunks(
      'INSERT OR IGNORE INTO horarios (id, seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle) VALUES',
      horarios.map(
        (h) =>
          `  (${h.id}, ${h.seccionId}, ${sqlStr(h.dia)}, ${sqlStr(h.hi)}, ${sqlStr(h.hf)}, ${sqlStr(h.tipo)}, ${sqlStr(h.aula)})`,
      ),
    ),
  );
  parts.push('');

  parts.push('-- 9. Estudiantes Demo adicionales para cobertura de ceros iniciales (01 Agronomia) y prefijo compartido (11 Arqueologia)');
  parts.push(
    `INSERT OR IGNORE INTO usuarios (id, username, email, password_hash, rol, nombre_completo, activo) VALUES\n` +
      `  (6, '01220001', '01220001@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Rosa Sulca Ayala', 1),\n` +
      `  (7, '11220001', '11220001@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Diego Bautista Quispe', 1);`,
  );
  parts.push(
    `INSERT OR IGNORE INTO estudiantes (id, usuario_id, codigo_estudiante, dni, programa_id, plan_id, anio_ingreso, periodo_ingreso, ciclo_actual, serie_actual, promedio_ponderado, condicion_academica) VALUES\n` +
      `  (5, 6, '01220001', '75110001', 9,  9,  2022, '2022-I', 7, 400, 14.20, 'REGULAR'),\n` +
      `  (6, 7, '11220001', '75110002', 24, 24, 2022, '2022-I', 7, 400, 14.60, 'REGULAR');`,
  );
  parts.push(
    `INSERT OR IGNORE INTO perfil_academico_periodo (estudiante_id, periodo_id, plan_id, serie, ciclo, condicion_academica) VALUES\n` +
      `  (5, 2, 9,  400, 7, 'REGULAR'),\n` +
      `  (6, 2, 24, 400, 7, 'REGULAR');`,
  );
  parts.push(
    `INSERT OR IGNORE INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela) VALUES\n` +
      `  (5, 2, 'BN-2025-004001', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),\n` +
      `  (6, 2, 'BN-2025-004002', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY');`,
  );
  parts.push('');

  writeFileSync(TARGET_SQL, `${parts.join('\n')}`, 'utf8');

  console.log('Seed generado exitosamente:', TARGET_SQL);
  console.log(
    JSON.stringify({
      planesProcesados: parsedPlans.length,
      registrosLeidosMarkdown: totalParsedItems,
      placeholdersElectivosOmitidos: skippedPlaceholders,
      asignaturasConcretasInsertadas: planCourses.length,
      prerrequisitosDetalladosInsertados: planPrereqLinks.length,
      cursosNuevosUnicos: newCourses.length,
      seccionesGeneradas: sections.length,
      horariosGenerados: horarios.length,
    }),
  );
}

generate();
