// app.js - Lógica del Portal Municipal PAI Risaralda (Claro Clínico Pro)

let archivosSeleccionados = [];
let sesionActual = null;
let usuarioSesion = null;
let offsetTiempoColombiaMs = 0;
let tiempoColombiaInfo = null;

document.addEventListener('DOMContentLoaded', () => {
  inicializarRelojColombia();
  verificarSesionInicial();
  verificarEstadoIA();
  configurarDropzone();
});

// Sincronización con Hora Legal de Colombia (America/Bogota, UTC-5)
async function inicializarRelojColombia() {
  try {
    const tInicio = Date.now();
    const res = await fetch('/api/tiempo-colombia');
    if (res.ok) {
      const data = await res.json();
      tiempoColombiaInfo = data;
      const tFin = Date.now();
      const rtt = tFin - tInicio;
      const serverTimeMs = new Date(data.hora_colombiana_iso).getTime() + (rtt / 2);
      offsetTiempoColombiaMs = serverTimeMs - tFin;

      actualizarDisplayRelojColombia();
      setInterval(actualizarDisplayRelojColombia, 1000);
      aplicarRestriccionesMeses(data);
    }
  } catch (e) {
    console.warn("Reloj Colombia:", e);
  }
}

function obtenerFechaHoraColombiaActual() {
  return new Date(Date.now() + offsetTiempoColombiaMs);
}

function actualizarDisplayRelojColombia() {
  const el = document.getElementById('reloj-colombia-txt');
  if (!el) return;
  const nowCo = obtenerFechaHoraColombiaActual();
  const partes = nowCo.toLocaleTimeString('es-CO', {
    timeZone: 'America/Bogota',
    hour12: true,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  el.textContent = partes;
}

function aplicarRestriccionesMeses(data) {
  if (!data || !data.meses_bloqueados) return;
  const selectMes = document.getElementById('select-mes');
  const selectMesModal = document.getElementById('select-mes-modal');

  const mapaBloqueados = {};
  data.meses_bloqueados.forEach(b => {
    mapaBloqueados[b.mes] = b;
  });

  [selectMes, selectMesModal].forEach(sel => {
    if (!sel) return;
    Array.from(sel.options).forEach(opt => {
      const val = opt.value;
      if (!val) return;
      if (mapaBloqueados[val]) {
        opt.disabled = true;
        opt.classList.add('text-slate-400', 'bg-slate-100');
        const bInfo = mapaBloqueados[val];
        opt.textContent = `${bInfo.nombre} 2026 (En curso - se habilita al finalizar)`;
        opt.title = bInfo.motivo || 'Mes en curso o futuro';
      } else {
        opt.disabled = false;
        opt.classList.remove('text-slate-400', 'bg-slate-100');
        const nombreMes = val.charAt(0) + val.slice(1).toLowerCase();
        opt.textContent = sel.id === 'select-mes-modal' ? `${nombreMes} 2026` : nombreMes;
      }
    });
  });
}

// 1. Verificación de Sesión y Autenticación
function verificarSesionInicial() {
  const token = sessionStorage.getItem('pai_token');
  const usuarioData = sessionStorage.getItem('pai_usuario_data');

  if (!token || !usuarioData) {
    mostrarModalLogin();
    return;
  }

  try {
    usuarioSesion = JSON.parse(usuarioData);
    if (usuarioSesion.rol === 'admin') {
      window.location.href = '/departamental';
      return;
    }
    inicializarVistaMunicipal();
  } catch (e) {
    mostrarModalLogin();
  }
}

async function verificarEstadoIA() {
  try {
    const res = await fetch('/api/ia/estado');
    if (res.ok) {
      const data = await res.json();
      const badge = document.getElementById('ia-status-badge');
      const text = document.getElementById('ia-status-text');
      if (badge && text) {
        badge.classList.remove('hidden');
        if (data.activo) {
          text.textContent = `✨ Gemini IA: Conectado`;
          badge.title = `Conectado a Google Gemini (${data.modelo})`;
        } else {
          badge.classList.remove('bg-indigo-50', 'border-indigo-200', 'text-indigo-900');
          badge.classList.add('bg-slate-100', 'border-slate-300', 'text-slate-700');
          badge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-slate-500"></span><span>IA Local</span>`;
          badge.title = data.mensaje || "Motor pedagógico local";
        }
      }
    }
  } catch (e) {
    console.warn("Estado IA:", e);
  }
}

function mostrarModalLogin() {
  document.getElementById('modal-login').classList.remove('hidden');
}

function autocompletarLogin(usuario, clave) {
  document.getElementById('login-usuario').value = usuario;
  document.getElementById('login-password').value = clave;
}

async function ejecutarLogin(e) {
  e.preventDefault();
  const u = document.getElementById('login-usuario').value.trim();
  const p = document.getElementById('login-password').value;
  const errDiv = document.getElementById('login-error');
  const btn = document.getElementById('btn-login');

  errDiv.classList.add('hidden');
  btn.disabled = true;
  btn.innerHTML = '<span>Verificando credenciales...</span>';

  try {
    const formData = new FormData();
    formData.append('usuario', u);
    formData.append('password', p);

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Credenciales incorrectas');
    }

    const data = await res.json();
    sessionStorage.setItem('pai_token', data.token);
    sessionStorage.setItem('pai_usuario_data', JSON.stringify(data));
    usuarioSesion = data;

    if (data.rol === 'admin') {
      window.location.href = '/departamental';
      return;
    }

    document.getElementById('modal-login').classList.add('hidden');
    inicializarVistaMunicipal();

  } catch (err) {
    errDiv.textContent = err.message;
    errDiv.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Ingresar a la Plataforma</span>';
  }
}

function inicializarVistaMunicipal() {
  if (!usuarioSesion) return;

  const mun = usuarioSesion.municipio || 'PEREIRA';
  const dane = usuarioSesion.dane || '66001';

  document.getElementById('label-municipio-activo').textContent = `${mun} (${dane})`;
  
  const selectMun = document.getElementById('select-municipio');
  selectMun.innerHTML = `<option value="${mun}" selected>${mun} (DANE: ${dane})</option>`;
  selectMun.disabled = true;

  document.getElementById('modal-login').classList.add('hidden');
  actualizarEstadoBotonAuditar();

  const selectMes = document.getElementById('select-mes');
  if (selectMes) {
    selectMes.removeEventListener('change', onCambioMes);
    selectMes.addEventListener('change', onCambioMes);
  }
  actualizarBadgeMes();
  verificarEstadoRadicadoMunicipal();
}

function onCambioMes() {
  const selectMes = document.getElementById('select-mes');
  if (selectMes) {
    selectMes.classList.remove('border-rose-500', 'bg-rose-50');
  }
  actualizarBadgeMes();
  verificarEstadoRadicadoMunicipal();
  actualizarEstadoBotonAuditar();
}

function actualizarBadgeMes() {
  const selectMes = document.getElementById('select-mes');
  const badge = document.getElementById('badge-mes-requerido');
  if (!badge) return;

  if (selectMes && selectMes.value) {
    badge.textContent = 'Seleccionado';
    badge.className = 'text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-full';
  } else {
    badge.textContent = 'Obligatorio';
    badge.className = 'text-[10px] font-black text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full';
  }
}

async function verificarEstadoRadicadoMunicipal() {
  if (!usuarioSesion) return;
  const mun = usuarioSesion.municipio || 'PEREIRA';
  const selectMes = document.getElementById('select-mes');
  const mes = selectMes ? selectMes.value : '';
  const banner = document.getElementById('banner-estado-municipal');
  if (!banner) return;

  // Si aún no ha seleccionado el mes, mantener banner oculto
  if (!mes) {
    banner.innerHTML = '';
    banner.classList.add('hidden');
    return;
  }

  try {
    const res = await fetch(`/api/municipio/estado/${mun}/${mes}`);
    if (!res.ok) return;
    const data = await res.json();

    if (data.estado === 'RADICADO' || data.estado === 'APROBADO_OFICIAL') {
      const esAprobadoOficial = Boolean(data.aprobado_departamental && data.aprobado_departamental.aprobado);
      banner.className = "bg-emerald-50 border-2 border-emerald-400 rounded-3xl p-5 shadow-sm space-y-2";
      banner.innerHTML = `
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black flex-shrink-0">
              ✓
            </div>
            <div>
              <span class="text-xs font-black uppercase text-emerald-950">${esAprobadoOficial ? 'Informe Aprobado Oficialmente por la Referente' : 'Informe Oficial Radicado'}</span>
              <h4 class="text-sm font-black text-slate-900">Radicado: <span class="font-mono text-emerald-800">${data.numero_radicado}</span></h4>
            </div>
          </div>
          <span class="text-[11px] font-mono font-bold text-slate-500 bg-white border border-slate-200 px-2.5 py-1 rounded-xl">${data.fecha}</span>
        </div>
        ${esAprobadoOficial ? `
          <div class="p-3 bg-white rounded-xl border border-emerald-300 text-xs font-medium text-emerald-950">
            <strong>Resolución Departamental:</strong> Justificación de inconsistencias revisada y aprobada el ${data.aprobado_departamental.fecha}. "${data.aprobado_departamental.observacion || ''}"
          </div>
        ` : ''}
        <p class="text-xs font-bold text-slate-700 pt-1 border-t border-emerald-200">
          Ya has radicado oficialmente los informes correspondientes a <strong>${mes} 2026</strong>. Si por algún motivo debes radicar una versión rectificada o con ajustes autorizados, puedes cargar tus nuevos 3 archivos a continuación para auditar y volver a radicar.
        </p>
      `;
      banner.classList.remove('hidden');
    } else if (data.estado === 'RADICADO_CON_JUSTIFICACION') {
      banner.className = "bg-amber-50 border-2 border-amber-400 rounded-3xl p-5 shadow-sm space-y-2.5";
      banner.innerHTML = `
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center font-black flex-shrink-0 text-base">
              ⚠️
            </div>
            <div>
              <span class="text-xs font-black uppercase text-amber-950">Radicado con Justificación (En Revisión)</span>
              <h4 class="text-sm font-black text-slate-900">Radicado: <span class="font-mono text-amber-900">${data.numero_radicado}</span></h4>
            </div>
          </div>
          <span class="text-[10px] font-mono font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg">${data.fecha || ''}</span>
        </div>
        <div class="p-3 bg-white rounded-xl border border-amber-300 text-xs text-slate-800 leading-relaxed">
          <div class="text-[10px] uppercase font-black text-amber-800 tracking-wider">Justificación Registrada:</div>
          <div class="mt-0.5 font-medium italic text-slate-900">"${data.justificacion || 'Inconsistencias justificadas por el municipio'}"</div>
        </div>
        <p class="text-xs font-bold text-amber-950">
          ℹ️ Tu informe fue recibido con inconsistencias justificadas. La <strong>Referente Departamental del PAI</strong> revisará tu reporte en el módulo de supervisión para su aprobación oficial o solicitud de ajustes.
        </p>
      `;
      banner.classList.remove('hidden');
    } else if (data.estado === 'DEVUELTO') {
      banner.className = "bg-amber-50 border-2 border-amber-400 rounded-3xl p-5 shadow-sm space-y-2.5";
      banner.innerHTML = `
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center font-black flex-shrink-0 text-base">
              ↩️
            </div>
            <div>
              <span class="text-xs font-black uppercase text-amber-950">Informe Devuelto por la Secretaría Departamental</span>
              <h4 class="text-sm font-black text-slate-900">Se requiere corrección para el mes de <span class="text-amber-950 uppercase">${mes}</span></h4>
            </div>
          </div>
          <span class="text-[10px] font-mono font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg">${data.fecha_devolucion || ''}</span>
        </div>
        <div class="p-3 bg-white rounded-xl border border-amber-300 text-xs font-bold text-slate-800">
          <div class="text-[10px] uppercase font-black text-amber-800 tracking-wider">Motivo de Devolución Oficial:</div>
          <div class="mt-0.5 font-medium text-slate-900 italic">"${data.motivo || 'Ajustes solicitados'}"</div>
          ${data.radicado_previo ? `<div class="text-[10px] font-mono text-slate-500 mt-1">Radicado devuelto: ${data.radicado_previo}</div>` : ''}
        </div>
        <p class="text-xs font-bold text-amber-950">
          👉 Realiza los ajustes necesarios en tus plantillas, sube los 3 archivos a continuación y haz clic en <strong>"Auditar Informes con IA"</strong> para re-radicar oficialmente.
        </p>
      `;
      banner.classList.remove('hidden');
    } else {
      banner.innerHTML = '';
      banner.classList.add('hidden');
    }
  } catch (e) {
    console.warn("Estado municipal:", e);
  }
}

function cerrarSesionUsuario() {
  const token = sessionStorage.getItem('pai_token');
  if (token) {
    const fd = new FormData();
    fd.append('token', token);
    fetch('/api/auth/logout', { method: 'POST', body: fd }).catch(() => {});
  }
  sessionStorage.clear();
  window.location.reload();
}

// 2. Drag & Drop y Carga de Archivos
function configurarDropzone() {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');

  ['dragenter', 'dragover'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.add('dropzone-dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dropzone-dragover');
    }, false);
  });

  dropzone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    agregarArchivos(dt.files);
  });

  fileInput.addEventListener('change', (e) => {
    agregarArchivos(e.target.files);
  });

  const modalSelect = document.getElementById('select-mes-modal');
  if (modalSelect) {
    modalSelect.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmarMesSeleccionadoModal();
      }
    });
  }

  const modalEl = document.getElementById('modal-seleccionar-mes');
  if (modalEl) {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) {
        cerrarModalSeleccionarMes();
      }
    });
  }
}

// Modal de Selección Obligatoria de Mes
let callbackDespuesDeSeleccionarMes = null;

function abrirModalSeleccionarMes(callback = null) {
  callbackDespuesDeSeleccionarMes = callback;
  const modal = document.getElementById('modal-seleccionar-mes');
  const modalSelect = document.getElementById('select-mes-modal');
  const mainSelect = document.getElementById('select-mes');

  if (tiempoColombiaInfo) {
    aplicarRestriccionesMeses(tiempoColombiaInfo);
  }

  if (modalSelect && mainSelect) {
    modalSelect.value = mainSelect.value || '';
  }
  if (modal) {
    modal.classList.remove('hidden');
    if (modalSelect) {
      setTimeout(() => modalSelect.focus(), 80);
    }
  }
}

function cerrarModalSeleccionarMes() {
  const modal = document.getElementById('modal-seleccionar-mes');
  if (modal) modal.classList.add('hidden');
  callbackDespuesDeSeleccionarMes = null;
}

function confirmarMesSeleccionadoModal() {
  const modalSelect = document.getElementById('select-mes-modal');
  const val = modalSelect ? modalSelect.value : '';
  if (!val) {
    if (modalSelect) {
      modalSelect.classList.add('border-rose-500', 'ring-4', 'ring-rose-200');
      setTimeout(() => modalSelect.classList.remove('border-rose-500', 'ring-4', 'ring-rose-200'), 2500);
    }
    alert('Por favor selecciona el mes correspondiente a los informes que estás reportando.');
    return;
  }

  const mainSelect = document.getElementById('select-mes');
  if (mainSelect) {
    mainSelect.value = val;
    mainSelect.classList.remove('border-rose-500', 'bg-rose-50');
    actualizarBadgeMes();
  }

  cerrarModalSeleccionarMes();
  verificarEstadoRadicadoMunicipal();
  actualizarEstadoBotonAuditar();

  if (typeof callbackDespuesDeSeleccionarMes === 'function') {
    const cb = callbackDespuesDeSeleccionarMes;
    callbackDespuesDeSeleccionarMes = null;
    cb();
  }
}

function agregarArchivos(files) {
  for (const f of files) {
    if (!archivosSeleccionados.some(x => x.name === f.name && x.size === f.size)) {
      archivosSeleccionados.push(f);
    }
  }
  renderizarListaArchivos();
  actualizarEstadoBotonAuditar();

  // Si no se ha elegido el mes, preguntar de inmediato al usuario con el modal interactivo
  const selectMes = document.getElementById('select-mes');
  if (archivosSeleccionados.length > 0 && selectMes && !selectMes.value) {
    abrirModalSeleccionarMes();
  }
}

function removerArchivo(index) {
  archivosSeleccionados.splice(index, 1);
  renderizarListaArchivos();
  actualizarEstadoBotonAuditar();
}

function renderizarListaArchivos() {
  const container = document.getElementById('file-list-container');
  const list = document.getElementById('file-list');
  list.innerHTML = '';

  if (archivosSeleccionados.length === 0) {
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  archivosSeleccionados.forEach((f, idx) => {
    const item = document.createElement('div');
    item.className = 'flex items-center justify-between p-3.5 rounded-2xl bg-white border-2 border-slate-200 shadow-sm text-xs';
    
    const sizeKb = (f.size / 1024).toFixed(0);
    const ext = f.name.split('.').pop().toLowerCase();
    const isXlsm = ext === 'xlsm';

    item.innerHTML = `
      <div class="flex items-center gap-3 overflow-hidden">
        <div class="w-8 h-8 rounded-lg ${isXlsm ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'} flex items-center justify-center font-bold text-xs flex-shrink-0">
          ${isXlsm ? 'MB' : 'XLS'}
        </div>
        <span class="font-extrabold text-slate-900 truncate max-w-[280px]" title="${f.name}">${f.name}</span>
        <span class="text-slate-500 font-mono text-[11px]">(${sizeKb} KB)</span>
      </div>
      <button onclick="removerArchivo(${idx})" class="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition" title="Quitar archivo">
        ✕
      </button>
    `;
    list.appendChild(item);
  });
}

function actualizarEstadoBotonAuditar() {
  const btn = document.getElementById('btn-auditar');
  btn.disabled = !(archivosSeleccionados.length > 0);
}

// 3. Ejecutar Auditoría
async function ejecutarAuditoria() {
  if (archivosSeleccionados.length === 0 || !usuarioSesion) return;

  const mun = usuarioSesion.municipio || document.getElementById('select-municipio').value;
  const selectMes = document.getElementById('select-mes');
  const mes = selectMes ? selectMes.value : '';
  const ano = document.getElementById('input-ano').value;

  if (!mes) {
    if (selectMes) {
      selectMes.classList.add('border-rose-500', 'bg-rose-50');
      selectMes.focus();
    }
    abrirModalSeleccionarMes(() => ejecutarAuditoria());
    return;
  }

  // Validación de Cierre Mensual Oficial PAI
  if (tiempoColombiaInfo && tiempoColombiaInfo.meses_bloqueados) {
    const bloqueado = tiempoColombiaInfo.meses_bloqueados.find(b => b.mes === mes);
    if (bloqueado) {
      alert(`⚠️ Radicación no permitida:\n\n${bloqueado.motivo}`);
      return;
    }
  }

  const btn = document.getElementById('btn-auditar');
  const spinner = document.getElementById('audit-loading');
  const resultsDiv = document.getElementById('audit-results');

  btn.disabled = true;
  spinner.classList.remove('hidden');
  resultsDiv.classList.add('hidden');
  resultsDiv.innerHTML = '';

  const formData = new FormData();
  formData.append('municipio', mun);
  formData.append('mes', mes);
  formData.append('ano', ano);

  try {
    // Leer cada archivo en memoria (Blob) antes de enviarlo para evitar ERR_UPLOAD_FILE_CHANGED
    // cuando Excel o OneDrive tienen el archivo abierto en Windows durante la subida.
    for (const f of archivosSeleccionados) {
      try {
        const buf = await f.arrayBuffer();
        formData.append('archivos', new Blob([buf], { type: f.type || 'application/octet-stream' }), f.name);
      } catch (readErr) {
        throw new Error(`No se pudo leer el archivo "${f.name}". Por favor cierra Excel si lo tienes abierto, vuelve a seleccionarlo e intenta nuevamente.`);
      }
    }

    let res = null;
    let lastFetchErr = null;
    for (let intento = 1; intento <= 2; intento++) {
      try {
        res = await fetch('/api/auditar', {
          method: 'POST',
          body: formData
        });
        lastFetchErr = null;
        break;
      } catch (netErr) {
        lastFetchErr = netErr;
        if (intento < 2) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    }

    if (lastFetchErr || !res) {
      throw new Error('No se pudo completar la conexión con el servidor (posible inestabilidad de red o archivo abierto en Excel). Cierra los archivos de Excel, verifica tu conexión a internet e intenta nuevamente.');
    }

    if (!res.ok) {
      let detail = `Error del servidor (HTTP ${res.status})`;
      try {
        const errData = await res.json();
        detail = errData.detail || detail;
      } catch (_) {}
      throw new Error(detail);
    }

    const data = await res.json();
    sesionActual = data.session_id;
    renderizarResultadosAuditoria(data);
  } catch (err) {
    alert("Error al auditar: " + err.message);
  } finally {
    spinner.classList.add('hidden');
    btn.disabled = false;
  }
}

// 4. Renderizar Resultados en Claro Clínico Pro
function renderizarResultadosAuditoria(data) {
  const resultsDiv = document.getElementById('audit-results');
  resultsDiv.classList.remove('hidden');

  const resAud = data.resumen_auditoria;
  const aprobado = data.puede_radicar;

  const dDosis = data.detalle_dosis || {};
  const dMov = data.detalle_movimiento || {};
  const dExt = data.detalle_extranjeros || {};
  const cruce = data.cruce_colombianos;
  const cruceExt = data.cruce_extranjeros;
  const cruceDep = data.cruce_deposito || (dMov && dMov.cruce_deposito);

  // 1. Checklist de Reglas
  const reglas = [
    {
      nombre: "Regla de Oro Demográfica PAI (541 Columnas)",
      archivo: "Dosis Aplicadas",
      ok: dDosis.resumen_coherencia ? (dDosis.resumen_coherencia.coincidencia_genero_regimen && dDosis.resumen_coherencia.coincidencia_genero_etnico) : true,
      desc: "Suma(Género) == Suma(Régimen) == Suma(Pertenencia Étnica)"
    },
    {
      nombre: "Recálculo Anti-Adulteración de Fórmulas",
      archivo: "Dosis Aplicadas",
      ok: dDosis.resumen_coherencia ? (dDosis.resumen_coherencia.formulas_adulteradas === 0) : true,
      desc: "Comprobación fila por fila contra fórmulas alteradas o sobreescritas"
    },
    {
      nombre: "Continuidad Intermensual de Saldos (Regla 1)",
      archivo: "Movimiento Biológicos",
      ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla1_continuidad_saldos : true,
      desc: "Saldo Anterior mes actual == Saldo Siguiente mes anterior oficial"
    },
    {
      nombre: "Coherencia de 5 Lotes vs Saldo Siguiente (Regla 2)",
      archivo: "Movimiento Biológicos",
      ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla2_flag_verdadero : true,
      desc: "Suma de dosis en las 5 celdas de lotes == Saldo Siguiente (Col N = Col M)"
    },
    {
      nombre: "Cruce Entregas Depósito Departamental (Regla 3)",
      archivo: "Movimiento vs Kardex",
      ok: cruceDep ? (cruceDep.disponible ? (cruceDep.resumen.biologicos_exactos === cruceDep.resumen.biologicos_total) : true) : true,
      pendiente: cruceDep && !cruceDep.disponible,
      desc: (cruceDep && !cruceDep.disponible)
        ? "Depósito pendiente de cargar Kardex para este mes (No bloquea radicación)"
        : "Dosis recibidas (Col 5) vs despachadas en Kardex oficial por el Depósito Departamental"
    },
    {
      nombre: "Catálogo Maestro de Lotes Oficiales (Regla 4)",
      archivo: "Movimiento Biológicos",
      ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla4_lotes_oficiales : true,
      desc: "Lotes registrados contra el catálogo maestro del Depósito de Risaralda"
    },
    {
      nombre: "Diluyentes en Liofilizados (Regla 6)",
      archivo: "Movimiento Biológicos",
      ok: !(dMov.errores || []).some(e => e.regla === 'REGLA_6_DILUYENTES_INSUFICIENTES'),
      desc: "Diluyentes utilizados >= Vacunas reconstituidas utilizadas"
    },
    {
      nombre: "Racionalidad de 11 Causas de Pérdida (Regla 5)",
      archivo: "Movimiento Biológicos",
      ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla5_racionalidad_perdidas : true,
      desc: "Suma de 11 causas == Total Pérdidas reportadas"
    },
    {
      nombre: "Coherencia Matricial en Países Fronterizos",
      archivo: "Vacunados Extranjeros",
      ok: !(dExt.errores || []).some(e => e.tipo === 'DESCUADRE_EXTRANJEROS'),
      desc: "Total Género == Total Régimen en las 6 hojas de países migrantes"
    },
    {
      nombre: "Cruce Dosis Extranjeros vs Movimiento (Bloqueante)",
      archivo: "Extranjeros vs Movimiento",
      ok: cruceExt ? (cruceExt.discrepancias_observadas === 0) : !(dExt.errores || []).some(e => e.tipo === 'CRUCE_EXTRANJEROS_MOVIMIENTO'),
      desc: "Dosis aplicadas a extranjeros (6 hojas de países) == Dosis extranjeros en Movimiento (Col 7)"
    }
  ];

  let htmlReglas = `
    <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm bg-white">
      <div class="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span class="text-xs font-black uppercase text-slate-800 tracking-wider">📋 Checklist de Reglas de Auditoría Auditadas</span>
        <span class="text-[11px] font-bold text-slate-600">${reglas.filter(r => r.ok).length}/${reglas.length} Reglas Cumplidas</span>
      </div>
      <div class="divide-y divide-slate-100 text-xs">
  `;

  reglas.forEach(r => {
    htmlReglas += `
      <div class="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition">
        <div class="space-y-0.5">
          <div class="font-bold text-slate-900 flex items-center gap-2">
            <span>${r.nombre}</span>
            <span class="text-[10px] font-mono font-normal text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">${r.archivo}</span>
          </div>
          <div class="text-[11px] text-slate-600">${r.desc}</div>
        </div>
        <div>
          <span class="px-2.5 py-1 rounded-full text-[11px] font-black flex items-center gap-1 ${r.ok ? (r.pendiente ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-emerald-100 text-emerald-900 border border-emerald-300') : 'bg-rose-100 text-rose-900 border border-rose-300'}">
            ${r.ok ? (r.pendiente ? '⏳ PENDIENTE KARDEX' : '✓ CUMPLE') : '✕ BLOQUEA'}
          </span>
        </div>
      </div>
    `;
  });
  htmlReglas += `</div></div>`;

  // 2. Cruce Oficial Regla 3: Despachado Depósito Departamental (Kardex) vs Recibido Municipio (Col 5)
  let htmlCruceDeposito = '';
  if (cruceDep && cruceDep.items && cruceDep.items.length > 0) {
    const resDep = cruceDep.resumen || {};
    const esDisponible = cruceDep.disponible !== false;

    if (!esDisponible) {
      // Vista amigable cuando el Kardex está pendiente de carga por la Secretaría Departamental
      htmlCruceDeposito = `
        <div class="rounded-2xl border-2 border-amber-200 overflow-hidden shadow-sm bg-white">
          <div class="bg-amber-50 px-4 py-2.5 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase text-amber-950 tracking-wider">📦 Cruce Depósito Departamental vs Recibido (Regla 3)</span>
            </div>
            <span class="text-[11px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full">
              ⏳ Pendiente Conciliación con Kardex Departamental
            </span>
          </div>
          <div class="p-4 bg-amber-50/50 border-b border-amber-200 text-xs space-y-1.5 text-amber-900">
            <div class="font-bold flex items-center gap-1.5">
              <span>ℹ️</span>
              <span>El Centro de Acopio Departamental aún no ha registrado despachos en Kardex para este municipio en este periodo.</span>
            </div>
            <p class="text-[11px] text-amber-800">
              Las <b>${(resDep.total_recibido || 0).toLocaleString()}</b> dosis recibidas que registró en la Columna 5 se radican con base en sus actas físicas de entrega oficial y se conciliarán administrativamente cuando el Depósito actualice el Kardex. <b>No bloquea la radicación de su informe.</b>
            </p>
          </div>
          <div class="max-h-64 overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-100 text-[10px] uppercase font-black text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th class="p-2.5 pl-4">Insumo / Biológico</th>
                  <th class="p-2.5 text-center">Grupo</th>
                  <th class="p-2.5 text-right">Recibido Municipio (Col 5)</th>
                  <th class="p-2.5 pr-4 text-center">Estado de Conciliación</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 font-medium text-slate-800">
      `;

      cruceDep.items.forEach(it => {
        htmlCruceDeposito += `
          <tr class="hover:bg-slate-50 transition">
            <td class="p-2.5 pl-4 font-bold text-slate-900">${it.insumo}</td>
            <td class="p-2.5 text-center">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${it.grupo === 'Biológico' ? 'bg-indigo-100 text-indigo-900 border border-indigo-200' : 'bg-slate-100 text-slate-800 border border-slate-200'}">
                ${it.grupo}
              </span>
            </td>
            <td class="p-2.5 text-right font-mono font-bold">${it.recibido_municipio.toLocaleString()}</td>
            <td class="p-2.5 pr-4 text-center">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                ⏳ Pendiente Kardex
              </span>
            </td>
          </tr>
        `;
      });

      htmlCruceDeposito += `
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else {
      // Vista completa con comparación matemática contra Kardex activo
      htmlCruceDeposito = `
        <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm bg-white">
          <div class="bg-indigo-50 px-4 py-2.5 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase text-indigo-950 tracking-wider">📦 Cruce Oficial: Entregas Depósito Departamental vs Recibido por Municipio (Regla 3)</span>
            </div>
            <span class="text-[11px] font-bold text-indigo-900 bg-indigo-100/70 border border-indigo-200 px-2.5 py-0.5 rounded-full">
              ${resDep.biologicos_exactos || 0}/${resDep.biologicos_total || 0} Biológicos 100% Coincidentes (${resDep.porcentaje_coincidencia || 0}%)
            </span>
          </div>
          <div class="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
            <div class="bg-white p-2 rounded-xl border border-slate-200">
              <div class="text-[10px] uppercase font-bold text-slate-500">Despachado Depósito</div>
              <div class="text-base font-black text-slate-900 font-mono">${(resDep.total_despachado || 0).toLocaleString()}</div>
            </div>
            <div class="bg-white p-2 rounded-xl border border-slate-200">
              <div class="text-[10px] uppercase font-bold text-slate-500">Recibido Municipio</div>
              <div class="text-base font-black text-slate-900 font-mono">${(resDep.total_recibido || 0).toLocaleString()}</div>
            </div>
            <div class="bg-white p-2 rounded-xl border border-slate-200">
              <div class="text-[10px] uppercase font-bold text-emerald-700">Coincidencias Exactas</div>
              <div class="text-base font-black text-emerald-800 font-mono">${resDep.total_coincidencias || 0}</div>
            </div>
            <div class="bg-white p-2 rounded-xl border border-slate-200">
              <div class="text-[10px] uppercase font-bold text-amber-700">Diferencias Detectadas</div>
              <div class="text-base font-black text-amber-800 font-mono">${resDep.total_diferencias || 0}</div>
            </div>
          </div>
          <div class="max-h-64 overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-100 text-[10px] uppercase font-black text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th class="p-2.5 pl-4">Insumo / Biológico</th>
                  <th class="p-2.5 text-center">Grupo</th>
                  <th class="p-2.5 text-right">Despacho Kardex</th>
                  <th class="p-2.5 text-right">Recibido Municipio</th>
                  <th class="p-2.5 text-right">Diferencia</th>
                  <th class="p-2.5 pr-4 text-center">Estado</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 font-medium text-slate-800">
      `;

      cruceDep.items.forEach(it => {
        const esMatch = Math.abs(it.diferencia) < 0.001;
        const lotesTxt = (it.lotes_despachados && it.lotes_despachados.length > 0)
          ? `<div class="text-[10px] font-mono text-slate-500">Lotes Kardex: ${it.lotes_despachados.join(', ')}</div>`
          : '';
        htmlCruceDeposito += `
          <tr class="hover:bg-slate-50 transition">
            <td class="p-2.5 pl-4">
              <div class="font-bold text-slate-900">${it.insumo}</div>
              ${lotesTxt}
            </td>
            <td class="p-2.5 text-center">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${it.grupo === 'Biológico' ? 'bg-indigo-100 text-indigo-900 border border-indigo-200' : (it.grupo === 'Diluyente' ? 'bg-teal-100 text-teal-900 border border-teal-200' : 'bg-slate-100 text-slate-800 border border-slate-200')}">
                ${it.grupo}
              </span>
            </td>
            <td class="p-2.5 text-right font-mono font-bold">${it.despachado_deposito.toLocaleString()}</td>
            <td class="p-2.5 text-right font-mono font-bold">${it.recibido_municipio.toLocaleString()}</td>
            <td class="p-2.5 text-right font-mono font-black ${esMatch ? 'text-emerald-700' : 'text-amber-700'}">
              ${it.diferencia > 0 ? '+' + it.diferencia : it.diferencia}
            </td>
            <td class="p-2.5 pr-4 text-center">
              <span class="text-[10px] font-black px-2 py-0.5 rounded-full ${esMatch ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-amber-100 text-amber-900 border border-amber-300'}">
                ${esMatch ? '✓ Exacta' : '⚠️ ' + (it.diferencia > 0 ? '+' : '') + it.diferencia}
              </span>
            </td>
          </tr>
        `;
      });

      htmlCruceDeposito += `
              </tbody>
            </table>
          </div>
        </div>
      `;
    }
  }

  // 2.1 Tabla Comparativa Cruzada (Dosis Aplicadas a Colombianos vs Movimiento Colombianos)
  let htmlCruce = '';
  if (cruce && cruce.tabla_comparativa && cruce.tabla_comparativa.length > 0) {
    htmlCruce = `
      <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm bg-white">
        <div class="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
          <span class="text-xs font-black uppercase text-slate-800 tracking-wider">⚖️ Comparación Cruzada: Dosis Aplicadas (Plantilla) vs Movimiento (Colombianos)</span>
          <span class="text-[11px] font-bold text-slate-600">${cruce.coincidencias_exactas} Coincidencias • ${cruce.discrepancias_observadas} Diferencias (${cruce.porcentaje_coincidencia}%)</span>
        </div>
        <div class="max-h-60 overflow-y-auto">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 text-[10px] uppercase font-black text-slate-600 border-b border-slate-200 sticky top-0">
              <tr>
                <th class="p-2.5 pl-4">Biológico</th>
                <th class="p-2.5 text-right">Dosis Plantilla</th>
                <th class="p-2.5 text-right">Dosis Movimiento</th>
                <th class="p-2.5 text-right">Diferencia</th>
                <th class="p-2.5 pr-4 text-center">Estado</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 font-medium text-slate-800">
    `;

    cruce.tabla_comparativa.forEach(f => {
      const esMatch = f.diferencia === 0;
      htmlCruce += `
        <tr class="hover:bg-slate-50 transition">
          <td class="p-2.5 pl-4 font-bold text-slate-900">${f.biologico}</td>
          <td class="p-2.5 text-right font-mono font-bold">${f.dosis_plantilla.toLocaleString()}</td>
          <td class="p-2.5 text-right font-mono font-bold">${f.dosis_movimiento.toLocaleString()}</td>
          <td class="p-2.5 text-right font-mono font-black ${esMatch ? 'text-emerald-700' : 'text-amber-700'}">${f.diferencia > 0 ? '+' + f.diferencia : f.diferencia}</td>
          <td class="p-2.5 pr-4 text-center">
            <span class="text-[10px] font-black px-2 py-0.5 rounded-full ${esMatch ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-amber-100 text-amber-900 border border-amber-300'}">
              ${esMatch ? '✓ Exacta' : '⚠️ ' + f.diferencia}
            </span>
          </td>
        </tr>
      `;
    });

    htmlCruce += `
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 2.2 Tabla Comparativa Cruzada BLOQUEANTE (Plantilla Extranjeros 6 hojas vs Movimiento Extranjeros Col 7)
  let htmlCruceExtranjeros = '';
  if (cruceExt && cruceExt.tabla_comparativa && cruceExt.tabla_comparativa.length > 0) {
    const extBloquea = cruceExt.discrepancias_observadas > 0;
    htmlCruceExtranjeros = `
      <div class="rounded-2xl border-2 ${extBloquea ? 'border-rose-300' : 'border-emerald-200'} overflow-hidden shadow-sm bg-white">
        <div class="${extBloquea ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'} px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-black uppercase ${extBloquea ? 'text-rose-950' : 'text-emerald-950'} tracking-wider">🌎 Comparación Cruzada: Dosis Extranjeros (6 Hojas) vs Movimiento (Col 7 — Bloqueante)</span>
          <span class="text-[11px] font-bold ${extBloquea ? 'text-rose-800' : 'text-emerald-800'}">Plantilla: ${cruceExt.total_dosis_plantilla.toLocaleString()} • Movimiento: ${cruceExt.total_dosis_movimiento_extranjeros.toLocaleString()} • ${cruceExt.coincidencias_exactas} Coincidencias • ${cruceExt.discrepancias_observadas} Diferencias (${cruceExt.porcentaje_coincidencia}%)</span>
        </div>
        <div class="max-h-60 overflow-y-auto">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 text-[10px] uppercase font-black text-slate-600 border-b border-slate-200 sticky top-0">
              <tr>
                <th class="p-2.5 pl-4">Biológico</th>
                <th class="p-2.5 text-right">Dosis Extranjeros (6 Hojas)</th>
                <th class="p-2.5 text-right">Movimiento Extranjeros (Col 7)</th>
                <th class="p-2.5 text-right">Diferencia</th>
                <th class="p-2.5 pr-4 text-center">Estado</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 font-medium text-slate-800">
    `;

    cruceExt.tabla_comparativa.forEach(f => {
      const esMatch = f.diferencia === 0;
      htmlCruceExtranjeros += `
        <tr class="hover:bg-slate-50 transition ${esMatch ? '' : 'bg-rose-50/40'}">
          <td class="p-2.5 pl-4 font-bold text-slate-900">${f.biologico}</td>
          <td class="p-2.5 text-right font-mono font-bold">${f.dosis_plantilla.toLocaleString()}</td>
          <td class="p-2.5 text-right font-mono font-bold">${f.dosis_movimiento.toLocaleString()}</td>
          <td class="p-2.5 text-right font-mono font-black ${esMatch ? 'text-emerald-700' : 'text-rose-700'}">${f.diferencia > 0 ? '+' + f.diferencia : f.diferencia}</td>
          <td class="p-2.5 pr-4 text-center">
            <span class="text-[10px] font-black px-2 py-0.5 rounded-full ${esMatch ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-rose-100 text-rose-900 border border-rose-300'}">
              ${esMatch ? '✓ Exacta' : '✕ Bloquea (' + (f.diferencia > 0 ? '+' : '') + f.diferencia + ')'}
            </span>
          </td>
        </tr>
      `;
    });

    htmlCruceExtranjeros += `
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  let html = `
    <div class="rounded-3xl border-2 p-6 md:p-8 space-y-6 shadow-sm ${aprobado ? 'bg-emerald-50/90 border-emerald-400' : 'bg-rose-50/90 border-rose-400'}">
      
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div class="flex items-center gap-4">
          <div class="w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl font-black shadow-md flex-shrink-0 ${aprobado ? 'bg-emerald-700' : 'bg-rose-700'}">
            ${aprobado ? '✓' : '✕'}
          </div>
          <div>
            <span class="text-xs font-black uppercase tracking-wider px-3 py-0.5 rounded-full ${aprobado ? 'bg-emerald-200 border border-emerald-400 text-emerald-950' : 'bg-rose-200 border border-rose-400 text-rose-950'}">
              ${aprobado ? 'Dictamen: Aprobado' : 'Inconsistencias Críticas Detectadas'}
            </span>
            <h3 class="text-xl font-black text-slate-950 mt-1">
              ${aprobado ? '¡INFORME 100% AUDITADO Y LISTO PARA RADICAR!' : 'INFORME BLOQUEADO: REQUIERE CORRECCIONES'}
            </h3>
            <p class="text-xs font-bold text-slate-700 mt-0.5">
              ${data.municipio} • Reporte Oficial de ${data.mes} ${data.ano || '2026'}
            </p>
          </div>
        </div>

        ${aprobado ? `
          <button onclick="radicarInforme()" class="py-3.5 px-6 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs shadow-lg shadow-emerald-700/25 transition flex items-center justify-center gap-2 transform hover:scale-105">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <span>Radicar Informe Oficial</span>
          </button>
        ` : `
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div class="px-4 py-2.5 rounded-xl bg-rose-200 border border-rose-300 text-rose-950 text-xs font-black flex items-center gap-2">
              <span>🔒 Errores Bloqueantes</span>
            </div>
            <button onclick="abrirModalJustificacion()" class="py-3 px-5 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-lg shadow-amber-600/25 transition flex items-center justify-center gap-2 transform hover:scale-105">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              <span>Justificar Incoherencias para Radicar</span>
            </button>
          </div>
        `}
      </div>

      <!-- Métricas Clave en Tarjetas Blancas -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t-2 ${aprobado ? 'border-emerald-300' : 'border-rose-300'}">
        <div class="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-sm">
          <div class="text-xs font-black uppercase text-slate-700">Dosis Aplicadas</div>
          <div class="text-2xl font-black text-slate-950 mt-1">${resAud.metricas.dosis_aplicadas_nacionales.toLocaleString()}</div>
          <div class="text-xs text-emerald-800 font-extrabold mt-0.5">✓ Matriz Demográfica</div>
        </div>
        <div class="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-sm">
          <div class="text-xs font-black uppercase text-slate-700">Dosis Movimiento</div>
          <div class="text-2xl font-black text-slate-950 mt-1">${resAud.metricas.dosis_movimiento_total.toLocaleString()}</div>
          <div class="text-xs text-emerald-800 font-extrabold mt-0.5">✓ Inventario Lotes</div>
        </div>
        <div class="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-sm">
          <div class="text-xs font-black uppercase text-slate-700">Dosis Pérdidas</div>
          <div class="text-2xl font-black text-amber-800 mt-1">${resAud.metricas.dosis_perdidas_total.toLocaleString()}</div>
          <div class="text-xs text-amber-800 font-extrabold mt-0.5">11 Causas Evaluadas</div>
        </div>
        <div class="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-sm">
          <div class="text-xs font-black uppercase text-slate-700">Extranjeros</div>
          <div class="text-2xl font-black text-blue-900 mt-1">${resAud.metricas.vacunados_extranjeros.toLocaleString()}</div>
          <div class="text-xs text-blue-800 font-extrabold mt-0.5">6 Países Validados</div>
        </div>
      </div>

      <!-- Checklist de Reglas -->
      ${htmlReglas}

      <!-- Cruce Oficial Entregas Depósito Departamental vs Recibido Municipio (Regla 3) -->
      ${htmlCruceDeposito}

      <!-- Cruce Comparativo Dosis vs Movimiento -->
      ${htmlCruce}

      <!-- Cruce Comparativo Extranjeros vs Movimiento (Bloqueante) -->
      ${htmlCruceExtranjeros}

      <!-- Dictamen Pedagógico de IA -->
      <div class="bg-white border-2 ${aprobado ? 'border-emerald-300' : 'border-rose-300'} rounded-2xl p-6 space-y-4 shadow-sm">
        <div class="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-200">
          <div class="flex items-center gap-2 text-xs font-black uppercase tracking-wider ${aprobado ? 'text-emerald-900' : 'text-rose-900'}">
            <svg class="w-5 h-5 text-indigo-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
            <span>Dictamen del Asistente PAI Risaralda</span>
          </div>
          <span class="text-xs font-black px-3 py-1 rounded-full border ${resAud.usando_gemini ? 'bg-indigo-100 border-indigo-300 text-indigo-950' : 'bg-slate-100 border-slate-300 text-slate-800'}">
            ${resAud.usando_gemini ? '✨ ' + (resAud.motor_ia || 'Gemini IA') : '🤖 ' + (resAud.motor_ia || 'Motor Local')}
          </span>
        </div>
        <div class="dictamen-contenido text-sm font-medium text-slate-900 leading-relaxed bg-slate-50 p-5 rounded-2xl border border-slate-200">
          ${(window.marked && window.marked.parse) ? marked.parse(resAud.dictamen_pedagogico) : resAud.dictamen_pedagogico.replace(/\n/g, '<br>')}
        </div>
      </div>

    </div>
  `;

  resultsDiv.innerHTML = html;
  resultsDiv.scrollIntoView({ behavior: 'smooth' });
}

// 5. Radicación Oficial y Sincronización a Google Drive
function abrirModalJustificacion() {
  const modal = document.getElementById('modal-justificacion');
  const txt = document.getElementById('texto-justificacion');
  if (txt) txt.value = '';
  if (modal) modal.classList.remove('hidden');
}

function cerrarModalJustificacion() {
  const modal = document.getElementById('modal-justificacion');
  if (modal) modal.classList.add('hidden');
}

async function confirmarRadicacionConJustificacion() {
  const txt = document.getElementById('texto-justificacion').value.trim();
  if (!txt || txt.length < 10) {
    alert("Por favor ingrese una justificación técnica o administrativa detallada (mínimo 10 caracteres).");
    return;
  }
  cerrarModalJustificacion();
  await radicarInforme(txt);
}

async function radicarInforme(justificacion = null) {
  if (!sesionActual) return;

  try {
    const formData = new FormData();
    formData.append('session_id', sesionActual);
    if (justificacion) {
      formData.append('justificacion', justificacion);
    }

    const res = await fetch('/api/radicar', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || "Fallo en la radicación");
    }

    const data = await res.json();
    mostrarModalRadicado(data.recibo);
    
    // Limpiar formulario tras radicar
    archivosSeleccionados = [];
    renderizarListaArchivos();
    actualizarEstadoBotonAuditar();
    document.getElementById('audit-results').classList.add('hidden');
    verificarEstadoRadicadoMunicipal();

  } catch (err) {
    alert("Error al radicar: " + err.message);
  }
}

function mostrarModalRadicado(recibo) {
  const modal = document.getElementById('modal-radicado');
  const detalle = document.getElementById('recibo-detalle');

  const esJustificado = recibo.tiene_justificacion || recibo.estado === 'RADICADO_CON_JUSTIFICACION';

  detalle.innerHTML = `
    <div><strong>N° DE RADICADO:</strong> <span class="${esJustificado ? 'text-amber-800' : 'text-emerald-800'} font-black text-sm">${recibo.numero_radicado}</span></div>
    <div><strong>MUNICIPIO:</strong> ${recibo.municipio}</div>
    <div><strong>MES DE REPORTE:</strong> ${recibo.mes} ${recibo.ano}</div>
    <div><strong>FECHA / HORA:</strong> ${recibo.fecha}</div>
    <div class="${esJustificado ? 'text-amber-900 bg-amber-100 p-2.5 rounded-xl border border-amber-300' : 'text-emerald-800'} font-black">
      ${esJustificado ? '⚠️ ESTADO: RADICADO CON JUSTIFICACIÓN (PENDIENTE REVISIÓN DEPARTAMENTAL)' : '✓ ESTADO: RADICADO Y 100% AUDITADO'}
    </div>
    ${recibo.justificacion ? `
      <div class="p-2.5 bg-white rounded-xl border border-amber-300 text-[11px] text-slate-800 font-medium leading-relaxed">
        <strong>Justificación Registrada:</strong><br>
        <span class="italic text-slate-900">"${recibo.justificacion}"</span>
      </div>
    ` : ''}
    <div class="pt-2 border-t-2 border-slate-200"><strong>DOSIS NACIONALES:</strong> ${recibo.metricas.dosis_aplicadas_nacionales.toLocaleString()}</div>
    <div><strong>DOSIS MOVIMIENTO:</strong> ${recibo.metricas.dosis_movimiento_total.toLocaleString()}</div>
    <div><strong>EXTRANJEROS:</strong> ${recibo.metricas.vacunados_extranjeros.toLocaleString()}</div>
    <div class="pt-2 border-t-2 border-slate-200 text-indigo-900 font-black">
      ☁️ GOOGLE DRIVE: Sincronizado a ${recibo.google_drive ? recibo.google_drive.correo : 'risaraldapaiweb@gmail.com'}
    </div>
    <div class="text-[10px] text-slate-500 font-mono">Carpeta: ${recibo.google_drive ? recibo.google_drive.carpeta : 'PAI_RISARALDA_2026/AGOSTO/' + recibo.municipio}</div>
  `;

  modal.classList.remove('hidden');
}

function cerrarModalRadicado() {
  document.getElementById('modal-radicado').classList.add('hidden');
}
