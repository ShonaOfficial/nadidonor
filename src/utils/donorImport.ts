import { BLOOD_TYPES } from '../constants/nadidonor';
import type { BloodType } from '../types/nadidonor';

export interface ParsedDonorRow {
  rowKey: string;
  name: string;
  phone: string;
  city: string;
  bloodType: BloodType;
  valid: boolean;
}

export const QUICK_CITIES = [
  'Kab. Landak',
  'Ngabang',
  'Pontianak',
  'Kubu Raya',
  'Mempawah',
  'Singkawang',
  'Sanggau',
  'Sintang',
] as const;

export function normalizeBloodTypeToken(raw?: string | null): BloodType | null {
  if (!raw) return null;
  const cleaned = raw
    .toUpperCase()
    .replace(/GOL(?:ONGAN)?\.?\s*DARAH\s*:?\s*/gi, '')
    .replace(/GOL\.?\s*/gi, '')
    .replace(/\s+/g, '');
  if (BLOOD_TYPES.includes(cleaned as BloodType)) {
    return cleaned as BloodType;
  }
  // Support shorthand like "O", "A", "B", "AB" without Rh factor -> assume "+"
  if (cleaned === 'A' || cleaned === 'B' || cleaned === 'AB' || cleaned === 'O') {
    return `${cleaned}+` as BloodType;
  }
  const rhMatch = /(?:^|[\s(,;|/-])(AB|A|B|O)\s*([+-]|POS(?:ITIF)?|NEG(?:ATIF)?)(?=$|[\s),;|/-])/i.exec(raw);
  if (rhMatch) {
    const abo = rhMatch[1].toUpperCase();
    const rh = rhMatch[2].startsWith('-') || rhMatch[2].toUpperCase().startsWith('NEG') ? '-' : '+';
    const combined = `${abo}${rh}` as BloodType;
    if (BLOOD_TYPES.includes(combined)) return combined;
  }
  return null;
}

export function normalizePhoneToken(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 16) return '';
  if (hasPlus && digits.startsWith('62')) return `0${digits.slice(2)}`;
  if (digits.startsWith('628')) return `0${digits.slice(2)}`;
  return digits;
}

export function canonicalPhoneKey(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '';
  if (digits.startsWith('62') && digits.length >= 9) return `0${digits.slice(2)}`;
  if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
  return digits;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(lines: string[]): string | null {
  const sample = lines.slice(0, 5);
  const candidates = ['\t', ';', ',', '|'];
  let bestDelim: string | null = null;
  let bestScore = 0;

  for (const delim of candidates) {
    const counts = sample.map((l) => splitDelimitedLine(l, delim).length);
    const multiCol = counts.filter((c) => c >= 2).length;
    if (multiCol > 0 && multiCol >= Math.ceil(sample.length / 2)) {
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg > bestScore) {
        bestScore = avg;
        bestDelim = delim;
      }
    }
  }
  return bestDelim;
}

function makeRow(
  idx: number,
  name: string,
  phone: string,
  city: string,
  bloodType: BloodType | null,
  defaultCity: string,
  defaultBloodType: BloodType
): ParsedDonorRow {
  const cleanName = name
    .replace(/^[\d]+[.)\]]\s*/, '')
    .replace(/^[-•*]+\s*/, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanPhone = normalizePhoneToken(phone);
  const cleanCity = city.trim() || defaultCity.trim() || 'Kab. Landak';
  const finalBlood = bloodType || defaultBloodType;

  return {
    rowKey: `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    phone: cleanPhone || phone.trim(),
    city: cleanCity,
    bloodType: finalBlood,
    valid: cleanName.length >= 2 && cleanPhone.length >= 6,
  };
}

function parseFreeformLine(
  line: string
): { name: string; phone: string; city: string; bloodType: BloodType | null } | null {
  let working = line
    .replace(/^[\d]+[.)\]]\s*/, '')
    .replace(/^[-•*]+\s*/, '')
    .trim();
  if (!working) return null;

  // Find phone number pattern (e.g. +62 812-3456-7890, 0812 3456 7890, 08123456789)
  const phoneRegex = /(?:\+?62|0)[\d\s.-]{6,18}\d/g;
  const phoneMatches = working.match(phoneRegex) || [];
  let foundPhone = '';
  for (const m of phoneMatches) {
    const norm = normalizePhoneToken(m);
    if (norm) {
      foundPhone = norm;
      working = working.replace(m, ' ');
      break;
    }
  }

  // Fallback: any standalone 7-15 digit sequence
  if (!foundPhone) {
    const rawDigitsMatch = /\b\d[\d\s-]{5,15}\d\b/.exec(working);
    if (rawDigitsMatch) {
      const norm = normalizePhoneToken(rawDigitsMatch[0]);
      if (norm) {
        foundPhone = norm;
        working = working.replace(rawDigitsMatch[0], ' ');
      }
    }
  }

  // Extract blood type token if present
  let foundBlood: BloodType | null = null;
  const bloodRegex =
    /(?:^|[\s(,;|/-])(?:GOL(?:ONGAN)?\.?\s*)?(AB|A|B|O)\s*([+-]|POS(?:ITIF)?|NEG(?:ATIF)?)(?=$|[\s),;|/-])|(?:^|[\s(,;|/-])(?:GOL(?:ONGAN)?\.?\s*)(AB|A|B|O)(?=$|[\s),;|/-])/i;
  const bMatch = bloodRegex.exec(working);
  if (bMatch) {
    foundBlood = normalizeBloodTypeToken(bMatch[0].replace(/^[\s(,;|/-]+/, ''));
    if (foundBlood) {
      working = working.replace(bMatch[0], ' ');
    }
  }

  // Extract city in parentheses e.g. "(Pontianak)" or trailing separator
  let foundCity = '';
  const parenMatch = /\(([^()]{2,40})\)/.exec(working);
  if (parenMatch) {
    const inside = parenMatch[1].trim();
    if (!/^\d+$/.test(inside)) {
      foundCity = inside;
      working = working.replace(parenMatch[0], ' ');
    }
  }

  // Clean leftover punctuation/separators into segments
  const segments = working
    .split(/[|/\-–—,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const name = (segments[0] || working)
    .replace(/[():]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!foundCity && segments.length >= 2) {
    foundCity = segments[1];
  }

  if (!name && !foundPhone) return null;
  return { name, phone: foundPhone, city: foundCity, bloodType: foundBlood };
}

function isLikelyHeaderCols(cols: string[]): boolean {
  const lower = cols.map((c) => c.toLowerCase().trim());
  const headerHits = lower.filter((c) =>
    /^(nama|name|full.?name|nama.?lengkap|hp|no.?hp|phone|wa|whatsapp|telp|kota|city|domisili|alamat|gol|gol.?darah|darah|blood)$/.test(
      c
    )
  ).length;
  const hasPhone = cols.some((c) => Boolean(normalizePhoneToken(c)));
  return headerHits >= 2 && !hasPhone;
}

export function parseDonorImportText(
  rawText: string,
  defaultCity = 'Kab. Landak',
  defaultBloodType: BloodType = 'O+'
): ParsedDonorRow[] {
  const cleanedText = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleanedText) return [];

  // 1. JSON Array Support
  if (cleanedText.startsWith('[') || cleanedText.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleanedText);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.donors)
          ? parsed.donors
          : [parsed];
      const rows: ParsedDonorRow[] = [];
      list.forEach((item: Record<string, unknown>, idx: number) => {
        if (!item || typeof item !== 'object') return;
        const name = String(item.name ?? item.nama ?? item.fullName ?? item.namaLengkap ?? '').trim();
        const phone = String(
          item.phone ?? item.hp ?? item.no_hp ?? item.noHp ?? item.wa ?? item.whatsapp ?? item.telp ?? ''
        ).trim();
        const city = String(item.city ?? item.domisili ?? item.kota ?? item.alamat ?? '').trim();
        const bloodRaw = String(
          item.bloodType ?? item.golongan ?? item.golonganDarah ?? item.gol_darah ?? item.gol ?? ''
        ).trim();
        if (!name && !phone) return;
        rows.push(
          makeRow(
            idx,
            name,
            phone,
            city,
            normalizeBloodTypeToken(bloodRaw),
            defaultCity,
            defaultBloodType
          )
        );
      });
      if (rows.length > 0) return rows;
    } catch {
      // fall through to delimited/freeform parser
    }
  }

  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // 2. Delimited CSV / TSV / Semicolon / Pipe Table Support
  const delim = detectDelimiter(lines);
  if (delim) {
    let nameIdx = 0;
    let phoneIdx = 1;
    let cityIdx = 2;
    let bloodIdx = 3;
    let headerActive = false;

    const firstCols = splitDelimitedLine(lines[0], delim);
    if (isLikelyHeaderCols(firstCols)) {
      headerActive = true;
      const lowerCols = firstCols.map((c) => c.toLowerCase());
      const findCol = (re: RegExp) => lowerCols.findIndex((c) => re.test(c));
      const nI = findCol(/nama|name/);
      const pI = findCol(/hp|phone|wa|whatsapp|telp|kontak|nomor/);
      const cI = findCol(/domisili|kota|city|alamat|lokasi/);
      const bI = findCol(/gol|blood|darah/);
      if (nI >= 0) nameIdx = nI;
      if (pI >= 0) phoneIdx = pI;
      if (cI >= 0) cityIdx = cI;
      if (bI >= 0) bloodIdx = bI;
    }

    const startRow = headerActive ? 1 : 0;
    const rows: ParsedDonorRow[] = [];
    for (let i = startRow; i < lines.length; i++) {
      const cols = splitDelimitedLine(lines[i], delim);
      if (cols.every((c) => !c)) continue;

      if (cols.length === 1) {
        const free = parseFreeformLine(lines[i]);
        if (free) {
          rows.push(makeRow(i, free.name, free.phone, free.city, free.bloodType, defaultCity, defaultBloodType));
        }
        continue;
      }

      if (isLikelyHeaderCols(cols)) {
        headerActive = true;
        const lowerCols = cols.map((c) => c.toLowerCase());
        const findCol = (re: RegExp) => lowerCols.findIndex((c) => re.test(c));
        const nI = findCol(/nama|name/);
        const pI = findCol(/hp|phone|wa|whatsapp|telp|kontak|nomor/);
        const cI = findCol(/domisili|kota|city|alamat|lokasi/);
        const bI = findCol(/gol|blood|darah/);
        if (nI >= 0) nameIdx = nI;
        if (pI >= 0) phoneIdx = pI;
        if (cI >= 0) cityIdx = cI;
        if (bI >= 0) bloodIdx = bI;
        continue;
      }

      let name = cols[nameIdx] || '';
      let phone = cols[phoneIdx] || '';
      let city = cityIdx >= 0 && cityIdx < cols.length ? cols[cityIdx] : '';
      let blood = bloodIdx >= 0 && bloodIdx < cols.length ? normalizeBloodTypeToken(cols[bloodIdx]) : null;

      // Auto-detect phone / blood columns if row has columns in a different order without header
      if (!headerActive) {
        const phoneCol = cols.findIndex((c) => Boolean(normalizePhoneToken(c)));
        const bloodCol = cols.findIndex((c, idx) => idx !== phoneCol && Boolean(normalizeBloodTypeToken(c)));
        const textCols = cols
          .map((c, idx) => ({ c, idx }))
          .filter((x) => x.idx !== phoneCol && x.idx !== bloodCol && x.c.length > 0);
        if (phoneCol >= 0) phone = cols[phoneCol];
        if (bloodCol >= 0) blood = normalizeBloodTypeToken(cols[bloodCol]);
        if (textCols[0]) name = textCols[0].c;
        if (textCols[1]) city = textCols[1].c;
      }

      rows.push(makeRow(i, name, phone, city, blood, defaultCity, defaultBloodType));
    }
    return rows;
  }

  // 3. Free-form text & two-line pair support (WhatsApp / Notes / plain list)
  const rows: ParsedDonorRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parsed = parseFreeformLine(lines[i]);
    if (!parsed) continue;

    // Handle 2-line pattern: Line 1 is Name only, Line 2 is Phone (+ optional city/blood)
    if (!parsed.phone && parsed.name && i + 1 < lines.length) {
      const nextParsed = parseFreeformLine(lines[i + 1]);
      if (nextParsed && nextParsed.phone && !nextParsed.name) {
        rows.push(
          makeRow(
            i,
            parsed.name,
            nextParsed.phone,
            nextParsed.city || parsed.city,
            nextParsed.bloodType || parsed.bloodType,
            defaultCity,
            defaultBloodType
          )
        );
        i++;
        continue;
      }
    }

    rows.push(
      makeRow(
        i,
        parsed.name,
        parsed.phone,
        parsed.city,
        parsed.bloodType,
        defaultCity,
        defaultBloodType
      )
    );
  }
  return rows;
}
