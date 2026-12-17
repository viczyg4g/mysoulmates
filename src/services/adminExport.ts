/**
 * Flexible admin member export.
 *
 * Data comes from the admin-only `admin_export_members` RPC (SECURITY DEFINER,
 * checks assert_admin()). CSV is written directly; XLSX is written as a small
 * uncompressed ZIP with inline strings so no extra library is needed.
 */

import { supabaseAdmin } from '../lib/supabaseAdmin';

export interface ExportMemberRow {
  user_id: string;
  email: string;
  name: string;
  phone: string;
  joined_at: string | null;
  account_status: string;
  plan_name: string | null;
  state: string;
  last_active_at: string | null;
}

export type ExportField =
  | 'email'
  | 'name'
  | 'phone'
  | 'joined_at'
  | 'plan_status'
  | 'state'
  | 'last_active_at';

export const EXPORT_FIELDS: { key: ExportField; label: string }[] = [
  { key: 'email', label: 'Email' },
  { key: 'name', label: 'Name/username' },
  { key: 'phone', label: 'Phone number' },
  { key: 'joined_at', label: 'Join date' },
  { key: 'plan_status', label: 'Plan/status' },
  { key: 'state', label: 'State' },
  { key: 'last_active_at', label: 'Last active date' },
];

export const ACCOUNT_STATUS_LABELS: Record<string, string> = {
  active: 'Paid',
  awaiting_payment: 'Unpaid',
  free: 'Free',
  expired: 'Expired',
};

export async function fetchExportMembers(): Promise<{
  rows: ExportMemberRow[];
  error: string | null;
}> {
  if (!supabaseAdmin) return { rows: [], error: 'Admin console is not configured.' };
  try {
    const { data, error } = await supabaseAdmin.rpc('admin_export_members');
    if (error || !Array.isArray(data)) {
      return { rows: [], error: error?.message || 'Could not read members.' };
    }
    return {
      rows: (data as any[]).map((row) => ({
        user_id: String(row.user_id ?? ''),
        email: String(row.email ?? ''),
        name: String(row.name ?? ''),
        phone: String(row.phone ?? ''),
        joined_at: row.joined_at ?? null,
        account_status: String(row.account_status ?? 'free'),
        plan_name: row.plan_name ?? null,
        state: String(row.state ?? ''),
        last_active_at: row.last_active_at ?? null,
      })),
      error: null,
    };
  } catch {
    return { rows: [], error: 'Could not read members.' };
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Bounce data is not tracked yet, so quality is judged by email format alone.
 * A missing address is "unverified" rather than bad.
 */
export function emailQuality(email: string): 'good' | 'bad' | 'unverified' {
  const value = (email || '').trim();
  if (!value) return 'unverified';
  return EMAIL_RE.test(value) ? 'good' : 'bad';
}

export function formatExportDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

export function planStatusText(row: ExportMemberRow): string {
  const status = ACCOUNT_STATUS_LABELS[row.account_status] ?? row.account_status ?? '';
  return row.plan_name ? `${row.plan_name} · ${status}` : status;
}

export function memberFieldValue(row: ExportMemberRow, field: ExportField): string {
  switch (field) {
    case 'email':
      return row.email;
    case 'name':
      return row.name;
    case 'phone':
      return row.phone;
    case 'joined_at':
      return formatExportDate(row.joined_at);
    case 'plan_status':
      return planStatusText(row);
    case 'state':
      return row.state;
    case 'last_active_at':
      return formatExportDate(row.last_active_at);
    default:
      return '';
  }
}

export function buildExportMatrix(
  rows: ExportMemberRow[],
  fields: ExportField[]
): string[][] {
  const headers = fields.map(
    (key) => EXPORT_FIELDS.find((field) => field.key === key)?.label ?? key
  );
  const body = rows.map((row) => fields.map((field) => memberFieldValue(row, field)));
  return [headers, ...body];
}

export function csvCell(value: string): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(matrix: string[][]): string {
  return matrix.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Minimal XLSX writer (store-only ZIP, inline strings)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    (Math.floor(now.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((now.getFullYear() - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    chunks.push(local, file.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);

    offset += local.length + size;
  }

  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of [...chunks, ...central, eocd]) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function xmlEscape(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function buildXlsxBlob(matrix: string[][]): Blob {
  const encoder = new TextEncoder();
  const rowsXml = matrix
    .map((row, rowIndex) => {
      const cells = row
        .map(
          (value, colIndex) =>
            `<c r="${columnName(colIndex)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(
              value
            )}</t></is></c>`
        )
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;

  const files = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet) },
  ];

  const zipped = createZip(files);
  return new Blob([zipped as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
