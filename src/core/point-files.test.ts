// jsdom's File has no `text()` or `arrayBuffer()`, which every browser has; Node's does.
import { File as NodeFile } from 'node:buffer';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_CSV, ImportError, fromGeoJson, fromGpx, fromKml, fromRows, parseCsv, readKmz, readPointFile, readXlsx } from './point-files';

const MONAS = { lat: -6.1754, lng: 106.8272 };
const csv = (text: string) => fromRows(parseCsv(text));
const codeOf = async (run: () => unknown) => {
  try {
    await run();
  } catch (error) {
    return error instanceof ImportError ? error.code : error;
  }
  return 'no error';
};

describe('CSV', () => {
  it('reads the sample file the page offers', () => {
    expect(csv(EXAMPLE_CSV)).toEqual({
      points: [
        { ...MONAS, label: 'Monas' },
        { lat: -6.2446, lng: 106.8006, label: 'Blok M', stopMinutes: 10 },
        { lat: -6.2607, lng: 106.8137, label: 'Kemang', stopMinutes: 15 },
        { lat: -6.2247, lng: 106.8296, label: 'Kuningan' },
      ],
      hasStops: true, badRows: 0, otherShapes: 0,
    });
  });

  it('finds the columns by title, in any order, with quotes', () => {
    const result = csv('Longitude,Alamat,LATITUDE,Jenis\r\n106.8272,"Jl. Merdeka 1, ""Monas""",-6.1754,lewat\r\n');
    expect(result.points).toEqual([{ ...MONAS, label: 'Jl. Merdeka 1, "Monas"', via: true }]);
  });

  it('reads an Indonesian Excel export: semicolons, decimal commas, a BOM', () => {
    expect(csv('\uFEFFNama;Lintang;Bujur;Waktu berhenti (menit)\nMonas;-6,1754;106,8272;15 menit').points).toEqual([{ ...MONAS, label: 'Monas', stopMinutes: 15 }]);
  });

  it('reads one column with both numbers, rows without titles, and cells pasted from a spreadsheet', () => {
    expect(csv('nama;koordinat\nMonas;"-6.1754, 106.8272"').points).toEqual([{ ...MONAS, label: 'Monas' }]);
    expect(csv('-6.1754,106.8272\n-6.2,106.85').points).toEqual([MONAS, { lat: -6.2, lng: 106.85 }]);
    expect(csv('-6.1754\t106.8272\tMonas\t5').points).toEqual([{ ...MONAS, label: 'Monas', stopMinutes: 5 }]);
    expect(csv('Monas\t-6.1754\t106.8272\t5').points).toEqual([{ ...MONAS, label: 'Monas', stopMinutes: 5 }]);
    expect(csv('1\tMonas\t-6.1754\t106.8272').points).toEqual([{ ...MONAS, label: 'Monas' }]);
  });

  it('counts the rows it cannot read and keeps stops within the limit', () => {
    const result = csv('lat,lon,stop\n-6.1754,106.8272,9999\nabc,106,1\n106.8,-96.1,1\n,,\n');
    expect(result.points).toEqual([{ ...MONAS, stopMinutes: 480 }]);
    expect(result.badRows).toBe(2);
  });

  it('says when the coordinate columns are missing', async () => {
    expect(await codeOf(() => csv('nama,kota\nMonas,Jakarta'))).toBe('columns');
    expect(await codeOf(() => csv('  \n'))).toBe('empty');
  });
});

describe('XLSX', () => {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const book = (sheet: string) => zipSync(Object.fromEntries(Object.entries({
    'xl/workbook.xml': `<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Titik" sheetId="7" r:id="rId3"/><sheet name="Lain" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId3" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst ${NS}><si><t>nama</t></si><si><t>lat</t></si><si><t>lon</t></si><si><t>berhenti</t></si><si><r><t>Blok </t></r><r><t>M</t></r></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData/></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData>${sheet}</sheetData></worksheet>`,
  }).map(([path, text]) => [path, strToU8(text)])));
  const head = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="E1" t="s"><v>3</v></c></row>';

  it('reads the first sheet in workbook order, with gaps, shared and inline text', async () => {
    const rows = await readXlsx(book(`${head}<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2"><v>-6.2446</v></c><c r="C2"><v>106.8006</v></c><c r="E2"><v>6.9444444444444441E-3</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>Monas</t></is></c><c r="B3"><v>-6.1754</v></c><c r="C3"><v>106.8272</v></c></row>`));
    expect(rows[0]).toEqual(['nama', 'lat', 'lon', null, 'berhenti']);
    // 6.94E-3 of a day is how Excel keeps 0:10.
    expect(fromRows(rows).points).toEqual([{ lat: -6.2446, lng: 106.8006, label: 'Blok M', stopMinutes: 10 }, { ...MONAS, label: 'Monas' }]);
  });

  it('refuses a file that is not a workbook', async () => {
    expect(await codeOf(() => readXlsx(strToU8('bukan zip, cuma teks biasa yang cukup panjang')))).toBe('broken');
    expect(await codeOf(() => readXlsx(zipSync({ 'a.txt': strToU8('x') })))).toBe('broken');
  });
});

describe('spatial files', () => {
  const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Peta saya</name>
    <Placemark><name>Monas</name><ExtendedData><Data name="berhenti"><value>5</value></Data></ExtendedData><Point><coordinates> 106.8272,-6.1754,0 </coordinates></Point></Placemark>
    <Placemark><name>Jalur</name><LineString><coordinates>106,-6 107,-6</coordinates></LineString></Placemark>
  </Document></kml>`;
  const fromPlacemarks = { points: [{ ...MONAS, label: 'Monas', stopMinutes: 5 }], hasStops: true, badRows: 0, otherShapes: 1 };

  it('takes only the points of a GeoJSON, with name and stop from the properties', () => {
    const feature = (geometry: unknown, properties: unknown = null) => ({ type: 'Feature', geometry, properties });
    const result = fromGeoJson(JSON.stringify({
      type: 'FeatureCollection',
      features: [
        feature({ type: 'Point', coordinates: [106.8272, -6.1754, 13] }, { nama: 'Monas', durasi: 20, tags: { a: 1 } }),
        feature({ type: 'MultiPoint', coordinates: [[106.85, -6.2], [106.9, -6.3]] }),
        feature({ type: 'LineString', coordinates: [[106, -6], [107, -6]] }),
        feature({ type: 'Point', coordinates: [11890000, -688000] }),
        feature(null),
      ],
    }));
    expect(result.points).toEqual([{ ...MONAS, label: 'Monas', stopMinutes: 20 }, { lat: -6.2, lng: 106.85 }, { lat: -6.3, lng: 106.9 }]);
    // The projected point (EPSG:3857) is not in degrees; the line and the empty geometry are not points.
    expect([result.badRows, result.otherShapes]).toEqual([1, 2]);
    expect(fromGeoJson('{"type":"Point","coordinates":[106.8272,-6.1754]}').points).toEqual([MONAS]);
  });

  it('reads the placemarks of a KML and of a KMZ', async () => {
    expect(fromKml(kml)).toEqual(fromPlacemarks);
    expect(fromKml(await readKmz(zipSync({ 'images/a.png': strToU8('x'), 'doc.kml': strToU8(kml) })))).toEqual(fromPlacemarks);
    expect(await codeOf(() => readKmz(zipSync({ 'a.txt': strToU8('x') })))).toBe('broken');
  });

  it('reads the waypoints of a GPX and leaves its track out', () => {
    const gpx = (body: string) => fromGpx(`<gpx xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`);
    const result = gpx('<wpt lat="-6.1754" lon="106.8272"><name>Monas</name></wpt><trk><trkseg><trkpt lat="-6" lon="106"/></trkseg></trk>');
    expect(result).toEqual({ points: [{ ...MONAS, label: 'Monas' }], hasStops: false, badRows: 0, otherShapes: 1 });
    expect(gpx('<rte><rtept lat="-6.1754" lon="106.8272"/></rte>').points).toEqual([MONAS]);
  });
});

describe('readPointFile', () => {
  const file = (text: string, name: string) => new NodeFile([text], name) as unknown as File;

  it('picks the reader from the file name', async () => {
    expect((await readPointFile(file(EXAMPLE_CSV, 'Titik.CSV'))).points).toHaveLength(4);
    expect(await codeOf(() => readPointFile(file('x', 'jalan.shp')))).toBe('type');
    expect(await codeOf(() => readPointFile(file('{oops', 'a.geojson')))).toBe('broken');
    expect(await codeOf(() => readPointFile(file('{"type":"FeatureCollection","features":[]}', 'a.geojson')))).toBe('empty');
  });
});
