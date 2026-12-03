"""
engine/storage_paths.py - Resolución unificada de almacenamiento persistente (Railway Volume + Local).

Si el servidor tiene un Volumen Persistente montado en Railway (por ejemplo en /data o mediante
PAI_DATA_DIR / RAILWAY_VOLUME_MOUNT_PATH), todos los radicados, consolidados y plantillas del mes
se almacenan en dicho volumen para que NUNCA se pierdan al actualizar código o redesplegar.

Al arrancar, copia hacia el volumen cualquier archivo histórico incluido en el repositorio
(AGOSTO, SEPTIEMBRE, OCTUBRE, etc.) SIN sobrescribir jamás archivos ya existentes en el volumen.
"""
import os
import shutil

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO_STORAGE_DIR = os.path.join(BASE_DIR, "storage")


def _detectar_volumen_persistente() -> str | None:
    """Detecta si existe un volumen persistente configurado o montado en Railway."""
    for env_var in ("PAI_DATA_DIR", "RAILWAY_VOLUME_MOUNT_PATH"):
        val = os.environ.get(env_var, "").strip()
        if val:
            os.makedirs(val, exist_ok=True)
            return val

    # Ruta estándar recomendada en Railway Volume: /data
    if os.name != "nt" and os.path.isdir("/data"):
        return "/data"

    return None


VOLUME_DIR = _detectar_volumen_persistente()
PERSISTENT_ROOT = VOLUME_DIR if VOLUME_DIR else REPO_STORAGE_DIR

RADICADOS_DIR = os.path.join(PERSISTENT_ROOT, "radicados")
CONSOLIDADOS_DIR = os.path.join(PERSISTENT_ROOT, "consolidados")
TEMPLATES_MES_DIR = os.path.join(PERSISTENT_ROOT, "templates_mes")
TEMP_DIR = os.path.join(REPO_STORAGE_DIR, "temp")

for _d in (RADICADOS_DIR, CONSOLIDADOS_DIR, TEMPLATES_MES_DIR, TEMP_DIR):
    os.makedirs(_d, exist_ok=True)


def _copiar_sin_sobrescribir(src_dir: str, dst_dir: str) -> int:
    """Copia recursivamente archivos de src_dir a dst_dir solo si NO existen aún en dst_dir."""
    if not os.path.exists(src_dir) or os.path.abspath(src_dir) == os.path.abspath(dst_dir):
        return 0
    copiados = 0
    for root, _, files in os.walk(src_dir):
        rel = os.path.relpath(root, src_dir)
        target_root = dst_dir if rel == "." else os.path.join(dst_dir, rel)
        os.makedirs(target_root, exist_ok=True)
        for fn in files:
            if fn.startswith("~$") or fn == ".gitkeep":
                continue
            src_f = os.path.join(root, fn)
            dst_f = os.path.join(target_root, fn)
            if not os.path.exists(dst_f):
                try:
                    shutil.copy2(src_f, dst_f)
                    copiados += 1
                except Exception as e:
                    print(f"[Persistencia] Aviso copiando semilla {src_f}: {e}")
    return copiados


def inicializar_almacenamiento_persistente() -> dict:
    """
    Si hay un volumen persistente activo, asegura que el historial base del repositorio
    exista en el volumen sin tocar ni sobrescribir ningún radicado previo del volumen.
    """
    if not VOLUME_DIR:
        return {
            "volumen_persistente": False,
            "ruta_activa": PERSISTENT_ROOT,
            "advertencia": "Sin Railway Volume montado (almacenamiento efímero en redeploy). Monte un Volume en /data."
        }

    c_rad = _copiar_sin_sobrescribir(os.path.join(REPO_STORAGE_DIR, "radicados"), RADICADOS_DIR)
    c_con = _copiar_sin_sobrescribir(os.path.join(REPO_STORAGE_DIR, "consolidados"), CONSOLIDADOS_DIR)
    c_tpl = _copiar_sin_sobrescribir(os.path.join(REPO_STORAGE_DIR, "templates_mes"), TEMPLATES_MES_DIR)
    print(f"[Persistencia] Volumen activo en {VOLUME_DIR} (semilla nueva: radicados={c_rad}, consolidados={c_con}, plantillas={c_tpl})")
    return {
        "volumen_persistente": True,
        "ruta_activa": VOLUME_DIR,
        "semilla_copiada": {"radicados": c_rad, "consolidados": c_con, "templates_mes": c_tpl}
    }


def obtener_estado_persistencia() -> dict:
    return {
        "volumen_persistente": bool(VOLUME_DIR),
        "ruta_activa": PERSISTENT_ROOT,
        "radicados_dir": RADICADOS_DIR,
        "consolidados_dir": CONSOLIDADOS_DIR,
        "templates_mes_dir": TEMPLATES_MES_DIR,
        "seguro_ante_redeploy": bool(VOLUME_DIR)
    }
