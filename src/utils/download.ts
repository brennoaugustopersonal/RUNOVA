/**
 * Downloads via Blob + object URL.
 * Substitui `data:` URLs, que estouram o limite de tamanho em Safari/iOS
 * e falham silenciosamente com históricos grandes.
 */
function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Espera o navegador iniciar o download antes de liberar a URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(data: unknown, filename: string): void {
  triggerDownload(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }),
    filename
  );
}

/**
 * CSV com BOM UTF-8 e separador `;` — abre corretamente no Excel pt-BR
 * sem quebrar acentos nem juntar colunas.
 */
export function downloadCsv(rows: Array<Array<string | number>>, filename: string): void {
  const escapeCell = (cell: string | number): string => {
    const value = String(cell ?? '');
    return /[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  };
  const csv = rows.map((row) => row.map(escapeCell).join(';')).join('\r\n');
  triggerDownload(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), filename);
}

/** Exporta uma rota como GPX 1.1 — importável no Strava, Garmin e Komoot. */
export function downloadGpx(
  routePoints: Array<[number, number]>,
  name: string,
  startedAt: string,
  filename: string,
  extras?: {
    waypoints?: Array<{
      lat: number;
      lon: number;
      timestampMs: number;
      speedMps?: number;
      accuracyM?: number | null;
      isFiltered?: boolean;
      event?: 'start' | 'end' | null;
      distanceKm?: number;
    }>;
    metricSamples?: Array<{
      streamType: string;
      timestampMs: number;
      value: number;
    }>;
  }
): void {
  const escapeXml = (value: string): string =>
    value.replace(/[<>&'"]/g, (char) => ({
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      "'": '&apos;',
      '"': '&quot;',
    })[char] ?? char);
  const parsed = new Date(startedAt);
  const time = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  const safeName = escapeXml(String(name ?? 'RUNOVA'));
  const hrSamples = (extras?.metricSamples || [])
    .filter((sample) => sample.streamType === 'heartRate' && Number.isFinite(sample.value))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const detailed = (extras?.waypoints || [])
    .filter((point) => point.isFiltered !== true && Number.isFinite(point.lat) && Number.isFinite(point.lon))
    .map((point) => ({
      lat: point.lat,
      lon: point.lon,
      timestampMs: point.timestampMs,
      speedMps: point.speedMps,
      accuracyM: point.accuracyM,
      event: point.event,
      distanceKm: point.distanceKm,
    }));
  const fallback = routePoints.map(([lat, lon]) => ({
    lat,
    lon,
    timestampMs: undefined,
    speedMps: undefined,
    accuracyM: undefined,
  }));
  const detailedCoversStart = detailed.some(
    (point) => point.event === 'start' || (point.distanceKm ?? Number.POSITIVE_INFINITY) <= 0.05
  );
  const source = detailed.length >= 2 && detailedCoversStart ? detailed : fallback;

  const points = source
    .map((point) => {
      const lines = [`      <trkpt lat="${point.lat.toFixed(6)}" lon="${point.lon.toFixed(6)}">`];
      if (point.timestampMs) {
        lines.push(`        <time>${new Date(point.timestampMs).toISOString()}</time>`);
      }

      const nearestHr =
        point.timestampMs && hrSamples.length > 0
          ? hrSamples.reduce<(typeof hrSamples)[number] | null>((best, sample) => {
              const diff = Math.abs(sample.timestampMs - (point.timestampMs ?? 0));
              if (diff > 2000) return best;
              if (!best) return sample;
              return diff < Math.abs(best.timestampMs - (point.timestampMs ?? 0)) ? sample : best;
            }, null)
          : null;
      const trackPointLines: string[] = [];
      if (nearestHr) {
        trackPointLines.push(`            <gpxtpx:hr>${Math.round(nearestHr.value)}</gpxtpx:hr>`);
      }
      if ((point.speedMps ?? 0) > 0) {
        trackPointLines.push(`            <gpxtpx:speed>${Number(point.speedMps).toFixed(2)}</gpxtpx:speed>`);
      }
      const extensionLines: string[] = [];
      if (trackPointLines.length > 0) {
        extensionLines.push(
          '          <gpxtpx:TrackPointExtension>',
          ...trackPointLines,
          '          </gpxtpx:TrackPointExtension>'
        );
      }
      if (point.accuracyM != null) {
        extensionLines.push(
          '          <runova:RunovaPointExtension>',
          `            <runova:accuracy>${Number(point.accuracyM).toFixed(1)}</runova:accuracy>`,
          '          </runova:RunovaPointExtension>'
        );
      }
      if (extensionLines.length > 0) {
        lines.push('        <extensions>', ...extensionLines, '        </extensions>');
      }
      lines.push('      </trkpt>');
      return lines.join('\n');
    })
    .join('\n');

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RUNOVA" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" xmlns:runova="https://runova.app/gpx/1">
  <metadata>
    <name>${safeName}</name>
    <time>${time}</time>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <type>running</type>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>`;

  triggerDownload(new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8' }), filename);
}
