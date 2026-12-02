"""
validator_movimiento.py - Validador Avanzado para Movimiento de Biológicos PAI Risaralda.
Implementa las 5 Reglas de Auditoría Departamentales:
1. Continuidad intermensual contra archivo archivado oficial del mes anterior.
2. Flag oficial "VERDADERO": Cada biológico tiene exactamente 5 celdas para lotes (r a r+4)
   y en la fila r+5 se calcula la suma oficial y la celda de control VERDADERO/FALSO.
3. Cruce con entregas reales del Centro de Acopio Departamental (Google Sheets Kardex).
4. Catálogo maestro de lotes activos (Google Sheets Lotes) + Laboratorio y Vencimiento.
5. Racionalidad biológica de pérdidas (Vómito exclusivo oral, Factor Abierto exclusivo multidosis, sumatorias).
"""
import openpyxl
import os
import json
import re
from datetime import datetime, date
from engine.cruce_deposito import auditar_cruce_deposito

MESES_ORDEN = [
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
]

MESES_MAP = {
    "ENERO": ["ENERO", "ENE"],
    "FEBRERO": ["FEBRERO", "FEB"],
    "MARZO": ["MARZO", "MAR"],
    "ABRIL": ["ABRIL", "ABR"],
    "MAYO": ["MAYO", "MAY"],
    "JUNIO": ["JUNIO", "JUN"],
    "JULIO": ["JULIO", "JUL"],
    "AGOSTO": ["AGOSTO", "AGO"],
    "SEPTIEMBRE": ["SEPTIEMBRE", "SEP", "SET"],
    "OCTUBRE": ["OCTUBRE", "OCT"],
    "NOVIEMBRE": ["NOVIEMBRE", "NOV"],
    "DICIEMBRE": ["DICIEMBRE", "DIC"]
}

# Clasificación biológica para racionalidad de pérdidas
VACUNAS_ORALES = ["ROTAVIRUS", "POLIO ORAL", "BOPV", "OPV"]
VACUNAS_MULTIDOSIS = ["BCG", "FIEBRE AMARILLA", "TOXOIDE", "TD", "INFLUENZA MULTIDOSIS", "SARAMPION"]

def normalizar(texto):
    if not texto:
        return ""
    t = str(texto).upper().strip()
    for a, b in [("Á", "A"), ("É", "E"), ("Í", "I"), ("Ó", "O"), ("Ú", "U"), ("Ñ", "N")]:
        t = t.replace(a, b)
    return re.sub(r'[^A-Z0-9\s]', ' ', t).strip()

def safe_num(val):
    if val is None or val == "":
        return 0
    try:
        if isinstance(val, (int, float)):
            return int(round(val))
        v_str = str(val).strip().replace(",", ".")
        return int(round(float(v_str)))
    except (ValueError, TypeError):
        return None

_LOTES_CACHE = {}
_LOTES_MTIME = 0

def sincronizar_catalogo_lotes_maestros(excel_path=None, json_path=None):
    """
    Escanea dinámicamente TODAS las hojas del Kardex oficial del Depósito Departamental
    (Lotes, Vencimientos, Inventario Real, Conteos Aleatorios y todas las hojas de Kardex),
    detectando de forma automática las columnas de lotes, insumos, fechas de vencimiento y laboratorios.
    Guarda el catálogo en storage/catalogos/lotes_maestros.json y actualiza el caché en memoria.
    """
    global _LOTES_CACHE, _LOTES_MTIME
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fpath = excel_path or os.path.join(base_dir, "storage", "catalogos", "deposito_risaralda.xlsx")
    jpath = json_path or os.path.join(base_dir, "storage", "catalogos", "lotes_maestros.json")

    lotes_dict = {}

    def registrar_lote(lote_raw, insumo="", fv="", lab="", fuente=""):
        if not lote_raw:
            return
        lote_str = str(lote_raw).strip().upper()
        if lote_str.endswith(".0"):
            lote_str = lote_str[:-2]
        if not lote_str or len(lote_str) < 2 or lote_str in ["LOTE", "NO. LOTE", "NONE", "N/A", "CANTIDAD", "SALDO"]:
            return
        meta = {
            "insumo": str(insumo).strip() if insumo else "",
            "vencimiento": str(fv)[:10] if fv else "",
            "laboratorio": str(lab).strip() if lab else "",
            "fuente": fuente
        }
        if lote_str not in lotes_dict:
            lotes_dict[lote_str] = meta
        else:
            if not lotes_dict[lote_str].get("laboratorio") and lab:
                lotes_dict[lote_str]["laboratorio"] = str(lab).strip()
            if not lotes_dict[lote_str].get("vencimiento") and fv:
                lotes_dict[lote_str]["vencimiento"] = str(fv)[:10]
            if not lotes_dict[lote_str].get("insumo") and insumo:
                lotes_dict[lote_str]["insumo"] = str(insumo).strip()

        for sep in ["/", "-"]:
            if sep in lote_str:
                base_part = lote_str.split(sep)[0].strip()
                if len(base_part) >= 3 and base_part not in lotes_dict:
                    lotes_dict[base_part] = meta
        clean_alnum = re.sub(r'[^A-Z0-9]', '', lote_str)
        if clean_alnum and len(clean_alnum) >= 3 and clean_alnum not in lotes_dict:
            lotes_dict[clean_alnum] = meta

    if os.path.exists(fpath):
        try:
            wb = openpyxl.load_workbook(fpath, data_only=True, read_only=True)
            for sname in wb.sheetnames:
                ws = wb[sname]
                lote_col = None
                insumo_col = None
                fv_col = None
                lab_col = None
                header_found = False

                for row in ws.iter_rows(values_only=True):
                    if not header_found:
                        row_str = [str(x or '').upper() for x in row]
                        for idx, h in enumerate(row_str):
                            if "LOTE" in h and lote_col is None:
                                lote_col = idx
                            if ("INSUMO" in h or "VACUNA" in h) and insumo_col is None:
                                insumo_col = idx
                            if ("VENCIMIENTO" in h or "FV" in h) and fv_col is None:
                                fv_col = idx
                            if ("LABORATORIO" in h or "LAB" in h) and lab_col is None:
                                lab_col = idx
                        if lote_col is not None:
                            header_found = True
                        continue

                    if lote_col is not None and len(row) > lote_col:
                        val = row[lote_col]
                        if val:
                            ins = row[insumo_col] if (insumo_col is not None and len(row) > insumo_col) else ""
                            fv = row[fv_col] if (fv_col is not None and len(row) > fv_col) else ""
                            lab = row[lab_col] if (lab_col is not None and len(row) > lab_col) else ""
                            registrar_lote(val, ins, fv, lab, sname)
            wb.close()
        except Exception as e:
            print(f"Error escaneando lotes dinámicos de {fpath}: {e}")

    # Guardar en archivo JSON permanente
    if lotes_dict:
        try:
            os.makedirs(os.path.dirname(jpath), exist_ok=True)
            with open(jpath, "w", encoding="utf-8") as f:
                json.dump(lotes_dict, f, ensure_ascii=False, indent=2)
        except Exception as ej:
            print(f"Error guardando lotes_maestros.json: {ej}")

    _LOTES_CACHE = lotes_dict
    if os.path.exists(fpath):
        _LOTES_MTIME = os.path.getmtime(fpath)

    return lotes_dict

def cargar_lotes_google_sheet():
    """
    Carga el catálogo dinámico de lotes con caché en memoria.
    Si el archivo de Kardex/Lotes ha cambiado en disco o el JSON no existe,
    lo sincroniza automáticamente.
    """
    global _LOTES_CACHE, _LOTES_MTIME
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fpath = os.path.join(base_dir, "storage", "catalogos", "deposito_risaralda.xlsx")
    json_path = os.path.join(base_dir, "storage", "catalogos", "lotes_maestros.json")

    # Si ya está en memoria y el archivo en disco no ha sido modificado, retornar inmediatamente
    if _LOTES_CACHE and os.path.exists(fpath):
        if os.path.getmtime(fpath) <= _LOTES_MTIME:
            return _LOTES_CACHE

    # Si el archivo Excel es más reciente que el JSON o el caché está vacío, sincronizar
    if os.path.exists(fpath):
        f_mtime = os.path.getmtime(fpath)
        j_mtime = os.path.getmtime(json_path) if os.path.exists(json_path) else 0
        if not os.path.exists(json_path) or f_mtime > j_mtime:
            return sincronizar_catalogo_lotes_maestros(fpath, json_path)

    # Si el JSON existe y está vigente, cargarlo
    if os.path.exists(json_path):
        try:
            with open(json_path, "r", encoding="utf-8") as jf:
                _LOTES_CACHE = json.load(jf)
                _LOTES_MTIME = os.path.getmtime(fpath) if os.path.exists(fpath) else os.path.getmtime(json_path)
                return _LOTES_CACHE
        except Exception as e:
            print(f"Error leyendo lotes_maestros.json: {e}")

    # Fallback: sincronizar desde Excel si existe
    if os.path.exists(fpath):
        return sincronizar_catalogo_lotes_maestros(fpath, json_path)

    return {}

def cargar_entregas_deposito(municipio, mes):
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fpath = os.path.join(base_dir, "storage", "catalogos", "deposito_risaralda.xlsx")
    entregas = {}

    if not os.path.exists(fpath):
        return entregas

    try:
        wb = openpyxl.load_workbook(fpath, data_only=True, read_only=True)
        kardex_sheet = None
        for s in wb.sheetnames:
            if "Kardex" in s and ("2026" in s or "Septiembre" in s or "Agosto" in s):
                kardex_sheet = s
                break
        if not kardex_sheet and "Kardex 15 Septiembre 2026" in wb.sheetnames:
            kardex_sheet = "Kardex 15 Septiembre 2026"

        if kardex_sheet:
            ws = wb[kardex_sheet]
            mun_norm = normalizar(municipio)
            for row in ws.iter_rows(min_row=2, max_row=2000, min_col=1, max_col=10, values_only=True):
                tipo = row[0]
                m_row = row[3]
                vacuna = row[5]
                cant_sal = row[6]
                if tipo and str(tipo).strip().upper() in ["SALIDA", "DESPACHO", "ENTREGA"]:
                    if m_row and mun_norm in normalizar(m_row):
                        vac_norm = normalizar(vacuna)
                        c = safe_num(cant_sal) or 0
                        entregas[vac_norm] = entregas.get(vac_norm, 0) + c
        wb.close()
    except Exception as e:
        print(f"Error cargando entregas depósito: {e}")

    return entregas

def _clave_insumo_movimiento(texto):
    """Normaliza el nombre de un insumo para cruces exactos, corrigiendo typos oficiales de plantilla."""
    t = normalizar(texto)
    # Corregir typo presente en la plantilla oficial MinSalud ("Ddiluyente" en fila 246)
    t = re.sub(r'\bDDILUYENTE\b', 'DILUYENTE', t)
    return t

def _buscar_saldo_previo_seguro(insumo_norm, saldos_previos_oficiales):
    """
    Busca el saldo de cierre del mes anterior para un insumo evitando cruces erróneos
    entre categorías (ej. Diluyente vs Vacuna, Jeringa vs Vacuna) o presentaciones distintas.
    """
    clave = _clave_insumo_movimiento(insumo_norm)
    if clave in saldos_previos_oficiales:
        return saldos_previos_oficiales[clave]

    es_dil = "DILUYENTE" in clave
    es_jer = "JERINGA" in clave
    es_pap = any(x in clave for x in ["CARNET", "CARNE", "TARJETA", "MEMOFICHA", "CERTIFICADO"])

    tokens_criticos = [
        "01 DOSIS", "05 DOSIS", "10 DOSIS", "1 DOSIS", "5 DOSIS",
        "PEDIATRICA", "ADULTO", "0 25ML", "0 5ML", "0 05", "0 1", "1 ML",
        "22G", "23G", "25G", "26G", "27G",
        "INCORPORADA", "ADAPTABLE", "CONVENCIONAL",
        "VPH4", "VPH9", "HEXAVALENTE", "PENTAVALENTE",
        "INFANTIL", "INTERNACIONAL", "COVID"
    ]

    for k, v in saldos_previos_oficiales.items():
        if ("DILUYENTE" in k) != es_dil:
            continue
        if ("JERINGA" in k) != es_jer:
            continue
        k_es_pap = any(x in k for x in ["CARNET", "CARNE", "TARJETA", "MEMOFICHA", "CERTIFICADO"])
        if k_es_pap != es_pap:
            continue

        # Evitar cruzar presentaciones distintas (ej. Vial x 01 vs Vial x 10, Pediátrica vs Adultos, calibres de jeringa)
        conflicto = False
        for tok in tokens_criticos:
            if (tok in clave) != (tok in k):
                conflicto = True
                break
        if conflicto:
            continue

        if k in clave or clave in k:
            return v

    return None

def buscar_archivo_municipal_mes_anterior(municipio, mes_anterior, ano="2026"):
    mun_norm = normalizar(municipio)
    mun_clean = mun_norm.replace(" ", "")
    if "SANTAROSA" in mun_clean:
        mun_clean = "SANTAROSA"
    if "BELEN" in mun_clean:
        mun_clean = "BELEN"

    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    rad_mes_dir = os.path.join(base_dir, "storage", "radicados", str(ano), mes_anterior)

    # 1. Prioridad máxima: archivo oficial MOVIMIENTO radicado en storage/radicados/{ano}/{mes_anterior}/{municipio}
    if os.path.exists(rad_mes_dir):
        mun_dir = None
        for d_nom in os.listdir(rad_mes_dir):
            cand_dir = os.path.join(rad_mes_dir, d_nom)
            if not os.path.isdir(cand_dir):
                continue
            d_clean = normalizar(d_nom).replace(" ", "")
            if d_clean == mun_clean or mun_clean in d_clean or d_clean in mun_clean:
                mun_dir = cand_dir
                break

        if mun_dir:
            # 1.1 Revisar radicado.json primero
            recibo_path = os.path.join(mun_dir, "radicado.json")
            if os.path.exists(recibo_path):
                try:
                    with open(recibo_path, "r", encoding="utf-8") as jf:
                        r_info = json.load(jf)
                        mov_ref = r_info.get("archivos", {}).get("MOVIMIENTO")
                        if mov_ref:
                            cand_mov = os.path.join(mun_dir, os.path.basename(mov_ref))
                            if os.path.exists(cand_mov):
                                return cand_mov
                except Exception:
                    pass

            # 1.2 Fallback en carpeta del municipio: filtrar SOLO archivos de Movimiento
            archivos_mov = []
            for f in os.listdir(mun_dir):
                if f.startswith("~$") or not f.lower().endswith((".xlsx", ".xlsm")):
                    continue
                f_up = f.upper()
                if f_up.startswith("MOVIMIENTO_") or ("MOVIMIENTO" in f_up and not f_up.startswith(("DOSIS_", "EXTRANJEROS_"))):
                    archivos_mov.append(os.path.join(mun_dir, f))
            if archivos_mov:
                archivos_mov.sort(key=os.path.getmtime, reverse=True)
                return archivos_mov[0]

    # 2. Directorios externos históricos de respaldo (filtrando estrictamente archivos de Movimiento)
    posibles_directorios = [
        rf"C:\Users\alexi\OneDrive\Documents\Pai Permanente\Informes MSPS\Movimiento Biologico\{ano}\{mes_anterior.capitalize()}\MB Municipios",
        rf"C:\Users\alexi\OneDrive\Documents\Pai Permanente\Informes MSPS\Movimiento Biologico\{ano}\{mes_anterior.capitalize()}\Municipios",
        rf"C:\Users\alexi\OneDrive\Documents\Pai Permanente\Informes MSPS\Movimiento Biologico\{ano}\{mes_anterior.upper()}\MB Municipios",
        rf"C:\Users\alexi\OneDrive\Documents\Pai Permanente\Informes MSPS\Movimiento Biologico\{ano}\{mes_anterior.upper()}\Municipios",
        rf"C:\Users\alexi\OneDrive\Documents\YoRobot\Agente Informes Pai - Antigravity\AGOSTO_2026_MUNICIPALES"
    ]

    for d in posibles_directorios:
        if os.path.exists(d):
            for root, _, files in os.walk(d):
                for f in files:
                    if f.startswith("~$") or not f.lower().endswith((".xlsx", ".xlsm")):
                        continue
                    f_norm = normalizar(f)
                    f_clean = f_norm.replace(" ", "")
                    if any(ex in f_norm for ex in ["DOSIS", "EXTRANJEROS", "FRONTERIZOS", "PLANTILLA DE REPORTE"]):
                        continue
                    if mun_clean in f_clean and ("MOVIMIENTO" in f_norm or "MB" in f_norm.split()):
                        return os.path.join(root, f)
    return None

def obtener_saldos_mes_anterior_oficial(municipio, mes_evaluar, ano="2026", wb_actual=None):
    mes_idx = MESES_ORDEN.index(mes_evaluar) if mes_evaluar in MESES_ORDEN else -1
    if mes_idx <= 0:
        return {}

    mes_anterior = MESES_ORDEN[mes_idx - 1]
    prev_file = buscar_archivo_municipal_mes_anterior(municipio, mes_anterior, ano)

    saldos_previos = {}

    def extraer_saldos_de_hoja(ws):
        saldos = {}
        # Leer hasta fila 450 para abarcar biológicos, todos los diluyentes (hasta ~294),
        # todas las jeringas (hasta ~364), carnets/papelería (~376) y COVID-19 (~385).
        for row in ws.iter_rows(min_row=5, max_row=450, min_col=1, max_col=15, values_only=True):
            c1, c2, c13 = row[0], row[1], row[12]
            es_item = False
            try:
                if c1 is not None and int(c1) > 0 and c2 and str(c2).strip():
                    es_item = True
            except (ValueError, TypeError):
                es_item = False
            if es_item:
                insumo = _clave_insumo_movimiento(c2)
                saldo_cierre = safe_num(c13)
                if saldo_cierre is not None:
                    saldos[insumo] = saldo_cierre
        return saldos

    if prev_file and os.path.exists(prev_file):
        try:
            wb_prev = openpyxl.load_workbook(prev_file, data_only=True, read_only=True)
            prev_sheet = None
            for s in wb_prev.sheetnames:
                if normalizar(s) == mes_anterior or s.upper().startswith(mes_anterior[:3]):
                    prev_sheet = s
                    break
            if prev_sheet:
                saldos_previos = extraer_saldos_de_hoja(wb_prev[prev_sheet])
            wb_prev.close()
        except Exception as e:
            print(f"Error leyendo saldos del archivo previo {prev_file}: {e}")

    # Si no se encontró en archivo externo, verificar si el libro actual contiene la hoja del mes anterior
    if not saldos_previos and wb_actual:
        try:
            for s in wb_actual.sheetnames:
                if normalizar(s) == mes_anterior or s.upper().startswith(mes_anterior[:3]):
                    saldos_previos = extraer_saldos_de_hoja(wb_actual[s])
                    break
        except Exception as e:
            print(f"Error extrayendo hoja previa de libro actual: {e}")

    return saldos_previos

def validar_movimiento(filepath, mes_evaluar="AGOSTO", municipio_nombre=None, ano="2026"):
    """
    Audita el archivo de Movimiento de Biológicos aplicando las 5 Reglas Departamentales.
    Estructura exacta: Cada biológico consta de 5 filas de lotes (r a r+4) y una fila de control (r+5).
    """
    mes_evaluar = normalizar(mes_evaluar)
    municipio_nombre = normalizar(municipio_nombre) if municipio_nombre else "DESCONOCIDO"

    lotes_maestros = cargar_lotes_google_sheet()
    items_recibidos_acopio = {}

    resultado = {
        "valido": True,
        "tipo": "MOVIMIENTO_BIOLOGICOS",
        "mes": mes_evaluar,
        "municipio": municipio_nombre,
        "total_biologicos_evaluados": 0,
        "total_dosis_aplicadas": 0,
        "total_dosis_perdidas": 0,
        "errores": [],
        "advertencias": [],
        "metricas_reglas": {
            "regla1_continuidad_saldos": True,
            "regla2_flag_verdadero": True,
            "regla3_cruce_deposito": True,
            "regla4_lotes_oficiales": True,
            "regla5_racionalidad_perdidas": True
        }
    }

    try:
        wb = openpyxl.load_workbook(filepath, data_only=True, read_only=True)

        target_sheet = None
        mes_aliases = MESES_MAP.get(mes_evaluar, [mes_evaluar])
        for sheet_name in wb.sheetnames:
            s_norm = normalizar(sheet_name)
            if any(alias == s_norm or s_norm.startswith(alias) for alias in mes_aliases):
                target_sheet = sheet_name
                break

        if not target_sheet:
            resultado["valido"] = False
            resultado["errores"].append({
                "tipo": "HOJA_MES_FALTANTE",
                "mensaje": f"No se encontró la hoja correspondiente al mes de {mes_evaluar}."
            })
            wb.close()
            return resultado

        # Cargar saldos oficiales del mes anterior
        saldos_previos_oficiales = obtener_saldos_mes_anterior_oficial(municipio_nombre, mes_evaluar, ano, wb_actual=wb)

        ws = wb[target_sheet]
        rows_data = list(ws.iter_rows(min_row=1, max_row=450, min_col=1, max_col=45, values_only=True))
        wb.close()

        vacunas_liofilizadas = {}
        diluyentes_totales = {}
        dosis_colombianos_por_vacuna = {}
        total_dosis_colombianos_biologicos = 0
        dosis_extranjeros_por_vacuna = {}
        total_dosis_extranjeros_biologicos = 0

        def get_c(r, c):
            if 1 <= r <= len(rows_data):
                row = rows_data[r - 1]
                if 1 <= c <= len(row):
                    return row[c - 1]
            return None

        r = 1
        while r <= len(rows_data):
            c1 = get_c(r, 1)
            c2 = get_c(r, 2)

            es_item = False
            try:
                if c1 is not None and int(c1) > 0 and c2 and str(c2).strip():
                    es_item = True
            except (ValueError, TypeError):
                es_item = False

            if not es_item:
                r += 1
                continue

            num_item = int(c1)
            insumo_raw = str(c2).strip()
            insumo_norm = normalizar(insumo_raw)
            resultado["total_biologicos_evaluados"] += 1

            saldo_ant = safe_num(get_c(r, 4)) or 0
            ent_acopio = safe_num(get_c(r, 5)) or 0
            dosis_col = safe_num(get_c(r, 6)) or 0
            dosis_ext = safe_num(get_c(r, 7)) or 0
            ent_traslado = safe_num(get_c(r, 8)) or 0
            sal_traslado = safe_num(get_c(r, 9)) or 0
            tot_aplicadas = safe_num(get_c(r, 10)) or (dosis_col + dosis_ext)
            dosis_perdidas = safe_num(get_c(r, 11)) or 0
            saldo_sig = safe_num(get_c(r, 13))

            resultado["total_dosis_aplicadas"] += tot_aplicadas
            resultado["total_dosis_perdidas"] += dosis_perdidas

            if ent_acopio > 0:
                items_recibidos_acopio[insumo_raw] = ent_acopio

            if not any(x in insumo_norm for x in ["JERINGA", "CARNET", "CARNE", "TARJETA", "MEMOFICHA", "CERTIFICADO", "DILUYENTE"]):
                dosis_colombianos_por_vacuna[insumo_raw] = dosis_colombianos_por_vacuna.get(insumo_raw, 0) + dosis_col
                total_dosis_colombianos_biologicos += dosis_col
                dosis_extranjeros_por_vacuna[insumo_raw] = dosis_extranjeros_por_vacuna.get(insumo_raw, 0) + dosis_ext
                total_dosis_extranjeros_biologicos += dosis_ext

            # Clasificación de biológicos liofilizados y sus diluyentes para control de reconstitución
            # NOTA CLÍNICA PAI: VRS (Virus Sincitial Respiratorio) no requiere diluyente (no se entrega diluyente por almacén)
            es_diluyente = "DILUYENTE" in insumo_norm
            for tipo_bio, patron in [
                ("BCG", "BCG"),
                ("TRIPLE_VIRAL_SRP", "SARAMPION RUBEOLA Y PAPERAS"),
                ("DOBLE_VIRAL_SR", "SARAMPION RUBEOLA"),
                ("FIEBRE_AMARILLA", "FIEBRE AMARILLA"),
                ("VARICELA", "VARICELA"),
                ("DENGUE", "DENGUE"),
                ("ANTIRRABICA", "ANTIRRABICA"),
                ("MENINGOCOCO", "MENINGOCOCO")
            ]:
                if patron in insumo_norm:
                    if tipo_bio == "DOBLE_VIRAL_SR" and "PAPERAS" in insumo_norm:
                        continue
                    if tipo_bio == "TRIPLE_VIRAL_SRP" and "PAPERAS" not in insumo_norm and "SRP" not in insumo_norm and "TRIPLE" not in insumo_norm:
                        continue
                    if tipo_bio == "ANTIRRABICA" and ("INMUNOGLOBULINA" in insumo_norm or "SUERO" in insumo_norm):
                        continue

                    if es_diluyente:
                        diluyentes_totales[tipo_bio] = diluyentes_totales.get(tipo_bio, 0) + tot_aplicadas
                    else:
                        vacunas_liofilizadas[tipo_bio] = vacunas_liofilizadas.get(tipo_bio, 0) + tot_aplicadas
                    break

            # =================================================================
            # REGLA 1: CONTINUIDAD INTERMENSUAL (vs Archivo Oficial Previo)
            # =================================================================
            es_vrs = ("SINCITIAL" in insumo_norm or "VRS" in insumo_norm)
            if not es_vrs and saldos_previos_oficiales:
                saldo_cierre_previo = _buscar_saldo_previo_seguro(insumo_norm, saldos_previos_oficiales)

                if saldo_cierre_previo is not None and saldo_ant != saldo_cierre_previo:
                    dif = abs(saldo_ant - saldo_cierre_previo)
                    resultado["errores"].append({
                        "regla": "REGLA_1_CONTINUIDAD_SALDOS",
                        "insumo": insumo_raw,
                        "saldo_reportado": saldo_ant,
                        "saldo_oficial_previo": saldo_cierre_previo,
                        "diferencia": dif,
                        "mensaje": f"[Regla 1] En '{insumo_raw}': El Saldo Anterior en {mes_evaluar} ({saldo_ant}) NO coincide con el cierre oficial del mes anterior ({saldo_cierre_previo}). Descuadre: {dif} dosis. Verifique el inventario físico y kardex local; no modifique fórmulas del formato oficial. Si requiere conciliar saldos, coordine con el Referente Departamental de Vacunación del PAI Risaralda."
                    })
                    resultado["valido"] = False
                    resultado["metricas_reglas"]["regla1_continuidad_saldos"] = False

            # =================================================================
            # REGLA 2: ESTRUCTURA DE CELDAS DE LOTES + FILA DE CONTROL (VERDADERO)
            # =================================================================
            # Por directriz técnica oficial, Carnets, Insumos, Papelería, Virus Sincitial Respiratorio (VRS)
            # y Biológicos COVID-19 (Filas 377 a 381, que son renglones individuales sin lotes)
            # no se evalúan en lotes ni fórmulas de control M=N.
            es_papeleria = any(x in insumo_norm for x in ["CARNET", "CARNE", "TARJETA", "MEMOFICHA", "CERTIFICADO"])
            es_covid = any(k in insumo_norm for k in ["MODERNA", "PFIZER"]) or ("COVID" in insumo_norm and "JERINGA" not in insumo_norm)

            next_c1 = get_c(r + 1, 1)
            next_c2 = get_c(r + 1, 2)
            es_siguiente_item = False
            try:
                if next_c1 is not None and int(next_c1) > 0 and next_c2 and str(next_c2).strip():
                    es_siguiente_item = True
            except (ValueError, TypeError):
                es_siguiente_item = False

            if es_papeleria or es_vrs or es_covid:
                if es_siguiente_item or es_papeleria or es_covid:
                    r += 1
                else:
                    r += 6
                continue

            # Biológicos y diluyentes tienen 5 celdas de lotes (control en r+5).
            # Jeringas tienen 6 celdas de lotes (control en r+6).
            es_jeringa = "JERINGA" in insumo_norm
            num_slots = 6 if es_jeringa else 5
            v_ctrl_5 = str(get_c(r + 5, 13) or "").strip().upper()
            v_ctrl_6 = str(get_c(r + 6, 13) or "").strip().upper()
            flags_bool = {"TRUE", "FALSE", "VERDADERO", "FALSO"}
            if es_jeringa and v_ctrl_6 not in flags_bool and v_ctrl_5 in flags_bool:
                num_slots = 5
            elif not es_jeringa and v_ctrl_5 not in flags_bool and v_ctrl_6 in flags_bool:
                num_slots = 6

            dosis_lotes_manual = 0
            lotes_item_encontrados = []

            for slot in range(num_slots):
                slot_r = r + slot
                if slot_r > len(rows_data):
                    break
                d_lote = safe_num(get_c(slot_r, 14))
                n_lote = get_c(slot_r, 15)
                lab_lote = get_c(slot_r, 16)
                fv_lote = get_c(slot_r, 17)

                if d_lote is not None and d_lote > 0:
                    dosis_lotes_manual += d_lote
                    lote_clean = str(n_lote).strip().upper() if n_lote else ""
                    # Enriquecer laboratorio y vencimiento desde catálogo maestro si el digitador no lo digitó
                    lab_enriquecido = str(lab_lote).strip() if lab_lote else ""
                    fv_enriquecido = fv_lote
                    if lote_clean in lotes_maestros:
                        if not lab_enriquecido:
                            lab_enriquecido = lotes_maestros[lote_clean].get("laboratorio", "")
                        if not fv_enriquecido:
                            fv_enriquecido = lotes_maestros[lote_clean].get("vencimiento", "")

                    lotes_item_encontrados.append({
                        "slot": slot + 1,
                        "fila": slot_r,
                        "dosis": d_lote,
                        "lote": lote_clean,
                        "lab": lab_enriquecido,
                        "fv": fv_enriquecido
                    })

            # La fila de control y verificación oficial está en r + num_slots (r+5 en biológicos/diluyentes, r+6 en jeringas)
            chk_row = r + num_slots
            celda_control_val = get_c(chk_row, 13) # Col 13 (M): fórmula =M5=N10 (TRUE/FALSE)
            celda_suma_lotes = safe_num(get_c(chk_row, 14)) # Col 14 (N): fórmula =SUM(N5:N9)

            es_verdadero = False
            if celda_control_val is not None:
                val_str = str(celda_control_val).strip().upper()
                if val_str in ["TRUE", "VERDADERO", "1"]:
                    es_verdadero = True

            saldo_esperado = saldo_sig if saldo_sig is not None else 0

            # Validar coincidencia de la suma manual de los slots contra el saldo siguiente
            # Y verificar que la celda de control oficial responda VERDADERO
            if dosis_lotes_manual != saldo_esperado:
                dif = abs(dosis_lotes_manual - saldo_esperado)
                resultado["errores"].append({
                    "regla": "REGLA_2_COHERENCIA_LOTES",
                    "insumo": insumo_raw,
                    "fila": r,
                    "saldo_siguiente": saldo_esperado,
                    "suma_lotes_5_celdas": dosis_lotes_manual,
                    "celda_control_oficial": str(celda_control_val),
                    "diferencia": dif,
                    "mensaje": f"[Regla 2] En '{insumo_raw}': La suma de las {num_slots} celdas de lotes ({dosis_lotes_manual}) no coincide con el Saldo que inicia el mes siguiente ({saldo_esperado}). Descuadre: {dif} dosis. Verifique el conteo físico por lote en los termos/neveras de la IPS. Las fórmulas oficiales de saldo y control no deben alterarse."
                })
                resultado["valido"] = False
                resultado["metricas_reglas"]["regla2_flag_verdadero"] = False
            elif saldo_esperado > 0 and not es_verdadero and "JERINGA" not in insumo_norm and "CARNET" not in insumo_norm:
                resultado["advertencias"].append({
                    "regla": "REGLA_2_COHERENCIA_LOTES",
                    "insumo": insumo_raw,
                    "mensaje": f"[Regla 2] En '{insumo_raw}': La celda de validación oficial en Col M no arrojó VERDADERO, aunque la suma de lotes coincide ({saldo_esperado})."
                })

            # =================================================================
            # REGLA 3: CRUCE CON ENTREGAS DEL CENTRO DE ACOPIO (Kardex)
            # (Se audita exhaustivamente al cierre del ciclo con cruce_deposito)
            # =================================================================

            # =================================================================
            # REGLA 4: VALIDACIÓN DE LOTES CONTRA HOJA 'LOTES' (Google Sheets)
            # Solo aplica a biológicos (vacunas). Los insumos médicos (jeringas, carnés, agujas)
            # son dispositivos médicos con lotes industriales libres y no deben ser bloqueados.
            # =================================================================
            es_insumo_medico = any(x in insumo_norm for x in ["JERINGA", "AGUJA", "CARNET", "CARNE", "DISPOSITIVO", "INSUMO"])
            if not es_insumo_medico:
                for lote_info in lotes_item_encontrados:
                    lote_code = lote_info["lote"]
                    lab_info = lote_info["lab"]
                    fv_info = lote_info["fv"]
                    slot_num = lote_info["slot"]
                    f_slot = lote_info["fila"]

                    if not lote_code:
                        resultado["errores"].append({
                            "regla": "REGLA_4_LOTE_FALTANTE",
                            "insumo": insumo_raw,
                            "mensaje": f"[Regla 4] En '{insumo_raw}' (Fila {f_slot}, Celda lote {slot_num}): Hay {lote_info['dosis']} dosis asignadas pero la celda de No. Lote está en blanco."
                        })
                        resultado["valido"] = False
                    else:
                        lote_encontrado = (lote_code in lotes_maestros)
                        if not lote_encontrado:
                            for variante in [
                                lote_code.split('/')[0],
                                lote_code.split('-')[0],
                                lote_code.replace('.0', ''),
                                re.sub(r'[^A-Z0-9]', '', lote_code)
                            ]:
                                if variante in lotes_maestros:
                                    lote_encontrado = True
                                    break

                        if lotes_maestros and not lote_encontrado:
                            resultado["errores"].append({
                                "regla": "REGLA_4_LOTE_NO_CATALOGADO",
                                "insumo": insumo_raw,
                                "lote": lote_code,
                                "mensaje": f"[Regla 4 - Lote Inválido] En '{insumo_raw}': El lote '{lote_code}' NO figura en el catálogo maestro oficial del Depósito Departamental de Risaralda. Por directriz de auditoría, no es posible radicar informes con lotes no autorizados o erróneos. Por favor verificar y corregir el lote oficial entregado."
                            })
                            resultado["valido"] = False
                            resultado["metricas_reglas"]["regla4_lotes_oficiales"] = False

            # =================================================================
            # REGLA 5: RACIONALIDAD BIOLÓGICA DE PÉRDIDAS
            # =================================================================
            p_fa_inst = safe_num(get_c(r, 28)) or 0
            p_fa_ext = safe_num(get_c(r, 29)) or 0
            p_fa_tot = safe_num(get_c(r, 30)) or (p_fa_inst + p_fa_ext)
            p_frio = safe_num(get_c(r, 31)) or 0
            p_contam = safe_num(get_c(r, 32)) or 0
            p_roto = safe_num(get_c(r, 33)) or 0
            p_manip = safe_num(get_c(r, 34)) or 0
            p_vencim = safe_num(get_c(r, 35)) or 0
            p_farmaco = safe_num(get_c(r, 36)) or 0
            p_vomito = safe_num(get_c(r, 37)) or 0
            p_edad = safe_num(get_c(r, 38)) or 0
            p_decision = safe_num(get_c(r, 39)) or 0
            p_robo = safe_num(get_c(r, 40)) or 0

            # 5.1: Vómito franco en vacunas inyectables (Alerta preventiva, no bloqueante)
            es_oral = any(v in insumo_norm for v in VACUNAS_ORALES)
            if p_vomito > 0 and not es_oral:
                resultado["advertencias"].append({
                    "regla": "REGLA_5_RACIONALIDAD_PERDIDAS",
                    "insumo": insumo_raw,
                    "causa": "Vómito Franco",
                    "dosis": p_vomito,
                    "mensaje": f"[Regla 5] En '{insumo_raw}': Se reportaron {p_vomito} dosis en 'Vómito Franco'. Se sugiere verificar ya que este biológico es inyectable (el vómito franco es propio de vacunas orales como Rotavirus). (Informativo, no bloquea radicación)."
                })

            # 5.2: Factor abierto en Rotavirus o monodosis (Alerta preventiva, no bloqueante)
            es_multidosis = any(v in insumo_norm for v in VACUNAS_MULTIDOSIS)
            if "ROTAVIRUS" in insumo_norm and p_fa_tot > 0:
                resultado["advertencias"].append({
                    "regla": "REGLA_5_RACIONALIDAD_PERDIDAS",
                    "insumo": insumo_raw,
                    "causa": "Política de Frasco Abierto",
                    "dosis": p_fa_tot,
                    "mensaje": f"[Rotavirus] En '{insumo_raw}': Se registraron {p_fa_tot} dosis en 'Política de Frasco Abierto'. Recuerda que Rotavirus se presenta en tubos orales unidosis, por lo que las pérdidas habituales corresponden a vómito franco, rotura o descarte. (Informativo, no bloquea radicación)."
                })
            elif p_fa_tot > 0 and not es_multidosis and "JERINGA" not in insumo_norm and "DILUYENTE" not in insumo_norm:
                resultado["advertencias"].append({
                    "regla": "REGLA_5_RACIONALIDAD_PERDIDAS",
                    "insumo": insumo_raw,
                    "causa": "Factor Abierto",
                    "dosis": p_fa_tot,
                    "mensaje": f"[Regla 5] En '{insumo_raw}': Se registraron {p_fa_tot} dosis en 'Factor Abierto'. Verifica si la presentación utilizada en el municipio es monodosis o multidosis."
                })

            # 5.3: Suma de causas debe igualar a Total Pérdidas
            suma_causas = p_fa_tot + p_frio + p_contam + p_roto + p_manip + p_vencim + p_farmaco + p_vomito + p_edad + p_decision + p_robo
            if dosis_perdidas > 0:
                if suma_causas != dosis_perdidas:
                    dif = abs(suma_causas - dosis_perdidas)
                    resultado["errores"].append({
                        "regla": "REGLA_5_SUMA_PERDIDAS",
                        "insumo": insumo_raw,
                        "dosis_perdidas_resumen": dosis_perdidas,
                        "suma_causas": suma_causas,
                        "diferencia": dif,
                        "mensaje": f"[Regla 5] En '{insumo_raw}': El Total Dosis Perdidas reportado ({dosis_perdidas}) no coincide con la suma de las 11 causas clasificadas ({suma_causas}). Descuadre: {dif} dosis."
                    })
                    resultado["valido"] = False
                    resultado["metricas_reglas"]["regla5_racionalidad_perdidas"] = False

            # Avanzamos al siguiente ítem (1 fila si el siguiente renglón ya es un ítem, o num_slots + 1 filas si es bloque con lotes)
            if es_siguiente_item:
                r += 1
            else:
                r += (num_slots + 1)

        # =================================================================
        # REGLA 6: RECONSTITUCIÓN DE BIOLÓGICOS LIOFILIZADOS VS DILUYENTES
        # La cantidad de diluyentes utilizados debe ser IGUAL O SUPERIOR
        # a las dosis de vacunas aplicadas/utilizadas.
        # =================================================================
        nombres_amigables = {
            "BCG": "Vacuna BCG",
            "TRIPLE_VIRAL_SRP": "Triple Viral (SRP)",
            "DOBLE_VIRAL_SR": "Doble Viral (SR)",
            "FIEBRE_AMARILLA": "Fiebre Amarilla",
            "VARICELA": "Varicela",
            "DENGUE": "Dengue",
            "ANTIRRABICA": "Antirrábica Humana",
            "MENINGOCOCO": "Meningococo"
        }
        for tipo_bio, dosis_vac in vacunas_liofilizadas.items():
            if tipo_bio == "VRS":
                continue  # VRS no se suministra con diluyente ni requiere reconstitución con diluyente independiente
            if dosis_vac > 0:
                dosis_dil = diluyentes_totales.get(tipo_bio, 0)
                nombre_bio = nombres_amigables.get(tipo_bio, tipo_bio)
                if dosis_dil < dosis_vac:
                    dif = dosis_vac - dosis_dil
                    resultado["errores"].append({
                        "regla": "REGLA_6_DILUYENTES_INSUFICIENTES",
                        "biologico": nombre_bio,
                        "dosis_vacuna": dosis_vac,
                        "dosis_diluyente": dosis_dil,
                        "diferencia": dif,
                        "mensaje": f"[Diluyentes] En '{nombre_bio}': Se reportaron {dosis_vac} dosis de vacuna aplicadas/utilizadas, pero solo {dosis_dil} diluyentes utilizados. La cantidad de diluyente utilizado debe ser igual o superior a las dosis reconstituidas (faltan {dif} diluyentes)."
                    })
                    resultado["valido"] = False
                elif dosis_dil > dosis_vac:
                    dif = dosis_dil - dosis_vac
                    resultado["advertencias"].append({
                        "regla": "REGLA_6_DILUYENTES_SUPERIOR",
                        "biologico": nombre_bio,
                        "dosis_vacuna": dosis_vac,
                        "dosis_diluyente": dosis_dil,
                        "diferencia": dif,
                        "mensaje": f"[Diluyentes] En '{nombre_bio}': Se utilizaron {dosis_dil} diluyentes para {dosis_vac} dosis de vacuna aplicadas (+{dif} diluyentes consumidos por rotura, descarte o merma). Registro válido."
                    })

        # =================================================================
        # REGLA 3: AUDITORÍA EXHAUSTIVA DE CRUCE CON KARDEX DE ENTREGAS
        # =================================================================
        cruce_dep = auditar_cruce_deposito(municipio_nombre, mes_evaluar, ano, items_recibidos_acopio)
        resultado["cruce_deposito"] = cruce_dep
        if cruce_dep.get("alertas"):
            resultado["advertencias"].extend(cruce_dep["alertas"])
        if cruce_dep.get("resumen"):
            res_resumen = cruce_dep["resumen"]
            if res_resumen.get("biologicos_total", 0) > 0:
                resultado["metricas_reglas"]["regla3_cruce_deposito"] = (res_resumen["biologicos_exactos"] == res_resumen["biologicos_total"])

        resultado["dosis_colombianos_por_vacuna"] = dosis_colombianos_por_vacuna
        resultado["total_dosis_colombianos_biologicos"] = total_dosis_colombianos_biologicos
        resultado["dosis_extranjeros_por_vacuna"] = dosis_extranjeros_por_vacuna
        resultado["total_dosis_extranjeros_biologicos"] = total_dosis_extranjeros_biologicos

    except Exception as e:
        resultado["valido"] = False
        resultado["errores"].append({
            "tipo": "ERROR_LECTURA",
            "mensaje": f"Fallo al procesar archivo de Movimiento: {str(e)}"
        })

    return resultado
