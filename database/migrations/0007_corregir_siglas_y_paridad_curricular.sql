-- Rectificación por programa, plan y sigla canónica. Conserva los identificadores y el historial.
-- Fuente: planes_estudio_unsch_por_series.md y el plan detallado de Ingeniería de Sistemas.
ALTER TABLE plan_cursos ADD COLUMN ubicacion_confirmada INTEGER NOT NULL DEFAULT 1 CHECK (ubicacion_confirmada IN (0, 1));
ALTER TABLE plan_cursos ADD COLUMN sigla_fuente TEXT;

CREATE TABLE revision_catalogo_curricular (
  programa TEXT, plan TEXT, codigo TEXT, ciclo INTEGER, serie INTEGER, paridad TEXT,
  tipo TEXT, area TEXT, confirmada INTEGER, sigla TEXT,
  PRIMARY KEY (programa, plan, codigo)
);

INSERT INTO revision_catalogo_curricular VALUES
  ('P-EPAE', '2018-R', 'AD-201', 3, 200, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAE', '2018-R', 'AD-202', 4, 200, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAG', '2018-R', 'IN-181', 1, 100, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPAG', '2018-R', 'IN-281', 3, 200, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPAG', '2018-R', 'PP-581', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAG', '2018-R', 'PV-840', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-841', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-842', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-843', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-844', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-845', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-846', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-847', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-848', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'PV-849', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPAG', '2018-R', 'QE-281', 3, 200, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPAG', '2018-R', 'SS-582', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAH-ARQ', '2018-R', 'AQ-588', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAH-ARQ', '2018-R', 'PPAQ-582', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAH-HIS', '2018-R', 'HI-588', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPAH-HIS', '2018-R', 'PP-582', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-394', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-396', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-591', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-592', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-593', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-BIO', '2018-R', 'BT-594', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-491', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-493', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-595', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-596', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-597', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-ECO', '2018-R', 'BR-598', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-MIC', '2018-R', 'PP-590', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPBI-MIC', '2018-R', 'RSU-594', 10, 500, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCC', '2018-R', 'CC-PPP', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'S/S'),
  ('P-EPCC', '2018-R', 'CC-SSU', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'S/S'),
  ('P-EPCFM-EST', '2018-R', 'ES-489', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-EST', '2018-R', 'ES-490', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-EST', '2018-R', 'ES-491', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-EST', '2018-R', 'ES-492', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-EST', '2018-R', 'ES-589', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-EST', '2018-R', 'ES-591', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-482', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-591', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-593', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-594', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-596', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-FIS', '2018-R', 'FS-598', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-492', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-494', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-591', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-593', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-596', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPCFM-MAT', '2018-R', 'MA-598', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPDE', '2018', 'AC-382', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPDE', '2018', 'AC-384', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPDE', '2018', 'AC-386', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPDE', '2018', 'AC-388', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-485', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-486', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-492', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-498', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-589', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'EF-ID1', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 1, 'IN-382/QE-382'),
  ('P-EPEF', '2018-R', 'EF-ID2', 7, 400, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 1, 'IDIOMA'),
  ('P-EPEF', '2018-R', 'EF-ID3', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'IN-482/QE-482'),
  ('P-EPEF', '2018-R', 'EF-ID4', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'IN-582/QE-582'),
  ('P-EPEF', '2018-R', 'PE-483', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'PE-491', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'PE-599', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEF', '2018-R', 'PS-585', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'ED-581', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'ME-482', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'ME-581', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'MT-482', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'SE-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEN', '2018-R', 'SS-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEP', '2018', 'AR-882', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEP', '2018', 'AR-884', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEP', '2018', 'PE-882', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPEP', '2018', 'PE-884', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-ILE', '2018', 'IN-884', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-ILE', '2018', 'IN-886', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-ILE', '2018', 'IN-888', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-ILE', '2018', 'LI-882', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-MFI', '2018', 'DI-882', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPES-MFI', '2018', 'DI-883', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-MFI', '2018', 'DI-885', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-MFI', '2018', 'DI-886', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPES-MFI', '2018', 'MA-881', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPES-MFI', '2018', 'MA-884', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPFB', '2018-R', 'CF-292', 4, 200, 'PAR', 'ELECTIVO', 'Estudios específicos', 0, NULL),
  ('P-EPFB', '2018-R', 'CF-591', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPFB', '2018-R', 'CF-593', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPFB', '2018-R', 'EN-381', 5, 300, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPFB', '2018-R', 'MH-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPFB', '2018-R', 'OB-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPIA', '2018-R', 'IA-AEI', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'AEIA'),
  ('P-EPIA', '2018-R', 'IA-INQ', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'INBQ'),
  ('P-EPIA', '2018-R', 'PP-591', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, NULL),
  ('P-EPIAI', '2018-R', 'AI-AEA', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'AEA'),
  ('P-EPIAI', '2018-R', 'AI-IEN', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'IEN'),
  ('P-EPIAI', '2018-R', 'AI-PP1', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'PP1'),
  ('P-EPIAI', '2018-R', 'AI-PP2', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'PP2'),
  ('P-EPIM', '2018-R', 'IN-181', 1, 100, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPIM', '2018-R', 'IN-182', 2, 100, 'PAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPIM', '2018-R', 'IN-281', 3, 200, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 0, NULL),
  ('P-EPIM', '2018-R', 'MI-PPP', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'PPP'),
  ('P-EPIM', '2018-R', 'MI-RSU', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 0, 'RSU'),
  ('P-EPMH', '2018-R', 'CC-881', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMH', '2018-R', 'MH-881', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMH', '2018-R', 'MH-882', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMH', '2018-R', 'MH-884', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMH', '2018-R', 'QE-881', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMH', '2018-R', 'QE-882', 10, 500, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPMV', '2018-R', 'MV-691', 11, 600, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPMV', '2018-R', 'MV-693', 11, 600, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPMV', '2018-R', 'MV-695', 11, 600, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPMV', '2018-R', 'MV-ID1', 3, 200, 'IMPAR', 'OBLIGATORIO', 'Estudios específicos', 1, 'IN-281/QE-281'),
  ('P-EPMV', '2018-R', 'MV-ID2', 6, 300, 'PAR', 'OBLIGATORIO', 'Estudios de especialidad', 1, 'IN-380/QE-380'),
  ('P-EPMV', '2018-R', 'PP-691', 11, 600, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPMV', '2018-R', 'PP-693', 11, 600, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPOB', '2018-R', 'AS-282', 4, 200, 'PAR', 'ELECTIVO', 'Estudios específicos', 0, NULL),
  ('P-EPOB', '2018-R', 'DE-482', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPOB', '2018-R', 'DI-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPOB', '2018-R', 'EC-482', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPOB', '2018-R', 'PS-481', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPOB', '2018-R', 'RH-282', 4, 200, 'PAR', 'ELECTIVO', 'Estudios específicos', 0, NULL),
  ('P-EPPS', '2026', 'PS-561E', 9, 500, 'IMPAR', 'OBLIGATORIO', 'Estudios de especialidad', 1, 'PS-561*'),
  ('P-EPPS', '2026', 'PS-861', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPPS', '2026', 'PS-862', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPPS', '2026', 'PS-863', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPPS', '2026', 'PS-864', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPPS', '2026', 'PS-865', 7, 400, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPPS', '2026', 'PS-866', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 1, NULL),
  ('P-EPTS', '2018-R', 'CI-381', 5, 300, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPTS', '2018-R', 'ES-382', 6, 300, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPTS', '2018-R', 'TS-287', 3, 200, 'IMPAR', 'ELECTIVO', 'Estudios específicos', 0, NULL),
  ('P-EPTS', '2018-R', 'TS-290', 4, 200, 'PAR', 'ELECTIVO', 'Estudios específicos', 0, NULL),
  ('P-EPTS', '2018-R', 'TS-490', 8, 400, 'PAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL),
  ('P-EPTS', '2018-R', 'TS-585', 9, 500, 'IMPAR', 'ELECTIVO', 'Estudios de especialidad', 0, NULL);

UPDATE plan_cursos AS pc
SET ciclo = r.ciclo, serie = r.serie, paridad_semestre = r.paridad,
    tipo = r.tipo, area_curricular = CASE WHEN pc.serie <> r.serie AND pc.area_curricular IN ('Estudios generales', 'Estudios específicos', 'Estudios de especialidad') THEN r.area ELSE pc.area_curricular END,
    ubicacion_confirmada = r.confirmada, sigla_fuente = r.sigla
FROM revision_catalogo_curricular r
JOIN programas p ON p.codigo = r.programa
JOIN planes_estudio pe ON pe.programa_id = p.id AND pe.codigo = r.plan
JOIN cursos c ON c.codigo = r.codigo
WHERE pc.plan_id = pe.id AND pc.curso_id = c.id;

DROP TABLE revision_catalogo_curricular;

CREATE TRIGGER plan_cursos_validar_ubicacion_insert
BEFORE INSERT ON plan_cursos
FOR EACH ROW WHEN NEW.ubicacion_confirmada = 1 AND (
  NEW.serie <> ((NEW.ciclo + 1) / 2) * 100
  OR NEW.paridad_semestre <> CASE WHEN NEW.ciclo % 2 = 0 THEN 'PAR' ELSE 'IMPAR' END
  OR NEW.serie > (SELECT e.serie_maxima FROM planes_estudio pe JOIN programas p ON p.id = pe.programa_id
                  JOIN escuelas e ON e.id = p.escuela_id WHERE pe.id = NEW.plan_id)
)
BEGIN
  SELECT RAISE(ABORT, 'UBICACION_CURRICULAR_INVALIDA');
END;

CREATE TRIGGER plan_cursos_validar_ubicacion_update
BEFORE UPDATE OF plan_id, ciclo, serie, paridad_semestre, ubicacion_confirmada ON plan_cursos
FOR EACH ROW WHEN NEW.ubicacion_confirmada = 1 AND (
  NEW.serie <> ((NEW.ciclo + 1) / 2) * 100
  OR NEW.paridad_semestre <> CASE WHEN NEW.ciclo % 2 = 0 THEN 'PAR' ELSE 'IMPAR' END
  OR NEW.serie > (SELECT e.serie_maxima FROM planes_estudio pe JOIN programas p ON p.id = pe.programa_id
                  JOIN escuelas e ON e.id = p.escuela_id WHERE pe.id = NEW.plan_id)
)
BEGIN
  SELECT RAISE(ABORT, 'UBICACION_CURRICULAR_INVALIDA');
END;
