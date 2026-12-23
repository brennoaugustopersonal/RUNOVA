import type { RunRecord, UnitSystem } from '../types/domain';
import {
  distanceUnitLabel,
  formatDate,
  formatDistance,
  formatPace,
  formatTime,
} from '../utils/formatters';
import { WORKOUT_TYPE_LABELS } from './workoutService';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Gera um cartão visual PNG 1080×1350 no tema escuro + laranja do RUNOVA,
 * pronto para compartilhar em Stories/WhatsApp ou salvar no dispositivo.
 */
export async function generateShareCardBlob(
  run: RunRecord,
  units: UnitSystem = 'metric'
): Promise<Blob> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível');
  }

  // Fundo escuro com brilho radial laranja/âmbar
  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, width, height);

  const glowTop = ctx.createRadialGradient(width * 0.85, 80, 20, width * 0.85, 80, 620);
  glowTop.addColorStop(0, 'rgba(255, 109, 46, 0.32)');
  glowTop.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, width, height);

  const glowBottom = ctx.createRadialGradient(140, height - 100, 20, 140, height - 100, 560);
  glowBottom.addColorStop(0, 'rgba(255, 184, 0, 0.16)');
  glowBottom.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = glowBottom;
  ctx.fillRect(0, 0, width, height);

  // Moldura sutil
  drawRoundedRect(ctx, 56, 56, width - 112, height - 112, 48);
  ctx.fillStyle = 'rgba(18, 18, 26, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cabeçalho da marca
  const logoGrad = ctx.createLinearGradient(110, 110, 194, 194);
  logoGrad.addColorStop(0, '#ff6d2e');
  logoGrad.addColorStop(1, '#ffb800');
  drawRoundedRect(ctx, 110, 110, 84, 84, 24);
  ctx.fillStyle = logoGrad;
  ctx.fill();

  ctx.fillStyle = '#070709';
  ctx.font = '900 48px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('R', 152, 154);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ff6d2e';
  ctx.font = '900 38px system-ui, -apple-system, sans-serif';
  ctx.fillText('RUNOVA', 220, 148);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(formatDate(run.date), 220, 182);

  // Badge do tipo de treino / modo
  const badgeText = run.workoutType
    ? WORKOUT_TYPE_LABELS[run.workoutType]
    : run.mode === 'gps'
      ? 'GPS REAL'
      : 'REGISTRO';
  ctx.font = '800 20px system-ui, -apple-system, sans-serif';
  const badgeW = ctx.measureText(badgeText.toUpperCase()).width + 44;
  drawRoundedRect(ctx, width - 110 - badgeW, 124, badgeW, 52, 26);
  ctx.fillStyle = 'rgba(255, 109, 46, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 109, 46, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffb800';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText.toUpperCase(), width - 110 - badgeW / 2, 150);

  // Título ou local
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const subtitle = run.workoutTitle?.trim() || run.locationLabel?.trim() || 'Corrida concluída';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 38), 110, 272);

  // Área da rota
  const mapX = 110;
  const mapY = 318;
  const mapW = width - 220;
  const mapH = 420;
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 36);
  ctx.fillStyle = 'rgba(7, 7, 12, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const pts = run.routePoints ?? [];
  if (pts.length >= 2) {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [lat, lon] of pts) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
    const latSpan = Math.max(0.0002, maxLat - minLat);
    const lonSpan = Math.max(0.0002, maxLon - minLon);
    const pad = 54;
    const scale = Math.min((mapW - pad * 2) / lonSpan, (mapH - pad * 2) / latSpan);
    const drawW = lonSpan * scale;
    const drawH = latSpan * scale;
    const offX = mapX + (mapW - drawW) / 2;
    const offY = mapY + (mapH - drawH) / 2;

    const project = ([lat, lon]: [number, number]): [number, number] => [
      offX + (lon - minLon) * scale,
      offY + (maxLat - lat) * scale,
    ];

    // Brilho suave sob a rota
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const [px, py] = project(p);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = 'rgba(255, 109, 46, 0.32)';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Linha principal
    const routeGrad = ctx.createLinearGradient(mapX, mapY, mapX + mapW, mapY + mapH);
    routeGrad.addColorStop(0, '#ff6d2e');
    routeGrad.addColorStop(1, '#ffb800');
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const [px, py] = project(p);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = routeGrad;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const [sx, sy] = project(pts[0]);
    const [ex, ey] = project(pts[pts.length - 1]);
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#10b981';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex, ey, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb800';
    ctx.fill();
    ctx.strokeStyle = '#070709';
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = '700 28px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sessão sem traçado de rota', mapX + mapW / 2, mapY + mapH / 2);
  }

  // Destaque: distância
  const unit = distanceUnitLabel(units);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '800 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('DISTÂNCIA TOTAL', 110, 816);

  const distGrad = ctx.createLinearGradient(110, 825, 520, 945);
  distGrad.addColorStop(0, '#ffffff');
  distGrad.addColorStop(1, '#ffb800');
  ctx.fillStyle = distGrad;
  ctx.font = '900 132px system-ui, -apple-system, sans-serif';
  const distText = formatDistance(run.distanceKm, 2, units);
  ctx.fillText(distText, 108, 944);
  const distW = ctx.measureText(distText).width;
  ctx.fillStyle = '#ff6d2e';
  ctx.font = '800 44px system-ui, -apple-system, sans-serif';
  ctx.fillText(unit, 126 + distW, 938);

  // Grade de métricas secundárias
  const moving = run.movingSeconds && run.movingSeconds > 0 ? run.movingSeconds : run.durationSeconds;
  const metrics = [
    { label: 'TEMPO', value: formatTime(moving) },
    { label: 'RITMO MÉDIO', value: `${formatPace(run.paceMinKm, units)}/${unit}` },
    { label: 'CALORIAS', value: `${run.calories} kcal` },
    { label: 'ELEVAÇÃO', value: `+${run.elevationGainM} m` },
  ];

  const colW = (width - 220 - 30) / 2;
  metrics.forEach((m, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const mx = 110 + col * (colW + 30);
    const my = 995 + row * 124;
    drawRoundedRect(ctx, mx, my, colW, 104, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(m.label, mx + 28, my + 38);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(m.value, mx + 28, my + 82);
  });

  // Rodapé
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('Registrado localmente com RUNOVA', width / 2, height - 86);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Falha ao gerar imagem PNG'));
    }, 'image/png');
  });
}

export async function shareOrDownloadCard(
  run: RunRecord,
  units: UnitSystem = 'metric'
): Promise<'shared' | 'downloaded'> {
  const blob = await generateShareCardBlob(run, units);
  const filename = `runova-${run.date.slice(0, 10)}.png`;
  const file =
    typeof File !== 'undefined' ? new File([blob], filename, { type: 'image/png' }) : null;

  if (
    file &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] }) &&
    typeof navigator.share === 'function'
  ) {
    try {
      await navigator.share({
        title: 'Minha corrida no RUNOVA',
        files: [file],
      });
      return 'shared';
    } catch {
      // Usuário cancelou ou fallback para download
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
