import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';

interface LiveUtdPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  googleMapsURI: string;
  phone: string;
  isOpenNow?: boolean;
}

interface UtdInteractiveMapProps {
  selectedRegion: string;
  onSelectRegion: (region: string) => void;
  onCopyText: (text: string, title: string) => void;
}

const QUICK_MAP_REGIONS = [
  { label: 'Kab. Landak', query: 'UTD PMI Rumah Sakit Kabupaten Landak Kalimantan Barat' },
  { label: 'Pontianak', query: 'UTD PMI Rumah Sakit Pontianak Kalimantan Barat' },
  { label: 'Kubu Raya', query: 'PMI Rumah Sakit Kubu Raya Kalimantan Barat' },
  { label: 'Singkawang', query: 'UTD PMI Rumah Sakit Singkawang Kalimantan Barat' },
  { label: 'Jakarta', query: 'UTD PMI DKI Jakarta' },
  { label: 'Bandung', query: 'UTD PMI Kota Bandung' },
  { label: 'Surabaya', query: 'UTD PMI Kota Surabaya' },
];

const DEFAULT_CENTER = { lat: 0.369, lng: 109.954 };

function isQuotaError(err: unknown): boolean {
  const text = String(err || '').toUpperCase();
  return (
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('QUOTA') ||
    text.includes('429')
  );
}

const PlacesSearchLayer: React.FC<{
  searchQuery: string;
  userPosition: { lat: number; lng: number } | null;
  searchNonce: number;
  onPlacesLoaded: (places: LiveUtdPlace[]) => void;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (error: string) => void;
}> = ({
  searchQuery,
  userPosition,
  searchNonce,
  onPlacesLoaded,
  onLoadingChange,
  onErrorChange,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const onPlacesRef = useRef(onPlacesLoaded);
  const onLoadingRef = useRef(onLoadingChange);
  const onErrorRef = useRef(onErrorChange);
  onPlacesRef.current = onPlacesLoaded;
  onLoadingRef.current = onLoadingChange;
  onErrorRef.current = onErrorChange;

  const lastFetchedKeyRef = useRef('');
  const inFlightRef = useRef<{ key: string; promise: Promise<LiveUtdPlace[]> } | null>(null);

  const posKey = userPosition
    ? `${userPosition.lat.toFixed(4)},${userPosition.lng.toFixed(4)}`
    : 'none';
  const requestKey = `${searchQuery.trim()}|${posKey}|${searchNonce}`;

  useEffect(() => {
    if (!placesLib || !searchQuery.trim()) return;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    onLoadingRef.current(true);
    onErrorRef.current('');

    const runSearch = async (): Promise<LiveUtdPlace[]> => {
      const PlaceCtor = (
        placesLib as unknown as {
          Place?: {
            searchByText: (req: Record<string, unknown>) => Promise<{
              places?: Array<{
                id?: string;
                displayName?: string;
                formattedAddress?: string;
                location?: { lat: () => number; lng: () => number };
                googleMapsURI?: string;
                nationalPhoneNumber?: string;
                regularOpeningHours?: { openNow?: boolean };
              }>;
            }>;
          };
        }
      ).Place;

      if (!PlaceCtor?.searchByText) {
        throw new Error('Places API (New) tidak tersedia pada sesi ini.');
      }

      const reqPayload: Record<string, unknown> = {
        textQuery: searchQuery.trim(),
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'googleMapsURI',
          'nationalPhoneNumber',
          'regularOpeningHours',
        ],
        maxResultCount: 10,
      };

      if (userPosition) {
        reqPayload.locationBias = {
          center: { lat: userPosition.lat, lng: userPosition.lng },
          radius: 25000,
        };
      }

      const result = await PlaceCtor.searchByText(reqPayload);
      const rawPlaces = Array.isArray(result?.places) ? result.places : [];
      const mapped: LiveUtdPlace[] = [];
      rawPlaces.forEach((p, idx) => {
        const lat = typeof p.location?.lat === 'function' ? p.location.lat() : NaN;
        const lng = typeof p.location?.lng === 'function' ? p.location.lng() : NaN;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const fallbackUri = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}${
          p.id ? `&destination_place_id=${encodeURIComponent(p.id)}` : ''
        }`;
        mapped.push({
          id: p.id || `place-${idx}`,
          name: p.displayName || 'Fasilitas Kesehatan / UTD PMI',
          address: p.formattedAddress || 'Alamat tersedia di Google Maps',
          lat,
          lng,
          googleMapsURI: p.googleMapsURI || fallbackUri,
          phone: p.nationalPhoneNumber || '',
          isOpenNow: p.regularOpeningHours?.openNow,
        });
      });
      return mapped;
    };

    const promise =
      inFlightRef.current && inFlightRef.current.key === requestKey
        ? inFlightRef.current.promise
        : runSearch();
    inFlightRef.current = { key: requestKey, promise };

    promise
      .then((found) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        onPlacesRef.current(found);
        onLoadingRef.current(false);

        const gmaps = (
          window as unknown as {
            google?: {
              maps?: {
                LatLngBounds?: new () => {
                  extend: (pt: { lat: number; lng: number }) => void;
                };
              };
            };
          }
        ).google?.maps;
        if (map && found.length > 0 && gmaps?.LatLngBounds) {
          if (found.length === 1) {
            map.setCenter({ lat: found[0].lat, lng: found[0].lng });
            map.setZoom(14);
          } else {
            const bounds = new gmaps.LatLngBounds();
            found.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
            if (userPosition) bounds.extend(userPosition);
            map.fitBounds(bounds as never, 56);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onErrorRef.current('Kuota Google Maps Platform sementara tercapai.');
        } else {
          onErrorRef.current(
            'Tidak dapat memuat hasil lokasi UTD saat ini. Coba ubah kata kunci pencarian.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, map, requestKey, searchQuery, userPosition]);

  return null;
};

export const UtdInteractiveMap: React.FC<UtdInteractiveMapProps> = ({
  selectedRegion,
  onSelectRegion,
  onCopyText,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const [searchInput, setSearchInput] = useState(
    selectedRegion && selectedRegion !== 'ALL'
      ? `UTD PMI Rumah Sakit ${selectedRegion}`
      : QUICK_MAP_REGIONS[0].query
  );
  const [activeQuery, setActiveQuery] = useState(
    selectedRegion && selectedRegion !== 'ALL'
      ? `UTD PMI Rumah Sakit ${selectedRegion}`
      : QUICK_MAP_REGIONS[0].query
  );
  const [searchNonce, setSearchNonce] = useState(0);
  const [places, setPlaces] = useState<LiveUtdPlace[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [userPosition, setUserPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);

  const selectedPlace = places.find((p) => p.id === selectedPlaceId) || null;

  const triggerRegionQuery = useCallback(
    (label: string, query: string) => {
      onSelectRegion(label);
      setSearchInput(query);
      setActiveQuery(query);
      setSelectedPlaceId(null);
      setSearchNonce((n) => n + 1);
    },
    [onSelectRegion]
  );

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    setActiveQuery(searchInput.trim());
    setSelectedPlaceId(null);
    setSearchNonce((n) => n + 1);
  };

  const handleUseMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setErrorMsg('Perangkat ini tidak mendukung deteksi GPS browser.');
      return;
    }
    setLocating(true);
    setErrorMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserPosition(coords);
        setSearchInput('UTD PMI Rumah Sakit terdekat');
        setActiveQuery('UTD PMI Rumah Sakit terdekat');
        setSelectedPlaceId(null);
        setSearchNonce((n) => n + 1);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setErrorMsg('Izin lokasi ditolak. Pilih wilayah atau ketik nama kota pada kolom pencarian.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  return (
    <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            Peta Interaktif Google Maps
          </p>
          <h2 className="fluid-h2 font-extrabold mt-0.5">
            Cari Lokasi UTD PMI &amp; Rumah Sakit Terdekat
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Klik pin lokasi di peta untuk melihat detail dan membuka rute navigasi langsung di Google Maps.
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={locating}
          className="btn-tactile px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap self-start sm:self-auto"
        >
          {locating ? 'Mencari GPS...' : 'Gunakan Lokasi Saya'}
        </button>
      </div>

      {/* Quick Region Chips + Search Form */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_MAP_REGIONS.map((reg) => {
            const active = selectedRegion === reg.label;
            return (
              <button
                key={reg.label}
                type="button"
                onClick={() => triggerRegionQuery(reg.label, reg.query)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition min-h-[34px] ${
                  active ? 'btn-cta' : 'btn-tactile'
                }`}
              >
                {reg.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleManualSearch} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Ketik nama kota, kecamatan, atau UTD PMI..."
            className="field-control flex-1 rounded-xl px-3.5 py-2 text-xs sm:text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="btn-cta px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap disabled:opacity-60"
          >
            {loading ? 'Mencari...' : 'Cari di Peta'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="pill-warn rounded-2xl px-3.5 py-2.5 text-xs font-bold">{errorMsg}</div>
      )}

      {!apiKey ? (
        <div className="surface-inset rounded-2xl p-5 text-center space-y-2">
          <p className="text-xs font-extrabold">Peta Interaktif Menunggu Konfigurasi API Key</p>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Tambahkan <code>VITE_GOOGLE_MAPS_API_KEY</code> pada pengaturan environment untuk mengaktifkan peta interaktif.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 desk:grid-cols-12 gap-4 items-start">
          {/* Interactive Map Canvas */}
          <div className="desk:col-span-8 h-[360px] sm:h-[430px] rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--border-control)' }}>
            <APIProvider
              apiKey={apiKey}
              libraries={['places', 'marker']}
              language="id"
              region="ID"
            >
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={DEFAULT_CENTER}
                defaultZoom={11}
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                <PlacesSearchLayer
                  searchQuery={activeQuery}
                  userPosition={userPosition}
                  searchNonce={searchNonce}
                  onPlacesLoaded={setPlaces}
                  onLoadingChange={setLoading}
                  onErrorChange={setErrorMsg}
                />

                {userPosition && (
                  <AdvancedMarker position={userPosition} title="Lokasi Anda Saat Ini">
                    <Pin
                      background="#0284c7"
                      borderColor="#0369a1"
                      glyphColor="#ffffff"
                      scale={1.1}
                    />
                  </AdvancedMarker>
                )}

                {places.map((p) => {
                  const isSelected = p.id === selectedPlaceId;
                  return (
                    <AdvancedMarker
                      key={p.id}
                      position={{ lat: p.lat, lng: p.lng }}
                      title={p.name}
                      onClick={() => setSelectedPlaceId(p.id)}
                    >
                      <Pin
                        background={isSelected ? '#9f1239' : '#e11d48'}
                        borderColor="#ffffff"
                        glyphColor="#ffffff"
                        scale={isSelected ? 1.25 : 1.05}
                      />
                    </AdvancedMarker>
                  );
                })}

                {selectedPlace && (
                  <InfoWindow
                    position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }}
                    onCloseClick={() => setSelectedPlaceId(null)}
                  >
                    <div className="max-w-[230px] text-slate-900 space-y-1.5 p-0.5">
                      <p className="text-xs font-extrabold leading-snug">{selectedPlace.name}</p>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {selectedPlace.address}
                      </p>
                      {selectedPlace.phone && (
                        <p className="text-[11px] font-bold text-slate-800 tabular-nums">
                          Telp: {selectedPlace.phone}
                        </p>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPlace.lat},${selectedPlace.lng}&destination_place_id=${encodeURIComponent(selectedPlace.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700"
                        >
                          Rute Google Maps ↗
                        </a>
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            </APIProvider>
          </div>

          {/* Live Results Sidebar */}
          <div className="desk:col-span-4 space-y-2 max-h-[430px] overflow-y-auto pr-0.5">
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-extrabold">Hasil Lokasi ({places.length})</span>
              {loading && (
                <span className="text-[11px] font-bold" style={{ color: 'var(--accent)' }}>
                  Memuat...
                </span>
              )}
            </div>

            {places.length === 0 && !loading ? (
              <div className="surface-inset rounded-2xl p-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                Belum ada hasil pada pencarian ini. Pilih tombol wilayah di atas atau masukkan nama kota Anda.
              </div>
            ) : (
              places.map((p) => {
                const active = p.id === selectedPlaceId;
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlaceId(p.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPlaceId(p.id);
                      }
                    }}
                    className="surface-inset rounded-2xl p-3 space-y-1.5 cursor-pointer transition border"
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border-control)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-extrabold leading-snug">{p.name}</h3>
                      {typeof p.isOpenNow === 'boolean' && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                            p.isOpenNow ? 'pill-ok' : 'pill-warn'
                          }`}
                        >
                          {p.isOpenNow ? 'Buka' : 'Tutup'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                      {p.address}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&destination_place_id=${encodeURIComponent(p.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="btn-cta min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold"
                      >
                        Rute Maps ↗
                      </a>
                      {p.phone && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCopyText(p.phone, `Nomor ${p.name} Disalin`);
                          }}
                          className="btn-tactile min-h-0 px-2.5 py-1 rounded-lg text-[10px] font-bold"
                        >
                          Salin Telp
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
