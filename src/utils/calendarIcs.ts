import type { BookingTicket, Donor, DonorEvent } from '../types/nadidonor';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsDateTimeLocal(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(
    date.getHours()
  )}${pad2(date.getMinutes())}00`;
}

function formatIcsUtcStamp(date: Date): string {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(
    date.getUTCDate()
  )}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function triggerIcsDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildIcsDocument(opts: {
  uid: string;
  summary: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
}): string {
  const now = formatIcsUtcStamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NadiDonor Indonesia//Donor Reminder//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${opts.uid}@nadidonor.my.id`,
    `DTSTAMP:${now}`,
    `DTSTART:${formatIcsDateTimeLocal(opts.start)}`,
    `DTEND:${formatIcsDateTimeLocal(opts.end)}`,
    `SUMMARY:${escapeIcsText(opts.summary)}`,
    `DESCRIPTION:${escapeIcsText(opts.description)}`,
    `LOCATION:${escapeIcsText(opts.location)}`,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Pengingat H-1: ${opts.summary}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadDonorReminderICS(donor: Donor, targetDate: Date): void {
  const start = new Date(targetDate);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(11, 0, 0, 0);

  const ics = buildIcsDocument({
    uid: `reminder-${donor.id}-${start.toISOString().slice(0, 10)}`,
    summary: `Jadwal Layak Donor Darah Berikutnya (${donor.bloodType}) - NadiDonor`,
    description: `Halo ${donor.name}, masa jeda donor darah Anda telah selesai! Anda sudah layak mendonor kembali di UTD PMI terdekat. ID Kartu Digital: ${donor.id}. Buka https://nadidonor.my.id/kartu`,
    location: `UTD PMI ${donor.city || 'Terdekat'}`,
    start,
    end,
  });

  triggerIcsDownload(ics, `Pengingat-Donor-${donor.id}.ics`);
}

export function downloadBookingICS(booking: BookingTicket): void {
  const start = new Date(`${booking.date}T09:00:00`);
  if (Number.isNaN(start.getTime())) return;
  const timeMatch = /(\d{1,2}):(\d{2})/.exec(booking.slot);
  if (timeMatch) {
    start.setHours(Number(timeMatch[1]), Number(timeMatch[2]), 0, 0);
  }
  const end = new Date(start);
  end.setHours(start.getHours() + 2);

  const ics = buildIcsDocument({
    uid: `booking-${booking.code}`,
    summary: `Jadwal Donor Darah di ${booking.utdName}`,
    description: `Kode Booking: ${booking.code}\nPendonor: ${booking.donorName} (${booking.donorBlood})\nJenis: ${booking.type}\nSlot: ${booking.slot}\nTunjukkan Kartu Pendonor Digital NadiDonor saat registrasi.`,
    location: booking.utdName,
    start,
    end,
  });

  triggerIcsDownload(ics, `Booking-Donor-${booking.code}.ics`);
}

export function downloadEventICS(event: DonorEvent): void {
  const [sh = '08', sm = '00'] = (event.startTime || '08:00').split(':');
  const [eh = '12', em = '00'] = (event.endTime || '12:00').split(':');
  const start = new Date(`${event.date}T${pad2(Number(sh))}:${pad2(Number(sm))}:00`);
  const end = new Date(`${event.date}T${pad2(Number(eh))}:${pad2(Number(em))}:00`);
  if (Number.isNaN(start.getTime())) return;
  const safeEnd = Number.isNaN(end.getTime()) || end <= start ? new Date(start.getTime() + 3 * 3600 * 1000) : end;

  const ics = buildIcsDocument({
    uid: `event-${event.id}`,
    summary: `${event.title} (${event.organizer})`,
    description: `${event.description || 'Aksi donor darah sukarela komunitas NadiDonor.'}\nPenyelenggara: ${event.organizer}\nLokasi: ${event.locationName}, ${event.address}\nBawa Kartu Digital NadiDonor untuk check-in cepat via QR.`,
    location: `${event.locationName}, ${event.address}, ${event.city}`,
    start,
    end: safeEnd,
  });

  triggerIcsDownload(ics, `Aksi-Donor-${event.id}.ics`);
}
