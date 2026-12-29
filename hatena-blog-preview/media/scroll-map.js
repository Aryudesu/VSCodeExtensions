'use strict';
// Shared by the webview and Node regression tests. All offsets are measured
// in the scroll container's content coordinate system (not viewport pixels).
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HatenaScrollMap = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
  function buildScrollMap(ranges, lineCount, articleBottom) {
    lineCount = Math.max(1, Math.floor(lineCount) || 1);
    const byLine = new Map();
    const put = (line, y, priority) => {
      if (!Number.isFinite(line) || !Number.isFinite(y) || line < 0 || line > lineCount) return;
      const prev = byLine.get(line);
      // A real line start outranks an inferred range end or a container.
      if (!prev || priority > prev.priority || (priority === prev.priority && y < prev.y)) {
        byLine.set(line, {line, y: Math.max(0, y), priority});
      }
    };
    for (const r of ranges) {
      put(r.start, r.top, r.priority ?? 2);
      if (r.end > r.start) put(Math.min(lineCount, r.end + 1), r.bottom, 0);
    }
    if (!byLine.has(0)) put(0, 0, 0);
    if (!byLine.has(lineCount)) put(lineCount, articleBottom, -1);
    let last = 0;
    const points = [...byLine.values()].sort((a,b)=>a.line-b.line).map(p=>{
      // Nested/overlapping DOM rectangles can go backwards. Keep a
      // non-decreasing map so forward and reverse interpolation agree.
      last = Math.max(last, p.y);
      return {line:p.line, y:last};
    });
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const offsetAt = line => {
      line = clamp(Number.isFinite(line)?line:0, 0, lineCount);
      if (line <= points[0].line) return points[0].y;
      let lo=0, hi=points.length-1;
      while (hi-lo>1) {
        const m=(lo+hi)>>1;
        if (points[m].line<=line) lo=m; else hi=m;
      }
      const a=points[lo], b=points[hi];
      return a.y+(b.y-a.y)*(line-a.line)/(b.line-a.line);
    };
    const rawLineAt = y => {
      y = Number.isFinite(y)?y:0;
      if (y < points[0].y) return 0;
      if (y >= points.at(-1).y) return lineCount;
      let lo=0, hi=points.length-1;
      while (hi-lo>1) {
        const m=(lo+hi)>>1;
        if (points[m].y<=y) lo=m; else hi=m;
      }
      const a=points[lo], b=points[hi];
      const line = a.line+(b.line-a.line)*(y-a.y)/(b.y-a.y);
      return clamp(line, 0, lineCount);
    };
    // Preserve the article header's scroll position across rerenders as well.
    const lineAt = y => clamp(rawLineAt(y),0,lineCount-1);
    const anchorAt = y => {
      if (points[0].y>0 && y<points[0].y) return {line:0, headerRatio:clamp(y/points[0].y,0,1)};
      if (y>points.at(-1).y) return {line:lineCount, tailOffset:y-points.at(-1).y};
      return {line:rawLineAt(y)};
    };
    const offsetForAnchor = anchor => Number.isFinite(anchor.headerRatio)
      ? points[0].y*clamp(anchor.headerRatio,0,1)
      : offsetAt(anchor.line)+(Number.isFinite(anchor.tailOffset)?anchor.tailOffset:0);
    return {points, offsetAt, lineAt, anchorAt, offsetForAnchor};
  }
  return {buildScrollMap};
});
