/**
 * Zero-Dependency Pure-TypeScript OOXML (.xlsx) Builder for Cloudflare Workers
 * Generates genuine multi-sheet Microsoft Excel .xlsx files using uncompressed ZIP (Store mode + CRC32).
 */
import type { AssessmentResult, OpportunityDiscoveryResult } from './shared/types.ts';

function xmlEscape(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

interface SheetDef {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
}

function buildSheetXml(sheet: SheetDef): string {
  const allRows: Array<Array<string | number | null | undefined>> = [sheet.headers, ...sheet.rows];
  const colWidths = sheet.headers.map((h, ci) => {
    let maxLen = h.length;
    for (let r = 0; r < Math.min(sheet.rows.length, 60); r++) {
      const len = String(sheet.rows[r]?.[ci] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, Math.max(12, maxLen + 3));
  });

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const rowsXml = allRows
    .map((row, ri) => {
      const rNum = ri + 1;
      const isHeader = ri === 0;
      const cells = row
        .map((cell, ci) => {
          const ref = `${colLetter(ci)}${rNum}`;
          const styleAttr = isHeader ? ' s="1"' : '';
          if (typeof cell === 'number' && Number.isFinite(cell) && !isHeader) {
            return `<c r="${ref}"${styleAttr}><v>${cell}</v></c>`;
          }
          const txt = xmlEscape(cell ?? '');
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${txt}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}"${isHeader ? ' ht="24" customHeight="1"' : ''}>${cells}</row>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function createZipStore(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;

    const local = new Uint8Array(30 + nameBytes.length + size);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(f.data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const p of centralParts) { out.set(p, pos); pos += p.length; }
  out.set(eocd, pos);
  return out;
}

function buildXlsxBytes(sheets: SheetDef[]): Uint8Array {
  const enc = new TextEncoder();
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: s.name.replace(/[\\/*?:[\]]/g, '').slice(0, 30) || `Sheet${idx + 1}`,
  }));

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    safeSheets
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const wbXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    safeSheets
      .map((s, i) => `<sheet name="${xmlEscape(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('') +
    `</sheets></workbook>`;

  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    safeSheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F4C3A"/></patternFill></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>` +
    `</styleSheet>`;

  const files: Array<{ name: string; data: Uint8Array }> = [
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rootRels) },
    { name: 'xl/workbook.xml', data: enc.encode(wbXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
    { name: 'xl/styles.xml', data: enc.encode(stylesXml) },
  ];

  safeSheets.forEach((s, i) => {
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(buildSheetXml(s)) });
  });

  return createZipStore(files);
}

export function buildAssessmentXlsxEdge(result: AssessmentResult): Uint8Array {
  const ring1Count = result.rings?.find((r) => r.zone === 'inti')?.count ?? 0;
  const summarySheet: SheetDef = {
    name: 'Ringkasan Eksekutif',
    headers: ['Metrik', 'Nilai'],
    rows: [
      ['Jenis Usaha', result.businessNameLabel],
      ['Lokasi Target', result.location.displayName],
      ['Koordinat', `${result.location.lat}, ${result.location.lng}`],
      ['Radius Area Tangkapan (m)', result.location.radiusMeters],
      ['Skor Kelayakan Lokasi', `${result.feasibilityScore}/100 (${result.feasibilityGrade})`],
      ['Indeks Kanibalisasi Pasar', `${result.cannibalizationIndex}% (${result.cannibalizationLevel})`],
      ['Keputusan', result.playbook?.decisionBadge ?? '-'],
      ['Total Pesaing di Radius', result.competitors.length],
      ['Pesaing Ring 1 (Inti)', ring1Count],
      ['Gerai Tutup Permanen', result.marketChurn?.totalClosedInRadius ?? 0],
      ['Anchor Ideal Terdeteksi', (result.anchors || []).filter((a) => a.isIdealForBusiness).length],
      ['Sumber Data', result.provenance?.primarySourceLabel ?? '-'],
    ],
  };

  const competitorSheet: SheetDef = {
    name: 'Daftar Kompetitor',
    headers: [
      'No',
      'Nama Kompetitor',
      'Kategori',
      'Kesesuaian',
      'Ring',
      'Jarak (m)',
      'Arah',
      'Rating',
      'Ulasan',
      'Ancaman',
      'Telepon',
      'WhatsApp',
      'Email',
      'Website',
      'Alamat',
    ],
    rows: result.competitors.map((c, idx) => [
      idx + 1,
      c.name,
      c.category,
      c.similarityType === 'serupa' ? 'Produk Serupa' : 'Langsung',
      c.ringZone === 'inti' ? 'Ring 1' : c.ringZone === 'primer' ? 'Ring 2' : 'Ring 3',
      c.distanceMeters,
      c.compassDirection,
      c.rating ?? '-',
      c.reviewCount,
      c.threatLevel,
      c.phone || '-',
      c.whatsappUrl || '-',
      c.email || '-',
      c.website || '-',
      c.address,
    ]),
  };

  const paramSheet: SheetDef = {
    name: '6 Parameter & Anchor',
    headers: ['Parameter', 'Bobot (%)', 'Skor', 'Status', 'Ringkasan'],
    rows: (result.parameters || []).map((p) => [p.name, p.weightPct, p.score, p.status, p.headlineMetric]),
  };

  return buildXlsxBytes([summarySheet, competitorSheet, paramSheet]);
}

export function buildDiscoveryXlsxEdge(result: OpportunityDiscoveryResult): Uint8Array {
  const rankSheet: SheetDef = {
    name: 'Peringkat 12 Sektor',
    headers: [
      'Rank',
      'Sektor UMKM',
      'Skor Peluang',
      'Status',
      'Pesaing di Radius',
      'Ring 1',
      'Indeks Kanibal (%)',
      'Est. Laba/Bln (Rp)',
      'Est. BEP (Bln)',
      'Ringkasan',
    ],
    rows: result.opportunities.map((o) => [
      o.rank,
      o.categoryLabel,
      o.opportunityScore,
      o.status,
      o.competitorCount,
      o.ring1Count,
      o.cannibalizationIndex,
      o.financialPreview?.monthlyNetProfitIdr ?? 0,
      o.financialPreview?.paybackMonths ?? '-',
      o.deepAnalysis?.whyIdealHeadline ?? '-',
    ]),
  };

  return buildXlsxBytes([rankSheet]);
}
