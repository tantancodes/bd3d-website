// Accuracy of BD3D along-surface lengths (lib/scene/surface.ts drapeSegment).
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { readFileSync, writeFileSync } from 'node:fs';
const REPO = process.env.REPO ?? new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const S = await import(REPO + '/lib/scene/surface.ts');
const { drapeSegment, pathLength, DRAPE_STEP } = S;
(THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const V = THREE.Vector3;

// seeded RNG
let seed = 42; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// Same rule as CoffinScene.tsx, with the sample step as a parameter for the sweep.
function drapeWithStep(a: any, b: any, project: any, step: number) {
  const chord = a.position.distanceTo(b.position);
  const samples = Math.min(64, Math.max(1, Math.ceil(chord / step)));
  const out: any[] = [];
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const p = a.position.clone().lerp(b.position, t);
    const n = a.normal.clone().lerp(b.normal, t).normalize();
    out.push(project(p, n) ?? p);
  }
  out.push(b.position.clone());
  return out;
}
function makeProjector(cast: (o: any, d: any, far: number) => any[], chordLen: number, stats: { rays: number; miss: number }) {
  const depth = Math.max(0.05, chordLen * 0.6);
  return (point: any, normal: any) => {
    stats.rays++;
    const o = new V(point.x, point.y, point.z).addScaledVector(new V(normal.x, normal.y, normal.z), depth);
    const hits = cast(o, new V(-normal.x, -normal.y, -normal.z), depth * 2);
    let best: any = null, dist = Infinity;
    for (const h of hits) { const d = h.distanceTo(point); if (d < dist) { best = h; dist = d; } }
    if (!best) stats.miss++;
    return best;
  };
}
const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const summarize = (errs: number[]) => ({ n: errs.length, meanAbsPct: +(mean(errs.map(Math.abs)) * 100).toFixed(3), medianAbsPct: +(quant(errs.map(Math.abs), 0.5) * 100).toFixed(3), p95AbsPct: +(quant(errs.map(Math.abs), 0.95) * 100).toFixed(3), maxAbsPct: +(Math.max(...errs.map(Math.abs)) * 100).toFixed(3), meanSignedPct: +(mean(errs) * 100).toFixed(3) });
const BANDS: [number, number][] = [[0.05, 0.2], [0.2, 0.5], [0.5, 1.0]];
const bandOf = (c: number) => BANDS.findIndex(([lo, hi]) => c >= lo && c < hi);

// ---------- 1. Analytic surfaces ----------
function sphereCast(R: number) {
  return (o: any, d: any, far: number) => { // unit d
    const b = o.dot(d), c = o.dot(o) - R * R, disc = b * b - c; if (disc < 0) return [];
    const out = []; for (const t of [-b - Math.sqrt(disc), -b + Math.sqrt(disc)]) if (t >= 0 && t <= far) out.push(o.clone().addScaledVector(d, t));
    return out;
  };
}
function cylCast(R: number) { // axis y
  return (o: any, d: any, far: number) => {
    const a = d.x * d.x + d.z * d.z; if (a < 1e-12) return [];
    const b = o.x * d.x + o.z * d.z, c = o.x * o.x + o.z * o.z - R * R, disc = b * b - a * c; if (disc < 0) return [];
    const out = []; for (const t of [(-b - Math.sqrt(disc)) / a, (-b + Math.sqrt(disc)) / a]) if (t >= 0 && t <= far) out.push(o.clone().addScaledVector(d, t));
    return out;
  };
}
function analytic(kind: 'sphere' | 'cylinder', R: number, N: number) {
  const cast = kind === 'sphere' ? sphereCast(R) : cylCast(R);
  const rows: any[] = []; const stats = { rays: 0, miss: 0 };
  while (rows.length < N) {
    let a: any, b: any, truth: number;
    if (kind === 'sphere') {
      const rp = () => { const v = new V(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1); return v.lengthSq() > 1 || v.lengthSq() < 1e-6 ? rp() : v.normalize(); };
      const na = rp(), nb = rp(); if (na.dot(nb) < 0) continue;
      a = { position: na.clone().multiplyScalar(R), normal: na }; b = { position: nb.clone().multiplyScalar(R), normal: nb };
      truth = R * Math.acos(Math.min(1, na.dot(nb)));
    } else {
      const ta = rand() * Math.PI * 2, dt = (rand() * 2 - 1) * Math.PI / 2, tb = ta + dt, ya = rand() * 2 - 1, yb = ya + (rand() * 2 - 1);
      const na = new V(Math.cos(ta), 0, Math.sin(ta)), nb = new V(Math.cos(tb), 0, Math.sin(tb));
      a = { position: new V(R * na.x, ya, R * na.z), normal: na }; b = { position: new V(R * nb.x, yb, R * nb.z), normal: nb };
      truth = Math.hypot(R * Math.abs(dt), yb - ya);
    }
    const chord = a.position.distanceTo(b.position); if (bandOf(chord) < 0) continue;
    const proj = makeProjector(cast, chord, stats);
    const L = pathLength([a.position, ...drapeSegment(a, b, proj)]);
    rows.push({ chord, truth, drape: L, err: (L - truth) / truth, chordErr: (chord - truth) / truth });
  }
  return { kind, R, ...summarize(rows.map(r => r.err)), chordErr: summarize(rows.map(r => r.chordErr)), byBand: BANDS.map((bd, i) => ({ band: bd, ...summarize(rows.filter(r => bandOf(r.chord) === i).map(r => r.err)) })), missRatePct: +(100 * stats.miss / stats.rays).toFixed(3) };
}

// ---------- 2. Meshes: reference geodesic via Steiner-point graph ----------
function weld(geom: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', geom.getAttribute('position').clone());
  g.computeBoundingBox(); const e = g.boundingBox!.getSize(new THREE.Vector3()); const sc = 4 / Math.max(e.x, e.y, e.z); const c = g.boundingBox!.getCenter(new THREE.Vector3()); g.translate(-c.x, -c.y, -c.z); g.scale(sc, sc, sc);
  const m = mergeVertices(g, +(process.env.WELD ?? 1e-6)); if (!m.index) throw new Error('no index'); return m;
}
function buildGraph(geom: THREE.BufferGeometry, K: number) {
  const pos = geom.getAttribute('position').array as Float32Array, idx = geom.index!.array as ArrayLike<number>;
  const nV = pos.length / 3, nF = idx.length / 3;
  const edgeId = new Map<string, number>(); const edges: [number, number][] = [];
  const fe = new Int32Array(nF * 3);
  for (let f = 0; f < nF; f++) for (let k = 0; k < 3; k++) {
    const u = idx[3 * f + k], v = idx[3 * f + (k + 1) % 3]; const key = u < v ? u + ',' + v : v + ',' + u;
    let e = edgeId.get(key); if (e === undefined) { e = edges.length; edges.push(u < v ? [u, v] : [v, u]); edgeId.set(key, e); } fe[3 * f + k] = e;
  }
  const nN = nV + edges.length * K; const P = new Float64Array(nN * 3); for (let i = 0; i < nV * 3; i++) P[i] = pos[i];
  edges.forEach(([u, v], e) => { for (let s = 1; s <= K; s++) { const t = s / (K + 1), n = nV + e * K + s - 1; for (let c = 0; c < 3; c++) P[3 * n + c] = pos[3 * u + c] * (1 - t) + pos[3 * v + c] * t; } });
  const faceNodes = (f: number) => { const ns = [idx[3 * f], idx[3 * f + 1], idx[3 * f + 2]]; for (let k = 0; k < 3; k++) for (let s = 0; s < K; s++) ns.push(nV + fe[3 * f + k] * K + s); return ns; };
  const per = 3 + 3 * K, pairs = per * (per - 1) / 2;
  const deg = new Int32Array(nN); for (let f = 0; f < nF; f++) for (const n of faceNodes(f)) deg[n] += per - 1;
  const off = new Int32Array(nN + 1); for (let i = 0; i < nN; i++) off[i + 1] = off[i] + deg[i];
  const adj = new Int32Array(off[nN]), w = new Float32Array(off[nN]), fill = off.slice(0, nN);
  const d3 = (a: number, b: number) => Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]);
  for (let f = 0; f < nF; f++) { const ns = faceNodes(f); for (let i = 0; i < per; i++) for (let j = i + 1; j < per; j++) { const a = ns[i], b = ns[j], d = d3(a, b); adj[fill[a]] = b; w[fill[a]++] = d; adj[fill[b]] = a; w[fill[b]++] = d; } }
  return { nN, P, off, adj, w, faceNodes, pairs };
}
function geodesic(G: any, pa: any, fa: number, pb: any, fb: number) {
  const { nN, P, off, adj, w, faceNodes } = G;
  const dist = new Float64Array(nN).fill(Infinity); const pred = new Int32Array(nN).fill(-1); let bestEnd = -1;
  const heap: number[] = [], hd: number[] = [];
  const push = (n: number, d: number) => { heap.push(n); hd.push(d); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= hd[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [hd[p], hd[i]] = [hd[i], hd[p]]; i = p; } };
  const pop = () => { const n = heap[0], d = hd[0]; const ln = heap.pop()!, ld = hd.pop()!; if (heap.length) { heap[0] = ln; hd[0] = ld; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && hd[l] < hd[m]) m = l; if (r < heap.length && hd[r] < hd[m]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [hd[m], hd[i]] = [hd[i], hd[m]]; i = m; } } return [n, d]; };
  const dp = (n: number, p: any) => Math.hypot(P[3 * n] - p.x, P[3 * n + 1] - p.y, P[3 * n + 2] - p.z);
  let best = fa === fb ? pa.distanceTo(pb) : Infinity; if (fa === fb) bestEnd = -2;
  const tgt = new Map<number, number>(); for (const n of faceNodes(fb)) tgt.set(n, dp(n, pb));
  for (const n of faceNodes(fa)) { const d = dp(n, pa); if (d < dist[n]) { dist[n] = d; push(n, d); } }
  while (heap.length) {
    const [n, d] = pop(); if (d > dist[n]) continue; if (d >= best) break;
    const t = tgt.get(n); if (t !== undefined && d + t < best) { best = d + t; bestEnd = n; }
    for (let i = off[n]; i < off[n + 1]; i++) { const m = adj[i], nd = d + w[i]; if (nd < dist[m]) { dist[m] = nd; pred[m] = n; push(m, nd); } }
  }
  const path: number[] = []; if (bestEnd >= 0) { for (let n = bestEnd; n !== -1; n = pred[n]) path.unshift(n); }
  return { d: best, path };
}

// Dense local reference: Steiner graph with K points per edge, built only over faces near the chord.
function makeLocal(geom: THREE.BufferGeometry, K: number) {
  const pos = geom.getAttribute('position').array as Float32Array, idx = geom.index!.array as ArrayLike<number>;
  const nF = idx.length / 3; const cen = new Float32Array(nF * 3); const rad = new Float32Array(nF);
  for (let f = 0; f < nF; f++) { let cx = 0, cy = 0, cz = 0; for (let k = 0; k < 3; k++) { const v = idx[3 * f + k]; cx += pos[3 * v]; cy += pos[3 * v + 1]; cz += pos[3 * v + 2]; } cx /= 3; cy /= 3; cz /= 3; cen[3 * f] = cx; cen[3 * f + 1] = cy; cen[3 * f + 2] = cz; let r = 0; for (let k = 0; k < 3; k++) { const v = idx[3 * f + k]; r = Math.max(r, Math.hypot(pos[3 * v] - cx, pos[3 * v + 1] - cy, pos[3 * v + 2] - cz)); } rad[f] = r; }
  return (pa: any, fa: number, pb: any, fb: number) => {
    const chord = pa.distanceTo(pb);
    let margin = chord * 0.35 + 0.05; let result = Infinity;
    for (let attempt = 0; attempt < 3; attempt++, margin *= 2) {
      const lim = chord + 2 * margin; // ellipse: |x-a|+|x-b| <= chord + 2*margin
      const faces: number[] = [];
      for (let f = 0; f < nF; f++) { const x = cen[3 * f], y = cen[3 * f + 1], z = cen[3 * f + 2]; const s = Math.hypot(x - pa.x, y - pa.y, z - pa.z) + Math.hypot(x - pb.x, y - pb.y, z - pb.z) - 2 * rad[f]; if (s <= lim || f === fa || f === fb) faces.push(f); }
      const nodeOf = new Map<string, number>(); const P: number[] = []; const EU: number[] = []; const EV: number[] = [];
      const node = (key: string, x: number, y: number, z: number, eu = -1, ev = -1) => { let n = nodeOf.get(key); if (n === undefined) { n = P.length / 3; P.push(x, y, z); EU.push(eu); EV.push(ev); nodeOf.set(key, n); } return n; };
      const fn: number[][] = [];
      for (const f of faces) {
        const vs = [idx[3 * f], idx[3 * f + 1], idx[3 * f + 2]]; const ns: number[] = [];
        for (const v of vs) ns.push(node('v' + v, pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]));
        for (let k = 0; k < 3; k++) { let u = vs[k], v = vs[(k + 1) % 3]; if (u > v) [u, v] = [v, u]; for (let s2 = 1; s2 <= K; s2++) { const t = s2 / (K + 1); ns.push(node('e' + u + ',' + v + ',' + s2, pos[3 * u] * (1 - t) + pos[3 * v] * t, pos[3 * u + 1] * (1 - t) + pos[3 * v + 1] * t, pos[3 * u + 2] * (1 - t) + pos[3 * v + 2] * t, u, v)); } }
        fn.push(ns);
      }
      const nN = P.length / 3; const deg = new Int32Array(nN); const per = 3 + 3 * K;
      for (const ns of fn) for (const n of ns) deg[n] += per - 1;
      const off = new Int32Array(nN + 1); for (let i = 0; i < nN; i++) off[i + 1] = off[i] + deg[i];
      const adj = new Int32Array(off[nN]), w = new Float32Array(off[nN]), fill = off.slice(0, nN);
      for (const ns of fn) for (let i = 0; i < per; i++) for (let j = i + 1; j < per; j++) { const a = ns[i], b = ns[j]; const d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]); adj[fill[a]] = b; w[fill[a]++] = d; adj[fill[b]] = a; w[fill[b]++] = d; }
      const G = { nN, P: Float64Array.from(P), off, adj, w, faceNodes: (f: number) => fn[faces.indexOf(f)] };
      const ia = faces.indexOf(fa), ib = faces.indexOf(fb);
      const Gf = { ...G, faceNodes: (f: number) => fn[f === fa ? ia : ib] };
      const g = geodesic(Gf, pa, fa, pb, fb); let d = g.d;
      if (g.path.length) {
        // Refine: slide every edge point along its edge to shorten the path (coordinate descent).
        const pts = [ [pa.x, pa.y, pa.z], ...g.path.map(n => [P[3*n], P[3*n+1], P[3*n+2]]), [pb.x, pb.y, pb.z] ];
        const ed = [ null, ...g.path.map(n => EU[n] >= 0 ? [EU[n], EV[n]] : null), null ];
        const dd = (a: number[], b: number[]) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
        for (let it = 0; it < 200; it++) {
          let moved = 0;
          for (let i = 1; i < pts.length - 1; i++) { const e = ed[i]; if (!e) continue;
            const U = [pos[3*e[0]], pos[3*e[0]+1], pos[3*e[0]+2]], W = [pos[3*e[1]], pos[3*e[1]+1], pos[3*e[1]+2]];
            const at = (t: number) => [U[0]+(W[0]-U[0])*t, U[1]+(W[1]-U[1])*t, U[2]+(W[2]-U[2])*t];
            const f = (t: number) => dd(pts[i-1], at(t)) + dd(at(t), pts[i+1]);
            let lo = 0, hi = 1; for (let k = 0; k < 60; k++) { const m1 = lo + (hi-lo)/3, m2 = hi - (hi-lo)/3; if (f(m1) < f(m2)) hi = m2; else lo = m1; }
            const np = at((lo+hi)/2); moved = Math.max(moved, dd(np, pts[i])); pts[i] = np; }
          if (moved < 1e-9) break;
        }
        let L = 0; for (let i = 1; i < pts.length; i++) L += dd(pts[i-1], pts[i]); d = Math.min(d, L);
      }
      // accept if path is comfortably inside the region (the region allows up to chord + 2*margin)
      result = d; if (d < chord + 1.5 * margin) break;
    }
    return result;
  };
}


function components(geom: THREE.BufferGeometry) {
  const idx = geom.index!.array as ArrayLike<number>; const nV = geom.getAttribute('position').count;
  const par = new Int32Array(nV).map((_, i) => i); const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let f = 0; f < idx.length / 3; f++) { const a = find(idx[3*f]), b = find(idx[3*f+1]), c = find(idx[3*f+2]); par[b] = a; par[find(c)] = a; }
  const faceComp = new Int32Array(idx.length / 3); for (let f = 0; f < faceComp.length; f++) faceComp[f] = find(idx[3*f]);
  const sizes = new Map<number, number>(); faceComp.forEach(c => sizes.set(c, (sizes.get(c) ?? 0) + 1));
  return { faceComp, count: sizes.size, largestShare: Math.max(...sizes.values()) / faceComp.length };
}


function boundaryMidpoints(geom: THREE.BufferGeometry) {
  const idx = geom.index!.array as ArrayLike<number>; const pos = geom.getAttribute('position').array as ArrayLike<number>;
  const cnt = new Map<string, number>();
  for (let f = 0; f < idx.length / 3; f++) for (let k = 0; k < 3; k++) { let u = idx[3*f+k], v = idx[3*f+(k+1)%3]; if (u > v) [u, v] = [v, u]; const key = u + ',' + v; cnt.set(key, (cnt.get(key) ?? 0) + 1); }
  const mids: number[] = []; for (const [key, c] of cnt) if (c === 1) { const [u, v] = key.split(',').map(Number); mids.push((pos[3*u]+pos[3*v])/2, (pos[3*u+1]+pos[3*v+1])/2, (pos[3*u+2]+pos[3*v+2])/2); }
  return Float64Array.from(mids);
}

function meshExperiment(name: string, geom: THREE.BufferGeometry, N: number, K: number, truthFn?: (a: any, b: any) => number) {
  geom.computeBoundingBox(); const box = geom.boundingBox!; const ext = box.getSize(new V()); const s = 4 / Math.max(ext.x, ext.y, ext.z); const c = box.getCenter(new V());
  geom.translate(-c.x, -c.y, -c.z); geom.scale(s, s, s); geom.computeBoundingSphere();
  (geom as any).computeBoundsTree();
  const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const rc = new THREE.Raycaster(); (rc as any).firstHitOnly = false;
  const cast = (o: any, d: any, far: number) => { rc.set(o, d); rc.near = 0; rc.far = far; return rc.intersectObject(mesh).map(h => h.point); };
  const CC = components(geom); const BM = boundaryMidpoints(geom); const t0 = Date.now(); const LOC = makeLocal(geom, K); const tGraph = Date.now() - t0;
  const R = geom.boundingSphere!.radius * 2; const rows: any[] = []; const stats = { rays: 0, miss: 0 };
  const sweepSteps = [0.005, 0.015, 0.05]; const sweep: Record<string, number[]> = {}; sweepSteps.forEach(x => sweep[x] = []);
  let tries = 0;
  while (rows.length < N && tries < N * 50) {
    tries++;
    const dir = new V(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    const u = new V().crossVectors(dir, Math.abs(dir.y) < 0.9 ? new V(0, 1, 0) : new V(1, 0, 0)).normalize(), v = new V().crossVectors(dir, u);
    const pick = (x: number, y: number) => {
      const o = u.clone().multiplyScalar(x).addScaledVector(v, y).addScaledVector(dir, -R);
      rc.set(o, dir); rc.near = 0; rc.far = 4 * R; (rc as any).firstHitOnly = true; const h = rc.intersectObject(mesh)[0]; (rc as any).firstHitOnly = false;
      if (!h?.face) return null; const n = h.face.normal.clone(); if (n.dot(dir) > 0) n.negate();
      return { position: h.point.clone(), normal: n, face: h.faceIndex! };
    };
    const x0 = (rand() * 2 - 1) * 2, y0 = (rand() * 2 - 1) * 2; const a = pick(x0, y0); if (!a) continue;
    const ang = rand() * Math.PI * 2, L = 0.05 + rand() * 0.95; const b = pick(x0 + L * Math.cos(ang), y0 + L * Math.sin(ang)); if (!b) continue;
    const chord = a.position.distanceTo(b.position); const band = bandOf(chord); if (band < 0) continue;
    if (rows.filter(r => r.band === band).length >= Math.ceil(N / 3)) continue;
    const truth = truthFn ? truthFn(a, b) : LOC(a.position, a.face, b.position, b.face);
    if (!isFinite(truth) || truth <= 0) continue;
    const ref = truthFn ? LOC(a.position, a.face, b.position, b.face) : NaN;
    const m0 = stats.miss, r0 = stats.rays; const proj = makeProjector(cast, chord, stats);
    const dpath = [a.position, ...drapeSegment(a, b, proj)]; const Ld = pathLength(dpath); let maxSeg = 0; for (let i = 1; i < dpath.length; i++) maxSeg = Math.max(maxSeg, dpath[i].distanceTo(dpath[i-1])); const nominal = chord / Math.min(64, Math.max(1, Math.ceil(chord / DRAPE_STEP)));
    const sw: any = {}; for (const st of sweepSteps) { const dummy = { rays: 0, miss: 0 }; sweep[st].push(sw[st] = (pathLength([a.position, ...drapeWithStep(a, b, makeProjector(cast, chord, dummy), st)]) - truth) / truth); }
    let minB = Infinity; for (const q of dpath) for (let i = 0; i < BM.length; i += 3) { const dd2 = (BM[i]-q.x)**2 + (BM[i+1]-q.y)**2 + (BM[i+2]-q.z)**2; if (dd2 < minB) minB = dd2; } minB = Math.sqrt(minB);
    rows.push({ sweep: sw, minBoundary: minB, sameComp: CC.faceComp[a.face] === CC.faceComp[b.face], normalDot: a.normal.dot(b.normal), jump: maxSeg / nominal, misses: stats.miss - m0, rays: stats.rays - r0, band, chord, truth, drape: Ld, err: (Ld - truth) / truth, chordErr: (chord - truth) / truth, refErr: truthFn ? (ref - truth) / truth : undefined });
  }
  const res: any = { model: name, triangles: geom.index!.count / 3, steinerPerEdge: K, graphMs: tGraph, ...summarize(rows.map(r => r.err)), chordErr: summarize(rows.map(r => r.chordErr)), byBand: BANDS.map((bd, i) => ({ band: bd, ...summarize(rows.filter(r => r.band === i).map(r => r.err)) })), missRatePct: +(100 * stats.miss / stats.rays).toFixed(3), stepSweep: Object.fromEntries(sweepSteps.map(st => [st, summarize(sweep[st])])), within1pct: +(100 * rows.filter(r => Math.abs(r.err) < 0.01).length / rows.length).toFixed(1), within2pct: +(100 * rows.filter(r => Math.abs(r.err) < 0.02).length / rows.length).toFixed(1) };
  if (truthFn) res.referenceErr = summarize(rows.map(r => r.refErr));
  res.rows = rows; res.components = CC.count; res.boundaryEdges = BM.length / 3; res.largestComponentShare = +CC.largestShare.toFixed(4);
  return res;
}

const mode = process.argv[2]; const N = +(process.argv[3] ?? 150); const K = +(process.argv[4] ?? 3);
let out: any;
if (mode === 'analytic') {
  out = { drapeStep: DRAPE_STEP, sphere: analytic('sphere', 0.5, 600), cylinder: analytic('cylinder', 0.5, 600) };
} else if (mode === 'icosphere') {
  // Calibrate the mesh reference on a polyhedral sphere (unit 4-wide after normalization => radius 2)
  const g = new THREE.IcosahedronGeometry(1, +(process.argv[5] ?? 40));
  const w = weld(g);
  out = meshExperiment('icosphere', w, N, K, (a: any, b: any) => { const R = 2; return R * Math.acos(Math.max(-1, Math.min(1, a.position.clone().normalize().dot(b.position.clone().normalize())))); });
} else {
  const objPath = `${REPO}/public/models/${mode}/${process.argv[5]}`;
  const grp = new OBJLoader().parse(readFileSync(objPath, 'utf8'));
  const geoms: THREE.BufferGeometry[] = []; grp.traverse((o: any) => { if (o.isMesh) { const g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.getAttribute('position')); geoms.push(g); } });
  const pos: number[] = []; for (const g of geoms) { const arr = g.getAttribute('position').array as any; for (let i = 0; i < arr.length; i++) pos.push(arr[i]); }
  const merged = new THREE.BufferGeometry(); merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out = meshExperiment(mode, weld(merged), N, K);
}
console.log(JSON.stringify(out));
