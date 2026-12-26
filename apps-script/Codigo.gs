/* =====================================================================
   Panel de festejos · Zorro, No Te Lo Llevés!
   Base de datos: esta planilla. Servidor: este Apps Script (Implementar → Aplicación web).

   Propiedades del script (Configuración del proyecto → Propiedades del script):
     CLAVES                 → las genera configurarClaves(). Separadas por coma. NUNCA en GitHub.
     META_PIXEL_ID          → 1172175512297614 ("Zorro · Landing festejos"; lo carga configurarClaves)
     META_TOKEN             → token de la API de Conversiones (sin él no se avisa a Meta)
     META_AD_ACCOUNT        → 41360634 (para traer gasto, clics y mensajes de los anuncios)
     META_CAMPANAS          → opcional: números de las campañas a mostrar, separados por coma (sin él, solo la de la landing)
     META_ADS_TOKEN         → token con permiso ads_read sobre esa cuenta (sin él, el panel no muestra los anuncios)
     META_TEST_EVENT_CODE   → solo para probar en "Probar eventos"; después borrarlo
   ===================================================================== */

var ZONA = 'America/Argentina/Buenos_Aires';
var HOJA_CONSULTAS = 'Consultas';
var HOJA_EMBUDO = 'Embudo';
var COLUMNAS = ['id', 'creado', 'nombre', 'telefono', 'tipo_evento', 'edad_cumple', 'homenajeado', 'fecha_1', 'fecha_2', 'fecha_3', 'turno',
  'ninos', 'adultos', 'entra_en_base', 'tarifa', 'precio_estimado', 'sena', 'etapa', 'motivo', 'status', 'valor', 'fecha_festejo',
  'recontactar', 'motivo_perdida', 'notas', 'fuente', 'origen_manual', 'cta', 'utm_source', 'utm_campaign', 'utm_adset', 'utm_ad',
  'fbp', 'fbc', 'event_id', 'url', 'ua', 'historial', 'eventos', 'actualizado']; /* columnas nuevas SIEMPRE al final */
var JSONS = { historial: [], eventos: {} };
var TEXTO_FIJO = ['fecha_1', 'fecha_2', 'fecha_3', 'fecha_festejo', 'recontactar', 'telefono']; /* que la planilla no los convierta */
var PASOS_EMBUDO = ['visita', 'cal_visto', 'cal_iniciado', 'precio_visto', 'cal_completo', 'whatsapp', 'aviso_cuotas',
  'corte_edad_fuera_de_rango', 'corte_supera_capacidad'];
var MOTIVOS = ['calificado', 'solo averiguando', 'edad fuera de rango', 'supera capacidad'];
var ESTADOS = ['nuevo', 'hablando', 'recontacto', 'reservo', 'no_reservo'];
/* Evento que recibe Meta al mover una tarjeta (una sola vez por etapa). */
var EVENTO_DE = { hablando: 'Contactado', reservo: 'Purchase' };

/* ---------------------------------------------------------------- entrada */
function doGet(e) {
  if (e && e.parameter && e.parameter.precios) return salida(preciosVigentes());
  return salida({ ok: true, servicio: 'Panel Zorro, No Te Lo Llevés!' });
}

/* ---------------------------------------------------------------- precios
   La única fuente es la página de presupuestos que actualiza Yamila. Se lee cada 5 minutos.
   Si no se puede leer, sirve la última copia buena por 24 horas; después la landing muestra "Valor a confirmar". */
var URL_PRESUPUESTOS = 'https://presupuestos.zorronotelolleves.com/';
var MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function preciosVigentes() {
  var cache = CacheService.getScriptCache(), guardado = cache.get('precios');
  if (guardado) return JSON.parse(guardado);
  var p;
  try {
    var r = UrlFetchApp.fetch(URL_PRESUPUESTOS + '?v=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
    p = extraerPrecios(r.getContentText('UTF-8'));
    p.leido = new Date().toISOString();
    PropertiesService.getScriptProperties().setProperty('PRECIOS_COPIA', JSON.stringify(p));
  } catch (err) {
    console.error('Precios: ' + (err.message || err));
    try { p = JSON.parse(prop('PRECIOS_COPIA')); } catch (x) { p = null; }
    if (!p || Date.now() - new Date(p.leido).getTime() > 864e5) p = { ok: false, error: String(err.message || err) };
  }
  cache.put('precios', JSON.stringify(p), p.ok ? 300 : 60);
  return p;
}

/* Convierte el código de la página de presupuestos en precios por mes ("2027-01"). Si algo no cierra, tira error. */
function extraerPrecios(html) {
  function numero(re, nombre) { var m = re.exec(html), n = m ? Number(m[1]) : 0; if (!(n > 0)) throw new Error('no encontré ' + nombre); return n; }
  function tabla(nombre) {
    var m = new RegExp('var\\s+' + nombre + '\\s*=\\s*(\\{[^;]*\\})\\s*;').exec(html);
    if (!m) throw new Error('no encontré ' + nombre);
    var t = JSON.parse(m[1]), out = {};
    Object.keys(t).forEach(function (k) {
      var x = t[k], f = /^\s*([a-záéíóú]+)\s+(\d{4})\s*$/i.exec(x.label || ''), mes = f ? MESES_ES.indexOf(f[1].toLowerCase()) : -1;
      if (mes < 0) throw new Error(nombre + ': no entiendo el mes "' + x.label + '"');
      var o = { label: f[1].toLowerCase() + ' ' + f[2] };
      ['fds', 'semana_t', 'semana_m', 'manana'].forEach(function (d) {
        if (!(Number(x[d]) >= 100000)) throw new Error(nombre + ' ' + x.label + ': precio raro en ' + d);
        o[d] = Number(x[d]);
      });
      if (x.lowcost && x.antes) { o.antes = x.antes; o.etiqueta = String(x.etiqueta || ''); }
      if (x.aviso) o.aviso = String(x.aviso);
      out[f[2] + '-' + ('0' + (mes + 1)).slice(-2)] = o;
    });
    if (!Object.keys(out).length) throw new Error(nombre + ' está vacía');
    return out;
  }
  return {
    ok: true,
    sena: numero(/var\s+sena\s*=\s*(\d+)\s*;/, 'la seña'),
    egresadito: numero(/var\s+PRECIO_EGRESA_POR_EGRESADITO\s*=\s*(\d+)\s*;/, 'el precio de egresaditos'),
    cumple: tabla('PRECIOS_CUMPLE'), cumple_9a12: tabla('PRECIOS_9A12'), bautismo: tabla('PRECIOS_BAUTISMO')
  };
}

function doPost(e) {
  var b;
  try { b = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return salida({ error: 'cuerpo inválido', codigo: 400 }); }
  try {
    switch (b.accion) {
      case 'lead': return salida(leadDeLanding(b));
      case 'evento': return salida(sumarEvento(b.e));
      case 'aviso_merch': return salida(guardarAvisoMerch(b));
      case 'leads': exigirClave(b); return salida(listar(b.dias, b.fresco));
      case 'manual': exigirClave(b); return salida(agregarManual(b));
      case 'estado': exigirClave(b); return salida(cambiarEstado(b));
      case 'nota': exigirClave(b); return salida(guardarNota(b));
      case 'config': exigirClave(b); return salida(guardarConfig(b));
      default: return salida({ error: 'acción desconocida', codigo: 400 });
    }
  } catch (err) {
    return salida({ error: String(err.message || err), codigo: err.codigo || 500 });
  }
}

function salida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function prop(n) { return PropertiesService.getScriptProperties().getProperty(n) || ''; }
function texto(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }
function fecha(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ''; }
function hoy() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
function diaHace(n) { return Utilities.formatDate(new Date(Date.now() - n * 864e5), ZONA, 'yyyy-MM-dd'); }

function exigirClave(b) {
  var claves = prop('CLAVES').split(',').map(function (s) { return s.trim(); }).filter(String);
  var k = String(b.clave || '');
  if (!claves.length || !k || claves.indexOf(k) < 0) {
    Utilities.sleep(800); // frena intentos repetidos
    var e = new Error('clave incorrecta'); e.codigo = 401; throw e;
  }
}

/* ---------------------------------------------------------------- hojas */
function hoja(nombre, encabezados) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var h = ss.getSheetByName(nombre);
  if (!h) {
    h = ss.insertSheet(nombre);
    h.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold');
    h.setFrozenRows(1);
  } else if (h.getLastColumn() < encabezados.length) {
    h.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold'); // suma columnas nuevas
  }
  return h;
}
function hojaConsultas() { return hoja(HOJA_CONSULTAS, COLUMNAS); }
function hojaEmbudo() { return hoja(HOJA_EMBUDO, ['dia'].concat(PASOS_EMBUDO)); }

function aFila(l) {
  return COLUMNAS.map(function (c) {
    var v = l[c];
    if (c in JSONS) return JSON.stringify(v || JSONS[c]);
    if (TEXTO_FIJO.indexOf(c) > -1 && v) return "'" + v;
    return v == null ? '' : v;
  });
}
function deFila(f) {
  var l = {};
  COLUMNAS.forEach(function (c, i) {
    var v = f[i];
    if (v instanceof Date) v = TEXTO_FIJO.indexOf(c) > -1 ? Utilities.formatDate(v, ZONA, 'yyyy-MM-dd') : v.toISOString();
    if (c in JSONS) { try { v = JSON.parse(v || JSON.stringify(JSONS[c])); } catch (e) { v = JSON.parse(JSON.stringify(JSONS[c])); } }
    else if (['valor', 'precio_estimado', 'sena', 'ninos', 'adultos'].indexOf(c) > -1) v = v === '' ? '' : Number(v);
    else v = v === '' || v == null ? '' : String(v);
    l[c] = v;
  });
  return l;
}
function filaDe(id) {
  var r = hojaConsultas().getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext();
  return r ? r.getRow() : 0;
}
function conLock(fn) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ---------------------------------------------------------------- landing */
function leadDeLanding(b) {
  if (b.web) return { ok: true }; // campo trampa para bots
  var campos = ['nombre', 'telefono', 'tipo_evento', 'edad_cumple', 'homenajeado', 'turno', 'tarifa', 'etapa', 'motivo', 'cta',
    'utm_source', 'utm_campaign', 'utm_adset', 'utm_ad', 'fbp', 'fbc'];
  var l = {};
  campos.forEach(function (c) { l[c] = texto(b[c]); });
  if (!l.nombre || l.telefono.replace(/\D/g, '').length < 8) return { error: 'faltan nombre o teléfono', codigo: 400 };
  ['fecha_1', 'fecha_2', 'fecha_3'].forEach(function (c) { l[c] = fecha(b[c]); });
  ['ninos', 'adultos', 'precio_estimado', 'sena'].forEach(function (c) { var n = Number(b[c]); l[c] = n > 0 ? Math.round(n) : ''; });
  l.entra_en_base = b.entra_en_base ? 'sí' : 'no';
  if (MOTIVOS.indexOf(l.motivo) < 0) l.motivo = 'calificado';
  var ahora = new Date().toISOString();
  l.id = Utilities.getUuid();
  l.event_id = /^[\w-]{8,64}$/.test(String(b.event_id || '')) ? b.event_id : Utilities.getUuid();
  l.creado = ahora;
  l.fuente = 'landing';
  l.status = 'nuevo';
  l.historial = [{ status: 'nuevo', fecha: ahora }];
  l.url = texto(b.url, 500);
  l.ua = texto(b.ua, 400);
  l.eventos = {};

  var capi = { omitido: true };
  if (l.motivo === 'calificado') { // mismo event_id que el píxel: Meta lo cuenta una sola vez
    capi = enviarAMeta('Lead', l, { content_name: l.cta, etapa: l.etapa, value: l.precio_estimado || undefined, currency: 'ARS' }, 'website');
    if (!capi.omitido) l.eventos.Lead = capi.ok ? ahora : 'error: ' + capi.error;
  }
  conLock(function () { hojaConsultas().appendRow(aFila(l)); });
  return { ok: true, capi: capi.ok ? 'enviado' : (capi.omitido ? 'omitido' : 'error') };
}

/* Mails de la web para avisar cuando salga el merch (hoja "Avisos merch"). No se repiten. */
var HOJA_AVISOS = 'Avisos merch';
function guardarAvisoMerch(b) {
  if (b.web) return { ok: true }; // campo trampa para bots
  var mail = texto(b.mail, 120).toLowerCase();
  if (!/^[a-z0-9][^\s@,;<>"'()]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(mail)) return { error: 'mail inválido', codigo: 400 };
  return conLock(function () {
    var h = hoja(HOJA_AVISOS, ['fecha', 'mail']);
    if (h.getRange('B:B').createTextFinder(mail).matchEntireCell(true).findNext()) return { ok: true };
    if (h.getLastRow() > 5000) return { error: 'lista llena', codigo: 429 };
    h.appendRow([Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm'), mail]);
    return { ok: true };
  });
}
function avisosMerch() {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_AVISOS), n = h ? h.getLastRow() : 0;
  return n > 1 ? h.getRange(2, 2, n - 1, 1).getValues().map(function (f) { return String(f[0]); }).filter(String) : [];
}

function sumarEvento(paso) {
  if (PASOS_EMBUDO.indexOf(paso) < 0) return { error: 'evento desconocido', codigo: 400 };
  conLock(function () {
    var h = hojaEmbudo(), dia = hoy(), col = PASOS_EMBUDO.indexOf(paso) + 2;
    var r = h.getRange('A:A').createTextFinder(dia).matchEntireCell(true).findNext();
    var fila = r ? r.getRow() : 0;
    if (!fila) {
      h.appendRow([dia].concat(PASOS_EMBUDO.map(function () { return 0; })));
      fila = h.getLastRow(); h.getRange(fila, 1).setNumberFormat('@').setValue(dia);
    }
    var c = h.getRange(fila, col);
    c.setValue((Number(c.getValue()) || 0) + 1);
  });
  return { ok: true };
}

/* ---------------------------------------------------------------- panel */
function listar(dias, fresco) {
  dias = Math.min(Math.max(parseInt(dias, 10) || 30, 1), 365);
  var h = hojaConsultas(), n = h.getLastRow();
  var leads = n > 1 ? h.getRange(2, 1, n - 1, COLUMNAS.length).getValues().map(deFila) : [];
  leads.forEach(function (l) { delete l.ua; delete l.fbp; delete l.fbc; });
  leads.sort(function (a, b) { return a.creado < b.creado ? 1 : -1; });

  var desde = diaHace(dias - 1);
  var he = hojaEmbudo(), m = he.getLastRow();
  var embudo = m > 1 ? he.getRange(2, 1, m - 1, PASOS_EMBUDO.length + 1).getValues().map(function (f) {
    var d = f[0] instanceof Date ? Utilities.formatDate(f[0], ZONA, 'yyyy-MM-dd') : String(f[0]);
    var o = { dia: d }; PASOS_EMBUDO.forEach(function (p, i) { o[p] = Number(f[i + 1]) || 0; }); return o;
  }).filter(function (o) { return o.dia >= desde; }) : [];

  var config = {}; try { config = JSON.parse(prop('CONFIG') || '{}'); } catch (e) {}
  return {
    leads: leads, embudo: embudo, config: config, avisos_merch: avisosMerch(),
    meta: Boolean(prop('META_TOKEN') && prop('META_PIXEL_ID')),
    anuncios: anunciosDeMeta(desde, hoy(), fresco)
  };
}

function agregarManual(b) {
  var ahora = new Date().toISOString();
  var l = {
    id: Utilities.getUuid(), event_id: Utilities.getUuid(), creado: ahora,
    nombre: texto(b.nombre), telefono: texto(b.telefono, 40), tipo_evento: texto(b.tipo_evento), edad_cumple: texto(b.edad_cumple),
    fecha_1: fecha(b.fecha_1), turno: texto(b.turno), notas: texto(b.notas, 1500), origen_manual: texto(b.origen_manual, 60),
    motivo: 'calificado', etapa: texto(b.etapa), cta: 'manual', fuente: 'manual', status: 'nuevo',
    historial: [{ status: 'nuevo', fecha: ahora }], eventos: {}
  };
  var p = Number(String(b.precio_estimado || '').replace(/[^\d]/g, '')); l.precio_estimado = p > 0 ? p : '';
  if (!l.nombre) return { error: 'falta el nombre', codigo: 400 };
  conLock(function () { hojaConsultas().appendRow(aFila(l)); });
  return { ok: true, lead: l };
}

function cambiarEstado(b) {
  var status = texto(b.status, 30);
  if (ESTADOS.indexOf(status) < 0) return { error: 'estado inválido', codigo: 400 };
  var valor = Number(String(b.valor || '').replace(/[^\d]/g, ''));
  if (status === 'reservo' && !(valor > 0)) return { error: 'para "Reservó" falta el valor del festejo', codigo: 400 };

  return conLock(function () {
    var fila = filaDe(texto(b.id, 64));
    if (!fila) return { error: 'no existe esa consulta', codigo: 404 };
    var h = hojaConsultas();
    var l = deFila(h.getRange(fila, 1, 1, COLUMNAS.length).getValues()[0]);
    var ahora = new Date().toISOString();
    l.status = status;
    l.historial = (l.historial || []).concat({ status: status, fecha: ahora, nota: texto(b.nota, 300) || undefined });
    l.actualizado = ahora;
    if (status === 'reservo') { l.valor = valor; l.fecha_festejo = fecha(b.fecha_festejo) || l.fecha_festejo; l.recontactar = ''; }
    if (status === 'recontacto') l.recontactar = fecha(b.recontactar) || diaHace(-2);
    if (status === 'no_reservo') { l.motivo_perdida = texto(b.motivo_perdida, 60); l.recontactar = ''; }
    if (b.nota) l.notas = (l.notas ? l.notas + '\n' : '') + Utilities.formatDate(new Date(), ZONA, 'dd/MM') + ': ' + texto(b.nota, 300);

    var capi = { omitido: true }, ev = EVENTO_DE[status];
    var yaEnviado = ev && l.eventos[ev] && String(l.eventos[ev]).indexOf('error') !== 0;
    /* Las cargadas a mano solo avisan la reserva (con el teléfono Meta igual puede cruzarla con quien vio los anuncios). */
    var corresponde = ev && (l.fuente !== 'manual' || ev === 'Purchase');
    if (corresponde && !yaEnviado) {
      var custom = { content_name: l.cta || '', tipo_evento: l.tipo_evento || '' };
      if (ev === 'Purchase') { custom.currency = 'ARS'; custom.value = valor; }
      capi = enviarAMeta(ev, l, custom, 'system_generated');
      if (!capi.omitido) l.eventos[ev] = capi.ok ? ahora : 'error: ' + capi.error;
    }
    h.getRange(fila, 1, 1, COLUMNAS.length).setValues([aFila(l)]);
    delete l.ua; delete l.fbp; delete l.fbc;
    return { ok: true, lead: l, capi: capi.ok ? 'enviado' : (capi.omitido ? 'omitido' : 'error: ' + capi.error) };
  });
}

function guardarNota(b) {
  return conLock(function () {
    var fila = filaDe(texto(b.id, 64));
    if (!fila) return { error: 'no existe esa consulta', codigo: 404 };
    var h = hojaConsultas();
    h.getRange(fila, COLUMNAS.indexOf('notas') + 1).setValue(texto(b.notas, 1500));
    h.getRange(fila, COLUMNAS.indexOf('actualizado') + 1).setValue(new Date().toISOString());
    return { ok: true };
  });
}

function guardarConfig(b) {
  var gasto = Number(String(b.gasto || '').replace(/[^\d.]/g, ''));
  var c = { gasto: gasto > 0 ? gasto : 0, gasto_desde: fecha(b.gasto_desde), gasto_hasta: fecha(b.gasto_hasta), actualizado: new Date().toISOString() };
  PropertiesService.getScriptProperties().setProperty('CONFIG', JSON.stringify(c));
  return { ok: true, config: c };
}

/* ---------------------------------------------------------------- Meta: métricas de los anuncios (Marketing API)
   Solo la campaña de la landing: es la que se está midiendo y no se mezcla con la de WhatsApp. Trae el período y lo de hoy. Se guarda 4 minutos; el botón Actualizar pide lo último. */
var CAMPANAS_PANEL = '52658905036087'; // ZNTLL - LANDING FESTEJOS - ABO TEST
function anunciosDeMeta(desde, hasta, fresco) {
  var cuenta = prop('META_AD_ACCOUNT').replace(/\D/g, ''), token = prop('META_ADS_TOKEN') || prop('META_TOKEN');
  if (!cuenta || !token) return { ok: false, motivo: 'sin_configurar' };
  if (!prop('META_ADS_TOKEN')) return { ok: false, motivo: 'sin_configurar' }; // el token de conversiones no puede leer anuncios
  var solo = String(prop('META_CAMPANAS') || CAMPANAS_PANEL).split(',').map(function (s) { return s.replace(/\D/g, ''); }).filter(Boolean);
  var clave = 'ads3_' + cuenta + '_' + solo.join('-') + '_' + desde + '_' + hasta, cache = CacheService.getScriptCache(), guardado = cache.get(clave);
  if (guardado && !fresco) return JSON.parse(guardado);
  var base = 'https://graph.facebook.com/v23.0/act_' + cuenta, fin = '&filtering=' + encodeURIComponent(JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: solo }])) + '&access_token=' + encodeURIComponent(token);
  var medidas = 'campaign_id,campaign_name,spend,impressions,reach,frequency,inline_link_clicks,actions';
  function rango(a, b) { return '&time_range=' + encodeURIComponent(JSON.stringify({ since: a, until: b })); }
  var pedidos = [
    base + '/insights?level=ad&limit=500&fields=' + medidas + ',adset_name,ad_name,ad_id' + rango(desde, hasta) + fin,
    base + '/insights?level=campaign&limit=200&fields=' + medidas + rango(desde, hasta) + fin,
    base + '/insights?level=campaign&limit=200&fields=' + medidas + rango(hasta, hasta) + fin,
    base + '/adsets?limit=200&fields=effective_status,daily_budget,destination_type,optimization_goal,campaign%7Bid,name,effective_status,daily_budget%7D' + fin
  ];
  var listas = [];
  try {
    var resp = UrlFetchApp.fetchAll(pedidos.map(function (u) { return { url: u, muteHttpExceptions: true }; }));
    for (var n = 0; n < resp.length; n++) {
      var filas = [], x = resp[n];
      for (var vuelta = 0; x && vuelta < 10; vuelta++) {
        var j = {}; try { j = JSON.parse(x.getContentText()); } catch (e) {}
        if (x.getResponseCode() >= 300) {
          var er = j.error || {};
          return { ok: false, motivo: er.code === 190 ? 'vencido' : 'error', error: er.message || ('HTTP ' + x.getResponseCode()) };
        }
        filas = filas.concat(j.data || []);
        x = j.paging && j.paging.next ? UrlFetchApp.fetch(j.paging.next, { muteHttpExceptions: true }) : null;
      }
      listas.push(filas.filter(function (f) { return solo.indexOf(String(f.campaign_id || (f.campaign || {}).id)) >= 0; }));
    }
  } catch (e) { return { ok: false, motivo: 'error', error: 'No se pudo conectar con Meta' }; }

  function accion(a, tipo) { var y = (a || []).filter(function (z) { return z.action_type === tipo; })[0]; return y ? Number(y.value) || 0 : 0; }
  function medir(f) {
    return {
      gasto: Number(f.spend) || 0, impresiones: Number(f.impressions) || 0, alcance: Number(f.reach) || 0, frecuencia: Number(f.frequency) || 0,
      clics_enlace: Number(f.inline_link_clicks) || 0,
      mensajes: accion(f.actions, 'onsite_conversion.messaging_conversation_started_7d'),
      visitas_landing: accion(f.actions, 'landing_page_view'),
      leads_pixel: accion(f.actions, 'offsite_conversion.fb_pixel_lead')
    };
  }
  /* Cada campaña: si está prendida, cuánto tiene por día (en la campaña o sumando sus conjuntos) y a dónde manda */
  var camp = {};
  listas[3].forEach(function (a) {
    var c = a.campaign || {}; if (!c.id) return;
    var o = camp[c.id] || (camp[c.id] = { id: c.id, nombre: c.name, estado: c.effective_status, presupuesto: (Number(c.daily_budget) || 0) / 100, tipo: 'web' });
    if (!c.daily_budget && a.effective_status === 'ACTIVE') o.presupuesto += (Number(a.daily_budget) || 0) / 100;
    if (/WHATSAPP|MESSENGER|INSTAGRAM_DIRECT/.test(a.destination_type || '') || a.optimization_goal === 'CONVERSATIONS') o.tipo = 'whatsapp';
  });
  function fusionar(o, f) { var m = medir(f); for (var k in m) o[k] = m[k]; return o; }
  listas[1].forEach(function (f) { fusionar(camp[f.campaign_id] || (camp[f.campaign_id] = { id: f.campaign_id, nombre: f.campaign_name, estado: '', presupuesto: 0, tipo: 'web' }), f); });
  listas[2].forEach(function (f) { if (camp[f.campaign_id]) camp[f.campaign_id].hoy = medir(f); });
  var campanas = Object.keys(camp).map(function (k) { return camp[k]; }).filter(function (c) { return c.estado === 'ACTIVE' || c.gasto > 0; });
  var anuncios = listas[0].map(function (f) {
    return fusionar({ campana: f.campaign_name, conjunto: f.adset_name, anuncio: f.ad_name, id: f.ad_id, tipo: (camp[f.campaign_id] || {}).tipo || 'web' }, f);
  });
  var res = { ok: true, desde: desde, hasta: hasta, campanas: campanas, anuncios: anuncios, leido: new Date().toISOString() };
  try { cache.put(clave, JSON.stringify(res), 240); } catch (e) {}
  return res;
}

/* ---------------------------------------------------------------- Meta (API de Conversiones) */
function sha256(s) {
  if (!s) return undefined;
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function normalizarTelefono(t) {
  var d = String(t || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.indexOf('54') === 0) return d.indexOf('549') === 0 ? d : '549' + d.slice(2);
  if (d.charAt(0) === '0') d = d.slice(1);
  if (d.indexOf('15') === 0 && d.length === 10) d = '11' + d.slice(2); // "15 1234 5678" → CABA
  return '549' + d;
}
function normalizarNombre(n) {
  return String(n || '').trim().split(/\s+/)[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function enviarAMeta(nombre, l, custom, accion) {
  var pixel = prop('META_PIXEL_ID'), token = prop('META_TOKEN');
  if (!pixel || !token) return { ok: false, omitido: true };
  var ev = {
    event_name: nombre, event_time: Math.floor(Date.now() / 1000), event_id: nombre === 'Lead' ? l.event_id : l.event_id + '-' + nombre,
    action_source: accion,
    user_data: {
      ph: l.telefono ? [sha256(normalizarTelefono(l.telefono))] : undefined,
      fn: l.nombre ? [sha256(normalizarNombre(l.nombre))] : undefined,
      country: [sha256('ar')], ct: [sha256('buenosaires')],
      external_id: [sha256(String(l.id))],
      fbp: l.fbp || undefined, fbc: l.fbc || undefined, client_user_agent: l.ua || undefined
    },
    custom_data: custom || {}
  };
  if (accion === 'website') ev.event_source_url = l.url || undefined;
  var cuerpo = { data: [ev] };
  if (prop('META_TEST_EVENT_CODE')) cuerpo.test_event_code = prop('META_TEST_EVENT_CODE');
  try {
    var r = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + pixel + '/events?access_token=' + encodeURIComponent(token), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(cuerpo), muteHttpExceptions: true
    });
    var j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) {}
    if (r.getResponseCode() >= 300) return { ok: false, error: (j.error && j.error.message) || ('HTTP ' + r.getResponseCode()) };
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

/* ---------------------------------------------------------------- configuración inicial
   Ejecutar UNA vez desde el editor (elegir esta función y tocar Ejecutar).
   Crea las hojas, carga la cuenta de anuncios y genera UNA clave compartida, fácil de recordar
   (dos palabras + un número, por ejemplo "zorro-saltarin-47"). Aparece en el "Registro de ejecución": copiarla.
   Volver a ejecutarla genera una clave nueva (sirve para cambiarla si se filtra). */
function configurarClaves() {
  hojaConsultas(); hojaEmbudo();
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('META_AD_ACCOUNT')) p.setProperty('META_AD_ACCOUNT', '41360634');
  if (!p.getProperty('META_PIXEL_ID')) p.setProperty('META_PIXEL_ID', '1172175512297614'); // "Zorro · Landing festejos"
  var A = ['zorro', 'aljibe', 'bosque', 'globo', 'torta', 'pinata', 'guardian', 'laberinto', 'arcade', 'tejo', 'metegol', 'cometa',
    'pelota', 'burbuja', 'tambor', 'cohete', 'estrella', 'llave', 'mapa', 'tesoro', 'cofre', 'linterna', 'brujula', 'ardilla', 'buho'];
  var B = ['saltarin', 'valiente', 'curioso', 'travieso', 'feliz', 'veloz', 'dorado', 'naranja', 'magico', 'secreto',
    'gigante', 'alegre', 'risueno', 'brillante', 'aventurero', 'cantor', 'bailarin', 'goloso', 'sonriente', 'luminoso'];
  function azar(n) { var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid()); return ((b[0] & 0xff) * 256 + (b[1] & 0xff)) % n; }
  var clave = A[azar(A.length)] + '-' + B[azar(B.length)] + '-' + (10 + azar(90));
  p.setProperty('CLAVES', clave);
  Logger.log('Clave del panel: ' + clave);
  Logger.log('Guardala en un lugar seguro. Para cambiarla, volvé a ejecutar configurarClaves().');
}
