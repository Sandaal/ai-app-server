"""A keyed watermark hidden in a picture's brightness (ADR 0138).

It survives re-encoding (JPEG down to quality 50 on photos), resizing and
blur, which strip a C2PA manifest. It carries no payload: it says only "made
by the server holding this key". The record kept by the content's hash, or
the C2PA manifest, says which answer while the bytes are unchanged.

How: the brightness is resized to a 512 x 512 grid and transformed (DCT).
A pattern of +1 and -1 drawn from the key is added to the mid frequencies,
each scaled to the typical size of coefficients at its frequency, then
brought back to the picture's size and weighted by how busy each part of the
picture is, so flat areas (skies, chart bars) get almost none of it.
Detection resizes the same way and correlates with the pattern: the score is
about normal(0, 1) for pictures without it, and above 5 counts as found.

Crops, flips and rotations move the pattern out of place, so it isn't found
after them. Flat graphics, such as charts and screenshots, have little room
to hide it, so it is too weak to be found in them.

Needs numpy and Pillow (the ``provenance`` extra)."""

from __future__ import annotations

import hashlib
import io

N = 512  # the grid the pattern lives on, whatever the picture's size
LO, HI = 16, 200  # the band of frequencies used: LO <= u + v <= HI
STRENGTH = 0.4  # measured: hard to see on photos, found after JPEG 50 (ADR 0138)
FOUND = 5.0  # score above which the watermark counts as found
HOLDS = 8.0  # a picture scoring less as sent is too smooth: changes would lose it
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}

_cache: dict = {}


def _np():
    import numpy as np

    return np


def _dct():
    if "dct" not in _cache:
        np = _np()
        k = np.arange(N)[:, None]
        i = np.arange(N)[None, :]
        d = np.cos(np.pi * (2 * i + 1) * k / (2 * N)) * np.sqrt(2 / N)
        d[0] /= np.sqrt(2)
        u, v = np.meshgrid(np.arange(N), np.arange(N), indexing="ij")
        band = (u + v >= LO) & (u + v <= HI)
        _cache.update(dct=d, band=band, rad=(u + v)[band])
    return _cache["dct"], _cache["band"], _cache["rad"]


def _pattern(key: bytes):
    np = _np()
    _, band, _ = _dct()
    h = hashlib.sha256(b"aiapp-watermark-v1" + key).hexdigest()
    if h not in _cache:
        rng = np.random.default_rng(int(h[:16], 16))
        _cache[h] = rng.choice([-1.0, 1.0], size=int(band.sum()))
    return _cache[h]


def _scale(coeffs):
    """The typical size of a coefficient at each frequency u+v."""
    np = _np()
    _, band, rad = _dct()
    a = np.abs(coeffs[band])
    med = np.zeros(rad.max() + 1)
    for r in range(LO, HI + 1):
        sel = rad == r
        if sel.any():
            med[r] = np.median(a[sel])
    return np.maximum(med[rad], 1e-3)


def _luma(rgb):
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]


def _coeffs(y):
    from PIL import Image

    np = _np()
    d, _, _ = _dct()
    small = np.asarray(Image.fromarray(y.astype(np.float32)).resize((N, N), Image.BICUBIC), dtype=np.float64)
    return d @ small @ d.T


def _activity(y, r=3, s0=6.0, floor=0.04):
    """How busy each pixel's neighbourhood is, from floor to 1 (local standard deviation)."""
    np = _np()
    k = 2 * r + 1
    pad = np.pad(y, r, mode="edge")

    def box(a):
        c = np.pad(np.cumsum(np.cumsum(a, 0), 1), ((1, 0), (1, 0)))
        return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)

    m, m2 = box(pad), box(pad * pad)
    return np.clip(np.sqrt(np.maximum(m2 - m * m, 0)) / s0, floor, 1.0)


def _open(data: bytes):
    from PIL import Image

    img = Image.open(io.BytesIO(data))
    img.load()
    return img


def embed(data: bytes, content_type: str, key: bytes, strength: float = STRENGTH) -> bytes:
    """The picture with the watermark, in the same format. Transparency, the
    colour profile and EXIF data are kept."""
    from PIL import Image

    np = _np()
    ct = content_type.split(";")[0].strip().lower()
    fmt = FORMATS.get(ct)
    if not fmt:
        raise ValueError(f"no watermark for {ct or 'this content'}: JPEG, PNG and WebP take one")
    img = _open(data)
    if img.width < 64 or img.height < 64:  # an icon: nothing to hide it in, so it goes out as it is
        return data
    if img.width * img.height > 64_000_000:
        raise ValueError("the picture is too large for a watermark (64 megapixels at most)")
    info = {k: img.info[k] for k in ("icc_profile", "exif") if k in img.info}
    alpha = img.getchannel("A") if "A" in img.getbands() else None
    rgb = np.asarray(img.convert("RGB"), dtype=np.float64)
    y = _luma(rgb)
    c = _coeffs(y)
    d, band, _ = _dct()
    delta = np.zeros_like(c)
    delta[band] = strength * 0.5 * _pattern(key) * _scale(c)
    small = d.T @ delta @ d
    full = np.asarray(Image.fromarray(small.astype(np.float32)).resize((img.width, img.height), Image.BICUBIC), dtype=np.float64)
    full *= _activity(y)
    out = Image.fromarray(np.clip(rgb + full[..., None], 0, 255).round().astype(np.uint8))
    if alpha is not None:
        out.putalpha(alpha)
    buf = io.BytesIO()
    if fmt == "JPEG":
        out.convert("RGB").save(buf, "JPEG", quality=95, subsampling=0, **info)
    elif fmt == "WEBP":
        out.save(buf, "WEBP", quality=95, **info)
    else:
        out.save(buf, "PNG", **info)
    return buf.getvalue()


def detect(data: bytes, key: bytes) -> float:
    """The score: about normal(0, 1) without the watermark; above FOUND, found."""
    np = _np()
    img = _open(data)
    y = _luma(np.asarray(img.convert("RGB"), dtype=np.float64))
    c = _coeffs(y)
    _, band, _ = _dct()
    x = np.clip(c[band] / _scale(c), -4, 4)  # a few huge coefficients mustn't drown the rest
    return float((_pattern(key) @ x) / np.sqrt((x * x).sum()))
