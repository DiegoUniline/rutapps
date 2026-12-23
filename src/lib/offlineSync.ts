/**
 * Master sync: downloads only CHANGED data from the server into IndexedDB.
 * Uses created_at timestamps for delta sync to minimize data usage.
 * Reports per-table progress via callback.
 */
import { offlineDb, getOfflineTable, type CacheTimestamp } from './offlineDb';
import { supabase } from './supabase';
import { fetchAllPages } from './supabasePaginate';
import { getSyncScope, syncV2Habilitado, vendedorScopeActivo, vendedorScopeTransaccional, syncHijosScopedHabilitado } from './syncScope';
import { getFeatureFlagsCache, setFeatureFlagsCache, type FeatureFlag } from './featureFlags';
import { reaplicarPendientesEnTabla } from './pendientesLocales';
import { captureAppError } from './observability';


const TABLES_TO_CACHE = [
  'clientes',
  'productos',
  'vendedores',
  'cargas',
  'carga_lineas',
  'ventas',
  'venta_lineas',
  'cobros',
  'cobro_aplicaciones',
  'gastos',
  'devoluciones',
  'devolucion_lineas',
  'profiles',
  'empresas',
  'cliente_pedido_sugerido',
  'unidades',
  'tasas_iva',
  'descarga_ruta',
  'descarga_ruta_lineas',
  'promociones',
  'entregas',
  'entrega_lineas',
  'visitas',
  'tarifas',
  'tarifa_lineas',
  'stock_almacen',
  'stock_apartado',
  'producto_presentaciones',
  'lista_precios',
  'zonas',
  'almacenes',
  'lotes',
  'stock_lotes',
  'ruta_sesiones',
  'vehiculos',
  'producto_almacen_config',
  'solicitudes_traspaso',
  'solicitud_traspaso_lineas',
] as const;

type CacheTable = typeof TABLES_TO_CACHE[number];

export const MOBILE_QUICK_SYNC_TABLES: readonly CacheTable[] = [
  'empresas',
  'profiles',
  'clientes',
  'productos',
  'cargas',
  'carga_lineas',
  'stock_almacen',
  'stock_apartado',
  'ventas',
  'venta_lineas',
  'cobros',
  'cobro_aplicaciones',
  'promociones',
  'tarifas',
  'tarifa_lineas',
  'lista_precios',
  'producto_presentaciones',
  'entregas',
  'entrega_lineas',
  'descarga_ruta',
  'descarga_ruta_lineas',
  'visitas',
  'lotes',
  'stock_lotes',
  'ruta_sesiones',
  'vehiculos',
  'producto_almacen_config',
  'solicitudes_traspaso',
  'solicitud_traspaso_lineas',
];

const PAGE_TIMEOUT_MS = 18000;
const CHILD_IN_CHUNK_SIZE = 80;


// Minimal column selects per table to reduce payload size
export const COLUMN_SELECTS: Record<string, string> = {
  clientes: 'id,empresa_id,vendedor_id,cobrador_id,nombre,codigo,telefono,email,direccion,colonia,cp,gps_lat,gps_lng,status,credito,limite_credito,dias_credito,dia_visita,frecuencia,fecha_referencia_visita,tarifa_id,lista_id,lista_precio_id,zona_id,orden,rfc,regimen_fiscal,uso_cfdi,contacto,notas,notas_fiscales,requiere_factura,es_publico_general,foto_url,foto_fachada_url,created_at,updated_at,fecha_alta,facturama_id,facturama_rfc,facturama_razon_social,facturama_regimen_fiscal,facturama_uso_cfdi,facturama_cp,facturama_correo_facturacion',
  productos: 'id,empresa_id,codigo,clave_alterna,nombre,formula,nombre_compra,nombre_venta,nombre_ticket,precio_principal,costo,cantidad,min,max,status,unidad_venta_id,unidad_compra_id,marca_id,clasificacion_id,lista_id,codigo_sat,udem_sat_id,imagen_url,tiene_iva,iva_pct,tiene_ieps,ieps_pct,ieps_tipo,se_puede_vender,se_puede_comprar,se_puede_inventariar,vender_sin_stock,permitir_descuento,tiene_comision,tipo_comision,pct_comision,monto_maximo,es_combo,factor_conversion,costo_incluye_impuestos,usa_listas_precio,maneja_lote,es_granel,unidad_granel,almacenes,proveedor_preferido_id,created_at,updated_at',
  venta_lineas: 'id,venta_id,producto_id,descripcion,cantidad,unidad_id,precio_unitario,descuento_pct,subtotal,iva_pct,ieps_pct,iva_monto,ieps_monto,total,notas,facturado,almacen_id,presentacion_id,presentacion_nombre,presentacion_factor,paquetes,lista_precio_id,precio_manual,created_at',
  carga_lineas: 'id,carga_id,producto_id,cantidad_cargada,cantidad_vendida,cantidad_devuelta,created_at',
  cobro_aplicaciones: 'id,cobro_id,venta_id,monto_aplicado,created_at',
  devolucion_lineas: 'id,devolucion_id,producto_id,cantidad,motivo,accion,monto_credito,reemplazo_producto_id,notas,destino,precio_unitario,aplica_venta,created_at',
  descarga_ruta_lineas: 'id,descarga_id,producto_id,cantidad_esperada,cantidad_real,diferencia,motivo,notas,created_at',
  entrega_lineas: 'id,entrega_id,producto_id,cantidad_pedida,cantidad_entregada,hecho,almacen_origen_id,unidad_id,created_at,cantidad_merma',
  tarifa_lineas: 'id,tarifa_id,lista_precio_id,aplica_a,producto_ids,clasificacion_ids,grupos,tipo_calculo,precio,precio_minimo,margen_pct,descuento_pct,redondeo,base_precio,comision_pct,created_at',
  tarifas: 'id,empresa_id,nombre,tipo,activa,created_at',
  stock_almacen: 'id,empresa_id,almacen_id,producto_id,cantidad,updated_at',
  stock_apartado: 'id,empresa_id,venta_id,venta_linea_id,producto_id,almacen_id,cantidad,created_at,updated_at',
  producto_presentaciones: 'id,empresa_id,producto_id,nombre,factor_base,precio_especial,codigo_barras,es_principal_stock,orden,activo,created_at',
  lista_precios: 'id,empresa_id,tarifa_id,nombre,es_principal,activa,share_token,share_activo,created_at',
  zonas: 'id,empresa_id,nombre,activo,created_at',
  almacenes: 'id,empresa_id,nombre,activo,es_merma,created_at',
  lotes: 'id,empresa_id,producto_id,codigo,fecha_caducidad,activo,updated_at',
  stock_lotes: 'id,empresa_id,almacen_id,producto_id,lote_id,cantidad,updated_at',
  ruta_sesiones: 'id,empresa_id,vendedor_id,vehiculo_id,carga_id,fecha,inicio_at,fin_at,km_inicio,km_fin,km_recorridos,lat_inicio,lng_inicio,lat_fin,lng_fin,foto_inicio_url,foto_fin_url,notas_inicio,notas_fin,status,created_at,updated_at',
  vehiculos: 'id,empresa_id,alias,placa,marca,modelo,anio,tipo,capacidad_kg,km_actual,foto_url,vendedor_default_id,status,notas,created_at,updated_at',
  producto_almacen_config: 'id,empresa_id,producto_id,almacen_id,stock_minimo,stock_maximo,activo,updated_at',
  solicitudes_traspaso: 'id,empresa_id,folio,fecha,status,almacen_origen_id,almacen_destino_id,solicitante_user_id,solicitante_profile_id,observaciones,enviado_at,aprobado_at,rechazado_at,motivo_rechazo,created_at,updated_at',
  solicitud_traspaso_lineas: 'id,solicitud_id,producto_id,presentacion_id,stock_actual_snapshot,stock_minimo_snapshot,stock_maximo_snapshot,cantidad_sugerida,cantidad_solicitada,cantidad_aprobada,cantidad_surtida,notas,created_at,updated_at',
};

/**
 * Columnas explícitas de las tablas PESADAS que hoy bajan con `select *`.
 *
 * Solo se usan cuando la licencia tiene activa la bandera `ruta_sync_v2`; sin
 * la bandera el comportamiento es idéntico al actual (`*`). Cada lista incluye
 * todas las columnas que la app móvil y los tickets/PDF realmente leen.
 */
export const COLUMN_SELECTS_V2: Record<string, string> = {
  ventas: 'id,empresa_id,folio,tipo,status,cliente_id,vendedor_id,condicion_pago,tarifa_id,almacen_id,fecha,fecha_entrega,entrega_inmediata,notas,subtotal,descuento_total,iva_total,ieps_total,total,saldo_pendiente,pedido_origen_id,requiere_factura,descuento_extra,descuento_extra_tipo,es_saldo_inicial,concepto,fecha_vencimiento,origen,politica_cobro,cerrado_at,total_efectivo,cerrado_snapshot,creado_por,created_at,updated_at',
  cobros: 'id,empresa_id,cliente_id,monto,fecha,metodo_pago,referencia,notas,user_id,status,saldo_favor_monto,reembolso_monto,created_at,updated_at',
  visitas: 'id,empresa_id,cliente_id,user_id,tipo,motivo,notas,gps_lat,gps_lng,fecha,venta_id,created_at',
  entregas: 'id,empresa_id,folio,pedido_id,vendedor_id,cliente_id,almacen_id,fecha,status,notas,vendedor_ruta_id,fecha_asignacion,fecha_carga,orden_entrega,fecha_entrega,motivo_no_entrega,created_at,updated_at',
  devoluciones: 'id,empresa_id,vendedor_id,cliente_id,carga_id,tipo,fecha,notas,user_id,venta_id,almacen_destino_id,reembolso_efectivo,reembolso_metodo,cancelado_at,cancelado_motivo,created_at',
  gastos: 'id,empresa_id,vendedor_id,user_id,fecha,concepto,monto,foto_url,notas,venta_id,devolucion_id,metodo_pago,cancelado_at,created_at',
  cargas: 'id,empresa_id,vendedor_id,fecha,status,notas,almacen_id,repartidor_id,almacen_destino_id,created_at',
  descarga_ruta: 'id,empresa_id,carga_id,vendedor_id,user_id,fecha,status,efectivo_esperado,efectivo_entregado,diferencia_efectivo,notas,aprobado_por,fecha_aprobacion,notas_supervisor,fecha_inicio,fecha_fin,descargo_camion,almacen_destino_id,created_at',
};

/**
 * Filtrado POR VENDEDOR. Solo aplica con `ruta_sync_v2` y cuando el usuario no
 * tiene permiso de "ver todos": en ese caso la app ya le oculta los datos de
 * los demás, así que descargarlos era puro gasto de megas.
 *
 * `nullable: true` = también se bajan las filas sin vendedor asignado (clientes
 * huérfanos), para que nadie pierda acceso a un cliente que sí puede atender.
 */
const VENDOR_SCOPED_TABLES: Record<string, { column: string; source: 'vendedor' | 'user'; nullable?: boolean; transaccional?: boolean; soloFlagHijos?: boolean; incluirSaldosIniciales?: boolean }> = {
  // Catálogo: respeta el permiso "ver todos".
  clientes: { column: 'vendedor_id', source: 'vendedor', nullable: true },
  // Transaccionales: en /Ruta siempre se baja SOLO lo del vendedor activo,
  // aunque el usuario tenga permiso de "ver todos" (eso es para escritorio).
  // Los saldos iniciales (SAL-xxxx) se cargan sin vendedor asignado; si no se
  // incluyen aquí, el cobrador nunca los ve en las cuentas por cobrar de /Ruta.
  ventas: { column: 'vendedor_id', source: 'vendedor', transaccional: true, incluirSaldosIniciales: true },
  visitas: { column: 'user_id', source: 'user', transaccional: true },
  gastos: { column: 'vendedor_id', source: 'vendedor', transaccional: true },
  devoluciones: { column: 'vendedor_id', source: 'vendedor', transaccional: true },
  // Cobranza: cada quien baja los cobros que ÉL registró. Los saldos por cobrar
  // no dependen de esta tabla (viven en `ventas.saldo_pendiente`), así que no se
  // pierde información de cobranza. Solo con la bandera `ruta_sync_hijos`.
  cobros: { column: 'user_id', source: 'user', transaccional: true, soloFlagHijos: true },
  // Solicitudes de resurtido: en /Ruta cada quien baja únicamente las suyas.
  solicitudes_traspaso: { column: 'solicitante_user_id', source: 'user', transaccional: true },
};

/**
 * Operación de ruta (cargas, entregas, descargas): el dispositivo baja solo lo
 * del vendedor/repartidor, abierto o de los últimos 7 días. Las líneas siguen a
 * su padre (se piden por los IDs locales del padre). Sin bandera: siempre.
 */
const RUTA_OPERACION_DIAS = 7;
const RUTA_OPERACION_SCOPE: Record<string, { vendedor: (id: string) => string; abierto: string }> = {
  cargas: { vendedor: id => `vendedor_id.eq.${id},repartidor_id.eq.${id}`, abierto: 'status.in.(pendiente,en_ruta)' },
  entregas: { vendedor: id => `vendedor_ruta_id.eq.${id},vendedor_id.eq.${id}`, abierto: 'status.not.in.(hecho,cancelado)' },
  descarga_ruta: { vendedor: id => `vendedor_id.eq.${id}`, abierto: 'status.eq.pendiente' },
};

function applyRutaOperacionScope(table: string, q: any): any {
  const cfg = RUTA_OPERACION_SCOPE[table];
  const id = getSyncScope().vendedorRutaId;
  if (!cfg || !id) return q;
  const desde = new Date();
  desde.setDate(desde.getDate() - RUTA_OPERACION_DIAS);
  return q.or(cfg.vendedor(id)).or(`${cfg.abierto},fecha.gte.${desde.toISOString().slice(0, 10)}`);
}

/** ¿Aplica el filtro por vendedor a esta tabla? */
const scopeAplica = (scope?: { transaccional?: boolean; soloFlagHijos?: boolean }): boolean => {
  if (!scope) return false;
  if (scope.soloFlagHijos && !syncHijosScopedHabilitado()) return false;
  return scope.transaccional ? vendedorScopeTransaccional() : vendedorScopeActivo();
};






// Friendly names for UI display
export const TABLE_LABELS: Record<string, string> = {
  clientes: 'Clientes',
  productos: 'Productos',
  vendedores: 'Vendedores',
  cargas: 'Cargas',
  carga_lineas: 'Líneas de carga',
  ventas: 'Ventas',
  venta_lineas: 'Líneas de venta',
  cobros: 'Cobros',
  cobro_aplicaciones: 'Aplicaciones de cobro',
  gastos: 'Gastos',
  devoluciones: 'Devoluciones',
  devolucion_lineas: 'Líneas de devolución',
  profiles: 'Perfiles',
  empresas: 'Empresa',
  cliente_pedido_sugerido: 'Pedidos sugeridos',
  unidades: 'Unidades',
  tasas_iva: 'Tasas IVA',
  descarga_ruta: 'Descargas de ruta',
  descarga_ruta_lineas: 'Líneas de descarga',
  promociones: 'Promociones',
  entregas: 'Entregas',
  entrega_lineas: 'Líneas de entrega',
  visitas: 'Visitas',
  tarifas: 'Tarifas',
  tarifa_lineas: 'Reglas de tarifa',
  stock_almacen: 'Stock por almacén',
  stock_apartado: 'Stock apartado',
  producto_presentaciones: 'Presentaciones de productos',
  lista_precios: 'Listas de precios',
  zonas: 'Zonas',
  almacenes: 'Almacenes',
  lotes: 'Lotes',
  stock_lotes: 'Stock por lote',
  ruta_sesiones: 'Jornadas de ruta',
  vehiculos: 'Vehículos',
  producto_almacen_config: 'Mínimos y máximos',
  solicitudes_traspaso: 'Solicitudes de traspaso',
  solicitud_traspaso_lineas: 'Líneas de solicitud',
};


// Tables that have empresa_id for filtering
export const TABLES_WITH_EMPRESA = new Set([
  'clientes', 'productos', 'vendedores', 'cargas', 'ventas',
  'cobros', 'gastos', 'devoluciones', 'empresas', 'unidades',
  'tasas_iva', 'descarga_ruta', 'promociones', 'entregas', 'visitas',
  'tarifas',
  'profiles',
  'stock_almacen',
    'stock_apartado',
  'producto_presentaciones',
  'lista_precios',
  'zonas',
  'almacenes',
  'lotes',
  'stock_lotes',
  'ruta_sesiones',
  'vehiculos',
  'producto_almacen_config',
  'solicitudes_traspaso',
]);


// Tables limited to recent data (ventana de 30 días por created_at).
// ventas y cobros NO van aquí: usan ventana por updated_at (ver
// UPDATED_AT_WINDOW_TABLES) para que sus ACTUALIZACIONES (saldo, status) bajen.
const RECENT_TABLES = new Set([
  'venta_lineas', 'cobro_aplicaciones', 'gastos',
  'devoluciones', 'devolucion_lineas', 'entregas', 'entrega_lineas', 'visitas',
]);

// Tables where delta-by-created_at misses real changes (admin edits / UPDATE-in-place
// or DELETE+INSERT cycles that leave stale rows in IndexedDB). Always full-refresh
// these — they're small and critical for operational correctness on mobile.
//
// IMPORTANTE: `productos`, `clientes` y `empresas` son datos maestros que el admin
// EDITA seguido (precio_principal, IVA, lista_precio_id del cliente, política de
// cobro de la empresa…). La tabla `productos` ni siquiera tiene `updated_at`, así
// que un delta por `created_at` NUNCA vuelve a bajar un producto editado: el móvil
// se queda con el precio viejo hasta un "Descargar todo" manual. Por eso van aquí:
// se refrescan completos en cada sync (incluida la sync rápida) y los cambios de
// precio/cliente/empresa siempre llegan.
const NO_DELTA_TABLES = new Set([
  'empresas',
  'cargas',
  'carga_lineas',
  'entregas',
  'entrega_lineas',
  'descarga_ruta',
  'descarga_ruta_lineas',
  'producto_presentaciones',
  'tarifas',
  'tarifa_lineas',
  'lista_precios',
  // Tablas chicas (que el vendedor NO crea offline, así que el clear+replace no
  // arriesga borrar algo sin sincronizar) cuyas EDICIONES/BORRADOS deben llegar
  // al móvil. Un delta por created_at nunca los propaga; el refresh completo sí.
  // cliente_pedido_sugerido: además evita duplicados (se borra+reinserta con IDs
  // nuevos en el servidor; el full replace limpia los viejos).
  'almacenes',
  'profiles',
  'cliente_pedido_sugerido',
  'promociones',
  'lotes',
  'stock_lotes',
  // vehiculos: catálogo pequeño que el vendedor NO crea offline.
  'vehiculos',
  // Config de mínimos/máximos: catálogo chico que el admin edita y el vendedor
  // NO crea offline, así que el clear+replace es seguro.
  'producto_almacen_config',
]);
// NOTA: `solicitudes_traspaso` y sus líneas quedan FUERA del refresco completo:
// el vendedor crea borradores sin señal y un clear+replace los borraría antes
// de que la cola los suba.
// NOTA: `ruta_sesiones` queda FUERA del refresco completo a propósito. El
// vendedor puede abrir o cerrar su jornada sin señal; un clear+replace borraría
// esa fila local antes de que la cola la suba.

// Tablas grandes con delta REAL por `updated_at` (mantenido por trigger en BD,
// ver migración 20260727000000). En vez de re-bajarlas completas en cada sync,
// solo se descargan las filas cuyo updated_at es mayor al último cursor visto.
// Esto corta la mayor parte del consumo de datos móviles.
//
// Deben tener empresa_id y ser de primer nivel (no hijas), para poder validar
// borrados con un conteo barato. productos/clientes/stock_almacen/stock_apartado
// cumplen y reciben la columna updated_at + trigger en la migración.
export const UPDATED_AT_DELTA_TABLES = new Set([
  'productos',
  'clientes',
  'stock_almacen',
  'stock_apartado',
]);

// Tablas TRANSACCIONALES que se sincronizan por ventana de `updated_at` (últimos
// 30 días de actividad). A diferencia de created_at, esto SÍ baja las
// ACTUALIZACIONES: cuando se paga una venta, ventas.saldo_pendiente cambia (por
// trigger) y su updated_at sube, así el móvil deja de mostrar "adeudo fantasma".
// Igual con cancelaciones de cobros. Requieren updated_at + trigger (migración
// 20260727120000). No usan chequeo de conteo (están acotadas por ventana).
export const UPDATED_AT_WINDOW_TABLES = new Set([
  'ventas',
  'cobros',
]);
export const WINDOW_DAYS = 30;
/** Ventana de historial: 15 días con `ruta_sync_v2`, 30 sin la bandera. */
const WINDOW_DAYS_V2 = 15;
const windowDays = () => (syncV2Habilitado() ? WINDOW_DAYS_V2 : WINDOW_DAYS);

// Las tablas "full" (NO_DELTA sin updated_at) no se re-descargan en cada sync de
// 30s: se refrescan como mucho cada esta ventana (un "Descargar todo" las fuerza).
const FULL_TABLE_REFRESH_MS = 15 * 60 * 1000; // 15 min (con Sincronizar se baja al instante)
const FULL_TABLE_REFRESH_MS_V2 = 15 * 60 * 1000; // 15 min con ruta_sync_v2
const fullRefreshMs = () => (syncV2Habilitado() ? FULL_TABLE_REFRESH_MS_V2 : FULL_TABLE_REFRESH_MS);


// Respaldo de reconciliación de borrados en tablas con delta por updated_at:
// aunque el chequeo por conteo ya los detecta, cada tanto forzamos una descarga
// completa por si un insert+delete simultáneo dejó el conteo igual.
const FULL_RECONCILE_MS = 12 * 60 * 60 * 1000; // 12 h

const CHILD_SCOPES: Partial<Record<CacheTable, { parentTable: CacheTable; foreignKey: string }>> = {
  carga_lineas: { parentTable: 'cargas', foreignKey: 'carga_id' },
  venta_lineas: { parentTable: 'ventas', foreignKey: 'venta_id' },
  cobro_aplicaciones: { parentTable: 'cobros', foreignKey: 'cobro_id' },
  devolucion_lineas: { parentTable: 'devoluciones', foreignKey: 'devolucion_id' },
  descarga_ruta_lineas: { parentTable: 'descarga_ruta', foreignKey: 'descarga_id' },
  entrega_lineas: { parentTable: 'entregas', foreignKey: 'entrega_id' },
  tarifa_lineas: { parentTable: 'tarifas', foreignKey: 'tarifa_id' },
  cliente_pedido_sugerido: { parentTable: 'clientes', foreignKey: 'cliente_id' },
  solicitud_traspaso_lineas: { parentTable: 'solicitudes_traspaso', foreignKey: 'solicitud_id' },
};

const activeDownloads = new Map<string, Promise<DownloadResult>>();
/** Descarga en curso por empresa que ya incluye TODAS las tablas del sync rápido. */
const activeSupersetDownloads = new Map<string, { task: Promise<DownloadResult>; tables: ReadonlySet<string> }>();
/** Cadena global: con `ruta_sync_v2` solo corre UNA sincronización a la vez. */
let globalSyncChain: Promise<unknown> = Promise.resolve();


function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

async function clearLocalScope(table: CacheTable, empresaId: string, parentIds: string[] | null): Promise<void> {
  const localTable = getOfflineTable(table);
  if (!localTable) return;
  const childScope = CHILD_SCOPES[table];
  if (childScope && parentIds && parentIds.length > 0) {
    await localTable.where(childScope.foreignKey).anyOf(parentIds).delete();
    return;
  }
  if (table === 'empresas') {
    await localTable.where('id').equals(empresaId).delete();
    return;
  }
  if (TABLES_WITH_EMPRESA.has(table)) {
    await localTable.where('empresa_id').equals(empresaId).delete();
    return;
  }
  await localTable.clear();
}

/**
 * Escribe lo descargado en la copia local y, en la MISMA transacción, vuelve a poner encima
 * lo que la cola aún no sube (ventas, cobros, cambios hechos sin señal). Así una descarga
 * completa nunca borra del teléfono lo pendiente (auditoría 2026-11-23, Offline).
 * `reemplazar`: borra antes el alcance (descarga completa); sin él, solo mezcla (delta).
 */
export async function escribirDescarga(
  table: CacheTable,
  rows: any[],
  reemplazar: { empresaId: string; parentIds: string[] | null } | null,
): Promise<void> {
  const localTable = getOfflineTable(table);
  if (!localTable) return;
  await offlineDb.transaction('rw', [localTable, offlineDb.syncQueue], async () => {
    if (reemplazar) await clearLocalScope(table, reemplazar.empresaId, reemplazar.parentIds);
    if (rows.length > 0) await localTable.bulkPut(rows);
    await reaplicarPendientesEnTabla(localTable, table);
  });
}

async function withTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} tardó demasiado; se reintentará en la próxima sincronización`)), PAGE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Expresión OR (PostgREST) del alcance por vendedor, o null si es un `eq` simple. */
function vendorScopeOr(vendorScope: { column: string; nullable?: boolean; incluirSaldosIniciales?: boolean }, value: string): string | null {
  const parts: string[] = [`${vendorScope.column}.eq.${value}`];
  if (vendorScope.nullable) parts.push(`${vendorScope.column}.is.null`);
  if (vendorScope.incluirSaldosIniciales) parts.push('and(es_saldo_inicial.is.true,saldo_pendiente.gt.0)');
  return parts.length > 1 ? parts.join(',') : null;
}

/** Aplica el filtro por vendedor de una tabla a un query de Supabase. */
function applyVendorScope(table: CacheTable | string, q: any): any {
  const vendorScope = VENDOR_SCOPED_TABLES[table];
  if (!vendorScope || !scopeAplica(vendorScope)) return q;
  const scope = getSyncScope();
  const value = vendorScope.source === 'user' ? scope.userId : scope.vendedorId;
  if (!value) return q;
  const orExpr = vendorScopeOr(vendorScope, value);
  return orExpr ? q.or(orExpr) : q.eq(vendorScope.column, value);
}

/** ¿Esta fila local del padre entra en el alcance del vendedor activo? */
function localRowInVendorScope(table: CacheTable | string, row: any): boolean {
  const vendorScope = VENDOR_SCOPED_TABLES[table];
  if (!vendorScope || !scopeAplica(vendorScope)) return true;
  const scope = getSyncScope();
  const value = vendorScope.source === 'user' ? scope.userId : scope.vendedorId;
  if (!value) return true;
  const rowValue = row?.[vendorScope.column] ?? null;
  if (rowValue === value) return true;
  if (vendorScope.incluirSaldosIniciales && row?.es_saldo_inicial === true && Number(row?.saldo_pendiente ?? 0) > 0) return true;
  return vendorScope.nullable ? rowValue === null : false;
}

/**
 * Ventas de los clientes asignados como COBRADOR al vendedor activo: las que
 * tienen saldo y las movidas en la ventana reciente (así un pago hecho en otro
 * dispositivo también llega y la nota deja de verse pendiente).
 */
async function fetchVentasDeCobranza(empresaId: string, selectStr: string): Promise<any[]> {
  const cobradorId = getSyncScope().vendedorId;
  if (!cobradorId) return [];
  const clientes = await fetchAllPages<{ id: string }>((from, to) => (supabase.from as any)('clientes')
    .select('id').eq('empresa_id', empresaId).eq('cobrador_id', cobradorId).order('id').range(from, to));
  if (clientes.length === 0) return [];
  const desde = new Date();
  desde.setDate(desde.getDate() - windowDays());
  const desdeIso = desde.toISOString();
  const rows: any[] = [];
  for (const ids of chunk(clientes.map(c => c.id), CHILD_IN_CHUNK_SIZE)) {
    rows.push(...await fetchAllPages<any>((from, to) => (supabase.from as any)('ventas')
      .select(selectStr)
      .eq('empresa_id', empresaId)
      .in('cliente_id', ids)
      .or(`saldo_pendiente.gt.0,updated_at.gte.${desdeIso}`)
      .order('id')
      .range(from, to)));
  }
  return rows;
}

async function getScopedParentIds(table: CacheTable, empresaId: string): Promise<string[] | null> {
  const scope = CHILD_SCOPES[table];
  if (!scope) return null;
  // Con `ruta_sync_hijos` los IDs del padre respetan el filtro por vendedor;
  // sin la bandera se conserva el comportamiento anterior (toda la empresa).
  const hijosScoped = syncHijosScopedHabilitado();

  const localParentTable = getOfflineTable(scope.parentTable);
  const localRowsRaw = localParentTable ? await localParentTable.toArray().catch(() => []) : [];
  const localRows = localRowsRaw.filter((row: any) => {
    if (scope.parentTable === 'empresas') return row?.id === empresaId;
    if (hijosScoped && !localRowInVendorScope(scope.parentTable, row)) return false;
    if (TABLES_WITH_EMPRESA.has(scope.parentTable)) return row?.empresa_id === empresaId;
    return true;
  });
  const localIds = localRows.map((row: any) => row?.id).filter(Boolean) as string[];
  if (localIds.length > 0) return Array.from(new Set(localIds));

  let query = (supabase.from as any)(scope.parentTable).select('id');
  if (TABLES_WITH_EMPRESA.has(scope.parentTable)) {
    query = scope.parentTable === 'empresas'
      ? query.eq('id', empresaId)
      : query.eq('empresa_id', empresaId);
  }
  if (hijosScoped) query = applyVendorScope(scope.parentTable, query);
  const { data, error } = await withTimeout<any>(query.range(0, 4999), `${scope.parentTable} ids`);
  if (error) throw error;
  return Array.from(new Set(((data || []) as any[]).map(row => row?.id).filter(Boolean)));
}


export interface SyncProgress {
  table: string;
  label: string;
  status: 'waiting' | 'downloading' | 'done' | 'error';
  rowCount: number;
  error?: string;
}

export interface DownloadResult {
  rowsDownloaded: number;
  tableResults: SyncProgress[];
}

interface DownloadOptions {
  tables?: readonly CacheTable[];
}

async function ensureSyncFeatureFlags(): Promise<void> {
  const cached = getFeatureFlagsCache();
  if (cached.some(flag => flag.clave === 'ruta_sync_v2')
      && cached.some(flag => flag.clave === 'ruta_sync_hijos')) return;

  const { data, error } = await supabase
    .from('feature_flags')
    .select('id,clave,nombre,descripcion,notas_prueba,alcance,licencias,created_at,updated_at')
    .in('clave', ['ruta_sync_v2', 'ruta_sync_hijos']);
  if (error) throw new Error(`No se pudo validar el alcance de sincronización: ${error.message}`);
  setFeatureFlagsCache((data ?? []) as unknown as FeatureFlag[]);
}

/**
 * Download all data with progress reporting.
 * forceFullSync = true ignores delta timestamps and re-downloads everything.
 */
export async function downloadAllData(
  empresaId: string,
  forceFullSync = false,
  onProgress?: (progress: SyncProgress[]) => void,
  options?: DownloadOptions,
): Promise<DownloadResult> {
  await ensureSyncFeatureFlags();
  const tablesToCache = (options?.tables?.length ? options.tables : TABLES_TO_CACHE) as readonly CacheTable[];
  const lockKey = `${empresaId}:${forceFullSync ? 'full' : 'delta'}:${tablesToCache.join(',')}`;
  const active = activeDownloads.get(lockKey);
  if (active) return active;

  // Si ya corre una descarga que incluye todas estas tablas (p. ej. la de cambio
  // de versión o el primer inicio de sesión), un sync delta de un subconjunto la
  // espera en vez de volver a bajar lo mismo en paralelo (antes: todo dos veces).
  const superset = activeSupersetDownloads.get(empresaId);
  if (superset && !forceFullSync && tablesToCache.every(t => superset.tables.has(t))) {
    return superset.task;
  }
  const esSuperset = MOBILE_QUICK_SYNC_TABLES.every(t => tablesToCache.includes(t));

  // CANDADO GLOBAL (`ruta_sync_v2`): además de no repetir la MISMA descarga,
  // se evita que dos sincronizaciones DISTINTAS corran a la vez (era ~1/3 del
  // tráfico desperdiciado). La segunda espera a que termine la primera y
  // entonces arranca, así ninguna se pierde.
  const run = async (): Promise<DownloadResult> => {
    if (syncV2Habilitado()) {
      const previous = globalSyncChain;
      try { await previous; } catch { /* un fallo previo no bloquea al siguiente */ }
    }
    return downloadAllDataInternal(empresaId, forceFullSync, onProgress, tablesToCache);
  };

  const task = run().finally(() => {
    activeDownloads.delete(lockKey);
    if (activeSupersetDownloads.get(empresaId)?.task === task) activeSupersetDownloads.delete(empresaId);
  });
  activeDownloads.set(lockKey, task);
  if (esSuperset) activeSupersetDownloads.set(empresaId, { task, tables: new Set(tablesToCache) });
  globalSyncChain = task.catch(() => undefined);
  return task;
}


export const LS_LAST_EMPRESA = 'offline-empresa-id';

/**
 * D-064 · El cursor de sincronización es POR EMPRESA: la entrada guarda `empresaId` y, si es de
 * otra empresa (p. ej. el super admin cambió de empresa a media descarga), se descarta y la
 * tabla baja completa. Las entradas sin `empresaId` (anteriores a este cambio) se aceptan:
 * `purgeForeignTenantData` ya borra los cursores cuando detecta cambio de empresa.
 */
export function cursorDeEmpresa(entry: CacheTimestamp | undefined, empresaId: string): CacheTimestamp | undefined {
  if (!entry) return undefined;
  if (entry.empresaId && entry.empresaId !== empresaId) return undefined;
  return entry;
}

export const SYNC_EPOCH = '2026-11-23-corte';
export const LS_SYNC_EPOCH = 'offline-sync-epoch';

/** Si el dispositivo no está en la época actual, borra los cursores (descarga completa una vez). */
export async function aplicarEpocaSync(): Promise<boolean> {
  let actual: string | null = null;
  try { actual = localStorage.getItem(LS_SYNC_EPOCH); } catch { /* ignore */ }
  if (actual === SYNC_EPOCH) return false;
  try { await offlineDb.cacheTimestamps.clear(); } catch (e) { console.warn('[sync] no se pudieron limpiar cursores', e); return false; }
  try { localStorage.setItem(LS_SYNC_EPOCH, SYNC_EPOCH); } catch { /* ignore */ }
  return true;
}

/**
 * AISLAMIENTO MULTI-EMPRESA EN EL DISPOSITIVO.
 *
 * IndexedDB es una sola base por navegador: si el usuario (típicamente un
 * super admin) entra a otra empresa, los registros de la empresa anterior se
 * quedaban guardados en el dispositivo. Eso inflaba los contadores ("2,052
 * clientes" cuando la empresa solo tiene 1), ocupaba espacio y era una fuga de
 * datos entre inquilinos.
 *
 * Aquí se borra TODO lo que no pertenezca a la empresa activa. Si el cambio de
 * empresa es detectado, también se limpian las tablas hijas (que no llevan
 * `empresa_id`) y los cursores de sincronización, para bajar todo limpio.
 */
export async function purgeForeignTenantData(empresaId: string): Promise<void> {
  if (!empresaId) return;
  let previous: string | null = null;
  try { previous = localStorage.getItem(LS_LAST_EMPRESA); } catch { /* ignore */ }
  const empresaChanged = previous !== null && previous !== empresaId;

  // 1) Tablas de primer nivel: fuera todo lo que no sea de la empresa activa.
  for (const table of TABLES_TO_CACHE) {
    const localTable = getOfflineTable(table);
    if (!localTable) continue;
    try {
      if (table === 'empresas') {
        await localTable.where('id').notEqual(empresaId).delete();
      } else if (CHILD_SCOPES[table]) {
        continue; // se limpian abajo por su padre
      } else {
        // Filtro por empresa_id aunque la tabla no esté en TABLES_WITH_EMPRESA
        // (ej. profiles): se borran las filas de otros inquilinos.
        const foreignIds: any[] = [];
        await localTable.toCollection().each((row: any) => {
          if (row && 'empresa_id' in row && row.empresa_id && row.empresa_id !== empresaId) {
            foreignIds.push(row.id);
          }
        });
        if (foreignIds.length > 0) await localTable.bulkDelete(foreignIds);
        else if (empresaChanged) await localTable.clear();
      }
    } catch { /* una tabla no debe romper la limpieza completa */ }
  }

  // 2) Tablas hijas (líneas, aplicaciones, reglas…): se borran las filas
  // huérfanas, es decir cuyo padre ya no existe localmente tras el paso 1.
  for (const table of TABLES_TO_CACHE) {
    const scope = CHILD_SCOPES[table];
    if (!scope) continue;
    const localTable = getOfflineTable(table);
    const parentTable = getOfflineTable(scope.parentTable);
    if (!localTable || !parentTable) continue;
    try {
      const parentIds = new Set<string>();
      await parentTable.toCollection().each((row: any) => { if (row?.id) parentIds.add(row.id); });
      const orphanIds: any[] = [];
      await localTable.toCollection().each((row: any) => {
        const fk = row?.[scope.foreignKey];
        if (!fk || !parentIds.has(fk)) orphanIds.push(row.id);
      });
      if (orphanIds.length > 0) await localTable.bulkDelete(orphanIds);
    } catch { /* ignore */ }
  }

  if (empresaChanged) {
    try { await offlineDb.cacheTimestamps.clear(); } catch { /* ignore */ }
  }
  try { localStorage.setItem(LS_LAST_EMPRESA, empresaId); } catch { /* ignore */ }
}

async function downloadAllDataInternal(
  empresaId: string,
  forceFullSync: boolean,
  onProgress: ((progress: SyncProgress[]) => void) | undefined,
  tablesToCache: readonly CacheTable[],
): Promise<DownloadResult> {
  let totalRows = 0;

  // Antes de bajar nada: fuera cualquier dato de otra empresa.
  await purgeForeignTenantData(empresaId);

  // Corte de época (migración fuera de Lovable, 2026-11-23): el dominio es el mismo, así
  // que los celulares conservaban cursores de la base anterior y el delta por updated_at
  // nunca bajaba filas con fecha más vieja (p. ej. stock de «Ruta Grande» en cero).
  // Al cambiar SYNC_EPOCH, cada dispositivo olvida sus cursores UNA vez y baja todo completo.
  await aplicarEpocaSync();

  // Las tablas de lotes solo se descargan en empresas que manejan lotes; en las
  // demás serían megas tirados a la basura.
  let manejaLotes = false;
  try {
    if (navigator.onLine) {
      const { data } = await (supabase.from as any)('empresas').select('maneja_lotes').eq('id', empresaId).maybeSingle();
      manejaLotes = !!data?.maneja_lotes;
    } else {
      const empLocal: any = await getOfflineTable('empresas')?.get(empresaId);
      manejaLotes = !!empLocal?.maneja_lotes;
    }
  } catch {
    const empLocal: any = await getOfflineTable('empresas')?.get(empresaId);
    manejaLotes = !!empLocal?.maneja_lotes;
  }
  const effectiveTables = (manejaLotes
    ? tablesToCache
    : tablesToCache.filter(t => t !== 'lotes' && t !== 'stock_lotes')) as readonly CacheTable[];

  // Initialize progress
  const progress: SyncProgress[] = effectiveTables.map(table => ({
    table,
    label: TABLE_LABELS[table] || table,
    status: 'waiting',
    rowCount: 0,
  }));

  const notify = () => onProgress?.([...progress]);
  notify();

  // Process tables sequentially for progress visibility (parallel within batches)
  const BATCH_SIZE = 4;
  // Con `ruta_sync_hijos`: una tabla hija nunca se descarga en paralelo con su
  // padre (si no, lee IDs de padre a medio actualizar → condición de carrera).
  const evitarCarreraHijos = syncHijosScopedHabilitado();
  for (let i = 0; i < effectiveTables.length; ) {
    let batch = effectiveTables.slice(i, i + BATCH_SIZE);
    if (evitarCarreraHijos) {
      const cut = batch.findIndex((t, pos) => {
        const child = CHILD_SCOPES[t];
        return !!child && batch.slice(0, pos).includes(child.parentTable);
      });
      if (cut > 0) batch = batch.slice(0, cut);
    }
    i += batch.length;



    await Promise.all(batch.map(async (table) => {
      const idx = effectiveTables.indexOf(table);
      progress[idx].status = 'downloading';
      notify();

      try {
        const cacheEntry = cursorDeEmpresa(await offlineDb.cacheTimestamps.get(table), empresaId);
        const nowMs = Date.now();
        const isUpdatedAtDelta = UPDATED_AT_DELTA_TABLES.has(table);
        const isUpdatedAtWindow = UPDATED_AT_WINDOW_TABLES.has(table);
        const isNoDelta = NO_DELTA_TABLES.has(table);

        // AHORRO DE DATOS: las tablas "full" (sin updated_at) no se re-bajan en
        // cada sync de 30s; si se refrescaron hace poco, se saltan. Un
        // "Descargar todo" (forceFullSync) siempre las baja.
        if (!forceFullSync && isNoDelta && cacheEntry?.lastSuccessAt
            && (nowMs - cacheEntry.lastSuccessAt) < fullRefreshMs()) {
          progress[idx].status = 'done';
          progress[idx].rowCount = cacheEntry?.rowCount ?? 0;
          notify();
          return;
        }

        const selectStr = (syncV2Habilitado() ? COLUMN_SELECTS_V2[table] : undefined)
          || COLUMN_SELECTS[table]
          || '*';


        const parentIds = await getScopedParentIds(table, empresaId);
        const parentChunks = parentIds ? chunk(parentIds, CHILD_IN_CHUNK_SIZE) : [null];

        // Modo de descarga:
        //  - cursor (updated_at): solo filas cambiadas desde el último cursor.
        //  - lastTableSync (created_at): delta clásico para tablas transaccionales.
        //  - null en ambos: descarga COMPLETA (primer sync o forzado).
        // Al activar el alcance transaccional por vendedor, `ventas` y `cobros`
        // pueden contener todavía filas de toda la empresa de sincronizaciones
        // anteriores. Un delta solo mezcla cambios y jamás elimina esas filas.
        // Bajo la bandera de prueba hacemos un reemplazo scoped de estas tablas:
        // son pequeñas por vendedor y garantiza que la caché refleje su alcance.
        const scopedWindowRefresh = isUpdatedAtWindow
          && syncHijosScopedHabilitado()
          && scopeAplica(VENDOR_SCOPED_TABLES[table]);
        const cursor = (!forceFullSync && !scopedWindowRefresh && (isUpdatedAtDelta || isUpdatedAtWindow))
          ? (cacheEntry?.cursor ?? null)
          : null;
        const lastTableSync = (!forceFullSync && !isNoDelta && !isUpdatedAtDelta && !isUpdatedAtWindow && cacheEntry?.lastSync)
          ? cacheEntry.lastSync : null;
        const isDeltaPull = !!cursor || !!lastTableSync;

        if (parentIds && parentIds.length === 0) {
          if (!isDeltaPull) await escribirDescarga(table, [], { empresaId, parentIds });
          await offlineDb.cacheTimestamps.put({
            table,
            empresaId,
            lastSync: nowMs,
            lastSuccessAt: nowMs,
            cursor: cacheEntry?.cursor,
            lastFullAt: isDeltaPull ? cacheEntry?.lastFullAt : nowMs,
            rowCount: 0,
            lastError: undefined,
            lastErrorAt: undefined,
          });
          progress[idx].status = 'done';
          progress[idx].rowCount = 0;
          notify();
          return;
        }

        // Paginador reutilizable. mode='full' ignora los filtros de delta.
        const paginate = async (mode: 'delta' | 'full'): Promise<any[]> => {
          const build = (parentChunk: string[] | null) => {
            let q = (supabase.from as any)(table).select(selectStr);
            if (TABLES_WITH_EMPRESA.has(table)) {
              q = table === 'empresas' ? q.eq('id', empresaId) : q.eq('empresa_id', empresaId);
            }
            const childScope = CHILD_SCOPES[table];
            if (childScope && parentChunk && parentChunk.length > 0) {
              q = q.in(childScope.foreignKey, parentChunk);
            }
            // FILTRADO POR VENDEDOR (`ruta_sync_v2`): el dispositivo baja solo
            // lo del vendedor activo. Los clientes sin vendedor asignado también
            // bajan, para no quitarle acceso a nadie.
            const vendorScope = VENDOR_SCOPED_TABLES[table];
            if (vendorScope && scopeAplica(vendorScope)) {
              const scope = getSyncScope();
              const value = vendorScope.source === 'user' ? scope.userId : scope.vendedorId;
              if (value) {
                const orExpr = vendorScopeOr(vendorScope, value);
                q = orExpr ? q.or(orExpr) : q.eq(vendorScope.column, value);
              }
            }
            q = applyRutaOperacionScope(table, q);
            // Ventana por created_at para tablas transaccionales hijas/append
            // (acota cuánta historia se cachea).
            if (RECENT_TABLES.has(table)) {
              const desde = new Date();
              desde.setDate(desde.getDate() - windowDays());
              q = q.gte('created_at', desde.toISOString());
            }
            // Ventana por updated_at (ventas/cobros): cachea la actividad
            // reciente; una venta vieja pagada hoy tiene updated_at de hoy y
            // entra. Baja las ACTUALIZACIONES, no solo filas nuevas.
            if (isUpdatedAtWindow) {
              const windowStart = new Date();
              windowStart.setDate(windowStart.getDate() - windowDays());
              const desdeIso = windowStart.toISOString();
              // Excepción irrenunciable: una venta CON SALDO PENDIENTE siempre
              // baja, por antigua que sea (si no, el vendedor no podría cobrarla).
              q = table === 'ventas'
                ? q.or(`updated_at.gte.${desdeIso},saldo_pendiente.gt.0`)
                : q.gte('updated_at', desdeIso);
            }

            if (mode === 'delta') {
              if (lastTableSync) q = q.gte('created_at', new Date(lastTableSync - 5000).toISOString());
              // cursor gana sobre la ventana (es más reciente) → solo lo cambiado.
              if (cursor) q = q.gte('updated_at', cursor);
            }
            return q;
          };

          let acc: any[] = [];
          const pageSize = 1000;
          for (const parentChunk of parentChunks) {
            let from = 0;
            let hasMore = true;
            while (hasMore) {
              const { data, error } = await withTimeout<any>(
                // Orden estable: sin ORDER BY las páginas de 1000 pueden saltar o repetir renglones.
                build(parentChunk).order('id', { ascending: true }).range(from, from + pageSize - 1),
                `${table} ${from + 1}-${from + pageSize}`,
              );
              if (error) {
                console.error(`Error downloading ${table}:`, error);
                throw new Error(error.message || `Error al descargar ${table}`);
              }
              if (data && data.length > 0) {
                acc = acc.concat(data);
                from += pageSize;
                hasMore = data.length === pageSize;
                progress[idx].rowCount = acc.length;
                notify();
              } else {
                hasMore = false;
              }
            }
          }
          return acc;
        };

        const localTable = getOfflineTable(table);
        const maxUpdatedAt = (rows: any[], seed?: string) => {
          let m = seed;
          for (const r of rows) {
            const u = r?.updated_at;
            if (u && (!m || u > m)) m = u;
          }
          return m;
        };

        // 1) Descarga (delta = merge sin borrar; full = borrar y reemplazar).
        //    Si la respuesta full viene vacía y fue exitosa, también se borra
        //    el scope local: así no quedan cobros/ventas fantasma tras borrados físicos.
        let allData = await paginate(isDeltaPull ? 'delta' : 'full');
        if (localTable) {
          await escribirDescarga(table, allData, isDeltaPull ? null : { empresaId, parentIds });
        }

        // COBRADOR: con el filtro por vendedor solo bajaban las ventas que la
        // persona vendió; las notas de los clientes que COBRA (clientes.cobrador_id)
        // pero vendió otro no llegaban y no aparecían en Cobrar / Cuentas por cobrar.
        if (table === 'ventas' && localTable && scopeAplica(VENDOR_SCOPED_TABLES.ventas)) {
          const deCobranza = await fetchVentasDeCobranza(empresaId, selectStr);
          if (deCobranza.length > 0) {
            await escribirDescarga(table, deCobranza, null);
            allData = allData.concat(deCobranza);
          }
        }

        let newCursor = (isUpdatedAtDelta || isUpdatedAtWindow)
          ? maxUpdatedAt(allData, cacheEntry?.cursor)
          : cacheEntry?.cursor;
        let lastFullAt = isDeltaPull ? cacheEntry?.lastFullAt : nowMs;

        // 2) Robustez ante BORRADOS físicos (que un delta no ve): en tablas con
        //    delta por updated_at, comparamos conteo local vs servidor (barato,
        //    HEAD sin filas). Si difiere —o toca reconciliar cada 12h— se re-baja
        //    completa esa tabla. Los borrados suaves (status) sí llegan por delta.
        if (isUpdatedAtDelta && isDeltaPull && localTable) {
          let mismatch = false;
          try {
            let countQuery = (supabase.from as any)(table)
              .select('id', { count: 'exact', head: true })
              .eq('empresa_id', empresaId);
            // El conteo debe usar EL MISMO filtro por vendedor que la descarga;
            // si no, siempre saldría "distinto" y forzaría una descarga completa
            // en cada sync (justo lo contrario del ahorro).
            const vendorScopeCount = VENDOR_SCOPED_TABLES[table];
            if (vendorScopeCount && scopeAplica(vendorScopeCount)) {
              const scope = getSyncScope();
              const value = vendorScopeCount.source === 'user' ? scope.userId : scope.vendedorId;
              if (value) {
                const orExprCount = vendorScopeOr(vendorScopeCount, value);
                countQuery = orExprCount ? countQuery.or(orExprCount) : countQuery.eq(vendorScopeCount.column, value);
              }
            }
            const { count } = await withTimeout<any>(countQuery, `${table} conteo`);

            const localCount = await localTable.where('empresa_id').equals(empresaId).count();
            mismatch = typeof count === 'number' && count !== localCount;
          } catch { /* si el conteo falla, la reconciliación periódica cubre */ }

          const needsPeriodic = !lastFullAt || (nowMs - lastFullAt) > FULL_RECONCILE_MS;
          if (mismatch || needsPeriodic) {
            const full = await paginate('full');
            await escribirDescarga(table, full, { empresaId, parentIds });
            allData = full;
            newCursor = maxUpdatedAt(full);
            lastFullAt = nowMs;
          }
        }

        totalRows += allData.length;
        const rowCount = localTable ? await localTable.count().catch(() => allData.length) : allData.length;

        await offlineDb.cacheTimestamps.put({
          table,
          empresaId,
          lastSync: nowMs,
          lastSuccessAt: nowMs,
          cursor: newCursor,
          lastFullAt,
          rowCount,
          lastError: undefined,
          lastErrorAt: undefined,
        });

        progress[idx].status = 'done';
        progress[idx].rowCount = allData.length;
        notify();
      } catch (err: any) {
        console.error(`Failed to cache ${table}:`, err);
        // D-064: error de descarga al monitoreo interno (los de red y los tiempos agotados no).
        if (!/tardó demasiado/.test(String(err?.message ?? ''))) {
          captureAppError(err, { origen: 'offlineSync.descarga', tabla: table });
        }
        // Persist failure metadata WITHOUT touching lastSync/cursor — so the
        // next sync retries from the same position and the UI can flag pending
        // tables even after a reload.
        try {
          // Cursor de otra empresa: no se conserva (D-064).
          const prev = cursorDeEmpresa(await offlineDb.cacheTimestamps.get(table), empresaId);
          await offlineDb.cacheTimestamps.put({
            table,
            empresaId,
            lastSync: prev?.lastSync ?? 0,
            lastSuccessAt: prev?.lastSuccessAt,
            cursor: prev?.cursor,
            lastFullAt: prev?.lastFullAt,
            rowCount: prev?.rowCount,
            lastError: err?.message || 'Error desconocido',
            lastErrorAt: Date.now(),
          });
        } catch { /* ignore */ }
        progress[idx].status = 'error';
        progress[idx].error = err?.message || 'Error desconocido';
        notify();
      }
    }));
  }

  return { rowsDownloaded: totalRows, tableResults: progress };
}

/**
 * Get a summary of what's stored locally in IndexedDB.
 */
export async function getLocalDataSummary(empresaId?: string): Promise<{ table: string; label: string; count: number; lastSync: number | null }[]> {
  const results: { table: string; label: string; count: number; lastSync: number | null }[] = [];

  for (const table of TABLES_TO_CACHE) {
    const localTable = getOfflineTable(table);
    let count = 0;
    if (localTable) {
      try {
        // Se cuentan SOLO los registros de la empresa activa: si el aparato
        // tuvo otra empresa antes, sus datos no deben inflar el contador.
        if (empresaId && table === 'empresas') {
          count = await localTable.where('id').equals(empresaId).count();
        } else if (empresaId && TABLES_WITH_EMPRESA.has(table)) {
          count = await localTable.where('empresa_id').equals(empresaId).count();
        } else {
          count = await localTable.count();
        }
      } catch { /* ignore */ }
    }
    const ts = await offlineDb.cacheTimestamps.get(table);
    results.push({
      table,
      label: TABLE_LABELS[table] || table,
      count,
      lastSync: ts?.lastSync || null,
    });
  }

  return results;
}

export async function getLastSyncTime(): Promise<number | null> {
  const timestamps = await offlineDb.cacheTimestamps.toArray();
  if (timestamps.length === 0) return null;
  return Math.min(...timestamps.map(t => t.lastSync));
}

/** Solo cuenta las tablas que el sync rápido realmente baja; las demás nunca
 *  se refrescaban ahí y hacían que la caché pareciera vieja SIEMPRE (un sync
 *  completo en cada pantalla que monta useNetworkStatus). */
export async function isCacheStale(maxAgeMinutes: number = 30): Promise<boolean> {
  const ts = await offlineDb.cacheTimestamps.bulkGet([...MOBILE_QUICK_SYNC_TABLES]);
  if (ts.some(t => !t?.lastSync)) return true;
  const lastSync = Math.min(...ts.map(t => t!.lastSync));
  return Date.now() - lastSync > maxAgeMinutes * 60 * 1000;
}

/**
 * Tables whose last sync attempt failed (persisted across reloads).
 * Used by the sync screen to show a "pending" banner and by the
 * reconnect hook to auto-retry only what's missing.
 */
export async function getFailedTables(): Promise<{ table: string; label: string; error: string; lastErrorAt: number }[]> {
  const all = await offlineDb.cacheTimestamps.toArray();
  const valid = new Set<string>(TABLES_TO_CACHE as readonly string[]);
  // Auto-clean orphan error entries left over from previous app versions
  // (tables that no longer exist in TABLES_TO_CACHE). Without this, the
  // "partial sync" banner can stay forever because retry skips them.
  const orphans = all.filter(t => t.lastError && !valid.has(t.table));
  if (orphans.length > 0) {
    try {
      await Promise.all(orphans.map(o => offlineDb.cacheTimestamps.delete(o.table)));
    } catch { /* ignore */ }
  }
  return all
    .filter(t => t.lastError && t.lastErrorAt && valid.has(t.table))
    .map(t => ({
      table: t.table,
      label: TABLE_LABELS[t.table] || t.table,
      error: t.lastError!,
      lastErrorAt: t.lastErrorAt!,
    }));
}

/**
 * Manually clear all failure flags (user dismisses the "partial sync" banner).
 * Does NOT touch cached data — only the error metadata.
 */
export async function clearFailedTableFlags(): Promise<void> {
  const all = await offlineDb.cacheTimestamps.toArray();
  const failed = all.filter(t => t.lastError);
  await Promise.all(
    failed.map(t => offlineDb.cacheTimestamps.put({
      table: t.table,
      lastSync: t.lastSync,
      lastSuccessAt: t.lastSuccessAt,
      lastError: undefined,
      lastErrorAt: undefined,
    }))
  );
}

/**
 * Re-download ONLY tables whose previous attempt failed.
 * Safe to call repeatedly: no-op if nothing failed.
 */
export async function retryFailedTables(
  empresaId: string,
  onProgress?: (progress: SyncProgress[]) => void,
): Promise<DownloadResult> {
  const failed = await getFailedTables();
  if (failed.length === 0) {
    return { rowsDownloaded: 0, tableResults: [] };
  }
  const tables = failed
    .map(f => f.table)
    .filter((t): t is CacheTable => (TABLES_TO_CACHE as readonly string[]).includes(t));
  if (tables.length === 0) {
    return { rowsDownloaded: 0, tableResults: [] };
  }
  return downloadAllData(empresaId, false, onProgress, { tables });
}
