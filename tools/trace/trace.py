"""
Line-art tracer: light lines on a dark background -> long polylines (JSON).

  python tools/trace/trace.py IN.jpg OUT.json [--debug DEBUG.png] [--mask MASK.png --mask-scale 0.5]

Steps: threshold, Zhang-Suen thinning (numpy), skeleton graph (endpoints, junction clusters), spur pruning,
contraction of short junction-to-junction edges (two Y junctions of a shallow X become one crossing), then
chaining that continues STRAIGHT through junctions (branches paired by smallest turning angle), so a line that
crosses another stays one polyline. Chains are smoothed and resampled. Output (image pixels, y down):

  { "width": W, "height": H, "chains": [ { "closed": bool, "points": [[x, y], ...] }, ... ] }

Only numpy and Pillow are needed. Contains no image data; it reads whatever frame it is given.
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict

import numpy as np
from PIL import Image, ImageDraw, ImageFont

NB8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


# ------------------------------------------------------------------ image -> skeleton

def load_mask(path: str, threshold: int = 110) -> np.ndarray:
    g = np.asarray(Image.open(path).convert('L'), dtype=np.uint8)
    return g >= threshold


def zhang_suen(mask: np.ndarray) -> np.ndarray:
    img = mask.astype(np.uint8).copy()
    while True:
        changed = False
        for step in (0, 1):
            P = np.pad(img, 1)
            p2 = P[:-2, 1:-1]; p3 = P[:-2, 2:]; p4 = P[1:-1, 2:]; p5 = P[2:, 2:]
            p6 = P[2:, 1:-1]; p7 = P[2:, :-2]; p8 = P[1:-1, :-2]; p9 = P[:-2, :-2]
            seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
            A = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                c = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                c = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            m = (img == 1) & (B >= 2) & (B <= 6) & (A == 1) & c
            if m.any():
                img[m] = 0
                changed = True
        if not changed:
            return img.astype(bool)


def clean_staircase(sk: np.ndarray) -> np.ndarray:
    """Remove pixels that only make 4-connected corners redundant (keeps 8-connectivity)."""
    img = sk.astype(np.uint8).copy()
    # (dy, dx) of the two 4-neighbours that are set, and of the three opposite pixels that must be empty
    rules = [
        ((-1, 0), (0, 1), [(1, 0), (0, -1), (1, -1)]),
        ((0, 1), (1, 0), [(-1, 0), (0, -1), (-1, -1)]),
        ((1, 0), (0, -1), [(-1, 0), (0, 1), (-1, 1)]),
        ((0, -1), (-1, 0), [(1, 0), (0, 1), (1, 1)]),
    ]
    for _ in range(2):
        any_change = False
        for a, b, opp in rules:  # one rule at a time so a 2x2 block never loses all its pixels
            P = np.pad(img, 1)
            H, W = img.shape
            sh = lambda d: P[1 + d[0]:1 + d[0] + H, 1 + d[1]:1 + d[1] + W]
            red = (img == 1) & (sh(a) == 1) & (sh(b) == 1)
            for o in opp:
                red &= sh(o) == 0
            if red.any():
                img[red] = 0
                any_change = True
        if not any_change:
            break
    return img.astype(bool)


# ------------------------------------------------------------------ skeleton -> graph

class Graph:
    def __init__(self):
        self.nodes: dict[int, tuple[float, float]] = {}  # id -> (y, x)
        self.edges: dict[int, dict] = {}  # id -> {a, b, pts: [(y, x)...]}  pts run from node a to node b
        self._nid = 0
        self._eid = 0

    def add_node(self, pos):
        self._nid += 1
        self.nodes[self._nid] = pos
        return self._nid

    def add_edge(self, a, b, pts):
        self._eid += 1
        self.edges[self._eid] = {'a': a, 'b': b, 'pts': list(pts)}
        return self._eid

    def incident(self, n):
        out = []
        for eid, e in self.edges.items():
            if e['a'] == n:
                out.append((eid, 'a'))
            if e['b'] == n:
                out.append((eid, 'b'))
        return out

    def degree(self, n):
        return len(self.incident(n))


def edge_len(pts):
    p = np.asarray(pts, dtype=float)
    if len(p) < 2:
        return 0.0
    return float(np.sum(np.hypot(*np.diff(p, axis=0).T)))


def build_graph(sk: np.ndarray) -> Graph:
    H, W = sk.shape
    ys, xs = np.nonzero(sk)
    pix = set(zip(ys.tolist(), xs.tolist()))

    def nbrs(p):
        y, x = p
        for dy, dx in NB8:
            q = (y + dy, x + dx)
            if q in pix:
                yield q

    deg = {p: sum(1 for _ in nbrs(p)) for p in pix}
    special = {p for p, d in deg.items() if d != 2}
    # cluster special pixels (junction pixels touching each other) into nodes
    g = Graph()
    owner: dict[tuple, int] = {}
    for p in special:
        if p in owner:
            continue
        if deg[p] <= 1:
            owner[p] = g.add_node(p)
            continue
        stack = [p]
        comp = []
        owner[p] = -1
        while stack:
            c = stack.pop()
            comp.append(c)
            for q in nbrs(c):
                if q in special and q not in owner and deg[q] >= 3:
                    owner[q] = -1
                    stack.append(q)
        nid = g.add_node((float(np.mean([c[0] for c in comp])), float(np.mean([c[1] for c in comp]))))
        for c in comp:
            owner[c] = nid
    visited = set()
    seen_direct = set()

    def walk(start_node_pix, first):
        path = [start_node_pix, first]
        visited.add(first)
        prev, cur = start_node_pix, first
        start_owner = owner[start_node_pix]
        while True:
            if cur in owner:
                return path, owner[cur]
            cands = [q for q in nbrs(cur) if q != prev and q not in visited and q not in path[-3:]]
            node_c = [q for q in cands if q in owner and (owner[q] != start_owner or len(path) > 3)]
            if node_c:
                q = node_c[0]
                path.append(q)
                return path, owner[q]
            free = [q for q in cands if q not in owner]
            if not free:
                return path, None
            free.sort(key=lambda q: abs(q[0] - cur[0]) + abs(q[1] - cur[1]))
            nxt = free[0]
            visited.add(nxt)
            path.append(nxt)
            prev, cur = cur, nxt

    for p, nid in list(owner.items()):
        for q in nbrs(p):
            if q in owner:
                if owner[q] != nid:
                    key = (min(p, q), max(p, q))
                    if key not in seen_direct:
                        seen_direct.add(key)
                        g.add_edge(nid, owner[q], [p, q])
                continue
            if q in visited:
                continue
            path, end = walk(p, q)
            if end is None:
                end = g.add_node(path[-1])
                owner[path[-1]] = end
            g.add_edge(nid, end, path)
    # cycles with no special pixel
    for p in pix:
        if p in visited or p in owner:
            continue
        nid = g.add_node(p)
        owner[p] = nid
        q = next(nbrs(p), None)
        if q is None:
            continue
        path, end = walk(p, q)
        g.add_edge(nid, end if end is not None else nid, path)
    # drop isolated nodes
    for n in [n for n in g.nodes if g.degree(n) == 0]:
        del g.nodes[n]
    return g


def merge_deg2(g: Graph):
    changed = True
    while changed:
        changed = False
        for n in list(g.nodes):
            inc = g.incident(n)
            if len(inc) != 2 or inc[0][0] == inc[1][0]:
                continue
            (e1, s1), (e2, s2) = inc
            E1, E2 = g.edges[e1], g.edges[e2]
            p1 = E1['pts'] if s1 == 'b' else E1['pts'][::-1]  # ends at n
            p2 = E2['pts'] if s2 == 'a' else E2['pts'][::-1]  # starts at n
            a = E1['a'] if s1 == 'b' else E1['b']
            b = E2['b'] if s2 == 'a' else E2['a']
            del g.edges[e1], g.edges[e2], g.nodes[n]
            g.add_edge(a, b, p1 + p2[1:])
            changed = True
            break


def prune_spurs(g: Graph, spur: float):
    changed = True
    while changed:
        changed = False
        for eid, e in list(g.edges.items()):
            da, db = g.degree(e['a']), g.degree(e['b'])
            if e['a'] == e['b']:
                if edge_len(e['pts']) < spur:
                    del g.edges[eid]
                    changed = True
                continue
            if (da == 1 and db >= 3) or (db == 1 and da >= 3):
                if edge_len(e['pts']) < spur:
                    leaf = e['a'] if da == 1 else e['b']
                    del g.edges[eid]
                    del g.nodes[leaf]
                    changed = True
        if changed:
            merge_deg2(g)


def contract_short(g: Graph, maxlen: float):
    changed = True
    while changed:
        changed = False
        for eid, e in list(g.edges.items()):
            a, b = e['a'], e['b']
            if a == b or g.degree(a) < 3 or g.degree(b) < 3:
                continue
            if edge_len(e['pts']) >= maxlen:
                continue
            ya, xa = g.nodes[a]
            yb, xb = g.nodes[b]
            g.nodes[a] = ((ya + yb) / 2, (xa + xb) / 2)
            del g.edges[eid]
            for e2 in g.edges.values():
                if e2['a'] == b:
                    e2['a'] = a
                if e2['b'] == b:
                    e2['b'] = a
            del g.nodes[b]
            changed = True
            break


# ------------------------------------------------------------------ straight-through chaining

def branch_dir(g: Graph, eid: int, side: str, reach: float = 28.0):
    pts = g.edges[eid]['pts']
    seq = pts if side == 'a' else pts[::-1]
    node = g.nodes[g.edges[eid][side]]
    acc = 0.0
    target = seq[-1]
    for i in range(1, len(seq)):
        acc += math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1])
        if acc >= reach:
            target = seq[i]
            break
    v = (target[0] - node[0], target[1] - node[1])
    n = math.hypot(*v) or 1.0
    return (v[0] / n, v[1] / n)


def pair_junctions(g: Graph):
    """Map (edge, side) -> (edge, side) continuing straight through each junction."""
    link = {}
    for n in g.nodes:
        inc = g.incident(n)
        if len(inc) < 2:
            continue
        if len(inc) == 2:
            link[inc[0]] = inc[1]
            link[inc[1]] = inc[0]
            continue
        dirs = {k: branch_dir(g, *k) for k in inc}

        def bend(x, y):  # 0 = perfectly straight through
            dx, dy = dirs[x], dirs[y]
            return 1.0 + (dx[0] * dy[0] + dx[1] * dy[1])

        free = list(inc)
        cands = sorted(((bend(x, y), i, j) for i, x in enumerate(free) for j, y in enumerate(free) if i < j))
        if len(inc) == 4:
            best = None
            a = free[0]
            for k in (1, 2, 3):
                rest = [free[m] for m in (1, 2, 3) if m != k]
                c = bend(a, free[k]) + bend(rest[0], rest[1])
                if best is None or c < best[0]:
                    best = (c, [(a, free[k]), (rest[0], rest[1])])
            for x, y in best[1]:
                link[x] = y
                link[y] = x
            continue
        used = set()
        for c, i, j in cands:
            if i in used or j in used or c > 1.2:  # no pairing that turns more than ~100 degrees
                continue
            used.update((i, j))
            link[free[i]] = free[j]
            link[free[j]] = free[i]
    return link


def make_chains(g: Graph):
    link = pair_junctions(g)
    used = set()
    chains = []

    def follow(eid, side):
        """Walk from edge eid entering at `side` end."""
        pts = []
        cur = (eid, side)
        closed = False
        while True:
            e, s = cur
            if e in used:
                closed = True
                break
            used.add(e)
            seg = g.edges[e]['pts'] if s == 'a' else g.edges[e]['pts'][::-1]
            pts.extend(seg if not pts else seg[1:])
            other = 'b' if s == 'a' else 'a'
            nxt = link.get((e, other))
            if nxt is None:
                break
            cur = nxt
        return pts, closed

    # start from ends that have no continuation
    starts = [(eid, s) for eid in g.edges for s in ('a', 'b') if (eid, s) not in link]
    for eid, s in starts:
        if eid in used:
            continue
        pts, _ = follow(eid, s)
        chains.append({'closed': False, 'pts': pts})
    for eid in list(g.edges):
        if eid in used:
            continue
        pts, closed = follow(eid, 'a')
        chains.append({'closed': True, 'pts': pts})
    return chains


# ------------------------------------------------------------------ smoothing, resampling

def smooth_resample(pts, closed, spacing=3.0, window=4):
    p = np.asarray([(x, y) for (y, x) in pts], dtype=float)
    if len(p) < 3:
        return p.tolist()
    if closed and np.hypot(*(p[0] - p[-1])) < 2.5:
        p = p[:-1]
    n = len(p)
    for _ in range(2):
        if closed:
            ext = np.concatenate([p[-window:], p, p[:window]])
            k = np.ones(2 * window + 1) / (2 * window + 1)
            p = np.stack([np.convolve(ext[:, i], k, mode='valid') for i in range(2)], axis=1)
        else:
            q = p.copy()
            for i in range(1, n - 1):
                w = min(window, i, n - 1 - i)
                q[i] = p[i - w:i + w + 1].mean(axis=0)
            p = q
    if closed:
        p = np.concatenate([p, p[:1]])
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    total = d[-1]
    if total < spacing:
        return p.tolist()
    m = max(2, int(round(total / spacing)) + 1)
    t = np.linspace(0, total, m)
    out = np.stack([np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1])], axis=1)
    if closed:
        out = out[:-1]
    return [[round(float(x), 2), round(float(y), 2)] for x, y in out]


def trace(path, spur=22.0, contract=20.0, min_len=12.0):
    mask = load_mask(path)
    sk = clean_staircase(zhang_suen(mask))
    g = build_graph(sk)
    merge_deg2(g)
    prune_spurs(g, spur)
    contract_short(g, contract)
    merge_deg2(g)
    prune_spurs(g, spur)
    chains = []
    for c in make_chains(g):
        if edge_len(c['pts']) < min_len:
            continue
        chains.append({'closed': c['closed'], 'points': smooth_resample(c['pts'], c['closed'])})
    chains.sort(key=lambda c: -len(c['points']))
    return mask, sk, chains


def debug_image(shape, chains, out, scale=0.5):
    H, W = shape
    im = Image.new('RGB', (int(W * scale), int(H * scale)), (0, 0, 0))
    dr = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype('arial.ttf', 16)
    except OSError:
        font = ImageFont.load_default()
    for i, c in enumerate(chains):
        hue = (i * 0.618) % 1.0
        col = tuple(int(255 * v) for v in hsv(hue, 0.8, 1.0))
        pts = [(x * scale, y * scale) for x, y in c['points']]
        if c['closed']:
            pts = pts + pts[:1]
        dr.line(pts, fill=col, width=2)
        x0, y0 = pts[0]
        dr.ellipse((x0 - 4, y0 - 4, x0 + 4, y0 + 4), outline=col)
        mx, my = pts[len(pts) // 2]
        dr.text((mx + 4, my - 8), str(i), fill=col, font=font)
    im.save(out)


def hsv(h, s, v):
    i = int(h * 6) % 6
    f = h * 6 - int(h * 6)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    return [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)][i]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('image')
    ap.add_argument('out')
    ap.add_argument('--debug')
    ap.add_argument('--mask')
    ap.add_argument('--mask-scale', type=float, default=0.5)
    a = ap.parse_args()
    mask, sk, chains = trace(a.image)
    H, W = mask.shape
    with open(a.out, 'w') as f:
        json.dump({'width': W, 'height': H, 'chains': chains}, f)
    if a.debug:
        debug_image(mask.shape, chains, a.debug)
    if a.mask:
        m = Image.fromarray((mask * 255).astype(np.uint8)).resize((int(W * a.mask_scale), int(H * a.mask_scale)), Image.BILINEAR)
        m.save(a.mask)
    print(f'{a.image}: {len(chains)} chains, lengths', [len(c['points']) for c in chains][:12])


if __name__ == '__main__':
    main()
