const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const THREE = require("../js/vendor/three.min.js");
const {
  createTrackGeometry,
  findForwardGateCrossing,
  findCornerCurbSegments,
  resolveLapCrossing
} = require("../js/track-geometry.js");

const trackContext = { window: {} };
const trackConfigPath = path.join(__dirname, "..", "js", "tracks", "mountain-pass.js");
vm.runInNewContext(fs.readFileSync(trackConfigPath, "utf8"), trackContext);

const track = trackContext.window.RALLY_TRACK;
const { curve, trackLength, samples, spacing } = createTrackGeometry(track, THREE, 1.5);
const tangentAt = distance => {
  const wrapped = ((distance % trackLength) + trackLength) % trackLength;
  return curve.getTangentAt(wrapped / trackLength).normalize();
};
const curbSegments = findCornerCurbSegments(samples, trackLength, spacing, tangentAt, {
  curbWidth: 0.66,
  taperLength: 2
});
const segmentByIndexAndSide = new Map(curbSegments.map(segment => [
  `${segment.index}:${segment.side}`,
  segment
]));

function hasCurbAt(distance, side) {
  const index = Math.floor(distance / spacing);
  return segmentByIndexAndSide.has(`${index}:${side}`);
}

test("extends the first corner's curb through its exit", () => {
  assert.equal(hasCurbAt(170, -1), true);
});

test("starts the fourth corner's curb before the chicane", () => {
  assert.equal(hasCurbAt(350, -1), true);
  assert.equal(hasCurbAt(400, 1), true);
  assert.equal(hasCurbAt(400, -1), false);
});

test("fills the short same-side gap in the long bend", () => {
  assert.equal(hasCurbAt(477, -1), true);
});

test("tapers both ends to triangular tips over two metres", () => {
  const starts = curbSegments.filter(segment => segment.startWidth === 0 && segment.endWidth > 0);
  const ends = curbSegments.filter(segment => segment.endWidth === 0 && segment.startWidth > 0);
  const expectedFirstStepWidth = 0.66 * spacing / 2;
  assert.ok(starts.some(segment => Math.abs(segment.endWidth - expectedFirstStepWidth) < 1e-8));
  assert.ok(ends.some(segment => Math.abs(segment.startWidth - expectedFirstStepWidth) < 1e-8));
});

test("detects only a forward pass through the finite finish gate", () => {
  const center = { x: 0, z: 0 };
  const tangent = { x: 0, z: 1 };
  const crossing = findForwardGateCrossing(
    { x: 1, z: -3 },
    { x: 1, z: 5 },
    center,
    tangent,
    6
  );
  assert.deepEqual(crossing, { fraction: 0.375, lateralOffset: 1 });
  assert.equal(findForwardGateCrossing({ x: 1, z: 3 }, { x: 1, z: -3 }, center, tangent, 6), null);
  assert.equal(findForwardGateCrossing({ x: 7, z: -3 }, { x: 7, z: 3 }, center, tangent, 6), null);
});

test("invalid dirt crossings reset the split and do not contaminate the next lap", () => {
  const invalid = resolveLapCrossing({
    lapStartedAt: 10,
    crossingTime: 42,
    onRoad: false,
    blockedByWall: false,
    headingDot: 1
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.lapTime, null);
  assert.equal(invalid.nextLapStartedAt, 42);
  assert.equal(invalid.warning, "VUELTA INVALIDADA · LÍMITES DE PISTA");

  const nextLap = resolveLapCrossing({
    lapStartedAt: invalid.nextLapStartedAt,
    crossingTime: 66,
    onRoad: true,
    blockedByWall: false,
    headingDot: 1
  });
  assert.equal(nextLap.valid, true);
  assert.equal(nextLap.lapTime, 24);
});

test("wall and bad-heading crossings remain invalid", () => {
  const crossing = { lapStartedAt: 1, crossingTime: 5, onRoad: true };
  assert.equal(resolveLapCrossing({ ...crossing, blockedByWall: true, headingDot: 1 }).warning, "VUELTA INVALIDADA · MURO");
  assert.equal(resolveLapCrossing({ ...crossing, blockedByWall: false, headingDot: 0.4 }).warning, "VUELTA INVALIDADA · SENTIDO");
});
