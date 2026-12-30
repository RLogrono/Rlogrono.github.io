(function (root, factory) {
  const geometry = factory();
  if (typeof module === "object" && module.exports) module.exports = geometry;
  else root.RallyTrackGeometry = geometry;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  "use strict";

  function createTrackGeometry(track, THREE, sampleStep) {
    const scale = track.courseScale || 1;
    const points = track.points.map(([x, z]) => new THREE.Vector3(x * scale, 0, z * scale));
    const curve = new THREE.CatmullRomCurve3(points, true, "catmullrom", 0.5);
    const trackLength = curve.getLength();
    const count = Math.max(100, Math.ceil(trackLength / sampleStep));
    const samples = curve.getSpacedPoints(count).slice(0, count);

    return {
      curve,
      trackLength,
      samples,
      spacing: trackLength / samples.length
    };
  }

  function findForwardGateCrossing(previousPosition, currentPosition, gateCenter, gateTangent, gateHalfWidth) {
    const beforeX = previousPosition.x - gateCenter.x;
    const beforeZ = previousPosition.z - gateCenter.z;
    const afterX = currentPosition.x - gateCenter.x;
    const afterZ = currentPosition.z - gateCenter.z;
    const beforeDistance = beforeX * gateTangent.x + beforeZ * gateTangent.z;
    const afterDistance = afterX * gateTangent.x + afterZ * gateTangent.z;
    const distanceChange = afterDistance - beforeDistance;
    const epsilon = 1e-6;

    if (beforeDistance > epsilon || afterDistance <= epsilon || distanceChange <= epsilon) return null;

    const fraction = clampValue(-beforeDistance / distanceChange);
    const crossingX = previousPosition.x + (currentPosition.x - previousPosition.x) * fraction;
    const crossingZ = previousPosition.z + (currentPosition.z - previousPosition.z) * fraction;
    const normalX = gateTangent.z;
    const normalZ = -gateTangent.x;
    const lateralOffset = (crossingX - gateCenter.x) * normalX
      + (crossingZ - gateCenter.z) * normalZ;

    if (Math.abs(lateralOffset) > gateHalfWidth) return null;
    return { fraction, lateralOffset };
  }

  function createCheckpointDistances(trackLength, checkpointCount = 20) {
    if (!Number.isFinite(trackLength) || trackLength <= 0) {
      throw new RangeError("La longitud del circuito debe ser positiva.");
    }
    if (!Number.isInteger(checkpointCount) || checkpointCount < 2) {
      throw new RangeError("El circuito debe tener al menos dos checkpoints.");
    }

    return Array.from({ length: checkpointCount }, (_, index) => trackLength * index / checkpointCount);
  }

  function advanceCheckpoint(nextCheckpointIndex, crossedCheckpointIndex, checkpointCount) {
    if (nextCheckpointIndex !== crossedCheckpointIndex) {
      return { nextCheckpointIndex, lapComplete: false };
    }
    if (crossedCheckpointIndex === 0) {
      return { nextCheckpointIndex: 1, lapComplete: true };
    }
    return {
      nextCheckpointIndex: crossedCheckpointIndex + 1 < checkpointCount ? crossedCheckpointIndex + 1 : 0,
      lapComplete: false
    };
  }

  function clampValue(value) {
    return Math.max(0, Math.min(1, value));
  }

  function resolveLapCrossing({ lapStartedAt, crossingTime, blockedByWall, headingDot, checkpointsComplete = true }) {
    const warning = blockedByWall
      ? "VUELTA INVALIDADA · MURO"
      : headingDot <= 0.5
        ? "VUELTA INVALIDADA · SENTIDO"
        : !checkpointsComplete
          ? "VUELTA NO VÁLIDA · FALTAN CHECKPOINTS"
          : null;

    return {
      valid: warning === null,
      lapTime: warning === null ? crossingTime - lapStartedAt : null,
      nextLapStartedAt: crossingTime,
      warning
    };
  }

  function findCornerCurbSegments(samples, trackLength, spacing, tangentAt, options = {}) {
    const minCurvature = 0.025;
    const minTurnAngle = 0.32;
    const curvatureWindow = 4.5;
    const smoothingRadius = 2;
    const curbHalfLength = 12;
    const previewLength = 20;
    const peakExitRatio = 0.72;
    const curbWidth = options.curbWidth ?? 0.66;
    const taperLength = options.taperLength ?? 2;
    const maxCornerGap = curvatureWindow * 2;
    const count = samples.length;
    const curvature = new Array(count);
    const smoothedCurvature = new Array(count);

    for (let i = 0; i < count; i++) {
      const distance = i * spacing;
      const before = tangentAt(distance - curvatureWindow);
      const after = tangentAt(distance + curvatureWindow);
      const cross = before.z * after.x - before.x * after.z;
      const dot = before.x * after.x + before.z * after.z;
      curvature[i] = Math.atan2(cross, dot) / (curvatureWindow * 2);
    }

    for (let i = 0; i < count; i++) {
      let total = 0;
      let samplesInWindow = 0;
      for (let offset = -smoothingRadius; offset <= smoothingRadius; offset++) {
        total += curvature[(i + offset + count) % count];
        samplesInWindow++;
      }
      smoothedCurvature[i] = total / samplesInWindow;
    }

    const isCornerSample = index => Math.abs(smoothedCurvature[index]) >= minCurvature;

    let startIndex = -1;
    for (let i = 0; i < count; i++) {
      const previousIndex = (i + count - 1) % count;
      if (isCornerSample(i)
        && (!isCornerSample(previousIndex)
          || Math.sign(smoothedCurvature[previousIndex]) !== Math.sign(smoothedCurvature[i]))) {
        startIndex = i;
        break;
      }
    }
    if (startIndex < 0) {
      if (!isCornerSample(0)) return [];
      startIndex = 0;
    }

    const cornerRuns = [];
    let cornerIndices = [];
    let cornerSign = 0;
    let cornerStartDistance = 0;
    const finishCorner = () => {
      if (cornerIndices.length) {
        const totalTurn = cornerIndices.reduce(
          (sum, index) => sum + Math.abs(smoothedCurvature[index]) * spacing,
          0
        );
        cornerRuns.push({
          sign: cornerSign,
          indices: cornerIndices,
          startDistance: cornerStartDistance,
          endDistance: (cornerStartDistance + (cornerIndices.length - 1) * spacing) + spacing,
          totalTurn
        });
      }
      cornerIndices = [];
      cornerSign = 0;
    };

    for (let offset = 0; offset < count; offset++) {
      const index = (startIndex + offset) % count;
      if (!isCornerSample(index)) {
        finishCorner();
        continue;
      }

      const sign = Math.sign(smoothedCurvature[index]);
      if (cornerIndices.length && sign !== cornerSign) finishCorner();
      if (!cornerIndices.length) cornerStartDistance = (startIndex + offset) * spacing;
      cornerSign = sign;
      cornerIndices.push(index);
    }
    finishCorner();

    const groupedCorners = [];
    for (const corner of cornerRuns) {
      const previous = groupedCorners[groupedCorners.length - 1];
      const gap = previous ? corner.startDistance - previous.endDistance : Infinity;
      if (previous && previous.sign === corner.sign && gap <= maxCornerGap) {
        previous.runs.push(corner);
        previous.endDistance = corner.endDistance;
      } else {
        groupedCorners.push({
          sign: corner.sign,
          startDistance: corner.startDistance,
          endDistance: corner.endDistance,
          runs: [corner]
        });
      }
    }

    const curbSpans = [];
    const addCurbSpan = (startDistance, endDistance, side, cornerId) => {
      if (endDistance > startDistance) {
        curbSpans.push({ startDistance, endDistance, side, cornerId });
      }
    };

    groupedCorners.forEach((corner, cornerId) => {
      const eligibleRuns = corner.runs.filter(run => run.totalTurn >= minTurnAngle);
      if (!eligibleRuns.length) return;

      const nextCorner = groupedCorners[(cornerId + 1) % groupedCorners.length];
      let nextStartDistance = nextCorner.startDistance;
      while (nextStartDistance <= corner.endDistance) nextStartDistance += trackLength;
      const leadsIntoChicane = corner.endDistance - corner.startDistance >= 30
        && nextCorner.sign !== corner.sign
        && nextStartDistance - corner.endDistance <= 12;

      eligibleRuns.forEach((run, runIndex) => {
        const peakIndex = run.indices.reduce(
          (peak, index) => Math.abs(smoothedCurvature[index]) > Math.abs(smoothedCurvature[peak]) ? index : peak,
          run.indices[0]
        );
        const peakDistance = (run.startDistance / spacing
          + run.indices.indexOf(peakIndex)) * spacing;
        const isLastRun = runIndex === eligibleRuns.length - 1;
        const insideStart = leadsIntoChicane && runIndex === 0
          ? corner.startDistance
          : peakDistance - curbHalfLength;
        const insideEnd = isLastRun
          ? Math.max(peakDistance + curbHalfLength, corner.endDistance)
          : peakDistance + curbHalfLength;
        addCurbSpan(insideStart, insideEnd, corner.sign, cornerId);

        if (!isLastRun) return;
        const exitIndex = run.indices[run.indices.length - 1];
        const peakCurvature = Math.abs(smoothedCurvature[peakIndex]);
        const exitCurvature = Math.abs(smoothedCurvature[exitIndex]);
        const previewSteps = Math.ceil(previewLength / spacing);
        let opensIntoClearTrack = true;
        for (let offset = 1; offset <= previewSteps; offset++) {
          const nextIndex = (exitIndex + offset) % count;
          if (Math.abs(smoothedCurvature[nextIndex]) >= minCurvature * 0.8) {
            opensIntoClearTrack = false;
            break;
          }
        }

        if (exitCurvature <= peakCurvature * peakExitRatio && opensIntoClearTrack) {
          const exitDistance = (run.startDistance / spacing
            + run.indices.length - 1) * spacing;
          addCurbSpan(exitDistance - spacing * 2, exitDistance + 16, -corner.sign, cornerId);
        }
      });
    });

    const mergedSpans = [];
    for (const span of curbSpans.sort((a, b) => a.side - b.side || a.startDistance - b.startDistance)) {
      const previous = mergedSpans[mergedSpans.length - 1];
      if (previous
        && previous.cornerId === span.cornerId
        && previous.side === span.side
        && span.startDistance <= previous.endDistance + maxCornerGap) {
        previous.endDistance = Math.max(previous.endDistance, span.endDistance);
      } else {
        mergedSpans.push({ ...span });
      }
    }

    const segments = new Map();
    for (const span of mergedSpans) {
      const firstStep = Math.ceil(span.startDistance / spacing);
      const lastStep = Math.floor(span.endDistance / spacing);
      const alignedStart = firstStep * spacing;
      const alignedEnd = lastStep * spacing;
      if (lastStep <= firstStep) continue;

      const widthAt = distance => curbWidth * Math.min(
        1,
        Math.max(0, (distance - alignedStart) / taperLength),
        Math.max(0, (alignedEnd - distance) / taperLength)
      );
      for (let step = firstStep; step < lastStep; step++) {
        const index = ((step % count) + count) % count;
        const startWidth = widthAt(step * spacing);
        const endWidth = widthAt((step + 1) * spacing);
        if (startWidth <= 0 && endWidth <= 0) continue;

        const key = `${index}:${span.side}`;
        const existing = segments.get(key);
        if (existing) {
          existing.startWidth = Math.max(existing.startWidth, startWidth);
          existing.endWidth = Math.max(existing.endWidth, endWidth);
        } else {
          segments.set(key, { index, side: span.side, startWidth, endWidth });
        }
      }
    }

    return [...segments.values()];
  }

  return Object.freeze({
    createTrackGeometry,
    findForwardGateCrossing,
    createCheckpointDistances,
    advanceCheckpoint,
    findCornerCurbSegments,
    resolveLapCrossing
  });
});
