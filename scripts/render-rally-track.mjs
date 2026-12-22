import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { createTrackGeometry, findCornerCurbSegments } = require("../games/racing_v1/js/track-geometry.js");
const THREE = require("../games/racing_v1/js/vendor/three.min.js");
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultTrackPath = path.join(repositoryRoot, "games", "racing_v1", "js", "tracks", "mountain-pass.js");
const defaultOutputPath = path.join(repositoryRoot, "games", "racing_v1", "assets", "puerto-del-lobo.svg");
const [trackArgument, outputArgument] = process.argv.slice(2);
const trackPath = trackArgument ? path.resolve(trackArgument) : defaultTrackPath;
const outputPath = outputArgument ? path.resolve(outputArgument) : defaultOutputPath;

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;"
  })[character]);
}

function formatNumber(value) {
  return Number(value.toFixed(2)).toString();
}

function trackPoint(point) {
  return `${formatNumber(point.x)},${formatNumber(-point.z)}`;
}

function offsetPoint(point, tangent, offset) {
  return {
    x: point.x + tangent.z * offset,
    z: point.z - tangent.x * offset
  };
}

function makeRoutePath(samples) {
  return `M${samples.map(trackPoint).join(" L")} Z`;
}

function makeEdgePath(samples, tangentAt, offset) {
  const points = samples.map((point, index) =>
    trackPoint(offsetPoint(point, tangentAt(index), offset))
  );
  return `M${points.join(" L")} Z`;
}

function renderTrackSvg(track) {
  if (!Array.isArray(track.points) || track.points.length < 4 || !(track.roadWidth > 0)) {
    throw new Error("La configuración del circuito necesita al menos cuatro puntos y un ancho de pista válido.");
  }

  const { curve, trackLength, samples, spacing } = createTrackGeometry(track, THREE, 1.5);
  const tangentAt = distance => {
    const wrapped = ((distance % trackLength) + trackLength) % trackLength;
    return curve.getTangentAt(wrapped / trackLength).normalize();
  };
  const roadEdge = track.roadWidth / 2;
  const curbWidth = 0.66;
  const mapCurbWidth = Math.max(curbWidth, 0.9);
  const routePath = makeRoutePath(samples);
  const leftEdgePath = makeEdgePath(samples, index => tangentAt(index * spacing), roadEdge - 0.065);
  const rightEdgePath = makeEdgePath(samples, index => tangentAt(index * spacing), -roadEdge + 0.065);

  const curbSegments = findCornerCurbSegments(
    samples,
    trackLength,
    spacing,
    distance => tangentAt(distance),
    { curbWidth, taperLength: 2 }
  ).map(({ index, side, startWidth, endWidth }) => {
    const nextIndex = (index + 1) % samples.length;
    const start = samples[index];
    const end = samples[nextIndex];
    const startTangent = tangentAt(index * spacing);
    const endTangent = tangentAt(nextIndex * spacing);
    const mapScale = mapCurbWidth / curbWidth;
    const outerStart = offsetPoint(start, startTangent, side * roadEdge);
    const outerEnd = offsetPoint(end, endTangent, side * roadEdge);
    const innerStart = offsetPoint(start, startTangent, side * (roadEdge - startWidth * mapScale));
    const innerEnd = offsetPoint(end, endTangent, side * (roadEdge - endWidth * mapScale));
    return {
      color: index % 2 === 0 ? "red" : "light",
      points: [outerStart, outerEnd, innerEnd, innerStart].map(trackPoint).join(" ")
    };
  });
  const curbMarkup = curbSegments.map(segment => {
    const color = segment.color === "red" ? "#b95742" : "#e5ddc2";
    return `<polygon points="${segment.points}" fill="${color}"/>`;
  }).join("");

  const start = curve.getPointAt(0);
  const startTangent = tangentAt(0);
  const startNormal = { x: startTangent.z, z: -startTangent.x };
  const tileWidth = track.roadWidth / 12;
  const finishTiles = Array.from({ length: 12 }, (_, index) => {
    const from = -roadEdge + tileWidth * index;
    const to = from + tileWidth;
    const first = { x: start.x + startNormal.x * from, z: start.z + startNormal.z * from };
    const second = { x: start.x + startNormal.x * to, z: start.z + startNormal.z * to };
    const color = index % 2 === 0 ? "#e5ddc2" : "#242923";
    return `<path d="M${trackPoint(first)} L${trackPoint(second)}" stroke="${color}"/>`;
  }).join("\n    ");

  const startMapPoint = { x: start.x, y: -start.z };
  const markerLabelX = startMapPoint.x + 8;
  const markerLabelY = startMapPoint.y - 18;
  const markerLabelWidth = 46;
  const markerLabelHeight = 8;
  const finishMarkerMarkup = `
    <g aria-label="Punto de control 1: salida y meta">
      <path d="M${formatNumber(startMapPoint.x)},${formatNumber(startMapPoint.y)} L${formatNumber(markerLabelX)},${formatNumber(markerLabelY - markerLabelHeight / 2)}" fill="none" stroke="#d3f36b" stroke-width=".8"/>
      <circle cx="${formatNumber(startMapPoint.x)}" cy="${formatNumber(startMapPoint.y)}" r="3.2" fill="#d3f36b" stroke="#101510" stroke-width=".8"/>
      <text x="${formatNumber(startMapPoint.x)}" y="${formatNumber(startMapPoint.y + 1.15)}" text-anchor="middle" fill="#101510" font-family="monospace" font-size="3.4" font-weight="700">1</text>
      <rect x="${formatNumber(markerLabelX)}" y="${formatNumber(markerLabelY - markerLabelHeight)}" width="${markerLabelWidth}" height="${markerLabelHeight}" rx="1" fill="#101510" stroke="#d3f36b" stroke-width=".55"/>
      <text x="${formatNumber(markerLabelX + 2)}" y="${formatNumber(markerLabelY - 2.4)}" fill="#d3f36b" font-family="monospace" font-size="4.5" letter-spacing=".25">SALIDA / META</text>
    </g>`;

  const padding = roadEdge + 7;
  const xValues = [
    ...samples.map(point => point.x),
    markerLabelX,
    markerLabelX + markerLabelWidth
  ];
  const yValues = [
    ...samples.map(point => -point.z),
    markerLabelY - markerLabelHeight,
    markerLabelY
  ];
  const minX = Math.min(...xValues) - padding;
  const minY = Math.min(...yValues) - padding;
  const width = Math.max(...xValues) - Math.min(...xValues) + padding * 2;
  const height = Math.max(...yValues) - Math.min(...yValues) + padding * 2;
  const title = `${track.name} — vista cenital`;

  return {
    curbCount: curbSegments.length,
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${formatNumber(minX)} ${formatNumber(minY)} ${formatNumber(width)} ${formatNumber(height)}" role="img" aria-labelledby="track-title track-description">
  <title id="track-title">${escapeXml(title)}</title>
  <desc id="track-description">Trazado de ${escapeXml(track.name)} desde arriba, con calzada, bordes, pianos rojos y claros. El punto de control 1 marca la salida y meta; no hay checkpoints intermedios.</desc>
  <defs>
    <pattern id="map-grid" width="12" height="12" patternUnits="userSpaceOnUse">
      <path d="M12 0H0V12" fill="none" stroke="#ffffff" stroke-opacity=".025" stroke-width=".12"/>
    </pattern>
  </defs>
  <rect x="${formatNumber(minX)}" y="${formatNumber(minY)}" width="${formatNumber(width)}" height="${formatNumber(height)}" fill="#263321"/>
  <rect x="${formatNumber(minX)}" y="${formatNumber(minY)}" width="${formatNumber(width)}" height="${formatNumber(height)}" fill="url(#map-grid)"/>
  <path d="${routePath}" fill="none" stroke="#121613" stroke-width="${formatNumber(track.roadWidth + 10)}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${routePath}" fill="none" stroke="#9b8659" stroke-width="${formatNumber(track.roadWidth + 9.2)}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${routePath}" fill="none" stroke="#3b403c" stroke-width="${formatNumber(track.roadWidth)}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${leftEdgePath}" fill="none" stroke="#e5ddc2" stroke-opacity=".8" stroke-width=".13"/>
  <path d="${rightEdgePath}" fill="none" stroke="#e5ddc2" stroke-opacity=".8" stroke-width=".13"/>
  <g>${curbMarkup}</g>
  <g fill="none" stroke-width="${formatNumber(tileWidth)}" stroke-linecap="butt">
    ${finishTiles}
  </g>
  ${finishMarkerMarkup}
</svg>
`
  };
}

async function loadTrackConfiguration(filePath) {
  const source = await readFile(filePath, "utf8");
  const context = { window: {} };
  vm.runInNewContext(source, context, { filename: filePath });
  if (!context.window.RALLY_TRACK) throw new Error(`No se encontró window.RALLY_TRACK en ${filePath}.`);
  return context.window.RALLY_TRACK;
}

try {
  const track = await loadTrackConfiguration(trackPath);
  const { svg, curbCount } = renderTrackSvg(track);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, svg, "utf8");
  console.log(`SVG generado: ${path.relative(process.cwd(), outputPath)} (${curbCount} segmentos de piano).`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
