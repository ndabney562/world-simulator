#!/usr/bin/env python3
"""Explicitly generate the ABI11 transport samples from a built native library.

Not run by CI. The shared samples pin transport interpretation, with Tier3
coordinate tolerances and a zero hash sentinel, not cross-platform world hashes.
"""
import ctypes as c
from pathlib import Path
import struct
import sys

ABI = 12
SUFFIX = "-v%d" % ABI


class Utc(c.Structure):
    _fields_ = [("abi", c.c_uint32), ("size", c.c_uint32), ("year", c.c_int32)] + [
        (name, c.c_uint32) for name in ("month", "day", "hour", "minute", "second", "micro", "reserved")
    ]


class Config(c.Structure):
    _fields_ = [("abi", c.c_uint32), ("size", c.c_uint32), ("seed", c.c_uint64),
                ("start", c.c_int64), ("reserved", c.c_uint64)]


class Operation(c.Structure):
    _fields_ = [("abi", c.c_uint32), ("size", c.c_uint32), ("tag", c.c_uint32),
                ("reserved", c.c_uint32), ("words", c.c_uint64 * 6)]


class Sky(c.Structure):
    _fields_ = [("words", c.c_uint64 * 20)]


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: generate-slice-fixtures.py /absolute/path/to/built/libws_ffi")
    lib = c.CDLL(str(Path(sys.argv[1]).resolve()))
    lib.ws_abi_version.restype = c.c_uint32
    assert lib.ws_abi_version() == ABI
    lib.ws_utc_to_sim.argtypes = [c.POINTER(Utc), c.POINTER(c.c_int64)]
    lib.ws_slice_create.argtypes, lib.ws_slice_create.restype = [c.POINTER(Config)], c.c_void_p
    lib.ws_slice_destroy.argtypes = [c.c_void_p]
    lib.ws_slice_apply.argtypes = [c.c_void_p, c.POINTER(Operation)]
    for name in ("ws_slice_fill_geometry", "ws_slice_fill_snapshot"):
        getattr(lib, name).argtypes = [c.c_void_p, c.c_void_p, c.c_size_t, c.POINTER(c.c_size_t)]
    lib.ws_slice_consequences.argtypes = [c.c_void_p, c.c_uint64, c.c_void_p, c.c_size_t, c.POINTER(c.c_size_t)]
    lib.ws_slice_inspect.argtypes = [c.c_void_p, c.c_uint64, c.c_void_p, c.c_size_t, c.POINTER(c.c_size_t)]
    lib.ws_slice_last_root.argtypes = [c.c_void_p, c.POINTER(c.c_uint64)]
    lib.ws_slice_get_calendar_sky.argtypes = [c.c_void_p, c.POINTER(Sky)]
    assert (c.sizeof(Utc), c.sizeof(Config), c.sizeof(Operation), c.sizeof(Sky), c.alignment(Sky)) == (40, 32, 64, 160, 8)
    fixture_dir = Path(__file__).parent / "fixtures"

    def write_lines(name, data, width=32):
        text = "\n".join(data[i:i+width].hex() for i in range(0, len(data), width)) + "\n"
        (fixture_dir / (name + SUFFIX + ".hex")).write_text(text)
        print(name, len(data), "bytes")

    # Calendar samples: the UTC label 2026-06-21T17:00Z and the sky of a seed-7
    # slice created there, at tick 0, with the hash sentinel zeroed.
    label = Utc(ABI, 40, 2026, 6, 21, 17, 0, 0, 0, 0)
    start = c.c_int64()
    assert lib.ws_utc_to_sim(c.byref(label), c.byref(start)) == 0
    write_lines("utc-label", c.string_at(c.byref(label), 40), 40)
    handle = lib.ws_slice_create(c.byref(Config(ABI, 32, 7, start.value, 0)))
    assert handle
    try:
        sky = Sky()
        struct.pack_into("<II", sky, 0, ABI, 160)
        assert lib.ws_slice_get_calendar_sky(handle, c.byref(sky)) == 0
        calendar = bytearray(c.string_at(c.byref(sky), 160))
        calendar[24:32] = bytes(8)  # Explicit Tier2 hash sentinel.
        write_lines("calendar-sky", calendar, 160)
    finally:
        lib.ws_slice_destroy(handle)

    utc = Utc(ABI, 40, 2026, 6, 22, 11, 22, 30, 0, 0)
    assert lib.ws_utc_to_sim(c.byref(utc), c.byref(start)) == 0
    handle = lib.ws_slice_create(c.byref(Config(ABI, 32, 71449, start.value, 0)))
    assert handle

    def fill(name):
        n = c.c_size_t()
        assert getattr(lib, name)(handle, None, 0, c.byref(n)) == 3
        out = c.create_string_buffer(n.value)
        assert getattr(lib, name)(handle, out, len(out), c.byref(n)) == 0
        return out.raw[:n.value]

    try:
        geometry = fill("ws_slice_fill_geometry")
        camera = Operation(ABI, 64, 4, 0, (c.c_uint64 * 6)(0, 0, 0, struct.unpack("<Q", struct.pack("<d", 500.0))[0], 0, 0))
        assert lib.ws_slice_apply(handle, c.byref(camera)) == 0
        assert lib.ws_slice_apply(handle, c.byref(Operation(ABI, 64, 1, 0, (c.c_uint64 * 6)(20, 0, 0, 0, 0, 0)))) == 0
        snapshot = bytearray(fill("ws_slice_fill_snapshot"))
        sky = Sky()
        struct.pack_into("<II", sky, 0, ABI, 160)
        assert lib.ws_slice_get_calendar_sky(handle, c.byref(sky)) == 0
        calendar = bytearray(c.string_at(c.byref(sky), 160))
        assert snapshot[8:32] == calendar[8:32]
        snapshot[24:32] = calendar[24:32] = bytes(8)  # Explicit Tier2 hash sentinel.
        pop = struct.unpack_from("<I", snapshot, 52)[0]
        for label, offset in (("resident", 128), ("building", 128 + pop * 48)):
            entity = struct.unpack_from("<Q", snapshot, offset)[0]
            out = c.create_string_buffer(8192)
            size = c.c_size_t()
            assert lib.ws_slice_inspect(handle, entity, out, len(out), c.byref(size)) == 0
            data = bytearray(out.raw[:size.value]); data[24:32] = bytes(8)
            (fixture_dir / ("inspect-" + label + SUFFIX + ".hex")).write_text(data.hex() + "\n")
            print("inspect-" + label, len(data), "bytes")
        for name, data in (("slice-geometry", geometry), ("slice-snapshot", snapshot), ("slice-sky", calendar)):
            write_lines(name, data)
        entity = struct.unpack_from("<Q", snapshot, 128)[0]
        assert lib.ws_slice_apply(handle, c.byref(Operation(ABI, 64, 5, 0, (c.c_uint64 * 6)(entity, 5, 200000, 0, 0, 0)))) == 0
        out = c.create_string_buffer(8192); size = c.c_size_t()
        assert lib.ws_slice_inspect(handle, entity, out, len(out), c.byref(size)) == 0
        data = bytearray(out.raw[:size.value]); data[24:32] = bytes(8)
        (fixture_dir / ("inspect-ill" + SUFFIX + ".hex")).write_text(data.hex() + "\n")
        state_at = 96 + struct.unpack_from("<I", data, 64)[0]
        root = struct.unpack_from("<Q", data, state_at + 96)[0]
        assert lib.ws_slice_consequences(handle, root, out, len(out), c.byref(size)) == 0
        data = bytearray(out.raw[:size.value]); data[24:32] = bytes(8)
        (fixture_dir / ("consequences" + SUFFIX + ".hex")).write_text(data.hex() + "\n")

        def apply(tag, *words):
            words = (c.c_uint64 * 6)(*(list(words) + [0] * (6 - len(words))))
            assert lib.ws_slice_apply(handle, c.byref(Operation(ABI, 64, tag, 0, words))) == 0

        def last_root():
            value = c.c_uint64()
            assert lib.ws_slice_last_root(handle, c.byref(value)) == 0
            return value.value

        def consequences(name, root):
            assert lib.ws_slice_consequences(handle, root, out, len(out), c.byref(size)) == 0
            data = bytearray(out.raw[:size.value]); data[24:32] = bytes(8)
            (fixture_dir / (name + SUFFIX + ".hex")).write_text(data.hex() + "\n")
            print(name, len(data), "bytes")

        # ADR0038 samples after the existing sequence: a bless curing the
        # sample illness, a one-minute storm run past its end, then a gathering call.
        assert last_root() == root
        apply(6, entity)
        bless = last_root()
        consequences("consequences-bless", bless)
        apply(7, 60000000)
        storm = last_root()
        for _ in range(7):
            apply(1, 100)
        consequences("consequences-storm", storm)
        building = struct.unpack_from("<Q", snapshot, 128 + pop * 48)[0]
        apply(8, building, 600000000)
        consequences("consequences-gathering", last_root())
    finally:
        lib.ws_slice_destroy(handle)


if __name__ == "__main__":
    main()
