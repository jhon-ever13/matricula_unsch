import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';
import type { EnrollmentFee, EnrollmentReceipt, OfferingSection } from '../../shared.ts';

type Preview = {
  estudiante: EnrollmentReceipt['estudiante'];
  periodoCodigo: string;
  items: OfferingSection[];
  cargos: EnrollmentFee[];
  total: number;
};

export async function enrollmentPdf(data: EnrollmentReceipt | Preview): Promise<Response> {
  const receipt = 'codigoVerificacion' in data ? data : null;
  const kind = receipt ? 'Ficha' : 'Proforma';
  const title = `${kind} de matrícula`;
  const student = data.estudiante;
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setLanguage('es-PE');
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(normal.getCharacterSet());
  const clean = (s: string) => Array.from(s.normalize().replace(/\s+/g, ' '),
    c => supported.has(c.codePointAt(0)!) ? c : '?').join('');
  const burgundy = rgb(0.38, 0.04, 0.1);
  const ink = rgb(0.13, 0.15, 0.2);
  const muted = rgb(0.32, 0.35, 0.4);
  const pale = rgb(0.96, 0.95, 0.94);
  const white = rgb(1, 1, 1);
  const total = receipt?.totalCreditos ?? data.items.reduce((sum, item) => sum + item.creditos, 0);
  const stamp = new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima',
  }).format(receipt ? new Date(receipt.createdAt.replace(' ', 'T').replace(/(T\d\d:\d\d:\d\d(?:\.\d+)?)$/, '$1Z')) : new Date());
  let page: PDFPage;
  let y = 0;
  function text(value: string, x: number, top: number, size = 10, font = normal, color = ink) {
    page.drawText(clean(value), { x, y: 842 - top, size, font, color });
  }
  function lines(value: string, width: number, size: number, font = normal) {
    const result: string[] = [];
    let line = '';
    for (const word of clean(value).split(' ')) {
      if (line && font.widthOfTextAtSize(line + ' ' + word, size) > width) {
        result.push(line);
        line = '';
      }
      if (line) line += ' ';
      for (const char of word) {
        if (font.widthOfTextAtSize(line + char, size) > width) {
          result.push(line);
          line = '';
        }
        line += char;
      }
    }
    return [...result, line];
  }
  function startPage() {
    page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 747, width: 595, height: 95, color: burgundy });
    text('UNSCH    /    Universidad Nacional de San Cristóbal de Huamanga', 36, 31, 10, bold, white);
    text(title, 36, 73, 23, bold, white);
    text(`Semestre ${data.periodoCodigo}`, 425, 72, 12, bold, white);
    text(receipt ? 'MATRÍCULA CONFIRMADA' : 'SELECCIÓN PROVISIONAL', 36, 120, 10, bold, burgundy);
    text(`${receipt ? 'Confirmación' : 'Emisión'} · ${stamp} (Lima)`, 322, 120, 9, normal, muted);
    y = 147;
    for (const value of [`${student.codigoEstudiante}   /   ${student.nombreCompleto}`,
      `${student.escuela}   ·   Plan ${student.planCodigo}`, student.programa]) {
      for (const part of lines(value, 520, 11, bold)) {
        text(part, 36, y, 11, bold);
        y += 16;
      }
    }
    y += 8;
    text(`${data.items.length} asignaturas   /   ${total} créditos`, 36, y, 11, bold, burgundy);
    y += 30;
    page.drawRectangle({ x: 36, y: 842 - y - 8, width: 523, height: 24, color: pale });
    text('SIGLA', 42, y, 9, bold);
    text('ASIGNATURA Y HORARIO', 124, y, 9, bold);
    text('SECCIÓN', 442, y, 9, bold);
    text('CRÉD.', 518, y, 9, bold);
    y += 27;
    text(receipt ? `Código de verificación   ${receipt.codigoVerificacion}`
      : 'Esta proforma no reserva vacantes ni acredita matrícula.', 36, 791, 11, bold, burgundy);
    text('Demostración académica · Sin validez oficial', 36, 813, 9, normal, muted);
    text(`Página ${doc.getPageCount()}`, 501, 813, 9, normal, muted);
  }
  startPage();
  for (const item of data.items) {
    const code = lines(item.cursoCodigo, 78, 10, bold);
    const name = lines(item.cursoNombre, 311, 10, bold);
    const section = lines(item.codigoSeccion, 65, 10, bold);
    const heading = Math.max(code.length, name.length, section.length) * 13;
    const details = [item.docente, ...item.horarios.map(h =>
      `${h.diaSemana}  ${h.horaInicio.slice(0, 5)}–${h.horaFin.slice(0, 5)}  ·  ${h.tipoSesion}  ·  ${h.aulaDetalle || item.aula}`)]
      .flatMap(detail => lines(detail, 430, 9));
    if (y + heading + details.length * 12 > 763) startPage();
    for (const [parts, x] of [[code, 42], [name, 124], [section, 457], [[String(item.creditos)], 525]] as const) {
      parts.forEach((part, i) => text(part, x, y + i * 13, 10, bold, x === 42 ? burgundy : ink));
    }
    y += heading;
    for (const detail of details) {
      if (y > 763) startPage();
      text(detail, 124, y, 9, normal, muted);
      y += 12;
    }
    y += 14;
  }
  if ('cargos' in data) {
    const details = lines(data.cargos.map(f => `${f.concepto} S/ ${(f.centimos / 100).toFixed(2)}`).join('   ·   '), 510, 9);
    if (y + 36 + details.length * 13 > 763) startPage();
    y += 12;
    text(`Esquela de pago   /   Importe calculado S/ ${data.total.toFixed(2)}`, 42, y, 11, bold, burgundy);
    for (const line of details) {
      y += 14;
      text(line, 42, y, 9, normal, muted);
    }
  }
  const period = data.periodoCodigo.replace(/[^a-zA-Z0-9_-]/g, '-');
  return new Response(new Uint8Array(await doc.save()), { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${kind}-de-matricula-${period}.pdf"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  } });
}
