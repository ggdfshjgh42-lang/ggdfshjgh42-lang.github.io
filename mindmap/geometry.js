// Geometry in canvas coordinates. No timing or DOM dependencies.
const BoardGeometry = (() => {
  'use strict';
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function dragBox(a, b, square) {
    let dx = b.x - a.x, dy = b.y - a.y;
    if (square) {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (Math.sign(dx) || 1) * size;
      dy = (Math.sign(dy) || 1) * size;
    }
    return { x: a.x + dx / 2, y: a.y + dy / 2, w: Math.abs(dx), h: Math.abs(dy) };
  }

  // Sample equal distances along the stroke so pauses and different input rates
  // do not give a corner more weight than the rest of a side.
  function resample(points, length, count) {
    const samples = [points[0]];
    let used = 0;
    for (let i = 1; i < points.length && samples.length < count; i++) {
      const a = points[i - 1], b = points[i], size = dist(a, b);
      if (!size) continue;
      while (samples.length < count && length * samples.length / count <= used + size) {
        const t = (length * samples.length / count - used) / size;
        samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      used += size;
    }
    return samples;
  }

  function recognize(points, scale) {
    if (points.length < 2) return null;
    const start = points[0], end = points[points.length - 1];
    let left = start.x, right = left, top = start.y, bottom = top, length = 0;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
      length += dist(points[i - 1], p);
    }
    const gap = dist(start, end);
    if (gap * scale > 24 && length < gap * 1.18) {
      const dx = end.x - start.x, dy = end.y - start.y;
      const tolerance = Math.max(3.5 / scale, gap * .047);
      if (points.every(p => Math.abs(dx * (p.y - start.y) - dy * (p.x - start.x)) <= tolerance * gap)) {
        const a = { ...start }, b = { ...end };
        if (Math.abs(dy) < gap * .085) a.y = b.y = (start.y + end.y) / 2;
        if (Math.abs(dx) < gap * .085) a.x = b.x = (start.x + end.x) / 2;
        return { kind: 'line', a, b };
      }
    }
    const w = right - left, h = bottom - top, short = Math.min(w, h);
    if (short * scale < 20 || gap > Math.max(9 / scale, short * .34) || length > 2.6 * (w + h)) return null;
    const x = (right + left) / 2, y = (top + bottom) / 2;
    const samples = resample(points, length, 72);
    let rectError = 0, ovalError = 0, area = 0;
    let prev = samples[samples.length - 1];
    for (const p of samples) {
      const u = Math.abs(p.x - x) * 2 / w, v = Math.abs(p.y - y) * 2 / h;
      rectError += 1 - Math.max(u, v);
      ovalError += Math.abs(1 - Math.hypot(u, v));
      area += (prev.x - x) * (p.y - y) - (prev.y - y) * (p.x - x);
      prev = p;
    }
    const coverage = Math.abs(area) / (2 * w * h);
    if (coverage < .58 || coverage > 1.02) return null;
    if (rectError < ovalError && rectError / samples.length < .125 && coverage > .78) {
      return { kind: 'rect', x, y, w, h };
    }
    if (ovalError / samples.length < .13) {
      const round = Math.abs(w - h) < short * .15;
      return { kind: 'ellipse', x, y, w: round ? (w + h) / 2 : w, h: round ? (w + h) / 2 : h };
    }
    return null;
  }
  return { dragBox, recognize };
})();
