import { NAME_MAX, STOP_MINUTES_MAX, type Waypoint } from './request-builder';

/**
 * Reads a list of stops from a file or from pasted spreadsheet cells.
 *
 * CSV, XLSX, GeoJSON, KML, KMZ and GPX. The file is read in the browser and never uploaded.
 * Coordinates are WGS84 degrees, and only points count: lines and areas are reported, not converted.
 * Ported from the NusaRoad playground, which adds KMZ and GPX here.
 */

export interface ImportedPoints {
  points: Waypoint[];
  /** At least one row has its own stop minutes. */
  hasStops: boolean;
  /** Rows whose coordinates cannot be read. */
  badRows: number;
  /** Lines, polygons and other geometries that are not points. */
  otherShapes: number;
}

export type ImportCode = 'type' | 'size' | 'columns' | 'empty' | 'broken';

export class ImportError extends Error {
  readonly code: ImportCode;
  constructor(code: ImportCode) {
    super(code);
    this.code = code;
  }
}

export const IMPORT_ACCEPT = '.csv,.txt,.tsv,.xlsx,.geojson,.json,.kml,.kmz,.gpx';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Limit on the unpacked XML, so a small zip cannot fill the memory. */
const MAX_XML_BYTES = 40 * 1024 * 1024;

/** The file behind "Unduh contoh CSV". */
export const EXAMPLE_CSV = `${[
  'nama,lat,lon,berhenti_menit',
  'Monas,-6.1754,106.8272,',
  'Blok M,-6.2446,106.8006,10',
  'Kemang,-6.2607,106.8137,15',
  'Kuningan,-6.2247,106.8296,',
].join('\n')}\n`;

export async function readPointFile(file: File): Promise<ImportedPoints> {
  if (file.size > MAX_FILE_BYTES) throw new ImportError('size');
  const extension = file.name.toLowerCase().split('.').pop() ?? '';
  const bytes = async () => new Uint8Array(await file.arrayBuffer());
  let found: ImportedPoints;
  if (extension === 'csv' || extension === 'txt' || extension === 'tsv') found = fromRows(parseCsv(await file.text()));
  else if (extension === 'xlsx') found = fromRows(await readXlsx(await bytes()));
  else if (extension === 'geojson' || extension === 'json') found = fromGeoJson(await file.text());
  else if (extension === 'kml') found = fromKml(await file.text());
  else if (extension === 'kmz') found = fromKml(await readKmz(await bytes()));
  else if (extension === 'gpx') found = fromGpx(await file.text());
  else throw new ImportError('type');
  if (found.points.length === 0) throw new ImportError('empty');
  return found;
}

// ---------- fields ----------

type Field = 'lat' | 'lon' | 'both' | 'name' | 'stop' | 'kind';
type Extra = Partial<Record<Field, unknown>>;

const COLUMN_NAMES: Record<Field, string[]> = {
  lat: ['lat', 'latitude', 'lintang', 'y'],
  lon: ['lon', 'lng', 'long', 'longitude', 'bujur', 'x'],
  both: ['koordinat', 'coordinate', 'coordinates', 'latlon', 'latlng', 'lat lon', 'lat lng', 'lat long'],
  name: ['nama', 'name', 'label', 'lokasi', 'location', 'tempat', 'place', 'nama lokasi', 'nama tempat', 'alamat', 'address'],
  stop: ['berhenti', 'berhenti menit', 'waktu berhenti', 'waktu berhenti menit', 'lama berhenti', 'lama berhenti menit', 'durasi', 'menit',
    'stop', 'stop min', 'stop minutes', 'stop duration', 'duration', 'service time', 'minutes'],
  kind: ['jenis', 'tipe', 'type', 'kind'],
};
const FIELD_BY_NAME = new Map(Object.entries(COLUMN_NAMES).flatMap(([field, names]) => names.map(name => [name, field as Field] as const)));
const fieldOf = (header: unknown) => FIELD_BY_NAME.get(String(header ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim());

/** Reads `-7.78` and the Indonesian `-7,78`. */
function toNumber(value: unknown): number | null {
  const text = String(value ?? '').trim();
  return /^[+-]?\d+([.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : null;
}

/** Minutes from `10`, `10 menit`, `0:10`, or an Excel time cell, which is a part of a day. */
function toMinutes(value: unknown): number | undefined {
  const text = String(value ?? '').trim();
  const clock = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  const amount = clock ? Number(clock[1]) * 60 + Number(clock[2]) : toNumber(text.replace(/\s*(menit|mnt|minutes?|mins?|m)\.?$/i, ''));
  if (amount === null || amount < 0) return undefined;
  return Math.min(STOP_MINUTES_MAX, Math.round(amount > 0 && amount < 1 ? amount * 1440 : amount));
}

function makePoint(lat: number | null, lng: number | null, extra: Extra): Waypoint | null {
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const point: Waypoint = { lat, lng };
  const name = String(extra.name ?? '').trim();
  if (name) point.label = name.slice(0, NAME_MAX);
  const minutes = toMinutes(extra.stop);
  if (minutes) point.stopMinutes = minutes;
  if (/^(via|lewat|hanya lewat|pass[ -]?through)$/i.test(String(extra.kind ?? '').trim())) point.via = true;
  return point;
}

function collect(all: Array<Waypoint | null>, otherShapes = 0): ImportedPoints {
  const points = all.filter(point => point !== null);
  return { points, hasStops: points.some(point => point.stopMinutes !== undefined), badRows: all.length - points.length, otherShapes };
}

// ---------- tables ----------

export type Cell = string | number | null;

/** Splits CSV text into cells. The separator is the one that the first line uses most. */
export function parseCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/).find(line => line.trim()) ?? '';
  const separator = [',', ';', '\t'].reduce((best, candidate) => (first.split(candidate).length > first.split(best).length ? candidate : best));
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const endCell = () => { rows[rows.length - 1].push(cell); cell = ''; };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') cell += text[++index];
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === separator) endCell();
    else if (char === '\n') { endCell(); rows.push([]); }
    else if (char !== '\r') cell += char;
  }
  endCell();
  return rows;
}

/** Finds the columns by their titles. Without titles, by the first latitude that has a longitude to its right. */
export function fromRows(rows: ReadonlyArray<ReadonlyArray<Cell>>): ImportedPoints {
  const filled = rows.filter(row => row.some(cell => String(cell ?? '').trim()));
  if (filled.length === 0) throw new ImportError('empty');
  const columns: Partial<Record<Field, number>> = {};
  filled[0].forEach((title, index) => {
    const field = fieldOf(title);
    if (field && columns[field] === undefined) columns[field] = index;
  });
  let body = filled.slice(1);
  const titled = columns.both !== undefined || (columns.lat !== undefined && columns.lon !== undefined);
  if (!titled) {
    const numbers = filled[0].map(toNumber);
    // All of Indonesia lies east of 94°, so a longitude stands out from a row number or a latitude.
    const found = numbers.findIndex((value, index) => value !== null && Math.abs(value) <= 90 && (numbers[index + 1] ?? 0) > 90);
    const lat = found < 0 && typeof numbers[0] === 'number' && typeof numbers[1] === 'number' ? 0 : found;
    if (lat < 0) throw new ImportError('columns');
    Object.assign(columns, lat === 0 ? { lat, lon: 1, name: 2, stop: 3 } : { lat, lon: lat + 1, name: lat - 1, stop: lat + 2 });
    body = filled;
  }
  const at = (row: ReadonlyArray<Cell>, field: Field) => (columns[field] === undefined ? undefined : row[columns[field]]);
  return collect(body.map(row => {
    const pair = columns.lat === undefined || columns.lon === undefined
      ? String(at(row, 'both') ?? '').split(/[,;\s]+/).filter(Boolean)
      : [at(row, 'lat'), at(row, 'lon')];
    return makePoint(toNumber(pair[0]), toNumber(pair[1]), { name: at(row, 'name'), stop: at(row, 'stop'), kind: at(row, 'kind') });
  }));
}

// ---------- XML ----------

function parseXml(source: string): Document {
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new ImportError('broken');
  return doc;
}

/** Elements by local name, whatever prefix the writer used. */
const tags = (root: Document | Element, name: string) => [...root.getElementsByTagName('*')].filter(element => element.localName === name);
const textOf = (element: Element | undefined) => element?.textContent ?? '';

/** The archive's entries whose path matches, with a ceiling on what they unpack to. */
async function unzip(data: Uint8Array, wanted: RegExp): Promise<{ paths: string[]; read(path: string): string | null }> {
  const { strFromU8, unzipSync } = await import('fflate');
  let files: Record<string, Uint8Array>;
  let total = 0;
  try {
    files = unzipSync(data, {
      filter: file => {
        if (!wanted.test(file.name)) return false;
        total += file.originalSize;
        if (total > MAX_XML_BYTES) throw new ImportError('size');
        return true;
      },
    });
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError('broken');
  }
  return { paths: Object.keys(files), read: path => (files[path] ? strFromU8(files[path]) : null) };
}

/** The first sheet of an XLSX file, as rows of cells. */
export async function readXlsx(data: Uint8Array): Promise<Cell[][]> {
  const archive = await unzip(data, /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i);
  const part = (path: string) => {
    const source = archive.read(path);
    return source === null ? null : parseXml(source);
  };
  // The order of the sheets is in the workbook; the file of each sheet is in its relations.
  const workbook = part('xl/workbook.xml');
  const relations = part('xl/_rels/workbook.xml.rels');
  const sheet = workbook ? tags(workbook, 'sheet')[0] : undefined;
  const id = sheet && [...sheet.attributes].find(attribute => attribute.name.endsWith(':id'))?.value;
  const relation = relations ? tags(relations, 'Relationship').find(entry => entry.getAttribute('Id') === id) : undefined;
  const target = relation?.getAttribute('Target')?.replace(/^\/?(xl\/)?/, '');
  const doc = part(target ? `xl/${target}` : 'xl/worksheets/sheet1.xml');
  if (!doc) throw new ImportError('broken');

  const shared = part('xl/sharedStrings.xml');
  const strings = shared ? tags(shared, 'si').map(entry => tags(entry, 't').map(textOf).join('')) : [];
  return tags(doc, 'row').map(row => {
    const cells: Cell[] = [];
    for (const cell of tags(row, 'c')) {
      const letters = /^[A-Z]+/.exec(cell.getAttribute('r') ?? '')?.[0];
      const column = letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (column > 200) continue;
      while (cells.length < column) cells.push(null);
      const type = cell.getAttribute('t');
      const value = textOf(tags(cell, 'v')[0]);
      if (type === 's') cells[column] = strings[Number(value)] ?? null;
      else if (type === 'inlineStr') cells[column] = tags(cell, 't').map(textOf).join('');
      else cells[column] = value === '' ? null : type === 'str' || Number.isNaN(Number(value)) ? value : Number(value);
    }
    return cells;
  });
}

/** The KML document inside a KMZ archive: `doc.kml` when it is there, otherwise the first one. */
export async function readKmz(data: Uint8Array): Promise<string> {
  const archive = await unzip(data, /\.kml$/i);
  const path = archive.paths.find(name => /^doc\.kml$/i.test(name)) ?? archive.paths[0];
  const source = path === undefined ? null : archive.read(path);
  if (source === null) throw new ImportError('broken');
  return source;
}

// ---------- spatial files ----------

function fromProperties(properties: Iterable<[string, unknown]>): Extra {
  const extra: Extra = {};
  for (const [key, value] of properties) {
    const field = fieldOf(key);
    if (field && extra[field] === undefined && value !== null && typeof value !== 'object') extra[field] = value;
  }
  return extra;
}

interface Geometry { type?: string; coordinates?: unknown; geometries?: unknown }
interface Feature { type?: string; geometry?: Geometry; properties?: Record<string, unknown> | null }

export function fromGeoJson(source: string): ImportedPoints {
  let root: unknown;
  try {
    root = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new ImportError('broken');
  }
  const all: Array<Waypoint | null> = [];
  let other = 0;
  const walk = (geometry: Geometry | null | undefined, extra: Extra) => {
    const add = (pair: unknown) => { all.push(Array.isArray(pair) ? makePoint(toNumber(pair[1]), toNumber(pair[0]), extra) : null); };
    if (geometry?.type === 'Point') add(geometry.coordinates);
    else if (geometry?.type === 'MultiPoint' && Array.isArray(geometry.coordinates)) geometry.coordinates.forEach(add);
    else if (geometry?.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) geometry.geometries.forEach(entry => walk(entry as Geometry, extra));
    else other++;
  };
  const top = (root ?? {}) as { type?: string; features?: unknown };
  const features = top.type === 'FeatureCollection' && Array.isArray(top.features) ? top.features : [root];
  for (const feature of features as Array<Feature | null>) {
    if (feature?.type === 'Feature') walk(feature.geometry, fromProperties(Object.entries(feature.properties ?? {})));
    else walk(feature as Geometry | null, {});
  }
  return collect(all, other);
}

export function fromKml(source: string): ImportedPoints {
  const all: Array<Waypoint | null> = [];
  let other = 0;
  for (const mark of tags(parseXml(source), 'Placemark')) {
    const data = tags(mark, 'Data').map((entry): [string, unknown] => [entry.getAttribute('name') ?? '', textOf(tags(entry, 'value')[0])]);
    const simple = tags(mark, 'SimpleData').map((entry): [string, unknown] => [entry.getAttribute('name') ?? '', textOf(entry)]);
    const extra = fromProperties([['name', textOf(tags(mark, 'name')[0]) || null], ...data, ...simple]);
    for (const point of tags(mark, 'Point')) {
      const [lng, lat] = textOf(tags(point, 'coordinates')[0]).trim().split(',');
      all.push(makePoint(toNumber(lat), toNumber(lng), extra));
    }
    other += tags(mark, 'LineString').length + tags(mark, 'Polygon').length;
  }
  return collect(all, other);
}

/** GPX waypoints and route points; recorded tracks are lines, not stops. */
export function fromGpx(source: string): ImportedPoints {
  const doc = parseXml(source);
  const waypoints = tags(doc, 'wpt');
  const stops = waypoints.length > 0 ? waypoints : tags(doc, 'rtept');
  return collect(
    stops.map(stop => makePoint(toNumber(stop.getAttribute('lat')), toNumber(stop.getAttribute('lon')), { name: textOf(tags(stop, 'name')[0]) })),
    tags(doc, 'trk').length,
  );
}
