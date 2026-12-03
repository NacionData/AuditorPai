/**
 * Puente Oficial de Sincronización Google Drive — Sistema PAI Risaralda
 * Cuenta propietaria: risaraldapaiweb@gmail.com
 * Carpeta raíz: "Informes PAI Risaralda 2026" (ID: 1-4mvFwTCJU8Qo8Tt9_6_11cUEp_3mEVo)
 *
 * INSTRUCCIONES DE INSTALACIÓN (1 sola vez, ~2 minutos):
 * 1. Abra https://script.google.com iniciado con risaraldapaiweb@gmail.com
 * 2. Cree un "Nuevo proyecto" y pegue TODO este código en Code.gs (borrando el contenido previo).
 * 3. Guarde (Ctrl+S) con el nombre "PAI Risaralda Drive Sync".
 * 4. Clic en "Implementar" -> "Nueva implementación" -> tipo "Aplicación web":
 *      - Ejecutar como: Yo (risaraldapaiweb@gmail.com)
 *      - Quién tiene acceso: Cualquier usuario
 * 5. Autorice los permisos de Google Drive cuando se solicite y copie la "URL de la aplicación web".
 * 6. En Railway (Variables del servicio), agregue estas 2 variables:
 *      GOOGLE_DRIVE_WEBHOOK_URL    = <URL copiada de Google Apps Script>
 *      GOOGLE_DRIVE_WEBHOOK_SECRET = PAI_RISARALDA_DRIVE_2026_SEC
 */

const SECRET_TOKEN = "PAI_RISARALDA_DRIVE_2026_SEC";
const DEFAULT_ROOT_ID = "1-4mvFwTCJU8Qo8Tt9_6_11cUEp_3mEVo";

function getOrCreateSubfolder(parentFolder, name) {
  const it = parentFolder.getFoldersByName(name);
  if (it.hasNext()) {
    return it.next();
  }
  return parentFolder.createFolder(name);
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: "PAI Risaralda Drive Sync", status: "activo" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    if (SECRET_TOKEN && data.secret !== SECRET_TOKEN) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: false, error: "Token secreto inválido" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const rootId = data.root_folder_id || DEFAULT_ROOT_ID;
    let folder = DriveApp.getFolderById(rootId);

    const parts = data.folder_path || [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i]) {
        folder = getOrCreateSubfolder(folder, String(parts[i]));
      }
    }

    const filename = String(data.filename || "archivo.bin");
    const mimeType = String(data.mime_type || "application/octet-stream");
    const bytes = Utilities.base64Decode(data.content_base64);
    const blob = Utilities.newBlob(bytes, mimeType, filename);

    // Reemplazar versión previa del mismo archivo si ya existe en esa carpeta
    const existing = folder.getFilesByName(filename);
    while (existing.hasNext()) {
      existing.next().setTrashed(true);
    }

    const created = folder.createFile(blob);

    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        file_id: created.getId(),
        filename: created.getName(),
        folder: parts.join("/")
      }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
