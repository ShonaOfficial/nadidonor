import React from 'react';
import type { TabId } from '../types/nadidonor';

const BursaSkeleton: React.FC = () => (
  <section
    className="space-y-4 sm:space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat Bursa Kebutuhan Darah"
  >
    {/* Command & Blood Stock Strip */}
    <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col desk:flex-row desk:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-64 sm:w-80 max-w-full rounded-lg auth-skeleton" />
          <div className="h-3.5 w-72 sm:w-96 max-w-full rounded-md auth-skeleton" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-10 w-36 rounded-xl auth-skeleton" />
          <div className="h-10 w-32 rounded-xl auth-skeleton" />
        </div>
      </div>

      {/* 8 Blood Type Stock Tiles */}
      <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 sm:gap-2.5">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="surface-inset rounded-2xl p-2.5 sm:p-3 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <div className="h-4 w-7 rounded-md auth-skeleton" />
              <div className="h-3 w-8 rounded-full auth-skeleton" />
            </div>
            <div className="h-6 w-10 rounded-md auth-skeleton" />
            <div className="h-2.5 w-full rounded-full auth-skeleton" />
          </div>
        ))}
      </div>
    </div>

    {/* Filter Bar */}
    <div className="surface-card rounded-3xl p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-8 w-28 rounded-xl auth-skeleton" />
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="h-11 rounded-xl auth-skeleton sm:col-span-2" />
        <div className="h-11 rounded-xl auth-skeleton" />
        <div className="h-11 rounded-xl auth-skeleton" />
      </div>
    </div>

    {/* Blood Request Cards Grid */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[1, 2, 3, 4].map((idx) => (
        <article key={idx} className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl auth-skeleton shrink-0" />
              <div className="space-y-2">
                <div className="h-4 w-36 rounded-md auth-skeleton" />
                <div className="h-3 w-48 rounded-md auth-skeleton" />
              </div>
            </div>
            <div className="h-6 w-20 rounded-full auth-skeleton shrink-0" />
          </div>
          <div className="surface-inset rounded-2xl p-3 space-y-2">
            <div className="h-3 w-3/4 rounded-md auth-skeleton" />
            <div className="h-3 w-1/2 rounded-md auth-skeleton" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <div className="h-3 w-28 rounded-md auth-skeleton" />
              <div className="h-3 w-16 rounded-md auth-skeleton" />
            </div>
            <div className="h-2.5 w-full rounded-full auth-skeleton" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            <div className="h-10 rounded-xl auth-skeleton" />
            <div className="h-10 rounded-xl auth-skeleton" />
            <div className="h-10 rounded-xl auth-skeleton col-span-2 sm:col-span-1" />
          </div>
        </article>
      ))}
    </div>
  </section>
);

const DaftarSkeleton: React.FC = () => (
  <section
    className="space-y-4 sm:space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat halaman Daftar Pendonor"
  >
    <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="h-6 w-56 sm:w-72 max-w-full rounded-lg auth-skeleton" />
        <div className="h-3.5 w-72 sm:w-96 max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="surface-inset p-1 rounded-xl flex items-center gap-1.5 w-full sm:w-auto">
        <div className="h-9 w-32 rounded-lg auth-skeleton" />
        <div className="h-9 w-36 rounded-lg auth-skeleton" />
      </div>
    </div>

    <div className="surface-card rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
      <div className="h-10 w-64 max-w-full rounded-xl auth-skeleton" />
      <div className="h-5 w-44 rounded-full auth-skeleton" />
    </div>

    <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
      <div className="space-y-2">
        <div className="h-5 w-52 rounded-lg auth-skeleton" />
        <div className="h-3.5 w-80 max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="h-11 rounded-xl auth-skeleton" />
        <div className="h-11 rounded-xl auth-skeleton" />
        <div className="h-11 rounded-xl auth-skeleton" />
        <div className="h-11 rounded-xl auth-skeleton" />
      </div>
      <div className="h-24 rounded-2xl auth-skeleton" />
      <div className="flex justify-end">
        <div className="h-11 w-48 rounded-xl auth-skeleton" />
      </div>
    </div>
  </section>
);

const RequestSkeleton: React.FC = () => (
  <section
    className="space-y-4"
    role="status"
    aria-busy="true"
    aria-label="Memuat formulir Request Darah"
  >
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <div className="space-y-2">
        <div className="h-6 w-64 sm:w-80 max-w-full rounded-lg auth-skeleton" />
        <div className="h-3.5 w-72 max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="h-7 w-24 rounded-lg auth-skeleton" />
        <div className="h-7 w-28 rounded-lg auth-skeleton" />
        <div className="h-7 w-24 rounded-lg auth-skeleton" />
      </div>
    </div>

    <div className="surface-card rounded-3xl p-4 sm:p-6 space-y-6">
      <div className="space-y-3.5">
        <div className="h-4 w-56 rounded-md auth-skeleton" />
        <div className="grid grid-cols-1 sm:grid-cols-2 desk:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="h-3 w-28 rounded-md auth-skeleton" />
              <div className="h-11 rounded-xl auth-skeleton" />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3.5">
        <div className="h-4 w-48 rounded-md auth-skeleton" />
        <div className="grid grid-cols-1 sm:grid-cols-2 desk:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="h-3 w-24 rounded-md auth-skeleton" />
              <div className="h-11 rounded-xl auth-skeleton" />
            </div>
          ))}
        </div>
      </div>

      <div className="surface-inset rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="h-3.5 w-60 max-w-full rounded-md auth-skeleton" />
          <div className="h-3 w-72 max-w-full rounded-md auth-skeleton" />
        </div>
        <div className="h-9 w-40 rounded-xl auth-skeleton" />
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
        <div className="h-3.5 w-64 max-w-full rounded-md auth-skeleton" />
        <div className="h-11 w-full sm:w-56 rounded-xl auth-skeleton" />
      </div>
    </div>
  </section>
);

const AcaraSkeleton: React.FC = () => (
  <section
    className="space-y-6"
    role="status"
    aria-busy="true"
    aria-label="Memuat jadwal Aksi Donor"
  >
    <div className="surface-card rounded-3xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="space-y-2">
        <div className="h-3.5 w-44 rounded-full auth-skeleton" />
        <div className="h-6 w-64 sm:w-80 max-w-full rounded-lg auth-skeleton" />
        <div className="h-3.5 w-80 sm:w-[28rem] max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-10 w-36 rounded-xl auth-skeleton" />
        <div className="h-10 w-36 rounded-xl auth-skeleton" />
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[1, 2].map((idx) => (
        <article key={idx} className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="h-5 w-28 rounded-full auth-skeleton" />
            <div className="h-5 w-20 rounded-full auth-skeleton" />
          </div>
          <div className="space-y-2">
            <div className="h-5 w-3/4 rounded-lg auth-skeleton" />
            <div className="h-3.5 w-full rounded-md auth-skeleton" />
          </div>
          <div className="surface-inset rounded-2xl p-3 space-y-2">
            <div className="h-3 w-2/3 rounded-md auth-skeleton" />
            <div className="h-3 w-1/2 rounded-md auth-skeleton" />
          </div>
          <div className="h-2.5 w-full rounded-full auth-skeleton" />
          <div className="flex gap-2">
            <div className="h-10 flex-1 rounded-xl auth-skeleton" />
            <div className="h-10 w-28 rounded-xl auth-skeleton" />
          </div>
        </article>
      ))}
    </div>

    {/* Leaderboard Card Skeleton */}
    <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="h-5 w-52 rounded-lg auth-skeleton" />
        <div className="h-6 w-24 rounded-full auth-skeleton" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[1, 2, 3].map((idx) => (
          <div key={idx} className="surface-inset rounded-2xl p-4 flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl auth-skeleton shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-28 rounded-md auth-skeleton" />
              <div className="h-3 w-20 rounded-md auth-skeleton" />
            </div>
          </div>
        ))}
      </div>
    </div>
  </section>
);

const ChatSkeleton: React.FC = () => (
  <section
    className="space-y-4"
    role="status"
    aria-busy="true"
    aria-label="Memuat obrolan langsung"
  >
    <div className="surface-card rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
      <aside
        className="lg:col-span-4 border-b lg:border-b-0 lg:border-r p-4 space-y-3.5"
        style={{ borderColor: 'var(--border-control)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="h-5 w-32 rounded-lg auth-skeleton" />
          <div className="h-8 w-8 rounded-xl auth-skeleton" />
        </div>
        <div className="h-10 w-full rounded-xl auth-skeleton" />
        <div className="space-y-2.5 pt-1">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="surface-inset rounded-2xl p-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl auth-skeleton shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-28 rounded-md auth-skeleton" />
                <div className="h-3 w-40 rounded-md auth-skeleton" />
              </div>
            </div>
          ))}
        </div>
      </aside>
      <div className="lg:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-4">
        <div
          className="flex items-center justify-between pb-3.5 border-b"
          style={{ borderColor: 'var(--border-control)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl auth-skeleton" />
            <div className="space-y-2">
              <div className="h-4 w-36 rounded-md auth-skeleton" />
              <div className="h-3 w-24 rounded-md auth-skeleton" />
            </div>
          </div>
          <div className="h-8 w-24 rounded-xl auth-skeleton" />
        </div>
        <div className="flex-1 space-y-3 py-2">
          <div className="h-14 w-3/5 rounded-2xl auth-skeleton" />
          <div className="h-12 w-2/5 rounded-2xl auth-skeleton ml-auto" />
          <div className="h-16 w-1/2 rounded-2xl auth-skeleton" />
        </div>
        <div className="flex items-center gap-2 pt-2">
          <div className="h-11 flex-1 rounded-2xl auth-skeleton" />
          <div className="h-11 w-24 rounded-2xl auth-skeleton" />
        </div>
      </div>
    </div>
  </section>
);

const KartuSkeleton: React.FC = () => (
  <section
    className="space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat Kartu Donor Digital"
  >
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="h-6 w-60 sm:w-72 max-w-full rounded-lg auth-skeleton" />
        <div className="h-3.5 w-80 max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="h-10 w-56 rounded-xl auth-skeleton" />
    </div>

    <div className="grid grid-cols-1 desk:grid-cols-12 gap-5 items-start">
      {/* 3D Card Stage (7 cols) */}
      <div className="desk:col-span-7 surface-card rounded-3xl p-4 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1.5">
            <div className="h-4 w-44 rounded-md auth-skeleton" />
            <div className="h-3 w-56 rounded-md auth-skeleton" />
          </div>
          <div className="h-9 w-28 rounded-xl auth-skeleton" />
        </div>

        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-8 w-20 rounded-xl auth-skeleton" />
          ))}
        </div>

        {/* Card Aspect Ratio Box */}
        <div className="w-full max-w-[460px] mx-auto aspect-[1.586/1] rounded-3xl auth-skeleton" />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-10 rounded-xl auth-skeleton" />
          ))}
        </div>
      </div>

      {/* Right Status & History Panel (5 cols) */}
      <div className="desk:col-span-5 space-y-4">
        <div className="surface-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="h-5 w-40 rounded-lg auth-skeleton" />
            <div className="h-6 w-24 rounded-full auth-skeleton" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="h-20 rounded-2xl auth-skeleton" />
            <div className="h-20 rounded-2xl auth-skeleton" />
          </div>
          <div className="h-11 w-full rounded-xl auth-skeleton" />
        </div>

        <div className="surface-card rounded-3xl p-5 space-y-3">
          <div className="h-5 w-36 rounded-lg auth-skeleton" />
          <div className="h-14 rounded-2xl auth-skeleton" />
          <div className="h-14 rounded-2xl auth-skeleton" />
        </div>
      </div>
    </div>
  </section>
);

const UtdSkeleton: React.FC = () => (
  <section
    className="space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat Direktori UTD PMI"
  >
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="h-6 w-64 sm:w-80 max-w-full rounded-lg auth-skeleton" />
        <div className="h-3.5 w-80 max-w-full rounded-md auth-skeleton" />
      </div>
      <div className="h-11 w-full sm:w-64 rounded-xl auth-skeleton" />
    </div>

    {/* Map Card Placeholder */}
    <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="h-5 w-56 rounded-lg auth-skeleton" />
        <div className="flex gap-2">
          <div className="h-8 w-24 rounded-xl auth-skeleton" />
          <div className="h-8 w-24 rounded-xl auth-skeleton" />
        </div>
      </div>
      <div className="h-72 sm:h-80 w-full rounded-2xl auth-skeleton" />
    </div>

    {/* 3-Column UTD Cards */}
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {[1, 2, 3].map((idx) => (
        <article key={idx} className="surface-card rounded-3xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="h-5 w-24 rounded-full auth-skeleton" />
            <div className="h-4 w-14 rounded-md auth-skeleton" />
          </div>
          <div className="space-y-2">
            <div className="h-5 w-3/4 rounded-lg auth-skeleton" />
            <div className="h-3.5 w-full rounded-md auth-skeleton" />
          </div>
          <div className="h-24 rounded-2xl auth-skeleton" />
          <div className="flex gap-2">
            <div className="h-10 flex-1 rounded-xl auth-skeleton" />
            <div className="h-10 w-24 rounded-xl auth-skeleton" />
          </div>
        </article>
      ))}
    </div>
  </section>
);

const DonasiSkeleton: React.FC = () => (
  <section
    className="space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat halaman Donasi"
  >
    {/* Campaign Hero */}
    <div className="surface-card rounded-3xl p-5 sm:p-7 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-2.5 flex-1">
          <div className="flex gap-2">
            <div className="h-5 w-44 rounded-full auth-skeleton" />
            <div className="h-5 w-28 rounded-full auth-skeleton" />
          </div>
          <div className="h-7 w-72 sm:w-96 max-w-full rounded-lg auth-skeleton" />
          <div className="h-4 w-64 max-w-full rounded-md auth-skeleton" />
          <div className="h-12 w-full max-w-2xl rounded-xl auth-skeleton" />
        </div>
        <div className="h-24 w-full sm:w-56 rounded-2xl auth-skeleton shrink-0" />
      </div>
      <div className="h-3 w-full rounded-full auth-skeleton" />
    </div>

    {/* Payment Accounts & Comments */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="h-5 w-44 rounded-lg auth-skeleton" />
        <div className="h-24 rounded-2xl auth-skeleton" />
        <div className="h-24 rounded-2xl auth-skeleton" />
        <div className="h-44 rounded-2xl auth-skeleton" />
      </div>
      <div className="lg:col-span-7 space-y-4">
        <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-3.5">
          <div className="h-5 w-52 rounded-lg auth-skeleton" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="h-11 rounded-xl auth-skeleton" />
            <div className="h-11 rounded-xl auth-skeleton" />
          </div>
          <div className="h-20 rounded-xl auth-skeleton" />
          <div className="flex justify-end">
            <div className="h-10 w-36 rounded-xl auth-skeleton" />
          </div>
        </div>
        <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-3">
          <div className="h-5 w-44 rounded-lg auth-skeleton" />
          <div className="h-16 rounded-2xl auth-skeleton" />
          <div className="h-16 rounded-2xl auth-skeleton" />
        </div>
      </div>
    </div>
  </section>
);

const UserPanelSkeleton: React.FC = () => (
  <section
    className="space-y-4 sm:space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat panel akun pengguna"
  >
    <div className="surface-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl auth-skeleton shrink-0" />
        <div className="space-y-2.5">
          <div className="h-5 w-44 sm:w-56 rounded-lg auth-skeleton" />
          <div className="h-3.5 w-36 sm:w-48 rounded-md auth-skeleton" />
          <div className="flex items-center gap-2 pt-0.5">
            <div className="h-5 w-20 rounded-full auth-skeleton" />
            <div className="h-5 w-24 rounded-full auth-skeleton" />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="h-10 w-28 rounded-xl auth-skeleton" />
        <div className="h-10 w-24 rounded-xl auth-skeleton" />
      </div>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
      <div className="lg:col-span-7 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="h-5 w-48 rounded-lg auth-skeleton" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="h-11 rounded-xl auth-skeleton" />
          <div className="h-11 rounded-xl auth-skeleton" />
          <div className="h-11 rounded-xl auth-skeleton" />
          <div className="h-11 rounded-xl auth-skeleton" />
        </div>
        <div className="h-24 rounded-2xl auth-skeleton" />
        <div className="flex justify-end">
          <div className="h-11 w-44 rounded-xl auth-skeleton" />
        </div>
      </div>
      <div className="lg:col-span-5 surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="h-5 w-40 rounded-lg auth-skeleton" />
        <div className="h-36 rounded-2xl auth-skeleton" />
        <div className="grid grid-cols-2 gap-2.5">
          <div className="h-10 rounded-xl auth-skeleton" />
          <div className="h-10 rounded-xl auth-skeleton" />
        </div>
      </div>
    </div>
  </section>
);

const AdminPanelSkeleton: React.FC = () => (
  <section
    className="space-y-4 sm:space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Memuat Admin Panel"
  >
    <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-4 w-32 rounded-full auth-skeleton" />
          <div className="h-6 w-56 sm:w-72 rounded-lg auth-skeleton" />
        </div>
        <div className="h-9 w-28 rounded-xl auth-skeleton" />
      </div>
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="h-9 w-24 rounded-xl auth-skeleton" />
        ))}
      </div>
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[1, 2, 3, 4].map((idx) => (
        <div key={idx} className="surface-card rounded-2xl p-4 space-y-2.5">
          <div className="h-3 w-20 rounded-md auth-skeleton" />
          <div className="h-7 w-16 rounded-lg auth-skeleton" />
        </div>
      ))}
    </div>
    <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-3">
      <div className="h-5 w-44 rounded-lg auth-skeleton" />
      <div className="h-14 rounded-2xl auth-skeleton" />
      <div className="h-14 rounded-2xl auth-skeleton" />
      <div className="h-14 rounded-2xl auth-skeleton" />
    </div>
  </section>
);

export const PageSkeleton: React.FC<{ tab: TabId }> = ({ tab }) => {
  switch (tab) {
    case 'bursa':
      return <BursaSkeleton />;
    case 'daftar':
      return <DaftarSkeleton />;
    case 'request':
      return <RequestSkeleton />;
    case 'acara':
      return <AcaraSkeleton />;
    case 'obrolan':
      return <ChatSkeleton />;
    case 'kartu':
      return <KartuSkeleton />;
    case 'utd':
      return <UtdSkeleton />;
    case 'donasi':
      return <DonasiSkeleton />;
    case 'akun':
      return <UserPanelSkeleton />;
    case 'admin':
      return <AdminPanelSkeleton />;
    default:
      return <BursaSkeleton />;
  }
};
