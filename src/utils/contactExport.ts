import type { Donor } from '../types/nadidonor';

function sanitizeCsvTextCell(raw: string): string {
  const cleaned = String(raw || '').replace(/[\r\n]+/g, ' ').trim();
  const safe = /^[=+\-@\t]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return `"${safe.replace(/"/g, '""')}"`;
}

function sanitizePhoneForContact(raw: string): string {
  const trimmed = String(raw || '').trim();
  // Keep digits and optional leading '+' for international format, strip unsafe characters
  const cleaned = trimmed.replace(/[^\d+\s()-]/g, '').trim();
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  // Normalize 62... without '+' or 08... cleanly
  if (cleaned.startsWith('+') && digits.startsWith('62')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('628')) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Generates a UTF-8 BOM CSV file compatible with Google Contacts (Android / iPhone sync)
 * AND directly re-importable into NadiDonor's bulk importer.
 */
export function buildGoogleContactsCsv(donors: Donor[]): string {
  const headers = [
    'Name',
    'Given Name',
    'Organization Name',
    'Group Membership',
    'Phone 1 - Value',
    'Phone 1 - Type',
    'Address 1 - City',
    'Gol. Darah',
    'Notes',
  ];

  const rows = donors.map((d) => {
    const phone = sanitizePhoneForContact(d.phone);
    const notesParts = [
      `Golongan Darah: ${d.bloodType}`,
      `Domisili: ${d.city || '-'}`,
      `ID: ${d.id}`,
      d.donorAvailable === false ? 'Status: Tidak Bisa Donor' : 'Status: Terdaftar NadiDonor',
    ];
    if (d.createdByUserName) {
      notesParts.push(`Diinput oleh: ${d.createdByUserName}`);
    }

    return [
      sanitizeCsvTextCell(d.name),
      sanitizeCsvTextCell(d.name),
      sanitizeCsvTextCell(`Pendonor Darah ${d.bloodType} (NadiDonor)`),
      sanitizeCsvTextCell('* myContacts ::: Pendonor NadiDonor'),
      sanitizeCsvTextCell(phone),
      sanitizeCsvTextCell('Mobile'),
      sanitizeCsvTextCell(d.city || 'Kab. Landak'),
      sanitizeCsvTextCell(d.bloodType),
      sanitizeCsvTextCell(notesParts.join(' | ')),
    ].join(',');
  });

  return '\uFEFF' + [headers.map(sanitizeCsvTextCell).join(','), ...rows].join('\r\n');
}

function escapeVcfValue(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function buildContactsVcf(donors: Donor[]): string {
  return donors
    .map((d) => {
      const phone = sanitizePhoneForContact(d.phone);
      const note = `Golongan Darah: ${d.bloodType} | Domisili: ${d.city || '-'} | ID: ${d.id}${
        d.createdByUserName ? ` | Diinput oleh: ${d.createdByUserName}` : ''
      }`;
      return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${escapeVcfValue(`${d.name} (${d.bloodType})`)}`,
        `N:;${escapeVcfValue(d.name)};;;`,
        `ORG:${escapeVcfValue(`Pendonor Darah ${d.bloodType} - NadiDonor`)}`,
        phone ? `TEL;TYPE=CELL,VOICE:${phone}` : '',
        `ADR;TYPE=HOME:;;;${escapeVcfValue(d.city || 'Kab. Landak')};;;Indonesia`,
        `CATEGORIES:Pendonor NadiDonor,Gol ${d.bloodType}`,
        `NOTE:${escapeVcfValue(note)}`,
        'END:VCARD',
      ]
        .filter(Boolean)
        .join('\r\n');
    })
    .join('\r\n');
}

function triggerFileDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDonorsAsContactsCsv(donors: Donor[], label = 'pendonor-nadidonor') {
  const dateTag = new Date().toISOString().split('T')[0];
  const csv = buildGoogleContactsCsv(donors);
  triggerFileDownload(csv, 'text/csv;charset=utf-8;', `${label}-kontak-${dateTag}.csv`);
}

export function downloadDonorsAsVcf(donors: Donor[], label = 'pendonor-nadidonor') {
  const dateTag = new Date().toISOString().split('T')[0];
  const vcf = buildContactsVcf(donors);
  triggerFileDownload(vcf, 'text/vcard;charset=utf-8;', `${label}-kontak-${dateTag}.vcf`);
}
