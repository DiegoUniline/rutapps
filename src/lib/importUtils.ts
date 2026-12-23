/**
 * Mass import utilities for Products & Clients
 * - Parses Excel (.xlsx) and CSV files
 * - Auto-creates missing catalog entries (marcas, zonas, etc.)
 * - Upserts by codigo (updates if exists, inserts if not)
 * - Multi-tenant: all records scoped to empresa_id
 */
// xlsx (≈424 KB) se carga de forma DIFERIDA (import dinámico dentro de cada
// función que lo usa), para no pesar en la carga inicial.
import { supabase } from '@/integrations/supabase/client';
import { esFrecuenciaCalendario } from '@/lib/frecuenciaVisita';
// todayLocal ya no se usa aquí: el stock inicial no se importa desde productos.

// ─── Types ──────────────────────────────────────────────────────
export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
  warnings?: string[];
}

export interface ImportColumn {
  key: string;
  header: string;
  required?: boolean;
  example?: string;
}

// ─── Product template columns ───────────────────────────────────
export const PRODUCT_IMPORT_COLUMNS: ImportColumn[] = [
  { key: 'codigo', header: 'Código', required: true, example: 'PROD-0001' },
  { key: 'nombre', header: 'Nombre', required: true, example: 'Refresco Cola 600ml' },
  { key: 'nombre_venta', header: 'Nombre Venta', example: 'Cola 600ml' },
  { key: 'nombre_compra', header: 'Nombre Compra', example: 'Cola 600 ml caja' },
  { key: 'nombre_ticket', header: 'Nombre Ticket', example: 'COLA 600' },
  { key: 'clave_alterna', header: 'Clave Alterna', example: 'RC600' },
  { key: 'formula', header: 'Fórmula / Descripción', example: 'Bebida carbonatada' },
  { key: 'costo', header: 'Costo', example: '12.00' },
  { key: 'precio_principal', header: 'Precio', example: '18.50' },
  { key: 'precio_sugerido_publico', header: 'Precio Público', example: '22.00' },
  { key: 'min', header: 'Mínimo', example: '10' },
  { key: 'max', header: 'Máximo', example: '100' },
  // Stock inicial removido: debe cargarse desde Inventario → Ajustes eligiendo almacén.
  { key: 'marca', header: 'Marca', example: 'Coca-Cola' },
  { key: 'clasificacion', header: 'Clasificación', example: 'Bebidas' },
  { key: 'proveedor', header: 'Proveedor', example: 'Distribuidora ABC' },
  { key: 'lista', header: 'Lista', example: 'Lista General' },
  { key: 'unidad_venta', header: 'Unidad Venta', example: 'Pieza' },
  { key: 'unidad_compra', header: 'Unidad Compra', example: 'Caja' },
  { key: 'factor_conversion', header: 'Factor Conversión', example: '1' },
  { key: 'tiene_iva', header: 'Tiene IVA (Sí/No)', example: 'Sí' },
  { key: 'iva_pct', header: 'IVA %', example: '16' },
  { key: 'tiene_ieps', header: 'Tiene IEPS (Sí/No)', example: 'No' },
  { key: 'ieps_pct', header: 'IEPS %', example: '0' },
  { key: 'costo_incluye_impuestos', header: 'Costo incluye impuestos (Sí/No)', example: 'No' },
  { key: 'codigo_sat', header: 'Código SAT', example: '50202306' },
  { key: 'se_puede_vender', header: 'Se puede vender (Sí/No)', example: 'Sí' },
  { key: 'se_puede_comprar', header: 'Se puede comprar (Sí/No)', example: 'Sí' },
  { key: 'se_puede_inventariar', header: 'Se puede inventariar (Sí/No)', example: 'Sí' },
  { key: 'vender_sin_stock', header: 'Vender sin stock (Sí/No)', example: 'No' },
  { key: 'maneja_lote', header: 'Maneja lote (Sí/No)', example: 'No' },
  { key: 'es_granel', header: 'Es granel (Sí/No)', example: 'No' },
  { key: 'permitir_descuento', header: 'Permitir descuento (Sí/No)', example: 'Sí' },
  { key: 'monto_maximo', header: 'Descuento máx. (%)', example: '0' },
  { key: 'tiene_comision', header: 'Tiene comisión (Sí/No)', example: 'No' },
  { key: 'pct_comision', header: 'Comisión %', example: '0' },
  { key: 'imagen_url', header: 'Imagen (URL)', example: 'https://...' },
  { key: 'status', header: 'Estado', example: 'activo' },
];


// ─── Client template columns ───────────────────────────────────
export const CLIENT_IMPORT_COLUMNS: ImportColumn[] = [
  { key: 'codigo', header: 'Código', example: 'CLI-0001' },
  { key: 'nombre', header: 'Nombre', required: true, example: 'Tienda Don Pedro' },
  { key: 'contacto', header: 'Contacto', example: 'Pedro García' },
  { key: 'telefono', header: 'Teléfono', example: '55 1234 5678' },
  { key: 'email', header: 'Email', example: 'pedro@correo.com' },
  { key: 'direccion', header: 'Dirección', example: 'Av. Reforma 100' },
  { key: 'colonia', header: 'Colonia', example: 'Centro' },
  { key: 'rfc', header: 'RFC', example: 'GAPE800101XXX' },
  { key: 'zona', header: 'Zona', example: 'Zona Norte' },
  { key: 'vendedor', header: 'Vendedor', example: 'Juan Pérez' },
  { key: 'cobrador', header: 'Cobrador', example: 'María López' },
  { key: 'lista', header: 'Lista', example: 'Lista General' },
  { key: 'credito', header: 'Crédito (Sí/No)', example: 'No' },
  { key: 'limite_credito', header: 'Límite Crédito', example: '5000' },
  { key: 'dias_credito', header: 'Días Crédito', example: '30' },
  { key: 'frecuencia', header: 'Frecuencia', example: 'semanal' },
  { key: 'status', header: 'Estado', example: 'activo' },
  { key: 'gps_lat', header: 'Latitud', example: '19.432608' },
  { key: 'gps_lng', header: 'Longitud', example: '-99.133209' },
];

// ─── Template generation ────────────────────────────────────────
export async function downloadTemplate(columns: ImportColumn[], fileName: string) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  // Header row + example row
  const headers = columns.map(c => c.header);
  const example = columns.map(c => c.example ?? '');
  const ws = XLSX.utils.aoa_to_sheet([headers, example]);
  ws['!cols'] = columns.map(c => ({ wch: Math.max((c.header?.length ?? 10) + 4, (c.example?.length ?? 8) + 2) }));
  XLSX.utils.book_append_sheet(wb, ws, 'Plantilla');
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}

// ─── File parsing ───────────────────────────────────────────────
export async function parseFile(file: File): Promise<Record<string, any>[]> {
  const XLSX = await import('xlsx');
  const ext = file.name.split('.').pop()?.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (ext === 'csv') {
    const text = new TextDecoder('utf-8').decode(buffer);
    const wb = XLSX.read(text, { type: 'string' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws);
  }

  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws);
}

// ─── Catalog resolver (find or create) ──────────────────────────
type CatalogTable = 'marcas' | 'clasificaciones' | 'proveedores' | 'listas' | 'unidades' | 'zonas' | 'vendedores' | 'cobradores';

async function resolveOrCreate(
  table: CatalogTable,
  nombre: string | number | undefined | null,
  empresaId: string,
  cache: Map<string, Map<string, string>>,
): Promise<string | null> {
  if (nombre == null) return null;
  const nombreStr = String(nombre).trim();
  if (!nombreStr) return null;
  const key = nombreStr.toLowerCase();

  // Check cache
  if (!cache.has(table)) cache.set(table, new Map());
  const tableCache = cache.get(table)!;
  if (tableCache.has(key)) return tableCache.get(key)!;

  // Check DB
  const { data: existing } = await (supabase.from(table) as any)
    .select('id, nombre')
    .eq('empresa_id', empresaId)
    .ilike('nombre', nombreStr);

  if (existing && existing.length > 0) {
    tableCache.set(key, existing[0].id);
    return existing[0].id;
  }

  // Create
  const { data: created, error } = await (supabase.from(table) as any)
    .insert({ nombre: nombreStr, empresa_id: empresaId })
    .select('id')
    .single();

  if (error) throw new Error(`No se pudo crear ${table}: ${nombreStr} - ${error.message}`);
  tableCache.set(key, created.id);
  return created.id;
}

// ─── Resolver de usuario (vendedor/cobrador) ────────────────────
// clientes.vendedor_id y clientes.cobrador_id apuntan a public.profiles,
// por eso NO se pueden crear en las tablas vendedores/cobradores.
async function resolveProfile(
  nombre: string | number | undefined | null,
  empresaId: string,
  cache: Map<string, string | null>,
): Promise<string | null> {
  if (nombre == null) return null;
  const nombreStr = String(nombre).trim();
  if (!nombreStr) return null;
  const key = nombreStr.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;

  const { data } = await supabase
    .from('profiles')
    .select('id, nombre')
    .eq('empresa_id', empresaId)
    .ilike('nombre', nombreStr)
    .limit(1);

  const id = data && data.length > 0 ? data[0].id : null;
  cache.set(key, id);
  return id;
}


// ─── Map header names to keys ───────────────────────────────────
function mapHeaders(row: Record<string, any>, columns: ImportColumn[]): Record<string, any> {
  const mapped: Record<string, any> = {};
  for (const col of columns) {
    // Try by header name first, then by key
    const val = row[col.header] ?? row[col.key] ?? undefined;
    if (val !== undefined) mapped[col.key] = val;
  }
  return mapped;
}

function toBool(val: any): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const v = val.trim().toLowerCase();
    return v === 'sí' || v === 'si' || v === 'yes' || v === '1' || v === 'true';
  }
  return !!val;
}

// ─── Import Products ───────────────────────────────────────────
export async function importProducts(rows: Record<string, any>[], empresaId: string): Promise<ImportResult> {
  const result: ImportResult = { total: rows.length, created: 0, updated: 0, errors: [] };
  const cache = new Map<string, Map<string, string>>();

  // Get current user for audit trail
  const { data: { user } } = await supabase.auth.getUser();
  const userId = user?.id;

  // Si el catálogo completo ya trabaja con Listas de precio, los productos NUEVOS
  // importados heredan ese modo. Las reimportaciones de productos existentes no
  // pisan su configuración individual de precio.
  let defaultUsePriceLists = false;
  try {
    const productsTable: any = supabase.from('productos');
    const [{ count: totalProducts, error: totalError }, { count: listPriceProducts, error: listError }] = await Promise.all([
      productsTable.select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId),
      (supabase.from('productos') as any).select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('usa_listas_precio', true),
    ]);
    if (!totalError && !listError && (totalProducts ?? 0) > 0) {
      defaultUsePriceLists = totalProducts === listPriceProducts;
    }
  } catch {
    // Compatibilidad: si no se puede determinar el modo global, se conserva el
    // comportamiento previo de la importación.
  }

  // (Stock inicial ya no se toca aquí; no necesitamos almacén por defecto.)

  for (let i = 0; i < rows.length; i++) {
    const raw = mapHeaders(rows[i], PRODUCT_IMPORT_COLUMNS);
    const rowNum = i + 2; // +2 for header + 0-index

    try {
      if (!raw.codigo && !raw.nombre) {
        result.errors.push({ row: rowNum, message: 'Código y Nombre vacíos, fila omitida' });
        continue;
      }
      if (!raw.nombre) {
        result.errors.push({ row: rowNum, message: 'Nombre es requerido' });
        continue;
      }

      // Resolve catalogs
      const marca_id = await resolveOrCreate('marcas', raw.marca, empresaId, cache);
      const clasificacion_id = await resolveOrCreate('clasificaciones', raw.clasificacion, empresaId, cache);
      const proveedor_id = await resolveOrCreate('proveedores', raw.proveedor, empresaId, cache);
      const lista_id = await resolveOrCreate('listas', raw.lista, empresaId, cache);
      const unidad_venta_id = await resolveOrCreate('unidades', raw.unidad_venta, empresaId, cache);
      const unidad_compra_id = await resolveOrCreate('unidades', raw.unidad_compra, empresaId, cache);

      const num = (v: any) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? undefined : Number(v));
      const str = (v: any) => (v === undefined || v === null || String(v).trim() === '' ? undefined : String(v).trim());
      const bool = (v: any) => (v === undefined || v === null || v === '' ? undefined : toBool(v));
      const put = (obj: any, key: string, val: any) => { if (val !== undefined) obj[key] = val; };

      const productData: any = {
        empresa_id: empresaId,
        codigo: raw.codigo?.toString().trim() || '',
        nombre: raw.nombre?.toString().trim(),
        precio_principal: raw.precio_principal ? Number(raw.precio_principal) : 0,
        costo: raw.costo ? Number(raw.costo) : 0,
        clave_alterna: raw.clave_alterna?.toString().trim() || null,
        tiene_iva: raw.tiene_iva ? toBool(raw.tiene_iva) : false,
        status: ['activo', 'inactivo', 'borrador'].includes(raw.status?.toLowerCase?.()) ? raw.status.toLowerCase() : 'activo',
        ...(marca_id && { marca_id }),
        ...(clasificacion_id && { clasificacion_id }),
        ...(proveedor_id && { proveedor_preferido_id: proveedor_id }),
        ...(lista_id && { lista_id }),
        ...(unidad_venta_id && { unidad_venta_id }),
        ...(unidad_compra_id && { unidad_compra_id }),
      };

      put(productData, 'nombre_venta', str(raw.nombre_venta));
      put(productData, 'nombre_compra', str(raw.nombre_compra));
      put(productData, 'nombre_ticket', str(raw.nombre_ticket));
      put(productData, 'formula', str(raw.formula));
      put(productData, 'precio_sugerido_publico', num(raw.precio_sugerido_publico));
      put(productData, 'min', num(raw.min));
      put(productData, 'max', num(raw.max));
      put(productData, 'factor_conversion', num(raw.factor_conversion));
      put(productData, 'iva_pct', num(raw.iva_pct));
      put(productData, 'ieps_pct', num(raw.ieps_pct));
      put(productData, 'tiene_ieps', bool(raw.tiene_ieps));
      put(productData, 'costo_incluye_impuestos', bool(raw.costo_incluye_impuestos));
      put(productData, 'codigo_sat', str(raw.codigo_sat));
      put(productData, 'se_puede_vender', bool(raw.se_puede_vender));
      put(productData, 'se_puede_comprar', bool(raw.se_puede_comprar));
      put(productData, 'se_puede_inventariar', bool(raw.se_puede_inventariar));
      put(productData, 'vender_sin_stock', bool(raw.vender_sin_stock));
      put(productData, 'maneja_lote', bool(raw.maneja_lote));
      put(productData, 'es_granel', bool(raw.es_granel));
      put(productData, 'permitir_descuento', bool(raw.permitir_descuento));
      put(productData, 'monto_maximo', num(raw.monto_maximo));
      put(productData, 'tiene_comision', bool(raw.tiene_comision));
      put(productData, 'pct_comision', num(raw.pct_comision));
      put(productData, 'imagen_url', str(raw.imagen_url));


      let productId: string | null = null;

      // Check if exists by codigo
      if (productData.codigo) {
        const { data: existing } = await supabase
          .from('productos')
          .select('id')
          .eq('empresa_id', empresaId)
          .eq('codigo', productData.codigo)
          .maybeSingle();

        if (existing) {
          productId = existing.id;
          const { empresa_id: _, ...updateData } = productData;
          const { error } = await supabase.from('productos').update(updateData).eq('id', existing.id);
          if (error) throw error;
          result.updated++;
        } else {
          const { data: inserted, error } = await supabase.from('productos').insert({ ...productData, usa_listas_precio: defaultUsePriceLists } as any).select('id').single();
          if (error) throw error;
          productId = inserted.id;
          result.created++;
        }
      } else {
        const { data: inserted, error } = await supabase.from('productos').insert({ ...productData, usa_listas_precio: defaultUsePriceLists } as any).select('id').single();
        if (error) throw error;
        productId = inserted.id;
        result.created++;
      }
      void productId;
      // Stock inicial: NO se toca desde la importación de productos.
      // Debe capturarse en Inventario → Ajustes eligiendo el almacén destino,
      // para que se registre correctamente en stock_almacen.
    } catch (err: any) {
      result.errors.push({ row: rowNum, message: err.message || 'Error desconocido' });
    }
  }

  return result;
}

// ─── Import Clients ────────────────────────────────────────────
export async function importClients(rows: Record<string, any>[], empresaId: string): Promise<ImportResult> {
  const result: ImportResult = { total: rows.length, created: 0, updated: 0, errors: [], warnings: [] };
  const cache = new Map<string, Map<string, string>>();
  const profileCache = new Map<string, string | null>();
  const usuariosNoEncontrados = new Set<string>();



  for (let i = 0; i < rows.length; i++) {
    const raw = mapHeaders(rows[i], CLIENT_IMPORT_COLUMNS);
    const rowNum = i + 2;

    try {
      if (!raw.nombre) {
        result.errors.push({ row: rowNum, message: 'Nombre es requerido' });
        continue;
      }

      // Resolve catalogs
      const zona_id = await resolveOrCreate('zonas', raw.zona, empresaId, cache);
      const vendedor_id = await resolveProfile(raw.vendedor, empresaId, profileCache);
      const cobrador_id = await resolveProfile(raw.cobrador, empresaId, profileCache);
      if (!vendedor_id && raw.vendedor != null && String(raw.vendedor).trim()) {
        usuariosNoEncontrados.add(String(raw.vendedor).trim());
      }
      if (!cobrador_id && raw.cobrador != null && String(raw.cobrador).trim()) {
        usuariosNoEncontrados.add(String(raw.cobrador).trim());
      }
      const lista_id = await resolveOrCreate('listas', raw.lista, empresaId, cache);

      // Frecuencias que se aceptan desde Excel (D-074: cada 2/3 semanas no, porque piden día y fecha).
      const frecuenciaImportada: string | null =
        ['diaria', 'semanal', 'quincenal', 'mensual'].includes(raw.frecuencia?.toLowerCase?.()) ? raw.frecuencia.toLowerCase() : null;
      const clientData: any = {
        empresa_id: empresaId,
        nombre: raw.nombre?.toString().trim(),
        codigo: raw.codigo?.toString().trim() || null,
        contacto: raw.contacto?.toString().trim() || null,
        telefono: raw.telefono?.toString().trim() || null,
        email: raw.email?.toString().trim() || null,
        direccion: raw.direccion?.toString().trim() || null,
        colonia: raw.colonia?.toString().trim() || null,
        rfc: raw.rfc?.toString().trim() || null,
        credito: raw.credito ? toBool(raw.credito) : false,
        limite_credito: raw.limite_credito ? Number(raw.limite_credito) : 0,
        dias_credito: raw.dias_credito ? Number(raw.dias_credito) : 0,
        frecuencia: frecuenciaImportada ?? 'semanal',
        status: ['activo', 'inactivo', 'suspendido'].includes(raw.status?.toLowerCase?.()) ? raw.status.toLowerCase() : 'activo',
        gps_lat: raw.gps_lat != null && raw.gps_lat !== '' && !isNaN(Number(raw.gps_lat)) ? Number(raw.gps_lat) : null,
        gps_lng: raw.gps_lng != null && raw.gps_lng !== '' && !isNaN(Number(raw.gps_lng)) ? Number(raw.gps_lng) : null,
        ...(zona_id && { zona_id }),
        ...(vendedor_id && { vendedor_id }),
        ...(cobrador_id && { cobrador_id }),
        ...(lista_id && { lista_id }),
      };

      // Check if exists by codigo
      if (clientData.codigo) {
        const { data: existing } = await supabase
          .from('clientes')
          .select('id, frecuencia')
          .eq('empresa_id', empresaId)
          .eq('codigo', clientData.codigo)
          .maybeSingle();

        if (existing) {
          const { empresa_id: _, ...updateData } = clientData;
          // D-074: sin frecuencia válida en el archivo, un cliente cada 2/3 semanas conserva la suya
          // (antes caía a «semanal»). Las frecuencias de calendario no se importan desde Excel.
          if (esFrecuenciaCalendario((existing as any).frecuencia) && !frecuenciaImportada) {
            delete (updateData as any).frecuencia;
          }
          const { error } = await supabase.from('clientes').update(updateData).eq('id', existing.id);
          if (error) throw error;
          result.updated++;
        } else {
          const { error } = await supabase.from('clientes').insert(clientData);
          if (error) throw error;
          result.created++;
        }
      } else {
        const { error } = await supabase.from('clientes').insert(clientData);
        if (error) throw error;
        result.created++;
      }
    } catch (err: any) {
      result.errors.push({ row: rowNum, message: err.message || 'Error desconocido' });
    }
  }

  if (usuariosNoEncontrados.size > 0) {
    result.warnings = [
      `Estos vendedores/cobradores no existen como usuarios y los clientes se importaron sin asignar: ${[...usuariosNoEncontrados].join(', ')}. Créalos en Usuarios y reasígnalos.`,
    ];
  }

  return result;
}
