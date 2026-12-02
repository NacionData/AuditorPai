// departamental.js - Lógica del Tablero Departamental PAI Risaralda (Gobernación)

let datosDepartamentales = [];
let filtroActual = 'todos';
let offsetTiempoColombiaMs = 0;

document.addEventListener('DOMContentLoaded', () => {
  inicializarRelojColombia();
  verificarSesionAdmin();
  verificarEstadoIA();
  cargarTableroDepartamental();
  cargarEstadoKardex();
});

// Sincronización con Hora Legal de Colombia (America/Bogota, UTC-5)
async function inicializarRelojColombia() {
  try {
    const tInicio = Date.now();
    const res = await fetch('/api/tiempo-colombia');
    if (res.ok) {
      const data = await res.json();
      const tFin = Date.now();
      const rtt = tFin - tInicio;
      const serverTimeMs = new Date(data.hora_colombiana_iso).getTime() + (rtt / 2);
      offsetTiempoColombiaMs = serverTimeMs - tFin;

      actualizarDisplayRelojColombia();
      setInterval(actualizarDisplayRelojColombia, 1000);
      actualizarOpcionesMesAdmin(data);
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

function actualizarOpcionesMesAdmin(data) {
  if (!data || !data.meses_bloqueados) return;
  const selectMesAdmin = document.getElementById('select-mes-admin');
  if (!selectMesAdmin) return;

  const mapaBloqueados = {};
  data.meses_bloqueados.forEach(b => {
    mapaBloqueados[b.mes] = b;
  });

  Array.from(selectMesAdmin.options).forEach(opt => {
    const val = opt.value;
    if (mapaBloqueados[val]) {
      const bInfo = mapaBloqueados[val];
      opt.textContent = `${bInfo.nombre} (En curso)`;
    }
  });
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

function verificarSesionAdmin() {
  const token = sessionStorage.getItem('pai_token');
  const usuarioData = sessionStorage.getItem('pai_usuario_data');

  if (!token || !usuarioData) {
    window.location.href = '/';
    return;
  }

  try {
    const user = JSON.parse(usuarioData);
    if (user.rol !== 'admin') {
      alert("Acceso restringido: Esta vista es exclusiva para el Administrador Departamental.");
      window.location.href = '/';
      return;
    }
  } catch (e) {
    window.location.href = '/';
  }
}

function cerrarSesionAdmin() {
  const token = sessionStorage.getItem('pai_token');
  if (token) {
    const fd = new FormData();
    fd.append('token', token);
    fetch('/api/auth/logout', { method: 'POST', body: fd }).catch(() => {});
  }
  sessionStorage.clear();
  window.location.href = '/';
}

// 1. Cargar Estado Departamental
async function cargarTableroDepartamental() {
  const selectEl = document.getElementById('select-mes-admin');
  const mes = selectEl ? (selectEl.value || '').trim().toUpperCase() : '';
  
  if (!mes) {
    mostrarEstadoSinMesSeleccionado();
    return;
  }

  // Cargar estado de plantillas base departamentales del mes y Kardex
  cargarEstadoPlantillasBase();
  cargarEstadoKardex();

  try {
    const res = await fetch(`/api/estado/${mes}`);
    if (!res.ok) throw new Error("Error consultando estado departamental");
    
    const data = await res.json();
    datosDepartamentales = data.detalle || [];

    document.getElementById('metric-radicados').textContent = data.radicados;
    document.getElementById('metric-radicados-sub').textContent = `${data.porcentaje_avance}% del departamento`;
    document.getElementById('metric-pendientes').textContent = data.pendientes;

    const bCountJ = document.getElementById('badge-count-justificados');
    if (bCountJ) {
      if (data.justificados > 0) {
        bCountJ.textContent = data.justificados;
        bCountJ.classList.remove('hidden');
      } else {
        bCountJ.classList.add('hidden');
      }
    }

    renderizarGrillaAdmin();
  } catch (err) {
    console.error("Error cargando tablero departamental:", err);
  }
}

function mostrarEstadoSinMesSeleccionado() {
  datosDepartamentales = [];
  document.getElementById('metric-radicados').textContent = '-';
  document.getElementById('metric-radicados-sub').textContent = 'Seleccione mes a evaluar';
  document.getElementById('metric-pendientes').textContent = '-';

  const bCountJ = document.getElementById('badge-count-justificados');
  if (bCountJ) bCountJ.classList.add('hidden');

  const grid = document.getElementById('grid-municipios-admin');
  if (grid) {
    grid.innerHTML = `
      <div class="col-span-full py-16 text-center bg-slate-50 border-2 border-dashed border-slate-300 rounded-3xl p-8 space-y-3">
        <div class="w-16 h-16 mx-auto rounded-3xl bg-indigo-100 text-indigo-700 border-2 border-indigo-200 flex items-center justify-center text-3xl shadow-sm">
          📅
        </div>
        <h4 class="text-base font-black text-slate-900">Seleccione el Mes a Evaluar</h4>
        <p class="text-xs font-bold text-slate-500 max-w-md mx-auto">
          Por favor elija en el selector superior el periodo mensual que desea auditar para consultar el semáforo de radicación de los 14 municipios de Risaralda y los informes radicados.
        </p>
      </div>
    `;
  }
}

function filtrarMunicipios(tipo) {
  filtroActual = tipo;
  
  const btnT = document.getElementById('btn-f-todos');
  const btnR = document.getElementById('btn-f-radicados');
  const btnJ = document.getElementById('btn-f-justificados');
  const btnD = document.getElementById('btn-f-devueltos');
  const btnP = document.getElementById('btn-f-pendientes');

  [btnT, btnR, btnJ, btnD, btnP].filter(Boolean).forEach(b => {
    b.className = "px-3.5 py-1.5 rounded-xl text-slate-700 hover:bg-white transition";
  });

  if (tipo === 'todos') {
    btnT.className = "px-3.5 py-1.5 rounded-xl bg-white text-slate-950 shadow-sm border border-slate-300 font-black";
  } else if (tipo === 'radicados') {
    btnR.className = "px-3.5 py-1.5 rounded-xl bg-white text-emerald-900 shadow-sm border border-emerald-300 font-black";
  } else if (tipo === 'justificados') {
    if (btnJ) btnJ.className = "px-3.5 py-1.5 rounded-xl bg-white text-amber-950 shadow-sm border border-amber-300 font-black";
  } else if (tipo === 'devueltos') {
    if (btnD) btnD.className = "px-3.5 py-1.5 rounded-xl bg-white text-amber-900 shadow-sm border border-amber-300 font-black";
  } else {
    btnP.className = "px-3.5 py-1.5 rounded-xl bg-white text-rose-900 shadow-sm border border-rose-300 font-black";
  }

  renderizarGrillaAdmin();
}

function renderizarGrillaAdmin() {
  const grid = document.getElementById('grid-municipios-admin');
  grid.innerHTML = '';

  const listaFiltrada = datosDepartamentales.filter(m => {
    if (filtroActual === 'radicados') return ['RADICADO', 'RADICADO_CON_JUSTIFICACION', 'APROBADO_OFICIAL'].includes(m.estado);
    if (filtroActual === 'justificados') return m.estado === 'RADICADO_CON_JUSTIFICACION' || (m.tiene_justificacion && m.estado !== 'DEVUELTO');
    if (filtroActual === 'devueltos') return m.estado === 'DEVUELTO';
    if (filtroActual === 'pendientes') return m.estado === 'PENDIENTE';
    return true;
  });

  listaFiltrada.forEach(m => {
    const card = document.createElement('div');
    const isRadOficial = m.estado === 'RADICADO';
    const isJustificado = m.estado === 'RADICADO_CON_JUSTIFICACION';
    const isAprobado = m.estado === 'APROBADO_OFICIAL';
    const isDev = m.estado === 'DEVUELTO';
    const isRad = isRadOficial || isJustificado || isAprobado;

    let cardBorder = 'bg-slate-50 border-slate-300';
    let badgeClass = 'bg-rose-100 text-rose-900 border border-rose-300';
    let badgeText = '⏳ PENDIENTE';

    if (isRadOficial) {
      cardBorder = 'bg-white border-emerald-300 hover:border-emerald-600';
      badgeClass = 'bg-emerald-100 text-emerald-900 border border-emerald-300';
      badgeText = '✓ RADICADO';
    } else if (isJustificado) {
      cardBorder = 'bg-amber-50/50 border-amber-400 hover:border-amber-500 ring-2 ring-amber-300/40';
      badgeClass = 'bg-amber-100 text-amber-950 border border-amber-300 font-black animate-pulse';
      badgeText = '⚠️ C/ JUSTIFICACIÓN';
    } else if (isAprobado) {
      cardBorder = 'bg-teal-50/40 border-teal-400 hover:border-teal-600';
      badgeClass = 'bg-teal-100 text-teal-900 border border-teal-300 font-black';
      badgeText = '✓ APROBADO DPTAL.';
    } else if (isDev) {
      cardBorder = 'bg-amber-50/60 border-amber-300 hover:border-amber-500';
      badgeClass = 'bg-amber-100 text-amber-900 border border-amber-300 font-black';
      badgeText = '↩️ DEVUELTO';
    }

    card.className = `p-5 rounded-3xl border-2 ${cardBorder} space-y-3 shadow-sm transition flex flex-col justify-between`;

    let infoEstado = `
      <div class="text-xs font-bold text-rose-700 mt-1">Sin radicación oficial</div>
      <div class="text-[11px] font-bold text-slate-500">Pendiente de cargue</div>
    `;

    if (isJustificado) {
      infoEstado = `
        <div class="text-xs font-mono font-bold text-amber-950 mt-1">${m.numero_radicado}</div>
        <div class="text-[11px] font-black text-amber-800">Radicado con Justificación</div>
        <div class="text-[11px] font-medium text-slate-700 italic line-clamp-2 mt-1 bg-white/90 p-1.5 rounded-lg border border-amber-200" title="${m.justificacion || ''}">
          "${m.justificacion || 'Inconsistencia justificada'}"
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">${m.fecha_radicacion || ''}</div>
      `;
    } else if (isAprobado) {
      infoEstado = `
        <div class="text-xs font-mono font-bold text-teal-900 mt-1">${m.numero_radicado}</div>
        <div class="text-[11px] font-bold text-teal-800">Justificación Aprobada por Dpto.</div>
        <div class="text-[10px] text-slate-500 mt-0.5">${m.fecha_radicacion || ''}</div>
      `;
    } else if (isRadOficial) {
      infoEstado = `
        <div class="text-xs font-mono font-bold text-emerald-800 mt-1">${m.numero_radicado}</div>
        <div class="text-[11px] font-bold text-slate-500">${m.fecha_radicacion}</div>
      `;
    } else if (isDev) {
      infoEstado = `
        <div class="text-xs font-bold text-amber-800 mt-1">Devuelto para corrección</div>
        <div class="text-[11px] font-medium text-slate-700 italic line-clamp-2" title="${m.motivo_devolucion || ''}">"${m.motivo_devolucion || 'Ajustes requeridos'}"</div>
        <div class="text-[10px] text-slate-400 mt-0.5">${m.fecha_devolucion || ''}</div>
      `;
    }

    card.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-mono font-black text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-300">
            DANE: ${m.dane}
          </span>
          <span class="text-[10px] px-3 py-1 rounded-full font-black ${badgeClass}">
            ${badgeText}
          </span>
        </div>

        <div>
          <h4 class="text-base font-black text-slate-900">${m.municipio}</h4>
          ${infoEstado}
        </div>

        <div class="pt-2 border-t-2 border-slate-100 flex items-center justify-between text-xs font-mono">
          <span class="text-slate-600 font-bold">Dosis:</span>
          <span class="font-black ${isRad ? 'text-emerald-900' : 'text-slate-400'} text-sm">${isRad ? (m.dosis_aplicadas || 0).toLocaleString() : '0'}</span>
        </div>
      </div>

      ${isJustificado ? `
        <button onclick="inspeccionarMunicipio('${m.municipio}')" class="w-full mt-3 py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm">
          <span>⚠️ Revisar Justificación y Dictamen</span>
        </button>
      ` : (isRad ? `
        <button onclick="inspeccionarMunicipio('${m.municipio}')" class="w-full mt-3 py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-xs font-black transition flex items-center justify-center gap-1.5">
          <svg class="w-4 h-4 text-indigo-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
          <span>Inspeccionar y Decidir</span>
        </button>
      ` : (isDev ? `
        <button onclick="inspeccionarMunicipio('${m.municipio}')" class="w-full mt-3 py-2 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm">
          <span>↩️ Ver Devolución y Observaciones</span>
        </button>
      ` : `
        <div class="w-full mt-3 py-2 text-center text-[11px] font-bold text-slate-400 bg-slate-100 rounded-xl border border-slate-200">
          Esperando reporte
        </div>
      `))}
    `;

    grid.appendChild(card);
  });
}

// 2. Inspección de Informes de un Municipio
async function inspeccionarMunicipio(municipio) {
  const mes = (document.getElementById('select-mes-admin').value || '').trim().toUpperCase();
  if (!mes) {
    alert("Por favor seleccione primero el mes a evaluar en el menú superior.");
    return;
  }
  const modal = document.getElementById('modal-inspeccion');
  const titulo = document.getElementById('modal-insp-titulo');
  const contenido = document.getElementById('modal-insp-contenido');
  const accionesEl = document.getElementById('modal-insp-acciones');

  titulo.textContent = `${municipio} — ${mes} 2026`;
  contenido.innerHTML = '<div class="text-center py-6 font-bold text-slate-500">Cargando detalles del informe...</div>';
  if (accionesEl) accionesEl.innerHTML = '';
  modal.classList.remove('hidden');

  try {
    const res = await fetch(`/api/admin/inspeccionar/${municipio}/${mes}`);
    if (!res.ok) throw new Error("No se pudo cargar la información del radicado");
    
    const data = await res.json();
    const rec = data.recibo;
    const desc = data.descargas_archivos;

    // Construir secciones del informe detallado
    const detAud = rec.detalle_auditoria || {};
    const dDosis = detAud.dosis || {};
    const dMov = detAud.movimiento || {};
    const dExt = detAud.extranjeros || {};
    const cruce = rec.cruce_colombianos;
    const cruceExt = rec.cruce_extranjeros;
    const cruceDep = rec.cruce_deposito || (dMov && dMov.cruce_deposito);

    // 1. Evaluar estado de cada regla para el checklist institucional
    let htmlReglas = '';
    const dr = rec.dictamen_reglas;

    if (dr && dr.reglas && dr.reglas.length > 0) {
      htmlReglas = `
        <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm">
          <div class="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-black uppercase text-slate-800 tracking-wider">📋 Dictamen Técnico por Regla de Auditoría</span>
              <span class="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full font-bold">${dr.total_reglas || dr.reglas.length} Reglas Auditadas</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-black ${dr.reglas_cumplidas === dr.total_reglas ? 'text-emerald-700' : 'text-amber-700'}">${dr.reglas_cumplidas}/${dr.total_reglas} Reglas Cumplidas (${dr.porcentaje_cumplimiento}%)</span>
            </div>
          </div>
          <div class="divide-y divide-slate-100 text-xs">
      `;

      dr.reglas.forEach(r => {
        const esOk = r.cumple;
        const metricsHtml = Object.entries(r.metricas || {})
          .map(([k, v]) => `<span class="bg-slate-50 border border-slate-200 text-slate-700 px-2 py-0.5 rounded text-[10px] font-mono"><strong class="text-slate-900">${k.replace(/_/g, ' ')}:</strong> ${v}</span>`)
          .join(' ');

        const hallazgosHtml = (r.hallazgos || []).map(h => `<div class="text-[11px] ${esOk ? 'text-slate-600' : 'text-rose-700 font-bold'}">• ${h}</div>`).join('');

        htmlReglas += `
          <div class="p-3.5 bg-white hover:bg-slate-50/80 transition space-y-2">
            <div class="flex items-start justify-between gap-3">
              <div class="space-y-1 flex-1">
                <div class="font-bold text-slate-900 flex flex-wrap items-center gap-2">
                  <span class="text-[10px] font-mono font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">${r.codigo}</span>
                  <span class="text-xs">${r.nombre}</span>
                  <span class="text-[10px] font-mono font-normal text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">${r.archivo}</span>
                </div>
                <div class="text-[11px] text-slate-500">${r.resumen}</div>
              </div>
              <div class="shrink-0">
                <span class="px-2.5 py-1 rounded-full text-[11px] font-black flex items-center gap-1 ${esOk ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-rose-100 text-rose-900 border border-rose-300'}">
                  ${esOk ? '✓ ' + r.estado : '✕ ' + r.estado}
                </span>
              </div>
            </div>
            ${metricsHtml ? `<div class="flex flex-wrap gap-1.5 pt-1">${metricsHtml}</div>` : ''}
            ${hallazgosHtml ? `<div class="space-y-0.5 pt-1.5 border-t border-slate-100">${hallazgosHtml}</div>` : ''}
          </div>
        `;
      });
      htmlReglas += `</div></div>`;
    } else {
      const reglas = [
        {
          nombre: "Regla de Oro Demográfica PAI (541 Cols)",
          archivo: "Dosis Aplicadas",
          ok: dDosis.resumen_coherencia ? (dDosis.resumen_coherencia.coincidencia_genero_regimen && dDosis.resumen_coherencia.coincidencia_genero_etnico) : true,
          desc: "Suma(Género) == Suma(Régimen) == Suma(Pertenencia Étnica)"
        },
        {
          nombre: "Recálculo Anti-Adulteración de Fórmulas",
          archivo: "Dosis Aplicadas",
          ok: dDosis.resumen_coherencia ? (dDosis.resumen_coherencia.formulas_adulteradas === 0) : true,
          desc: "Verificación independiente sin confiar en celdas de total sobreescritas"
        },
        {
          nombre: "Continuidad Intermensual de Saldos (Regla 1)",
          archivo: "Movimiento Biológicos",
          ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla1_continuidad_saldos : true,
          desc: "Saldo Anterior mes actual == Saldo Cierre del mes anterior archivado"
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
            ? "Depósito pendiente de registrar despachos en Kardex (No bloquea radicación)"
            : "Dosis recibidas (Col 5) vs despachadas en Kardex oficial por el Depósito Departamental"
        },
        {
          nombre: "Catálogo Maestro Dinámico de Lotes Oficiales (Regla 4)",
          archivo: "Movimiento Biológicos",
          ok: dMov.metricas_reglas ? dMov.metricas_reglas.regla4_lotes_oficiales : true,
          desc: "Validación de lotes contra el catálogo maestro dinámico sincronizado del Depósito Departamental"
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
        }
      ];

      htmlReglas = `
        <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm">
          <div class="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
            <span class="text-xs font-black uppercase text-slate-800 tracking-wider">📋 Checklist Institucional de Reglas Auditadas</span>
            <span class="text-[11px] font-bold text-slate-600">${reglas.filter(r => r.ok).length}/${reglas.length} Reglas Cumplidas</span>
          </div>
          <div class="divide-y divide-slate-100 text-xs">
      `;

      reglas.forEach(r => {
        htmlReglas += `
          <div class="p-3 flex items-center justify-between gap-3 bg-white hover:bg-slate-50 transition">
            <div class="space-y-0.5">
              <div class="font-bold text-slate-900 flex items-center gap-2">
                <span>${r.nombre}</span>
                <span class="text-[10px] font-mono font-normal text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">${r.archivo}</span>
              </div>
              <div class="text-[11px] text-slate-600">${r.desc}</div>
            </div>
            <div>
              <span class="px-2.5 py-1 rounded-full text-[11px] font-black flex items-center gap-1 ${r.ok ? (r.pendiente ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-emerald-100 text-emerald-900 border border-emerald-300') : 'bg-rose-100 text-rose-900 border border-rose-300'}">
                ${r.ok ? (r.pendiente ? '⏳ PENDIENTE KARDEX' : '✓ CUMPLE') : '✕ INCONSISTENCIA'}
              </span>
            </div>
          </div>
        `;
      });
      htmlReglas += `</div></div>`;
    }

    // 2. Cruce Oficial Regla 3: Despachado Depósito Departamental (Kardex) vs Recibido Municipio (Col 5)
    let htmlCruceDeposito = '';
    if (cruceDep && cruceDep.items && cruceDep.items.length > 0) {
      const resDep = cruceDep.resumen || {};
      const esDisponible = cruceDep.disponible !== false;

      if (!esDisponible) {
        htmlCruceDeposito = `
          <div class="rounded-2xl border-2 border-amber-200 overflow-hidden shadow-sm bg-white">
            <div class="bg-amber-50 px-4 py-2.5 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-black uppercase text-amber-950 tracking-wider">📦 Cruce Oficial: Entregas Depósito Departamental (Kardex) vs Recibido Municipio (Regla 3)</span>
              <span class="text-[11px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full">
                ⏳ Pendiente Conciliación (Kardex en Proceso de Actualización)
              </span>
            </div>
            <div class="p-4 bg-amber-50/50 border-b border-amber-200 text-xs space-y-1 text-amber-900">
              <div class="font-bold flex items-center gap-1.5">
                <span>ℹ️</span>
                <span>El Kardex del Depósito aún no tiene despachos registrados para este municipio en este periodo.</span>
              </div>
              <p class="text-[11px] text-amber-800">
                El municipio reportó <b>${(resDep.total_recibido || 0).toLocaleString()}</b> dosis recibidas en la Columna 5. Puede actualizar el archivo de Kardex desde la sección superior para realizar el cruce automático.
              </p>
            </div>
            <div class="max-h-64 overflow-y-auto bg-white">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-100 text-[10px] uppercase font-black text-slate-600 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th class="p-2.5 pl-4">Insumo / Biológico</th>
                    <th class="p-2.5 text-center">Grupo</th>
                    <th class="p-2.5 text-right">Recibido Municipio (Col 5)</th>
                    <th class="p-2.5 pr-4 text-center">Estado</th>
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
                  ⏳ Pendiente Conciliación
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
        htmlCruceDeposito = `
          <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm">
            <div class="bg-indigo-50 px-4 py-2.5 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-black uppercase text-indigo-950 tracking-wider">📦 Cruce Oficial: Entregas Depósito Departamental (Kardex) vs Recibido Municipio (Regla 3)</span>
              <span class="text-[11px] font-bold text-indigo-900 bg-indigo-100/70 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                ${resDep.biologicos_exactos || 0}/${resDep.biologicos_total || 0} Biológicos 100% Coincidentes (${resDep.porcentaje_coincidencia || 0}%)
              </span>
            </div>
            <div class="p-3 bg-white border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div class="bg-slate-50 p-2 rounded-xl border border-slate-200">
                <div class="text-[10px] uppercase font-bold text-slate-500">Despachado Depósito</div>
                <div class="text-base font-black text-slate-900 font-mono">${(resDep.total_despachado || 0).toLocaleString()}</div>
              </div>
              <div class="bg-slate-50 p-2 rounded-xl border border-slate-200">
                <div class="text-[10px] uppercase font-bold text-slate-500">Recibido Municipio</div>
                <div class="text-base font-black text-slate-900 font-mono">${(resDep.total_recibido || 0).toLocaleString()}</div>
              </div>
              <div class="bg-emerald-50 p-2 rounded-xl border border-emerald-200">
                <div class="text-[10px] uppercase font-bold text-emerald-700">Coincidencias Exactas</div>
                <div class="text-base font-black text-emerald-800 font-mono">${resDep.total_coincidencias || 0}</div>
              </div>
              <div class="bg-amber-50 p-2 rounded-xl border border-amber-200">
                <div class="text-[10px] uppercase font-bold text-amber-700">Diferencias Detectadas</div>
                <div class="text-base font-black text-amber-800 font-mono">${resDep.total_diferencias || 0}</div>
              </div>
            </div>
            <div class="max-h-64 overflow-y-auto bg-white">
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

    // 4. Tabla Comparativa Cruzada (Dosis Aplicadas a Colombianos vs Movimiento Colombianos)
    let htmlCruce = '';
    if (cruce && cruce.tabla_comparativa && cruce.tabla_comparativa.length > 0) {
      htmlCruce = `
        <div class="rounded-2xl border-2 border-slate-200 overflow-hidden shadow-sm">
          <div class="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
            <span class="text-xs font-black uppercase text-slate-800 tracking-wider">⚖️ Cruce Comparativo: Dosis Aplicadas (Plantilla) vs Movimiento (Colombianos)</span>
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

    // 3.2 Cruce Comparativo Extranjeros (6 Hojas) vs Movimiento (Col 7 - Bloqueante)
    let htmlCruceExtranjeros = '';
    if (cruceExt && cruceExt.tabla_comparativa && cruceExt.tabla_comparativa.length > 0) {
      const extBloquea = cruceExt.discrepancias_observadas > 0;
      htmlCruceExtranjeros = `
        <div class="rounded-2xl border-2 ${extBloquea ? 'border-rose-300' : 'border-emerald-200'} overflow-hidden shadow-sm">
          <div class="${extBloquea ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'} px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-black uppercase ${extBloquea ? 'text-rose-950' : 'text-emerald-950'} tracking-wider">🌎 Comparación Cruzada: Dosis Extranjeros (6 Hojas) vs Movimiento (Col 7 — Bloqueante)</span>
            <span class="text-[11px] font-bold ${extBloquea ? 'text-rose-800' : 'text-emerald-800'}">Plantilla: ${cruceExt.total_dosis_plantilla.toLocaleString()} • Movimiento: ${cruceExt.total_dosis_movimiento_extranjeros.toLocaleString()} • ${cruceExt.coincidencias_exactas} Coincidencias • ${cruceExt.discrepancias_observadas} Diferencias (${cruceExt.porcentaje_coincidencia}%)</span>
          </div>
          <div class="max-h-60 overflow-y-auto bg-white">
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

    // 4. Dictamen del Asistente IA
    const dictamenTexto = (rec.dictamen && rec.dictamen.dictamen_pedagogico) ? rec.dictamen.dictamen_pedagogico : '';
    const motorIa = (rec.dictamen && rec.dictamen.motor_ia) ? rec.dictamen.motor_ia : 'Tutor PAI';

    const esRadJust = rec.estado === 'RADICADO_CON_JUSTIFICACION';
    const esAprobOfic = rec.estado === 'APROBADO_OFICIAL';

    let badgeRecibo = '<span class="bg-emerald-200 text-emerald-950 px-2.5 py-0.5 rounded-full text-[10px] font-black border border-emerald-400">✓ AUDITADO Y APROBADO</span>';
    if (esRadJust) {
      badgeRecibo = '<span class="bg-amber-200 text-amber-950 px-2.5 py-0.5 rounded-full text-[10px] font-black border border-amber-400 animate-pulse">⚠️ RADICADO CON JUSTIFICACIÓN</span>';
    } else if (esAprobOfic) {
      badgeRecibo = '<span class="bg-teal-200 text-teal-950 px-2.5 py-0.5 rounded-full text-[10px] font-black border border-teal-400">✓ JUSTIFICACIÓN APROBADA OFICIALMENTE</span>';
    }

    let bannerJustificacionHtml = '';
    if (rec.tiene_justificacion || esRadJust || esAprobOfic) {
      const justTexto = rec.justificacion || 'No se registró detalle de la justificación.';
      bannerJustificacionHtml = `
        <div class="p-4 md:p-5 rounded-2xl ${esAprobOfic ? 'bg-teal-50 border-2 border-teal-400 text-teal-950' : 'bg-amber-50 border-2 border-amber-400 text-amber-950'} shadow-sm space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 font-black text-sm">
              <span class="text-xl">${esAprobOfic ? '✓' : '⚠️'}</span>
              <span>${esAprobOfic ? 'Informe Aprobado con Justificación por la Gobernación' : 'Novedad: Informe Radicado Bajo Justificación de Inconsistencias'}</span>
            </div>
            <span class="text-[10px] font-black uppercase px-2.5 py-1 rounded-full ${esAprobOfic ? 'bg-teal-200 text-teal-900 border border-teal-300' : 'bg-amber-200 text-amber-950 border border-amber-300 animate-pulse'}">
              ${esAprobOfic ? 'APROBADO POR GOBERNACIÓN' : 'PENDIENTE DE EVALUACIÓN'}
            </span>
          </div>

          <div class="bg-white p-3.5 rounded-xl border ${esAprobOfic ? 'border-teal-200' : 'border-amber-300'} space-y-1">
            <div class="text-[10px] font-black uppercase text-slate-500">Justificación Técnica / Administrativa presentada por el Municipio:</div>
            <p class="text-xs font-bold text-slate-900 whitespace-pre-wrap leading-relaxed">${justTexto.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
          </div>

          ${esAprobOfic ? `
            <div class="text-xs bg-teal-100/70 p-2.5 rounded-xl border border-teal-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="font-bold">Dictamen Departamental:</span> 
                <span>${(rec.aprobado_departamental && rec.aprobado_departamental.observacion) || 'Aprobado oficialmente sin observaciones adicionales.'}</span>
              </div>
              <span class="text-[10px] font-mono text-teal-900 font-bold">${(rec.aprobado_departamental && rec.aprobado_departamental.fecha) || ''}</span>
            </div>
          ` : `
            <div class="text-xs text-amber-900 font-medium bg-amber-100/60 p-2.5 rounded-xl border border-amber-200">
              💡 <b>Instrucción para la Referente Departamental:</b> Este informe presentó inconsistencias en las reglas matemáticas. El municipio solicitó su radicación bajo la justificación descrita. Puede <b>Aceptar la Justificación</b> para darlo por aprobado o <b>Rechazarla y Devolver</b> para solicitar corrección inmediata de las plantillas.
            </div>
          `}
        </div>
      `;
    }

    contenido.innerHTML = `
      <div class="space-y-5">
        
        <!-- Alerta de Novedad / Justificación si aplica -->
        ${bannerJustificacionHtml}

        <!-- Tarjeta de Recibo -->
        <div class="p-4 rounded-2xl ${esRadJust ? 'bg-amber-50/70 border-2 border-amber-300' : 'bg-emerald-50 border-2 border-emerald-300'} text-xs font-mono font-bold space-y-1.5 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="${esRadJust ? 'text-amber-950' : 'text-emerald-950'} font-black text-sm">RADICADO OFICIAL: ${rec.numero_radicado}</span>
            ${badgeRecibo}
          </div>
          <div class="text-slate-700">Fecha y Hora de Entrega: ${rec.fecha}</div>
          <div class="text-indigo-900">Google Drive: Sincronizado a ${rec.google_drive ? rec.google_drive.correo : 'risaraldapaiweb@gmail.com'}</div>
          <div class="text-[10px] text-slate-500">Carpeta: ${rec.google_drive ? rec.google_drive.carpeta : 'PAI_RISARALDA_2026/' + mes + '/' + municipio}</div>
        </div>

        <!-- Métricas Auditadas -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="p-3 bg-white rounded-xl border-2 border-slate-200 shadow-sm">
            <div class="text-[10px] font-black uppercase text-slate-500">Dosis Aplicadas</div>
            <div class="text-lg font-black text-slate-900">${rec.metricas.dosis_aplicadas_nacionales.toLocaleString()}</div>
          </div>
          <div class="p-3 bg-white rounded-xl border-2 border-slate-200 shadow-sm">
            <div class="text-[10px] font-black uppercase text-slate-500">Dosis Movimiento</div>
            <div class="text-lg font-black text-slate-900">${rec.metricas.dosis_movimiento_total.toLocaleString()}</div>
          </div>
          <div class="p-3 bg-white rounded-xl border-2 border-slate-200 shadow-sm">
            <div class="text-[10px] font-black uppercase text-slate-500">Pérdidas Lotes</div>
            <div class="text-lg font-black text-amber-800">${rec.metricas.dosis_perdidas_total.toLocaleString()}</div>
          </div>
          <div class="p-3 bg-white rounded-xl border-2 border-slate-200 shadow-sm">
            <div class="text-[10px] font-black uppercase text-slate-500">Extranjeros</div>
            <div class="text-lg font-black text-blue-900">${rec.metricas.vacunados_extranjeros.toLocaleString()}</div>
          </div>
        </div>

        <!-- Checklist Institucional de Reglas -->
        ${htmlReglas}

        <!-- Cruce Oficial Entregas Depósito Departamental vs Recibido Municipio (Regla 3) -->
        ${htmlCruceDeposito}

        <!-- Cruce Dosis Aplicadas vs Movimiento -->
        ${htmlCruce}

        <!-- Cruce Extranjeros vs Movimiento (Bloqueante) -->
        ${htmlCruceExtranjeros}

        <!-- Dictamen del Asistente IA -->
        ${dictamenTexto ? `
          <div class="bg-slate-50 border-2 border-slate-200 rounded-2xl p-5 space-y-2.5 shadow-sm">
            <div class="flex items-center justify-between border-b border-slate-200 pb-2">
              <span class="text-xs font-black uppercase text-indigo-950 flex items-center gap-1.5">
                <svg class="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
                <span>Dictamen del Asistente PAI Risaralda</span>
              </span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700">🤖 ${motorIa}</span>
            </div>
            <div class="text-xs text-slate-800 leading-relaxed font-medium">
              ${(window.marked && window.marked.parse) ? marked.parse(dictamenTexto) : dictamenTexto.replace(/\n/g, '<br>')}
            </div>
          </div>
        ` : ''}

        <!-- Descargas de Archivos Originales Subidos por el Municipio -->
        <div class="space-y-2 pt-2 border-t-2 border-slate-100">
          <h4 class="text-xs font-black uppercase text-slate-800 tracking-wider">Descargar Archivos Originales del Municipio:</h4>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            ${desc.DOSIS ? `
              <a href="${desc.DOSIS}" class="p-3 rounded-xl bg-white border-2 border-slate-200 hover:border-emerald-600 text-xs font-black flex items-center justify-between shadow-sm transition">
                <span>💉 Dosis Aplicadas</span>
                <span>⬇️</span>
              </a>
            ` : ''}
            ${desc.MOVIMIENTO ? `
              <a href="${desc.MOVIMIENTO}" class="p-3 rounded-xl bg-white border-2 border-slate-200 hover:border-blue-600 text-xs font-black flex items-center justify-between shadow-sm transition">
                <span>🧬 Movimiento PAI</span>
                <span>⬇️</span>
              </a>
            ` : ''}
            ${desc.EXTRANJEROS ? `
              <a href="${desc.EXTRANJEROS}" class="p-3 rounded-xl bg-white border-2 border-slate-200 hover:border-amber-600 text-xs font-black flex items-center justify-between shadow-sm transition">
                <span>🌍 Extranjeros</span>
                <span>⬇️</span>
              </a>
            ` : ''}
          </div>
        </div>

      </div>
    `;

    const accionesEl = document.getElementById('modal-insp-acciones');
    if (accionesEl) {
      const isDevuelto = rec.estado === 'DEVUELTO';
      const fechaDev = rec.fecha_devolucion || '';
      const motivoDev = rec.motivo_devolucion || '';
      const fechaAprob = (rec.aprobado_departamental && rec.aprobado_departamental.fecha) || '';
      const obsAprob = (rec.aprobado_departamental && rec.aprobado_departamental.observacion) || 'Informe auditado y aprobado formalmente por la Secretaría de Salud Departamental.';

      let badgeEstado = '';
      if (esAprobOfic) {
        badgeEstado = '<span class="px-3 py-1 rounded-full text-[11px] font-black bg-teal-100 text-teal-900 border border-teal-300">✓ APROBADO DPTAL.</span>';
      } else if (esRadJust) {
        badgeEstado = '<span class="px-3 py-1 rounded-full text-[11px] font-black bg-amber-100 text-amber-950 border border-amber-300 animate-pulse">⚠️ CON JUSTIFICACIÓN</span>';
      } else if (isDevuelto) {
        badgeEstado = '<span class="px-3 py-1 rounded-full text-[11px] font-black bg-rose-100 text-rose-900 border border-rose-300">↩️ DEVUELTO</span>';
      } else {
        badgeEstado = '<span class="px-3 py-1 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-900 border border-emerald-300">✓ RADICADO OFICIAL</span>';
      }

      accionesEl.innerHTML = `
        <div class="bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 md:p-5 space-y-4 shadow-sm">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <span class="text-[10px] font-black uppercase text-indigo-900 tracking-wider">Dictamen y Decisión Departamental</span>
              <h4 class="text-sm font-black text-slate-900">Aprobación o Rechazo del Informe Oficial</h4>
            </div>
            <div>${badgeEstado}</div>
          </div>

          ${esAprobOfic ? `
            <div class="bg-teal-50 border border-teal-300 rounded-xl p-3.5 text-xs text-teal-950 space-y-1">
              <div class="font-black flex items-center gap-1.5 text-teal-900">
                <span class="text-base">✓</span> <span>Informe Aprobado Oficialmente por la Referente Departamental</span>
              </div>
              <div class="text-[11px] text-teal-800">
                <b>Fecha de Aprobación:</b> ${fechaAprob}
              </div>
              <div class="text-[11px] text-teal-900 bg-white/90 p-2 rounded-lg border border-teal-200 mt-1">
                <b>Observación Institucional Registrada:</b> "${obsAprob}"
              </div>
            </div>
          ` : ''}

          ${isDevuelto ? `
            <div class="bg-rose-50 border border-rose-300 rounded-xl p-3.5 text-xs text-rose-950 space-y-1">
              <div class="font-black flex items-center gap-1.5 text-rose-900">
                <span class="text-base">↩️</span> <span>Informe Rechazado / Devuelto al Municipio</span>
              </div>
              <div class="text-[11px] text-rose-800">
                <b>Fecha de Devolución:</b> ${fechaDev}
              </div>
              <div class="text-[11px] text-rose-950 bg-white/90 p-2 rounded-lg border border-rose-200 mt-1">
                <b>Motivo / Observaciones Notificadas:</b> "${motivoDev}"
              </div>
            </div>
          ` : ''}

          <!-- Botones Principales de Decisión -->
          <div id="box-botones-decision" class="flex flex-wrap items-center gap-3">
            <button onclick="mostrarFormularioAprobacion('${municipio}', '${mes}', ${esAprobOfic})" class="flex-1 min-w-[200px] py-3 px-4 rounded-xl ${esAprobOfic ? 'bg-teal-700 hover:bg-teal-800' : 'bg-emerald-700 hover:bg-emerald-800'} text-white text-xs font-black shadow-md transition flex items-center justify-center gap-2">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
              <span>${esAprobOfic ? '✏️ Modificar Observación de Aprobación' : '✓ Aceptar y Aprobar Informe'}</span>
            </button>
            <button onclick="mostrarFormularioRechazo('${municipio}', '${mes}')" class="flex-1 min-w-[200px] py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition flex items-center justify-center gap-2">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
              <span>✕ Rechazar Informe con Observaciones</span>
            </button>
          </div>

          <!-- Formulario Desplegable de Aprobación -->
          <div id="form-aprobacion-panel" class="hidden bg-white border-2 border-emerald-300 rounded-xl p-4 space-y-3 shadow-sm">
            <div class="flex items-center justify-between">
              <h5 class="text-xs font-black uppercase text-emerald-900 flex items-center gap-1.5">
                <span>✓</span> <span>Aprobación Oficial del Informe — ${municipio} (${mes} 2026)</span>
              </h5>
              <button onclick="cancelarFormulariosDecision()" class="text-slate-400 hover:text-slate-700 text-xs font-bold">✕ Cancelar</button>
            </div>
            <p class="text-[11px] text-slate-600">
              Al aceptar este informe, el radicado queda validado y avalado formalmente por la Secretaría de Salud Departamental para su inclusión en la consolidación MinSalud. Puede registrar observaciones institucionales:
            </p>
            <textarea id="txt-obs-aprobacion" rows="2" class="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="Observaciones institucionales de aprobación...">${esAprobOfic ? obsAprob : 'Informe revisado y aprobado oficialmente por la Secretaría de Salud Departamental de Risaralda.'}</textarea>
            <div class="flex items-center justify-end gap-2 pt-1">
              <button onclick="cancelarFormulariosDecision()" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Cancelar</button>
              <button id="btn-confirmar-aprobacion" onclick="confirmarAprobacionInforme('${municipio}', '${mes}')" class="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black shadow transition flex items-center gap-1.5">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
                <span>Confirmar Aprobación</span>
              </button>
            </div>
          </div>

          <!-- Formulario Desplegable de Rechazo -->
          <div id="form-rechazo-panel" class="hidden bg-white border-2 border-rose-300 rounded-xl p-4 space-y-3 shadow-sm">
            <div class="flex items-center justify-between">
              <h5 class="text-xs font-black uppercase text-rose-900 flex items-center gap-1.5">
                <span>✕</span> <span>Rechazar y Devolver Informe — ${municipio} (${mes} 2026)</span>
              </h5>
              <button onclick="cancelarFormulariosDecision()" class="text-slate-400 hover:text-slate-700 text-xs font-bold">✕ Cancelar</button>
            </div>
            <p class="text-[11px] text-slate-600">
              El informe pasará a estado <b>DEVUELTO</b>, se archivará en el histórico y el municipio verá estas observaciones en su portal municipal para realizar las correcciones y re-radicar:
            </p>
            <textarea id="txt-obs-rechazo" rows="3" class="w-full bg-slate-50 border border-rose-300 rounded-xl p-2.5 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500" placeholder="Escriba detalladamente las razones del rechazo, inconsistencias encontradas y qué debe corregir el municipio (Obligatorio)..."></textarea>
            <div class="flex items-center justify-end gap-2 pt-1">
              <button onclick="cancelarFormulariosDecision()" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Cancelar</button>
              <button id="btn-confirmar-rechazo" onclick="confirmarRechazoInforme('${municipio}', '${mes}')" class="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow transition flex items-center gap-1.5">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
                <span>Confirmar Rechazo y Devolver</span>
              </button>
            </div>
          </div>

        </div>
      `;
    }

  } catch (err) {
    contenido.innerHTML = `<div class="p-4 rounded-xl bg-rose-100 text-rose-900 font-bold text-xs">${err.message}</div>`;
  }
}

function cerrarModalInspeccion() {
  document.getElementById('modal-inspeccion').classList.add('hidden');
  const accionesEl = document.getElementById('modal-insp-acciones');
  if (accionesEl) accionesEl.innerHTML = '';
}

function mostrarFormularioAprobacion(municipio, mes, esEdicion) {
  const boxBtns = document.getElementById('box-botones-decision');
  const panelAprob = document.getElementById('form-aprobacion-panel');
  const panelRech = document.getElementById('form-rechazo-panel');
  if (panelRech) panelRech.classList.add('hidden');
  if (boxBtns) boxBtns.classList.add('hidden');
  if (panelAprob) {
    panelAprob.classList.remove('hidden');
    const txt = document.getElementById('txt-obs-aprobacion');
    if (txt) txt.focus();
  }
}

function mostrarFormularioRechazo(municipio, mes) {
  const boxBtns = document.getElementById('box-botones-decision');
  const panelAprob = document.getElementById('form-aprobacion-panel');
  const panelRech = document.getElementById('form-rechazo-panel');
  if (panelAprob) panelAprob.classList.add('hidden');
  if (boxBtns) boxBtns.classList.add('hidden');
  if (panelRech) {
    panelRech.classList.remove('hidden');
    const txt = document.getElementById('txt-obs-rechazo');
    if (txt) txt.focus();
  }
}

function cancelarFormulariosDecision() {
  const boxBtns = document.getElementById('box-botones-decision');
  const panelAprob = document.getElementById('form-aprobacion-panel');
  const panelRech = document.getElementById('form-rechazo-panel');
  if (panelAprob) panelAprob.classList.add('hidden');
  if (panelRech) panelRech.classList.add('hidden');
  if (boxBtns) boxBtns.classList.remove('hidden');
}

async function confirmarAprobacionInforme(municipio, mes) {
  const txt = document.getElementById('txt-obs-aprobacion');
  const obs = txt ? txt.value.trim() : '';
  const btn = document.getElementById('btn-confirmar-aprobacion');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>⏳ Guardando aprobación...</span>';
  }

  try {
    const fd = new FormData();
    fd.append('municipio', municipio);
    fd.append('mes', mes);
    fd.append('ano', '2026');
    if (obs) fd.append('observacion', obs);

    const res = await fetch('/api/admin/aprobar-informe', {
      method: 'POST',
      body: fd
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Error al aprobar informe");

    alert(`✓ ${data.mensaje}`);
    cerrarModalInspeccion();
    cargarTableroDepartamental();
  } catch (err) {
    alert(`Error: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>Confirmar Aprobación</span>';
    }
  }
}

async function confirmarRechazoInforme(municipio, mes) {
  const txt = document.getElementById('txt-obs-rechazo');
  const motivo = txt ? txt.value.trim() : '';
  if (!motivo) {
    alert("Debe ingresar las observaciones y razones del rechazo para que el municipio sepa qué corregir.");
    if (txt) txt.focus();
    return;
  }

  if (!confirm(`¿Confirmas el rechazo del informe de ${municipio} (${mes} 2026)?\n\n- El municipio pasará a estado 'DEVUELTO'.\n- Se archivará la versión actual en el histórico de auditoría.\n- Se notificarán sus observaciones al municipio para que corrija y vuelva a radicar.`)) {
    return;
  }

  const btn = document.getElementById('btn-confirmar-rechazo');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>⏳ Devolviendo al municipio...</span>';
  }

  try {
    const fd = new FormData();
    fd.append('municipio', municipio);
    fd.append('mes', mes);
    fd.append('ano', '2026');
    fd.append('motivo', motivo);

    const res = await fetch('/api/admin/rechazar-informe', {
      method: 'POST',
      body: fd
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Error al rechazar informe");

    alert(`✓ ${data.mensaje}`);
    cerrarModalInspeccion();
    cargarTableroDepartamental();
  } catch (err) {
    alert(`Error: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>Confirmar Rechazo y Devolver</span>';
    }
  }
}

// Wrappers compatibles hacia atrás
async function solicitarDevolucionMunicipio(municipio, mes) {
  mostrarFormularioRechazo(municipio, mes);
}

async function aprobarJustificacionMunicipio(municipio, mes) {
  mostrarFormularioAprobacion(municipio, mes, false);
}

// -------------------------------------------------------------
// GESTIÓN DE PLANTILLAS BASE DEPARTAMENTALES DEL MES
// -------------------------------------------------------------
async function cargarEstadoPlantillasBase() {
  const selectEl = document.getElementById('select-mes-admin');
  const mes = selectEl ? (selectEl.value || '').trim().toUpperCase() : '';
  if (!mes) {
    const statusMov = document.getElementById('status-tpl-mov');
    const statusDosis = document.getElementById('status-tpl-dosis');
    if (statusMov) statusMov.textContent = 'Seleccione mes arriba para gestionar';
    if (statusDosis) statusDosis.textContent = 'Seleccione mes arriba para gestionar';
    return;
  }
  try {
    const res = await fetch(`/api/admin/plantillas-base/${mes}`);
    if (!res.ok) return;
    const data = await res.json();

    // 1. Movimiento de Biológicos
    const mov = data.movimiento || {};
    const badgeMov = document.getElementById('badge-tpl-mov');
    const nameMov = document.getElementById('name-tpl-mov');
    const statusMov = document.getElementById('status-tpl-mov');
    const btnTextMov = document.getElementById('btn-text-tpl-mov');
    const btnResetMov = document.getElementById('btn-reset-tpl-mov');
    const cardMov = document.getElementById('card-tpl-mov');

    if (mov && badgeMov) {
      if (mov.personalizada) {
        badgeMov.className = "text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300";
        badgeMov.textContent = "Depósito Cargado";
        nameMov.textContent = mov.nombre_archivo;
        statusMov.innerHTML = `<span class="text-emerald-700 font-bold">Personalizada con Cava/Despachos (${mov.tamano_kb} KB)</span> • ${mov.fecha}`;
        btnTextMov.textContent = "Reemplazar Plantilla";
        btnResetMov.classList.remove('hidden');
        cardMov.className = "rounded-2xl border-2 border-blue-400 p-5 bg-blue-50/40 transition flex flex-col justify-between space-y-4 shadow-sm";
      } else {
        badgeMov.className = "text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-slate-200 text-slate-700";
        badgeMov.textContent = "Por defecto";
        nameMov.textContent = mov.nombre_archivo;
        statusMov.textContent = "Plantilla oficial estándar (sin datos de acopio)";
        btnTextMov.textContent = "Cargar Plantilla con Depósito";
        btnResetMov.classList.add('hidden');
        cardMov.className = "rounded-2xl border-2 border-slate-200 p-5 bg-slate-50/70 hover:border-slate-300 transition flex flex-col justify-between space-y-4";
      }
    }

    // 2. Dosis Aplicadas
    const dosis = data.dosis || {};
    const badgeDosis = document.getElementById('badge-tpl-dosis');
    const nameDosis = document.getElementById('name-tpl-dosis');
    const statusDosis = document.getElementById('status-tpl-dosis');
    const btnTextDosis = document.getElementById('btn-text-tpl-dosis');
    const btnResetDosis = document.getElementById('btn-reset-tpl-dosis');
    const cardDosis = document.getElementById('card-tpl-dosis');

    if (dosis && badgeDosis) {
      if (dosis.personalizada) {
        badgeDosis.className = "text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300";
        badgeDosis.textContent = "Plantilla Cargada";
        nameDosis.textContent = dosis.nombre_archivo;
        statusDosis.innerHTML = `<span class="text-emerald-700 font-bold">Plantilla mensual configurada (${dosis.tamano_kb} KB)</span> • ${dosis.fecha}`;
        btnTextDosis.textContent = "Reemplazar Plantilla";
        btnResetDosis.classList.remove('hidden');
        cardDosis.className = "rounded-2xl border-2 border-emerald-400 p-5 bg-emerald-50/40 transition flex flex-col justify-between space-y-4 shadow-sm";
      } else {
        badgeDosis.className = "text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-slate-200 text-slate-700";
        badgeDosis.textContent = "Por defecto";
        nameDosis.textContent = dosis.nombre_archivo;
        statusDosis.textContent = "Plantilla departamental estándar";
        btnTextDosis.textContent = "Cargar Plantilla Mensual";
        btnResetDosis.classList.add('hidden');
        cardDosis.className = "rounded-2xl border-2 border-slate-200 p-5 bg-slate-50/70 hover:border-slate-300 transition flex flex-col justify-between space-y-4";
      }
    }

    // Cargar también estado del Kardex Oficial del Depósito
    await cargarEstadoKardex();

  } catch (err) {
    console.warn("Error cargando estado plantillas base:", err);
  }
}

// -------------------------------------------------------------
// -------------------------------------------------------------
// GESTIÓN DE KARDEX OFICIAL DEL DEPÓSITO DEPARTAMENTAL
// -------------------------------------------------------------
async function cargarEstadoKardex() {
  try {
    const [resInfo, resCfg] = await Promise.all([
      fetch('/api/admin/info-kardex'),
      fetch('/api/admin/kardex-drive-config')
    ]);

    if (resInfo.ok) {
      const data = await resInfo.json();
      const nameKardex = document.getElementById('name-tpl-kardex');
      const statusKardex = document.getElementById('status-tpl-kardex');
      const detallesKardex = document.getElementById('detalles-tpl-kardex');
      const badgeKardex = document.getElementById('badge-tpl-kardex');

      if (!data.existe) {
        if (statusKardex) statusKardex.innerHTML = `<span class="text-rose-600 font-bold">No cargado en el servidor</span>`;
        if (badgeKardex) {
          badgeKardex.className = "text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300";
          badgeKardex.textContent = "Pendiente";
        }
      } else {
        if (nameKardex) nameKardex.textContent = data.nombre;
        if (statusKardex) {
          statusKardex.innerHTML = `<span class="text-emerald-700 font-bold">Actualizado: ${data.fecha}</span> • ${data.tamano_kb} KB`;
        }
        if (badgeKardex) {
          badgeKardex.className = "text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300";
          badgeKardex.textContent = "Vigente";
        }

        const badgeLotes = document.getElementById('cnt-lotes-badge');
        if (badgeLotes && data.total_lotes !== undefined) {
          badgeLotes.textContent = data.total_lotes;
        }

        if (detallesKardex && data.periodos) {
          const items = Object.entries(data.periodos).map(([per, info]) => {
            const esReciente = per.startsWith("2026-09") || per.startsWith("2026-08");
            const bg = esReciente ? "bg-indigo-50 border-indigo-200 text-indigo-900" : "bg-slate-50 border-slate-200 text-slate-700";
            return `<span class="px-2 py-0.5 rounded border text-[10px] ${bg} font-bold">
              📅 ${per}: <b>${info.municipios_count} mun</b> (${info.total_movimientos} despachos)
            </span>`;
          }).join(' ');

          const loteBadgeHtml = data.total_lotes ? `<span class="px-2 py-0.5 rounded border text-[10px] bg-purple-50 border-purple-200 text-purple-900 font-bold">📦 Catálogo Dinámico: <b>${data.total_lotes}</b> lotes activos</span>` : '';

          detallesKardex.innerHTML = `
            <div class="w-full flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">${loteBadgeHtml} ${items}</div>
            </div>
          `;
        }
      }
    }

    if (resCfg.ok) {
      const cfg = await resCfg.json();
      const inputUrl = document.getElementById('input-url-kardex-drive');
      const txtProx = document.getElementById('txt-proxima-sync');
      const statusSync = document.getElementById('status-sync-drive');

      if (inputUrl && cfg.url_origen) {
        inputUrl.value = cfg.url_origen;
      }
      if (txtProx && cfg.proxima_sincronizacion) {
        txtProx.textContent = `Próxima auto-sincronización: ${cfg.proxima_sincronizacion}`;
      }
      if (statusSync) {
        if (cfg.ultimo_resultado === 'SINCRONIZADO_OK') {
          statusSync.innerHTML = `<span class="text-emerald-700 font-bold">✓ Última sync en la nube:</span> ${cfg.ultima_sincronizacion}`;
        } else if (cfg.ultimo_resultado === 'ERROR_DESCARGA') {
          statusSync.innerHTML = `<span class="text-amber-700 font-bold">⚠️ Nota:</span> ${cfg.ultimo_mensaje}`;
        } else {
          statusSync.innerHTML = `<span class="text-slate-500 font-normal">Listo para auto-sincronizar el último día del mes</span>`;
        }
      }
    }
  } catch (err) {
    console.warn("Error cargando estado del Kardex:", err);
  }
}

async function guardarConfigKardexDrive() {
  const url = (document.getElementById('input-url-kardex-drive').value || '').trim();
  if (!url) {
    alert("Por favor ingrese la URL o ID del Google Sheets o Google Drive del Kardex.");
    return;
  }

  try {
    const fd = new FormData();
    fd.append('url_origen', url);
    fd.append('auto_sync', 'true');

    const res = await fetch('/api/admin/guardar-kardex-drive-config', {
      method: 'POST',
      body: fd
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Error al guardar configuración");

    alert("✓ Enlace de Google Drive / Sheets guardado exitosamente.\n\nEl sistema se sincronizará automáticamente cada último día del mes para garantizar que los cruces estén listos cuando los municipios radiquen.");
    await cargarEstadoKardex();
  } catch (err) {
    alert(`Error: ${err.message}`);
  }
}

async function sincronizarKardexDriveAhora() {
  const urlInput = document.getElementById('input-url-kardex-drive');
  const url = (urlInput ? urlInput.value : '').trim();

  const btn = document.getElementById('btn-sync-drive');
  const btnText = document.getElementById('btn-text-sync-drive');
  const originalText = btnText ? btnText.textContent : 'Sincronizar con Drive Ahora';
  if (btnText) btnText.textContent = "⏳ Conectando con Google...";
  if (btn) btn.disabled = true;

  try {
    const fd = new FormData();
    if (url) fd.append('url_origen', url);

    const res = await fetch('/api/admin/sincronizar-kardex-drive', {
      method: 'POST',
      body: fd
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Error al sincronizar con Google Drive/Sheets");
    }

    const totLotes = data.total_lotes || data.lotes_activos || '800+';
    alert(`✓ ${data.mensaje}\n\nLos despachos del Kardex y el catálogo maestro dinámico (${totLotes} lotes activos catalogados) han sido actualizados.`);
    await cargarEstadoKardex();
    await cargarTableroDepartamental();
  } catch (err) {
    alert(`Error de Sincronización: ${err.message}`);
  } finally {
    if (btnText) btnText.textContent = originalText;
    if (btn) btn.disabled = false;
  }
}

async function subirKardexOficial(inputElement) {
  const file = inputElement.files[0];
  if (!file) return;

  const formData = new FormData();
  formData.append('file', file);

  const btnText = document.getElementById('btn-text-tpl-kardex');
  const originalText = btnText ? btnText.textContent : 'Actualizar Kardex del Depósito (.xlsx)';
  if (btnText) btnText.textContent = "⏳ Subiendo y validando Kardex...";

  try {
    const res = await fetch('/api/admin/subir-kardex', {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Error subiendo Kardex");
    }

    alert(`✓ ${data.mensaje}\n\nLos cruces de auditoría (Regla 3) y el catálogo maestro de lotes han sido actualizados.`);
    await cargarEstadoKardex();
    await cargarTableroDepartamental();
  } catch (err) {
    alert(`Error: ${err.message}`);
  } finally {
    inputElement.value = '';
    if (btnText) btnText.textContent = originalText;
  }
}

async function subirPlantillaBase(tipo, inputElement) {
  const file = inputElement.files[0];
  if (!file) return;

  const mes = (document.getElementById('select-mes-admin').value || '').trim().toUpperCase();
  if (!mes) {
    alert("Por favor seleccione primero el mes que desea configurar en el selector superior.");
    inputElement.value = '';
    return;
  }
  const formData = new FormData();
  formData.append('file', file);

  const btnText = document.getElementById(`btn-text-tpl-${tipo}`);
  const originalText = btnText ? btnText.textContent : 'Cargar';
  if (btnText) btnText.textContent = "⏳ Subiendo...";

  try {
    const res = await fetch(`/api/admin/subir-plantilla-base/${tipo}/${mes}`, {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Error subiendo plantilla");
    }

    alert(`✓ ${data.mensaje}`);
    await cargarEstadoPlantillasBase();
  } catch (err) {
    alert(`Error: ${err.message}`);
  } finally {
    inputElement.value = '';
    if (btnText) btnText.textContent = originalText;
  }
}

async function restablecerPlantillaBase(tipo) {
  const mes = (document.getElementById('select-mes-admin').value || '').trim().toUpperCase();
  if (!mes) {
    alert("Por favor seleccione primero el mes en el selector superior.");
    return;
  }
  const nom = tipo === 'movimiento' ? 'Movimiento de Biológicos' : 'Dosis Aplicadas';
  if (!confirm(`¿Desea restablecer la plantilla de ${nom} para ${mes} a la versión oficial estándar por defecto?`)) {
    return;
  }

  try {
    const res = await fetch(`/api/admin/restablecer-plantilla-base/${tipo}/${mes}`, {
      method: 'POST'
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Error al restablecer");

    alert(`✓ ${data.mensaje}`);
    await cargarEstadoPlantillasBase();
  } catch (err) {
    alert(`Error: ${err.message}`);
  }
}

// 3. Ejecutar Consolidación Departamental MinSalud en 1 Clic
async function ejecutarConsolidacionDepartamental() {
  const mes = (document.getElementById('select-mes-admin').value || '').trim().toUpperCase();
  const btn = document.getElementById('btn-consolidar');
  const boxDescargas = document.getElementById('box-descargas');

  if (!mes) {
    alert("Por favor seleccione primero el mes que desea consolidar en el selector superior.");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<span>⏳ Consolidando e inyectando municipios...</span>';

  try {
    const res = await fetch(`/api/consolidar/${mes}`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || "Error en la consolidación");
    }

    const data = await res.json();

    document.getElementById('btn-dl-dosis').href = data.descargas.dosis;
    document.getElementById('btn-dl-mov').href = data.descargas.movimiento;
    document.getElementById('btn-dl-ext').href = data.descargas.extranjeros;

    boxDescargas.classList.remove('hidden');
    boxDescargas.scrollIntoView({ behavior: 'smooth' });

    // Informar al usuario sobre las bases utilizadas
    const bases = data.bases_utilizadas || {};
    const movBaseInfo = bases.movimiento === 'PERSONALIZADA_DEPOSITO' 
      ? 'Preservando los datos del Centro de Acopio Departamental (Depósito)' 
      : 'Usando plantilla base estándar';
    const dosisBaseInfo = bases.dosis === 'PERSONALIZADA_DEPOSITO' 
      ? 'Sobre su plantilla mensual departamental' 
      : 'Sobre plantilla mensual estándar';

    alert(`✓ ¡Consolidación exitosa para ${mes} 2026!\n\n` +
          `• Municipios consolidados: ${data.total_consolidados} (${data.municipios_consolidados.join(', ')})\n` +
          `• Movimiento PAI: ${movBaseInfo}\n` +
          `• Dosis Aplicadas: ${dosisBaseInfo}\n` +
          `• Sincronizado automáticamente en Google Drive.`);

  } catch (err) {
    alert("Error al consolidar: " + err.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Consolidar Risaralda en 1 Clic</span>';
  }
}
