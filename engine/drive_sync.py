r"""
engine/drive_sync.py - Conector y Sincronizador Directo con Google Drive para risaraldapaiweb@gmail.com.

Organiza los archivos exactamente igual que Google Drive de Escritorio (Informes PAI Risaralda 2026):
Informes PAI Risaralda 2026/
  ├── {MES}_{ANO}/
  │     ├── {MUNICIPIO}/
  │     │     ├── DOSIS_...xlsx
  │     │     ├── MOVIMIENTO_...xlsm
  │     │     ├── EXTRANJEROS_...xlsx
  │     │     └── radicado.json
  └── CONSOLIDADOS_MINSALUD/
        └── {MES}_{ANO}/
              ├── RISARALDA_Plantilla_Dosis_Aplicadas_...xlsx
              ├── Movimiento_PAI_...xlsm
              └── Extranjeros_PAI_...xlsx

Métodos de subida directa desde la nube (Railway) soportados en orden de prioridad:
1. Puente Google Apps Script Web App (GOOGLE_DRIVE_WEBHOOK_URL + GOOGLE_DRIVE_WEBHOOK_SECRET)
   -> Recomendado para cuentas personales @gmail.com (sin límite de cuota de Service Account y sin vencimiento).
2. Google Drive API v3 vía OAuth2 (GOOGLE_DRIVE_OAUTH_JSON o storage/google_drive_oauth.json)
   -> Sube directamente usando la cuota de risaraldapaiweb@gmail.com.
3. Google Drive para Escritorio (H:\Mi unidad\Informes PAI Risaralda 2026) cuando corre en Windows local.
"""
import os
import io
import shutil
import json
import base64
import threading
import mimetypes
import urllib.request
import urllib.error
from engine.timezone_co import ahora_colombia_str

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORAGE_DIR = os.path.join(BASE_DIR, "storage")
CREDENTIALS_FILE = os.path.join(STORAGE_DIR, "google_drive_credentials.json")
OAUTH_FILE = os.path.join(STORAGE_DIR, "google_drive_oauth.json")
DRIVE_MIRROR_DIR = os.path.join(STORAGE_DIR, "google_drive_cloud_sync")

CORREO_DESTINO = "risaraldapaiweb@gmail.com"
DEFAULT_ROOT_FOLDER_ID = os.environ.get("GOOGLE_DRIVE_ROOT_FOLDER_ID", "1-4mvFwTCJU8Qo8Tt9_6_11cUEp_3mEVo")

os.makedirs(DRIVE_MIRROR_DIR, exist_ok=True)

DRIVE_DESKTOP_DIRS = [
    r"H:\Mi unidad\Informes PAI Risaralda 2026",
    r"G:\Mi unidad\Informes PAI Risaralda 2026"
]

_ULTIMO_ESTADO_NUBE = {
    "ultimo_intento": None,
    "ultimo_resultado": None,
    "ultimo_error": None
}


def _tiene_webhook_drive() -> bool:
    return bool(os.environ.get("GOOGLE_DRIVE_WEBHOOK_URL", "").strip())


def _tiene_oauth_drive() -> bool:
    return bool(os.environ.get("GOOGLE_DRIVE_OAUTH_JSON", "").strip()) or os.path.exists(OAUTH_FILE)


def obtener_estado_drive() -> dict:
    """Verifica el estado real de conexión directa con Google Drive."""
    tiene_webhook = _tiene_webhook_drive()
    tiene_oauth = _tiene_oauth_drive()
    tiene_escritorio = any(os.path.exists(p) for p in DRIVE_DESKTOP_DIRS)
    conectado = tiene_webhook or tiene_oauth or tiene_escritorio

    if tiene_webhook:
        modo = "Google Drive Nube (Apps Script Webhook Directo)"
    elif tiene_oauth:
        modo = "Google Drive API v3 (OAuth2 Directo)"
    elif tiene_escritorio:
        modo = "Google Drive para Escritorio (Local)"
    else:
        modo = "Pendiente configurar GOOGLE_DRIVE_WEBHOOK_URL en Railway"

    return {
        "correo_asociado": CORREO_DESTINO,
        "credenciales_configuradas": conectado,
        "ruta_credenciales": modo,
        "carpeta_raiz_id": DEFAULT_ROOT_FOLDER_ID,
        "estado": "CONECTADO_DRIVE" if conectado else "MODO_ESPEJO_LOCAL_ACTIVO",
        "mensaje": f"Sincronización activa con Google Drive ({modo})" if conectado else f"Archivos guardados en servidor Railway. Configure GOOGLE_DRIVE_WEBHOOK_URL para subida automática a {CORREO_DESTINO}.",
        "ultimo_sync_nube": _ULTIMO_ESTADO_NUBE
    }


def _sincronizar_carpeta_escritorio(rel_path: str, archivos: dict, recibo: dict = None):
    """Copia los archivos a la unidad virtual de Google Drive si está presente (Windows local)."""
    for root_dir in DRIVE_DESKTOP_DIRS:
        if os.path.exists(root_dir):
            target = os.path.join(root_dir, rel_path)
            os.makedirs(target, exist_ok=True)
            for _, file_path in archivos.items():
                if file_path and os.path.exists(file_path):
                    dest = os.path.join(target, os.path.basename(file_path))
                    shutil.copy2(file_path, dest)
            if recibo:
                with open(os.path.join(target, "radicado.json"), "w", encoding="utf-8") as f:
                    json.dump(recibo, f, indent=2, ensure_ascii=False)


def _subir_archivo_webhook(file_path: str, rel_folder_parts: list[str]) -> dict:
    """Envía un archivo individual al puente Google Apps Script de risaraldapaiweb@gmail.com."""
    url = os.environ.get("GOOGLE_DRIVE_WEBHOOK_URL", "").strip()
    secret = os.environ.get("GOOGLE_DRIVE_WEBHOOK_SECRET", "").strip()
    if not url:
        return {"ok": False, "error": "GOOGLE_DRIVE_WEBHOOK_URL no configurada"}

    fname = os.path.basename(file_path)
    mime_type, _ = mimetypes.guess_type(fname)
    if not mime_type:
        if fname.lower().endswith(".xlsm"):
            mime_type = "application/vnd.ms-excel.sheet.macroEnabled.12"
        elif fname.lower().endswith(".xlsx"):
            mime_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        elif fname.lower().endswith(".json"):
            mime_type = "application/json"
        else:
            mime_type = "application/octet-stream"

    with open(file_path, "rb") as f:
        b64_data = base64.b64encode(f.read()).decode("ascii")

    payload = json.dumps({
        "secret": secret,
        "root_folder_id": DEFAULT_ROOT_FOLDER_ID,
        "folder_path": rel_folder_parts,
        "filename": fname,
        "mime_type": mime_type,
        "content_base64": b64_data
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        body = resp.read().decode("utf-8", errors="replace")
        try:
            res_json = json.loads(body)
        except Exception:
            res_json = {"ok": resp.status == 200, "raw": body[:300]}
        return res_json


def _subir_carpeta_oauth(local_folder: str, rel_folder_parts: list[str]) -> dict:
    """Sube todos los archivos de local_folder usando Google Drive API v3 con credenciales OAuth2."""
    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    raw_json = os.environ.get("GOOGLE_DRIVE_OAUTH_JSON", "").strip()
    if raw_json:
        info = json.loads(raw_json)
    elif os.path.exists(OAUTH_FILE):
        with open(OAUTH_FILE, "r", encoding="utf-8") as f:
            info = json.load(f)
    else:
        return {"conectado": False, "motivo": "No hay credenciales OAuth2"}

    creds = Credentials.from_authorized_user_info(info, scopes=["https://www.googleapis.com/auth/drive"])
    if creds.expired and creds.refresh_token:
        creds.refresh(Request())

    service = build("drive", "v3", credentials=creds, cache_discovery=False)

    # Navegar/crear subcarpetas dentro de la carpeta raíz
    parent_id = DEFAULT_ROOT_FOLDER_ID
    for part in rel_folder_parts:
        safe_part = part.replace("'", "\\'")
        q = f"name='{safe_part}' and '{parent_id}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false"
        res = service.files().list(q=q, fields="files(id, name)", pageSize=5).execute()
        files = res.get("files", [])
        if files:
            parent_id = files[0]["id"]
        else:
            created = service.files().create(
                body={"name": part, "mimeType": "application/vnd.google-apps.folder", "parents": [parent_id]},
                fields="id"
            ).execute()
            parent_id = created["id"]

    subidos = []
    for fname in sorted(os.listdir(local_folder)):
        fpath = os.path.join(local_folder, fname)
        if not os.path.isfile(fpath):
            continue
        safe_fn = fname.replace("'", "\\'")
        q = f"name='{safe_fn}' and '{parent_id}' in parents and trashed=false"
        existing = service.files().list(q=q, fields="files(id)", pageSize=5).execute().get("files", [])
        media = MediaFileUpload(fpath, resumable=True)
        if existing:
            service.files().update(fileId=existing[0]["id"], media_body=media).execute()
        else:
            service.files().create(body={"name": fname, "parents": [parent_id]}, media_body=media, fields="id").execute()
        subidos.append(fname)

    return {"conectado": True, "modo": "OAUTH2", "archivos_subidos": len(subidos), "archivos": subidos}


def _intentar_subida_api_google(local_folder: str, rel_folder_parts: list[str]) -> dict:
    """
    Sube todos los archivos de local_folder a Google Drive (Informes PAI Risaralda 2026)
    usando el método en nube configurado (Webhook Apps Script o API OAuth2).
    """
    _ULTIMO_ESTADO_NUBE["ultimo_intento"] = ahora_colombia_str()

    # 1. Prioridad: Google Apps Script Webhook (ideal para @gmail.com)
    if _tiene_webhook_drive():
        subidos = []
        errores = []
        for fname in sorted(os.listdir(local_folder)):
            fpath = os.path.join(local_folder, fname)
            if not os.path.isfile(fpath):
                continue
            try:
                resp = _subir_archivo_webhook(fpath, rel_folder_parts)
                if resp.get("ok"):
                    subidos.append(fname)
                else:
                    errores.append(f"{fname}: {resp.get('error') or resp}")
            except Exception as e:
                errores.append(f"{fname}: {e}")

        ok_total = len(errores) == 0 and len(subidos) > 0
        _ULTIMO_ESTADO_NUBE["ultimo_resultado"] = "OK" if ok_total else "PARCIAL_O_ERROR"
        _ULTIMO_ESTADO_NUBE["ultimo_error"] = "; ".join(errores) if errores else None
        return {
            "conectado": ok_total,
            "modo": "WEBHOOK_APPS_SCRIPT",
            "ruta": "/".join(rel_folder_parts),
            "archivos_subidos": len(subidos),
            "errores": errores
        }

    # 2. Alternativa: OAuth2 Drive API v3
    if _tiene_oauth_drive():
        try:
            res = _subir_carpeta_oauth(local_folder, rel_folder_parts)
            _ULTIMO_ESTADO_NUBE["ultimo_resultado"] = "OK" if res.get("conectado") else "ERROR"
            _ULTIMO_ESTADO_NUBE["ultimo_error"] = None
            return res
        except Exception as e:
            _ULTIMO_ESTADO_NUBE["ultimo_resultado"] = "ERROR"
            _ULTIMO_ESTADO_NUBE["ultimo_error"] = str(e)
            return {"conectado": False, "modo": "OAUTH2", "error": str(e)}

    return {
        "conectado": False,
        "motivo": "Sincronización directa en nube pendiente: configure GOOGLE_DRIVE_WEBHOOK_URL (o GOOGLE_DRIVE_OAUTH_JSON) en Railway."
    }


def _lanzar_subida_nube(local_folder: str, rel_folder_parts: list[str], async_upload: bool = True) -> dict:
    """Ejecuta la subida a Google Drive en segundo plano (para no frenar la radicación) o síncrona si se solicita."""
    if not (_tiene_webhook_drive() or _tiene_oauth_drive()):
        return _intentar_subida_api_google(local_folder, rel_folder_parts)

    if async_upload:
        def _worker():
            try:
                res = _intentar_subida_api_google(local_folder, rel_folder_parts)
                print(f"[Drive Sync Nube] {'/'.join(rel_folder_parts)} -> {res}")
            except Exception as e:
                print(f"[Drive Sync Nube] Error en segundo plano: {e}")

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        return {
            "conectado": True,
            "en_progreso": True,
            "ruta": "/".join(rel_folder_parts),
            "detalle": f"Subida directa a Google Drive ({CORREO_DESTINO}) iniciada en segundo plano."
        }

    return _intentar_subida_api_google(local_folder, rel_folder_parts)


def sincronizar_radicado_drive(municipio: str, mes: str, ano: str, archivos: dict, recibo: dict, async_upload: bool = True) -> dict:
    """
    Sube y organiza los archivos de un municipio radicado en la estructura de Drive por mes:
    Informes PAI Risaralda 2026/{MES}_{ANO}/{MUNICIPIO}/
    """
    mes = mes.upper()
    municipio = municipio.upper()

    folder_mes = f"{mes}_{ano}"
    rel_folder = os.path.join(folder_mes, municipio)
    rel_parts = [folder_mes, municipio]
    target_drive_folder = os.path.join(DRIVE_MIRROR_DIR, f"PAI_RISARALDA_{ano}", rel_folder)
    os.makedirs(target_drive_folder, exist_ok=True)

    archivos_sincronizados = []

    for clave, file_path in archivos.items():
        if file_path and os.path.exists(file_path):
            nombre_archivo = os.path.basename(file_path)
            dest_file = os.path.join(target_drive_folder, nombre_archivo)
            shutil.copy2(file_path, dest_file)
            archivos_sincronizados.append({
                "tipo": clave,
                "nombre": nombre_archivo,
                "ruta_drive": f"/{CORREO_DESTINO}/Informes PAI Risaralda 2026/{folder_mes}/{municipio}/{nombre_archivo}",
                "tamano_bytes": os.path.getsize(dest_file)
            })

    recibo_file = os.path.join(target_drive_folder, "radicado.json")
    with open(recibo_file, "w", encoding="utf-8") as f:
        json.dump(recibo, f, indent=2, ensure_ascii=False)

    archivos_sincronizados.append({
        "tipo": "RECIBO",
        "nombre": "radicado.json",
        "ruta_drive": f"/{CORREO_DESTINO}/Informes PAI Risaralda 2026/{folder_mes}/{municipio}/radicado.json",
        "tamano_bytes": os.path.getsize(recibo_file)
    })

    # Sincronización directa en Google Drive de Escritorio (si corre en Windows local)
    _sincronizar_carpeta_escritorio(rel_folder, archivos, recibo)

    # Subida directa a Google Drive en la nube (Railway)
    api_subida = _lanzar_subida_nube(target_drive_folder, rel_parts, async_upload=async_upload)

    return {
        "success": True,
        "correo": CORREO_DESTINO,
        "carpeta_nube": f"Informes PAI Risaralda 2026/{folder_mes}/{municipio}",
        "total_archivos": len(archivos_sincronizados),
        "archivos": archivos_sincronizados,
        "api_google": api_subida,
        "fecha_sincronizacion": ahora_colombia_str()
    }


def sincronizar_consolidados_drive(mes: str, ano: str, archivos_consolidados: dict, async_upload: bool = True) -> dict:
    """
    Sube los 3 consolidados finales de Risaralda para MinSalud a Google Drive:
    Informes PAI Risaralda 2026/CONSOLIDADOS_MINSALUD/{MES}_{ANO}/
    """
    mes = mes.upper()
    folder_mes = f"{mes}_{ano}"
    rel_parts = ["CONSOLIDADOS_MINSALUD", folder_mes]
    target_drive_folder = os.path.join(DRIVE_MIRROR_DIR, f"PAI_RISARALDA_{ano}", "CONSOLIDADOS_MINSALUD", folder_mes)
    os.makedirs(target_drive_folder, exist_ok=True)

    consolidados_sincronizados = []

    for clave, file_path in archivos_consolidados.items():
        if file_path and os.path.exists(file_path):
            nombre_archivo = os.path.basename(file_path)
            dest_file = os.path.join(target_drive_folder, nombre_archivo)
            shutil.copy2(file_path, dest_file)
            consolidados_sincronizados.append({
                "tipo": clave,
                "nombre": nombre_archivo,
                "ruta_drive": f"/{CORREO_DESTINO}/Informes PAI Risaralda 2026/CONSOLIDADOS_MINSALUD/{folder_mes}/{nombre_archivo}"
            })

    # Sincronización directa en Google Drive de Escritorio (si corre en Windows local)
    _sincronizar_carpeta_escritorio(os.path.join("CONSOLIDADOS_MINSALUD", folder_mes), archivos_consolidados)

    # Subida directa a Google Drive en la nube (Railway)
    api_subida = _lanzar_subida_nube(target_drive_folder, rel_parts, async_upload=async_upload)

    return {
        "success": True,
        "correo": CORREO_DESTINO,
        "carpeta_nube": f"Informes PAI Risaralda 2026/CONSOLIDADOS_MINSALUD/{folder_mes}",
        "archivos": consolidados_sincronizados,
        "api_google": api_subida
    }
