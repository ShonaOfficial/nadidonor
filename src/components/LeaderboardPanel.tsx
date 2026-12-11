import React, { useMemo, useState } from 'react';
import type { Donor } from '../types/nadidonor';
import { getDonorMilestone } from '../utils/medical';

interface LeaderboardPanelProps {
  donors: Donor[];
  currentUserId?: string;
  onSelectDonorCard: (donorId: string) => void;
  onOpenCertificate: (donor: Donor) => void;
}

export const LeaderboardPanel: React.FC<LeaderboardPanelProps> = ({
  donors,
  currentUserId,
  onSelectDonorCard,
  onOpenCertificate,
}) => {
  const [cityFilter, setCityFilter] = useState('ALL');

  const cities = useMemo(() => {
    const set = new Set<string>();
    donors.forEach((d) => {
      if (d.city && d.city.trim()) set.add(d.city.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [donors]);

  const ranked = useMemo(() => {
    return donors
      .filter((d) => (d.donationCount || 0) > 0)
      .filter((d) => cityFilter === 'ALL' || d.city.trim() === cityFilter)
      .sort((a, b) => (b.donationCount || 0) - (a.donationCount || 0))
      .slice(0, 15);
  }, [donors, cityFilter]);

  const totalBags = useMemo(
    () => donors.reduce((acc, d) => acc + (d.donationCount || 0), 0),
    [donors]
  );

  return (
    <div className="surface-card rounded-3xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            Apresiasi Relawan Kemanusiaan
          </p>
          <h2 className="fluid-h2 font-extrabold mt-0.5">Papan Apresiasi Pendonor Aktif</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Total tercatat <strong className="tabular-nums">{totalBags} kantong darah</strong> (±
            <strong className="tabular-nums">{totalBags * 3} nyawa</strong> terbantu). Nama relawan yang memilih anonim ditampilkan tersamarkan.
          </p>
        </div>

        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
          aria-label="Filter wilayah papan apresiasi"
          className="field-control rounded-xl px-3 py-2 text-xs font-bold sm:w-48"
        >
          <option value="ALL">Semua Wilayah</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {ranked.length === 0 ? (
        <div className="surface-inset rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          Belum ada catatan donor pada wilayah ini. Catat riwayat donor melalui halaman Kartu Digital untuk tampil di papan apresiasi.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ranked.map((donor, idx) => {
            const count = donor.donationCount || 0;
            const milestone = getDonorMilestone(count);
            const isOwn = Boolean(currentUserId && donor.ownerUserId === currentUserId);
            const displayName = donor.hideOnLeaderboard
              ? isOwn
                ? `${donor.name} (Anonim di Publik)`
                : `Pahlawan Darah #${idx + 1}`
              : donor.name;

            const rankTone =
              idx === 0
                ? { bg: '#f59e0b', text: '#ffffff' }
                : idx === 1
                  ? { bg: '#64748b', text: '#ffffff' }
                  : idx === 2
                    ? { bg: '#b45309', text: '#ffffff' }
                    : { bg: 'var(--surface-strong)', text: 'var(--text-primary)' };

            return (
              <div
                key={donor.id}
                className="surface-inset rounded-2xl p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 shadow-sm"
                    style={{ background: rankTone.bg, color: rankTone.text }}
                  >
                    #{idx + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs sm:text-sm font-extrabold truncate">{displayName}</h3>
                      <span
                        className="text-xs font-extrabold tabular-nums shrink-0"
                        style={{ color: 'var(--accent)' }}
                      >
                        {donor.bloodType}
                      </span>
                    </div>
                    <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                      {donor.city} · {milestone.title} ({milestone.tier})
                    </p>
                    <p className="text-[11px] font-bold mt-1 tabular-nums" style={{ color: 'var(--ok-text)' }}>
                      {count}x Donor · ±{count * 3} Nyawa Terbantu
                    </p>
                  </div>
                </div>

                {!donor.hideOnLeaderboard || isOwn ? (
                  <div className="flex items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-control)' }}>
                    <button
                      type="button"
                      onClick={() => onOpenCertificate(donor)}
                      className="flex-1 btn-tactile min-h-0 py-1.5 px-2.5 rounded-xl text-[11px] font-extrabold"
                    >
                      Sertifikat PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectDonorCard(donor.id)}
                      className="btn-tactile min-h-0 py-1.5 px-2.5 rounded-xl text-[11px] font-bold"
                    >
                      Kartu ID
                    </button>
                  </div>
                ) : (
                  <p className="text-[10px] pt-1.5 border-t" style={{ borderColor: 'var(--border-control)', color: 'var(--text-muted)' }}>
                    Privasi nama dijaga atas permintaan pendonor
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
