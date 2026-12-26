"""Protein surfaces for the Godot slice's molecular scale, drawn as a structural biologist would: thousands of residue-sized
beads packed into the molecule's domains, their joined surface meshed, and how deep each spot lies baked in.
The shapes follow the published outlines (a coronavirus spike trimer, an ACE2-like receptor, an antibody, a channel);
the beads are placed by chance, not read from a structure file.

Run: python3 scripts/build_godot_proteins.py   (writes apps/godot/assets/molecules/<name>.glb, nm, foot at y = 0)
Vertex colour: r how open the spot is (0 a deep pocket), g 1 on the head, b a number per domain, 1 for sugar chains.
"""
import sys, json, math, os, random, struct

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "apps", "godot", "assets", "molecules")


def beads(rng, domains, gap=0.62, r=0.44):
    out = []
    for (cx, cy, cz), (rx, ry, rz), turn, head, tag in domains:
        grid = {}; n = int(rx * ry * rz * 60) + 40; ca, sa = math.cos(turn), math.sin(turn)
        for _ in range(n):
            while True:
                u = [rng.uniform(-1, 1) for _ in range(3)]; m = sum(x * x for x in u)
                if m < 1: break
            if m < 0.25 and min(rx, ry, rz) > 1.2: continue       # nobody sees the middle
            p = (u[0] * rx, u[1] * ry, u[2] * rz)
            p = (cx + p[0] * ca + p[2] * sa, cy + p[1], cz - p[0] * sa + p[2] * ca)
            k = tuple(int(math.floor(x / gap)) for x in p)
            if any(math.dist(p, q) < gap for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) for q in grid.get((k[0] + a, k[1] + b, k[2] + c), ())): continue
            grid.setdefault(k, []).append(p); out.append((*p, r * rng.uniform(0.9, 1.12), head, tag))
    return out


def chain(rng, p, d, n, step=0.42, r=0.3, head=0.0, tag=1.0):
    out = []
    for _ in range(n):
        d = [x + rng.uniform(-0.45, 0.45) for x in d]; m = math.hypot(*d); d = [x / m for x in d]
        p = [a + b * step for a, b in zip(p, d)]; out.append((*p, r, head, tag))
    return out


def helix(cx, cz, y0, y1, turns, phase, rad, r=0.42, head=0.0, tag=0.2):
    n = int((y1 - y0) / 0.16); out = []
    for i in range(n):
        t = i / n; a = phase + t * turns * math.tau; w = i * math.radians(100)    # a coil winding round its neighbours
        x = cx + math.cos(a) * rad + 0.28 * math.cos(w); z = cz + math.sin(a) * rad + 0.28 * math.sin(w)
        out.append((x, y0 + (y1 - y0) * t, z, r * 0.8, head, tag))
    return out


def dome(rng, top, rad, reach, tag):
    """Beads whose outside follows a sphere cap: the atoms of the contact lie on it."""
    out = []; n = 420; kept = []
    for i in range(n * 6):
        a = rng.uniform(0, math.tau); rr = reach * math.sqrt(rng.random()); x, z = rr * math.cos(a), rr * math.sin(a)
        y = top - rad + math.sqrt(max((rad - 0.5) ** 2 - rr * rr, 0.0)); p = (x, y, z)
        if any(math.dist(p, q) < 0.5 for q in kept): continue
        kept.append(p); out.append((*p, 0.46, 1.0, tag))
    return out


def surface(bs, h):
    """Gaussian surface of the beads on a grid of pitch h, meshed with surface nets."""
    lo = [min(b[i] for b in bs) - 1.4 for i in range(3)]; hi = [max(b[i] for b in bs) + 1.4 for i in range(3)]
    n = [int((hi[i] - lo[i]) / h) + 2 for i in range(3)]; nx, ny, nz = n
    f = [0.0] * (nx * ny * nz); hd = [0.0] * len(f); tg = [0.0] * len(f)
    soft = 1.9 if h < 0.4 else 1.5
    for x, y, z, r, head, tag in bs:
        r = max(r, h * 0.8); c = [int((v - l) / h) for v, l in zip((x, y, z), lo)]; m = int(r * 2.0 / h) + 1
        for i in range(max(c[0] - m, 0), min(c[0] + m + 1, nx)):
            dx = (lo[0] + i * h - x) ** 2
            for j in range(max(c[1] - m, 0), min(c[1] + m + 1, ny)):
                dy = dx + (lo[1] + j * h - y) ** 2; o = (i * ny + j) * nz
                for k in range(max(c[2] - m, 0), min(c[2] + m + 1, nz)):
                    d = dy + (lo[2] + k * h - z) ** 2
                    if d > 4 * r * r: continue
                    g = math.exp(-soft * (d / (r * r) - 1.0)); f[o + k] += g; hd[o + k] += g * head; tg[o + k] += g * tag
    at = lambda i, j, k: f[(i * ny + j) * nz + k]
    # How open: the share of filled space round a spot, at two sizes (running sums along each axis).
    def blur(src, m):
        for ax, (cnt, stp) in enumerate(((nx, ny * nz), (ny, nz), (nz, 1))):
            dst = [0.0] * len(src)
            for a in range(len(src) // cnt):
                if ax == 0: s0 = a
                elif ax == 1: s0 = (a // nz) * ny * nz + a % nz
                else: s0 = a * nz
                run = sum(src[s0 + q * stp] for q in range(min(m + 1, cnt))); w = 2 * m + 1
                for q in range(cnt):
                    dst[s0 + q * stp] = run / w
                    if q + m + 1 < cnt: run += src[s0 + (q + m + 1) * stp]
                    if q - m >= 0: run -= src[s0 + (q - m) * stp]
            src = dst
        return src
    full = [1.0 if v > 1 else 0.0 for v in f]
    o1, o2 = blur(full, max(1, round(0.7 / h))), blur(full, max(2, round(1.7 / h)))
    vid = {}; V, N, C, F = [], [], [], []
    corners = [(a, b, c) for a in (0, 1) for b in (0, 1) for c in (0, 1)]
    edges = [(p, q) for p in range(8) for q in range(p + 1, 8) if sum(abs(x - y) for x, y in zip(corners[p], corners[q])) == 1]
    for i in range(nx - 1):
        for j in range(ny - 1):
            o = (i * ny + j) * nz
            for k in range(nz - 1):
                e0 = o + k; v = (f[e0], f[e0 + 1], f[e0 + nz], f[e0 + nz + 1], f[e0 + ny * nz], f[e0 + ny * nz + 1], f[e0 + ny * nz + nz], f[e0 + ny * nz + nz + 1])
                up = sum(x > 1 for x in v)
                if up in (0, 8): continue
                s = [0.0, 0.0, 0.0]; m = 0
                for p, q in edges:
                    if (v[p] > 1) != (v[q] > 1):
                        t = (1 - v[p]) / (v[q] - v[p]); m += 1
                        for x in range(3): s[x] += corners[p][x] + (corners[q][x] - corners[p][x]) * t
                vid[(i, j, k)] = len(V)
                V.append([lo[0] + (i + s[0] / m) * h, lo[1] + (j + s[1] / m) * h, lo[2] + (k + s[2] / m) * h])
                g = [sum(v[c] * (1 if corners[c][x] else -1) for c in range(8)) for x in range(3)]; gl = math.hypot(*g) or 1
                N.append([-x / gl for x in g]); w = sum(v)
                cs = [e0 + (a * ny + b) * nz + c for a, b, c in corners]
                op = 1.0 - max(0.0, sum(o1[c] for c in cs) / 8 - 0.36) * 1.25 - max(0.0, sum(o2[c] for c in cs) / 8 - 0.30) * 1.35
                C.append([max(0.06, min(1.0, op)), sum(hd[c] for c in cs) / w, sum(tg[c] for c in cs) / w])
    for i in range(1, nx - 1):
        for j in range(1, ny - 1):
            for k in range(1, nz - 1):
                a = at(i, j, k) > 1
                for q, (b, quad) in enumerate(((at(i + 1, j, k) > 1, [(i, j - 1, k - 1), (i, j, k - 1), (i, j, k), (i, j - 1, k)]),
                                (at(i, j + 1, k) > 1, [(i - 1, j, k - 1), (i - 1, j, k), (i, j, k), (i, j, k - 1)]),
                                (at(i, j, k + 1) > 1, [(i - 1, j - 1, k), (i, j - 1, k), (i, j, k), (i - 1, j, k)]))):
                    if a == b: continue
                    q = [vid[x] for x in quad]
                    if b: q.reverse()
                    F += [q[0], q[1], q[2], q[0], q[2], q[3]]
    return V, N, C, F


def glb(name, m):
    V, N, C, F = m
    pos = b"".join(struct.pack("<3f", *v) for v in V); nor = b"".join(struct.pack("<3f", *v) for v in N)
    col = b"".join(struct.pack("<4B", *[min(255, max(0, round(x * 255))) for x in c], 255) for c in C); idx = struct.pack("<%dI" % len(F), *F)
    bl, views, o = b"", [], 0
    for d, t in ((pos, 34962), (nor, 34962), (col, 34962), (idx, 34963)):
        views.append({"buffer": 0, "byteOffset": o, "byteLength": len(d), "target": t}); bl += d; o += len(d)
    acc = [{"bufferView": 0, "componentType": 5126, "count": len(V), "type": "VEC3", "min": [min(v[i] for v in V) for i in range(3)], "max": [max(v[i] for v in V) for i in range(3)]},
           {"bufferView": 1, "componentType": 5126, "count": len(V), "type": "VEC3"},
           {"bufferView": 2, "componentType": 5121, "normalized": True, "count": len(V), "type": "VEC4"},
           {"bufferView": 3, "componentType": 5125, "count": len(F), "type": "SCALAR"}]
    js = json.dumps({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": name}], "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(bl)}],
                     "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2}, "indices": 3}]}]}).encode()
    js += b" " * (-len(js) % 4)
    with open(os.path.join(OUT, name + ".glb"), "wb") as fh:
        fh.write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(bl)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(bl), b"BIN\0") + bl)
    print("%-14s %6d vertices %6d triangles, %.1f..%.1f nm high" % (name, len(V), len(F) // 3, min(v[1] for v in V), max(v[1] for v in V)))


def polar(a, r, y): return (math.cos(a) * r, y, math.sin(a) * r)


def spike(rng):
    d, b = [], []
    for k in range(3):
        a = k * math.tau / 3
        b += helix(0, 0, -0.6, 9.5, 0.8, a, 0.72, tag=0.15 + 0.2 * k); b += helix(0, 0, 5.5, 12.5, -0.5, a + 1.0, 1.7, tag=0.15 + 0.2 * k)
        t = 0.1 + 0.27 * k
        d += [(polar(a + 0.2, 1.9, 8.6), (1.35, 2.4, 1.35), -a, 0.0, t), (polar(a + 0.75, 2.9, 10.6), (1.25, 1.4, 1.5), -a, 0.3, t + 0.05),
              (polar(a + 0.45, 4.7, 13.2), (2.0, 1.9, 1.7), -a - 0.4, 1.0, t + 0.1), (polar(a + 0.05, 2.0, 15.0), (1.55, 2.0, 1.7), -a, 1.0, t + 0.16)]
        for _ in range(7):
            q = a + rng.uniform(-0.6, 1.4); y = rng.uniform(5.5, 14.5); r = 2.4 if y < 9 else 4.2
            b += chain(rng, polar(q, r, y), polar(q, 1.0, rng.uniform(-0.3, 0.5)), rng.randint(5, 9))
    return b + beads(rng, d) + dome(rng, 18.1, 4.0, 3.1, 0.5)


def receptor(rng):   # a lopsided bundle of domains, each under the next, so no smooth cap overhangs a neck
    d, b = [], []
    b += helix(0.0, 0.0, -0.8, 4.5, 0.5, 0.0, 0.5, tag=0.1) + helix(0.0, 0.0, -0.8, 4.5, 0.5, math.pi, 0.5, tag=0.3)
    d += [((0.5, 4.6, 0.3), (2.1, 1.7, 1.9), 0.3, 0.2, 0.15), ((-1.3, 6.6, -0.8), (2.2, 1.9, 2.3), 0.9, 0.4, 0.3), ((1.6, 7.0, 0.9), (2.1, 2.2, 2.0), -0.5, 0.5, 0.5),
          ((-0.2, 9.4, 0.1), (3.0, 2.4, 2.9), 0.2, 0.8, 0.38), ((-2.9, 9.7, 1.3), (1.7, 2.3, 1.8), 0.6, 0.9, 0.7), ((2.8, 10.1, -1.2), (1.8, 2.0, 2.0), -0.7, 0.9, 0.62),
          ((0.9, 8.6, 2.7), (1.7, 1.9, 1.5), 0.1, 0.8, 0.2), ((0.0, 11.4, 0.0), (3.0, 1.7, 3.0), 0.0, 1.0, 0.45)]
    for _ in range(9):
        q = rng.uniform(0, math.tau); y = rng.uniform(4.5, 11.0); b += chain(rng, polar(q, 3.4, y), polar(q, 1.0, 0.2), rng.randint(4, 8))
    return b + beads(rng, d) + dome(rng, 14.0, 3.5, 2.2, 0.5)


def channel(rng):
    d, b = [], []
    for k in range(5):
        a = k * math.tau / 5; d.append((polar(a, 2.3, 3.6), (1.25, 2.6, 1.4), -a, 0.8, 0.1 + 0.17 * k)); d.append((polar(a + 0.3, 1.9, 0.6), (1.0, 1.6, 1.0), -a, 0.2, 0.15 + 0.17 * k))
        b += chain(rng, polar(a, 3.4, rng.uniform(3, 5.5)), polar(a, 1, 0.5), 6)
    return b + beads(rng, d)


def mucin(rng):   # a long sugar-coated strand standing off the membrane
    b = []; p = [0.0, -0.5, 0.0]; d = [0.1, 1.0, 0.05]
    for i in range(60):
        d = [d[0] + rng.uniform(-0.28, 0.28), d[1] + rng.uniform(-0.1, 0.22), d[2] + rng.uniform(-0.28, 0.28)]; m = math.hypot(*d); d = [x / m for x in d]
        p = [x + y * 0.42 for x, y in zip(p, d)]; b.append((*p, 0.46, min(1.0, i / 40), 0.3))
        if i % 2: a = rng.uniform(0, math.tau); b += chain(rng, p, (math.cos(a), 0.2, math.sin(a)), rng.randint(2, 5), head=min(1.0, i / 40))
    return b


def antibody(rng):   # one arm's tip at the origin, the stem along +Y (as the old rods: joint at (4, 5, 0))
    d = []; j = (4.0, 5.0, 0.0)
    for s in (-1, 1):
        t = (j[0] + s * 4.0, 0.0, 0.0)
        for f, tag in ((0.16, 0.2), (0.62, 0.45)):
            c = [t[i] + (j[i] - t[i]) * f for i in range(3)]
            for z in (-0.75, 0.75): d.append(((c[0], c[1], z), (1.25, 1.5, 0.95), 0.0, 1.0 if f < 0.3 else 0.5, tag + (0.12 if z > 0 else 0)))
    for y, tag in ((7.4, 0.7), (10.2, 0.85)):
        for z in (-0.9, 0.9): d.append(((4.0 + z * 0.5, y, z), (1.35, 1.6, 1.05), 0.2, 0.0, tag))
    b = helix(4.0, 0.0, 4.4, 6.6, 0.3, 0.0, 0.4, tag=0.6) + helix(4.0, 0.0, 4.4, 6.6, 0.3, math.pi, 0.4, tag=0.6)
    return b + beads(rng, d) + chain(rng, (4.0, 8.6, 0.0), (0.2, 0.2, 1), 6) + chain(rng, (4.0, 8.6, 0.0), (0.2, 0.2, -1), 6)


# Pitches (nm) each protein is meshed at: "" close up, -far on the membrane, -mid and -lo for the virion from the cell scale.
MESHES = {"spike": (spike, {"": 0.27, "-far": 0.62, "-mid": 0.95, "-lo": 2.0}), "receptor": (receptor, {"": 0.27, "-far": 0.62}), "channel": (channel, {"-far": 0.5}),
          "mucin": (mucin, {"-far": 0.42}), "antibody": (antibody, {"": 0.36, "-lo": 1.3})}

if __name__ == "__main__":   # all of them, or only the names given (spike-mid receptor ...)
    os.makedirs(OUT, exist_ok=True)
    for name, (make, sizes) in MESHES.items():
        todo = [x for x in sizes if len(sys.argv) < 2 or name + x in sys.argv[1:]]
        bs = make(random.Random(name)) if todo else []
        for x in todo: glb(name + x, surface(bs, sizes[x]))
