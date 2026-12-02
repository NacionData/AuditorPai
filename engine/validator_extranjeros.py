"""
validator_extranjeros.py - Validador para la plantilla de Vacunados Extranjeros.
Audita las 6 hojas de países fronterizos y su coherencia de reporte mensual.
"""
import openpyxl
import re

HOJAS_PAISES = [
    "1_BRASIL", "2_ECUADOR", "3_PANAMA", "4_PERU", "5_OTROS", "6_VENEZOLANOS"
]

MESES_ORDEN = [
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
]

def normalizar(texto):
    if not texto:
        return ""
    t = str(texto).upper().strip()
    for a, b in [("Á", "A"), ("É", "E"), ("Í", "I"), ("Ó", "O"), ("Ú", "U"), ("Ñ", "N")]:
        t = t.replace(a, b)
    return t

def safe_num(val):
    if val is None or val == "":
        return 0
    try:
        if isinstance(val, (int, float)):
            return int(round(val))
        return int(round(float(str(val).strip().replace(",", "."))))
    except (ValueError, TypeError):
        return None

def validar_extranjeros(filepath, mes_evaluar="AGOSTO", municipio_nombre=None):
    mes_evaluar = normalizar(mes_evaluar)
    resultado = {
        "valido": True,
        "tipo": "VACUNADOS_EXTRANJEROS",
        "mes": mes_evaluar,
        "municipio": municipio_nombre or "DESCONOCIDO",
        "total_extranjeros_vacunados": 0,
        "hojas_evaluadas": [],
        "errores": [],
        "advertencias": []
    }

    try:
        wb = openpyxl.load_workbook(filepath, data_only=True, read_only=True)
        hojas_disponibles = [h for h in wb.sheetnames]
        hojas_norm = [normalizar(h) for h in hojas_disponibles]

        # Verificar presencia de hojas de países
        hojas_a_revisar = []
        for p in HOJAS_PAISES:
            p_norm = normalizar(p)
            for idx, h in enumerate(hojas_norm):
                if p_norm in h or p_norm.split("_")[-1] in h:
                    hojas_a_revisar.append(hojas_disponibles[idx])
                    break

        if not hojas_a_revisar:
            resultado["valido"] = False
            resultado["errores"].append({
                "tipo": "HOJAS_PAISES_FALTANTES",
                "mensaje": "El archivo no contiene las hojas requeridas de países fronterizos (Venezuela, Brasil, etc.)."
            })
            wb.close()
            return resultado

        # Evaluar cada hoja de país
        mes_idx = MESES_ORDEN.index(mes_evaluar) if mes_evaluar in MESES_ORDEN else 7
        fila_teorica = 9 + (mes_idx * 9)

        total_dosis_ext = 0
        total_acumulado_ano = 0
        desglose_mensual = {m: 0 for m in MESES_ORDEN}
        desglose_paises = {}
        vacunas_agrupadas = {}

        for h_name in hojas_a_revisar:
            ws = wb[h_name]
            resultado["hojas_evaluadas"].append(h_name)

            # Cargar slice en memoria con las columnas de biológicos (Cols 5 a 473; Col 474 es TOTAL DOSIS y Col 475 es codepcomure)
            grid = []
            for row in ws.iter_rows(min_row=1, max_row=140, min_col=1, max_col=476, values_only=True):
                grid.append(row)

            def get_val(r, c):
                if 1 <= r <= len(grid):
                    row = grid[r - 1]
                    if 1 <= c <= len(row):
                        return row[c - 1]
                return None

            # Mapear familia de biológico por columna desde Fila 6 (mismo layout oficial que Plantilla de Dosis)
            col_familias = {}
            last_vac = ""
            for c in range(5, 474):
                v6 = get_val(6, c)
                if v6 and str(v6).strip():
                    last_vac = str(v6).strip()
                col_familias[c] = last_vac

            start_row = fila_teorica
            # Comprobar si fila coincide con el mes a evaluar en columna 3 (o col 2)
            val_c3 = get_val(fila_teorica, 3)
            if not (val_c3 and mes_evaluar in normalizar(val_c3)):
                for r in range(8, min(len(grid) + 1, 130)):
                    c3 = get_val(r, 3) or get_val(r, 2)
                    if c3 and mes_evaluar in normalizar(c3):
                        start_row = r
                        break

            row_tot_gen = start_row + 3
            row_tot_reg = start_row + 8
            total_pais_mes = 0

            # Escaneo completo de las columnas de biológicos (Col 5 hasta 473; se excluye Col 474 TOTAL DOSIS para evitar doble conteo)
            for c in range(5, 474):
                v7_raw = str(get_val(7, c) or "").upper()
                v8_raw = str(get_val(8, c) or "").upper()
                if "CODEPCOMURE" in v7_raw or "TOTAL DOSIS" in v8_raw or "DOSIS APLICADAS POR BIOLOGICOS" in v7_raw:
                    continue

                # Recálculo independiente desde celdas brutas de Género y Régimen
                v_fem = safe_num(get_val(start_row, c))
                v_masc = safe_num(get_val(start_row + 1, c))
                v_otro = safe_num(get_val(start_row + 2, c))
                v_contr = safe_num(get_val(start_row + 4, c))
                v_sub = safe_num(get_val(start_row + 5, c))
                v_pob = safe_num(get_val(start_row + 6, c))
                v_esp = safe_num(get_val(start_row + 7, c))

                raw_vals = [v_fem, v_masc, v_otro, v_contr, v_sub, v_pob, v_esp]
                if any(v is None for v in raw_vals):
                    col_let = openpyxl.utils.get_column_letter(c)
                    resultado["errores"].append({
                        "tipo": "DESCUADRE_EXTRANJEROS",
                        "hoja": h_name,
                        "columna": col_let,
                        "mensaje": f"En hoja '{h_name}' (Col {col_let}): Se encontró texto o caracteres inválidos en celdas numéricas."
                    })
                    resultado["valido"] = False
                    continue

                real_gen = (v_fem or 0) + (v_masc or 0) + (v_otro or 0)
                real_reg = (v_contr or 0) + (v_sub or 0) + (v_pob or 0) + (v_esp or 0)

                # Respaldo solo si las celdas brutas están en 0 pero existen totales digitados
                if real_gen == 0 and real_reg == 0:
                    c_gen = safe_num(get_val(row_tot_gen, c)) or 0
                    c_reg = safe_num(get_val(row_tot_reg, c)) or 0
                    if c_gen == 0 and c_reg == 0:
                        continue
                    tot_gen = c_gen
                    tot_reg = c_reg
                else:
                    tot_gen = real_gen
                    tot_reg = real_reg

                # Columnas de usuarios/esquemas/sueros excluidas de TOTAL DOSIS según fórmula oficial MinSalud (Col RF):
                # QF(448), QL(454), QO(457) = esquemas/usuarios antirrábica; QP(458), QQ(459) = Ig antirrábica;
                # QT(462), QU(463), QV(464) = personas con Ig/antitoxina. Se validan Género==Régimen pero no suman como dosis.
                COLS_NO_DOSIS_USUARIOS = {448, 454, 457, 458, 459, 462, 463, 464}

                if c not in COLS_NO_DOSIS_USUARIOS:
                    total_dosis_ext += tot_gen
                    total_pais_mes += tot_gen

                    # Agrupar por biológico con la misma discriminación oficial de columnas que Dosis Aplicadas
                    # Columnas H (8) a BB (54): Hepatitis B Pediátrica (hasta 14 años)
                    # Columnas BC (55) a BN (66): Hepatitis B Adultos (15+ años y Población Priorizada)
                    fam = col_familias.get(c, "")
                    if 8 <= c <= 54:
                        fam = "HEPATITIS B PEDIATRICA"
                    elif 55 <= c <= 66:
                        fam = "HEPATITIS B ADULTOS"
                    elif 381 <= c <= 430:
                        fam = "DENGUE"
                    if fam:
                        vacunas_agrupadas[fam] = vacunas_agrupadas.get(fam, 0) + tot_gen

                if tot_gen != tot_reg:
                    col_let = openpyxl.utils.get_column_letter(c)
                    resultado["errores"].append({
                        "tipo": "DESCUADRE_EXTRANJEROS",
                        "hoja": h_name,
                        "columna": col_let,
                        "mensaje": f"En hoja '{h_name}' (Col {col_let}): Total Género ({tot_gen}) != Total Régimen ({tot_reg})."
                    })
                    resultado["valido"] = False

            if total_pais_mes > 0:
                desglose_paises[h_name] = total_pais_mes

            # Calcular además el desglose histórico acumulado de todos los meses (solo Cols 5..473, excluyendo Col 474 TOTAL DOSIS)
            for m_i, m_nom in enumerate(MESES_ORDEN):
                m_start_r = 9 + (m_i * 9)
                if m_start_r + 2 <= len(grid):
                    r0 = grid[m_start_r - 1]
                    r1 = grid[m_start_r]
                    r2 = grid[m_start_r + 1]
                    sum_m = 0
                    cols_no_dosis_idx = {447, 453, 456, 457, 458, 461, 462, 463}  # 0-based para cols 448,454,457,458,459,462,463,464
                    for c_i in range(4, min(473, len(r0))):
                        if c_i in cols_no_dosis_idx:
                            continue
                        sum_m += (safe_num(r0[c_i]) or 0) + (safe_num(r1[c_i]) or 0) + (safe_num(r2[c_i]) or 0)
                    desglose_mensual[m_nom] += sum_m
                    total_acumulado_ano += sum_m

        resultado["total_extranjeros_vacunados"] = total_dosis_ext
        resultado["dosis_agrupadas_vacuna"] = vacunas_agrupadas
        resultado["desglose_paises"] = desglose_paises
        resultado["total_acumulado_ano"] = total_acumulado_ano
        resultado["desglose_mensual"] = {k: v for k, v in desglose_mensual.items() if v > 0}

        if total_dosis_ext == 0 and total_acumulado_ano > 0:
            detalles_prev = ", ".join([f"{k}: {v}" for k, v in resultado["desglose_mensual"].items()])
            resultado["advertencias"].append({
                "tipo": "INFORME_SIN_DOSIS_DEL_MES_CON_HISTORICO",
                "mensaje": f"El informe registra 0 dosis aplicadas para {mes_evaluar}, pero contiene un acumulado de {total_acumulado_ano} dosis en meses previos ({detalles_prev})."
            })

        wb.close()

    except Exception as e:
        resultado["valido"] = False
        resultado["errores"].append({
            "tipo": "ERROR_LECTURA",
            "mensaje": f"Fallo al procesar archivo de Extranjeros: {str(e)}"
        })

    return resultado
