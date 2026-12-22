#!/usr/bin/env python3
"""Builds the image assets the globe reads from public/geo.

You only need this if you want to change the terrain or the ice. The app
ships with the finished files.

Setup (any scratch folder works; about 200 MB of downloads):

  pip install numpy scipy pillow pyshp pyproj netCDF4

  DATA/etopo/ETOPO2v2c_i2_LSB.bin   NOAA ETOPO2v2c, raw binary (public domain)
  DATA/bm/bluemarble.jpg            NASA Blue Marble Next Generation, August 2004,
                                    topography and bathymetry, 5400x2700 (public domain)
  DATA/ne/ne_50m_land.shp, ne_50m_lakes.shp     Natural Earth (public domain)
  DATA/ice/<slice>.shp              "best estimate" outlines from Batchelor et al. 2019,
                                    https://osf.io/7jen3/  (slices named as in SLICES below)
  DATA/pm/r1.nc                     PaleoMIST 1.0 reconstruction_1_degree.nc, Gowan et al. 2021,
                                    https://doi.org/10.1594/PANGAEA.905800

Run:  python scripts/build-globe.py DATA

Writes:
  land.webp / land-sm.webp   land colour with relief shading. Under the sea it holds
                             the colour of the nearest land, for shelf that dries out.
  height.webp                elevation and sea depth (see encode_height)
  shore.png                  fine elevation around today's coastline, for moving coasts
  terrain-cost.png           half-degree land fraction and elevation, for spreading regions
  ice.png                    one tile per time slice: signed distance to the ice margin
"""
import os
import sys

import numpy as np
import shapefile
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

D = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "geo")
Image.MAX_IMAGE_PIXELS = None
W, H = 4096, 2048


def resize(a, w, h, how=Image.BOX):
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((w, h), how))


def rings(path, to_xy):
    """Yields (is_hole, points) for every ring, projected by to_xy(lon, lat)."""
    for s in shapefile.Reader(path).shapes():
        ends = list(s.parts) + [len(s.points)]
        for a, b in zip(ends, ends[1:]):
            p = np.asarray(s.points[a:b], dtype=np.float64)
            if len(p) < 3:
                continue
            x, y = p[:, 0], p[:, 1]
            hole = np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y) > 0
            q = to_xy(x, y)
            if q is not None:
                yield hole, q


def raster(path, w, h, to_xy, base=0):
    im = Image.new("L", (w, h), base)
    dr = ImageDraw.Draw(im)
    todo = list(rings(path, to_xy))
    for hole, q in sorted(todo, key=lambda r: r[0]):  # outlines first, then holes
        dr.polygon([tuple(v) for v in q], fill=0 if hole else 255)
    return np.asarray(im, dtype=np.float32) / 255


# ---------------------------------------------------------------- terrain
def terrain():
    e = np.fromfile(f"{D}/etopo/ETOPO2v2c_i2_LSB.bin", "<i2").reshape(5400, 10800).astype(np.float32)
    w8, h8 = W * 2, H * 2
    eq = lambda x, y: np.stack([(x + 180) / 360 * w8, (90 - y) / 180 * h8], 1)
    land = raster(f"{D}/ne/ne_50m_land.shp", w8, h8, eq)
    lakes = raster(f"{D}/ne/ne_50m_lakes.shp", w8, h8, eq)
    land = land * (1 - lakes)
    e8 = resize(e, w8, h8, Image.BILINEAR)

    # Fine elevation about the coast: 0 = 140 m deep, 200 = shoreline, 255 = 55 m up.
    # The vector coastline decides what is land; the sea floor decides what dries out.
    sea = np.clip(e8, -140, -4) / 140 * 199 + 200
    sea = np.where(lakes > 0.5, 0, sea)  # lakes keep their water
    la8, lo8 = (90 - (np.arange(h8) + 0.5) / h8 * 180)[:, None], ((np.arange(w8) + 0.5) / w8 * 360 - 180)[None]
    sea = np.where((la8 > 36) & (la8 < 48) & (lo8 > 46) & (lo8 < 56), 0, sea)  # so does the Caspian
    dry = np.clip(e8, 12, 55) + 200
    shore = resize(np.where(land > 0.5, dry, sea), W, H)
    Image.fromarray(np.uint8(np.clip(shore, 0, 255))).save(f"{OUT}/shore.png", optimize=True)

    el = resize(e, W, H)
    lm = resize(land, W, H)

    # Relief shading: light from the north-west, two scales blended.
    lat = np.radians(90 - (np.arange(H) + 0.5) / H * 180)[:, None]
    m = 6371000 * 2 * np.pi / W
    up = np.maximum(el, 0)

    def shade(z, k):
        gx = nd.sobel(z, 1, mode="wrap") / 8 / (m * np.maximum(np.cos(lat), 0.2))
        gy = nd.sobel(z, 0) / 8 / m
        n = 1 / np.sqrt((gx * k) ** 2 + (gy * k) ** 2 + 1)
        return (gx * k * 0.5 + gy * k * 0.5 + 0.707) * n

    s = 0.6 * shade(up, 26) + 0.4 * shade(nd.gaussian_filter(up, 3), 60)
    s = np.clip(s / 0.707, 0.25, 1.75)

    bm = Image.open(f"{D}/bm/bluemarble.jpg").convert("RGB").resize((W, H), Image.LANCZOS)
    rgb = np.asarray(bm, dtype=np.float32) / 255
    # Snow, ice and stray sea-blue are taken out here: the shader puts snow and ice
    # back where the climate of the moment allows. Gaps, and everything under water,
    # borrow the colour of the nearest clean land.
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    snowy = (np.minimum(np.minimum(r, g), b) > 0.42) & (r - b < 0.14)
    clean = nd.binary_erosion(lm > 0.98, iterations=2) & (b < np.maximum(r, g) * 0.96) & ~nd.binary_dilation(snowy, iterations=3)
    clean[int(H * 150 / 180):] = False
    solid = lm > 0.5
    keep = clean | (solid & (b < np.maximum(r, g) * 0.96) & ~nd.binary_dilation(snowy, iterations=3))
    dist, idx = nd.distance_transform_edt(~clean, return_indices=True)
    fill = rgb[idx[0], idx[1]]
    neutral = np.array([0.20, 0.21, 0.12])
    far = np.clip(dist / 220, 0, 1)[..., None]
    fill = fill * (1 - far) + neutral * far
    fill = np.stack([nd.gaussian_filter(fill[..., c], 7, mode=("nearest", "wrap")) for c in range(3)], -1)
    a = nd.gaussian_filter(keep.astype(np.float32), 1.0)[..., None]
    col = rgb * a + fill * (1 - a)

    # Grade: lift the dark forests, calm the deserts, lean slightly green.
    col = np.power(col, 0.78)
    grey = (col @ np.array([0.3, 0.59, 0.11]))[..., None]
    col = grey + (col - grey) * 0.92
    col = col * np.array([0.93, 1.0, 0.9])
    sh = np.where(solid, s, 1.0)[..., None]
    col = col * (0.42 + 0.58 * sh)
    im = Image.fromarray(np.uint8(np.clip(col, 0, 1) * 255))
    im.save(f"{OUT}/land.webp", quality=80, method=6)
    im.resize((2048, 1024), Image.LANCZOS).save(f"{OUT}/land-sm.webp", quality=80, method=6)

    # Elevation and depth in one channel: 0..100 below the sea, 100..255 above it.
    hi = nd.maximum_filter(el, 3)  # keep summits that averaging would flatten
    hi = 0.5 * hi + 0.5 * el
    below = 100 * (1 - np.sqrt(np.clip(-el, 0, 6500) / 6500))
    above = 100 + 155 * np.sqrt(np.clip(hi, 0, 6500) / 6500)
    enc = np.where(lm > 0.5, above, below)
    Image.fromarray(np.uint8(np.clip(enc, 0, 255))).resize((2048, 1024), Image.BOX).save(
        f"{OUT}/height.webp", quality=86, method=6)

    # Half-degree grid for spreading regions overland: R land, G elevation, B shelf depth.
    lf = resize(land, 720, 360)
    he = np.clip(resize(up, 720, 360) / 25, 0, 255)
    dep = np.clip(resize(np.where(land > 0.5, 0, np.clip(-e8, 0, 250)), 720, 360), 0, 250)
    Image.fromarray(np.uint8(np.stack([lf * 255, he, dep], -1))).save(f"{OUT}/terrain-cost.png", optimize=True)


# -------------------------------------------------------------------- ice
# Tile order. Keep in step with ICE_TILES in src/data/ice.ts.
SLICES = ["Gauss", "Mat", "MIS20-24", "MIS16", "MIS12", "MIS10", "MIS8", "MIS6",
          "MIS5d", "MIS5c", "MIS5b", "MIS5a", "MIS4", "45", "40", "35", "30", "LGM",
          "pm17.5", "pm15", "pm12.5", "pm10", "pm7.5", "pm0"]
IW, IH = 720, 360
KM = 10.0  # one grey level is 10 km from the margin
ZERO = 60  # grey level of the margin itself


def ice():
    import netCDF4
    from pyproj import Proj

    north, south = (Proj(proj="laea", lat_0=s, lon_0=0, ellps="WGS84") for s in (90, -90))
    N, HALF = 1200, 6000e3
    px = lambda x, y: np.stack([(x + HALF) / (2 * HALF) * N, (HALF - y) / (2 * HALF) * N], 1)
    lon, lat = np.meshgrid((np.arange(IW) + 0.5) / IW * 360 - 180, 90 - (np.arange(IH) + 0.5) / IH * 180)

    def signed(mask):
        cell = 2 * HALF / N / 1000
        return (nd.distance_transform_edt(mask) - nd.distance_transform_edt(~mask)) * cell

    def back(sd, proj, hemi):
        out = np.full((IH, IW), -900.0)
        sel = lat * hemi > 38
        x, y = proj(lon[sel], lat[sel])
        q = px(np.asarray(x), np.asarray(y))
        out[sel] = nd.map_coordinates(sd, [q[:, 1] - 0.5, q[:, 0] - 0.5], order=1, cval=-900)
        return out

    ds = netCDF4.Dataset(f"{D}/pm/r1.nc")
    pm_t = -np.asarray(ds["time"][:]) / 1000
    thick = ds["ice_thickness"]
    gx, gy = np.meshgrid((np.arange(N) + 0.5) / N * 2 * HALF - HALF, HALF - (np.arange(N) + 0.5) / N * 2 * HALF)
    inv = {1: north(gx, gy, inverse=True), -1: south(gx, gy, inverse=True)}

    def paleomist(t, hemi):
        a = np.asarray(thick[int(np.argmin(np.abs(pm_t - t)))].filled(0), dtype=np.float32)
        lo, la = inv[hemi]
        z = nd.map_coordinates(a, [np.asarray(la) + 90, np.asarray(lo) + 180], order=1, mode="nearest")
        return signed(z > 60)

    def batchelor(name):
        r = shapefile.Reader(f"{D}/ice/{name}.shp")
        degrees = max(abs(v) for v in r.bbox) < 400

        def xy(x, y):
            if degrees:
                x, y = north(x, y)
                x, y = np.asarray(x), np.asarray(y)
            if np.max(np.abs(x)) > 5.95e6 or np.max(np.abs(y)) > 5.95e6:
                return None  # stray present-day southern ice in two of the files
            return px(x, y)

        return signed(raster(f"{D}/ice/{name}.shp", N, N, xy) > 0.5)

    ages = {"MIS4": 65, "45": 45, "40": 40, "35": 35, "30": 30, "LGM": 20,
            "MIS5a": 80, "MIS5c": 0, "MIS5b": 80, "MIS5d": 80}
    tiles = []
    for s in SLICES:
        if s.startswith("pm"):
            t = float(s[2:])
            sd = np.maximum(back(paleomist(t, 1), north, 1), back(paleomist(t, -1), south, -1))
        else:
            sd = np.maximum(back(batchelor(s), north, 1), back(paleomist(ages.get(s, 20), -1), south, -1))
        area = np.sum((sd > 0) * (lat > 0) * np.cos(np.radians(lat))) * (111.2 * 0.5) ** 2 / 1e6
        print(f"{s:9s} northern ice {area:5.1f} million km2, deepest {sd[lat[:, 0] > 0].max():.0f} km from a margin")
        tiles.append(np.uint8(np.clip(sd / KM + ZERO, 0, 255)))
    cols = 4
    rows = -(-len(tiles) // cols)
    sheet = np.zeros((rows * IH, cols * IW), np.uint8)
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        sheet[r * IH:(r + 1) * IH, c * IW:(c + 1) * IW] = t
    Image.fromarray(sheet).save(f"{OUT}/ice.png", optimize=True)


only = sys.argv[2:] or ["terrain", "ice"]
if "terrain" in only:
    terrain()
if "ice" in only:
    ice()
