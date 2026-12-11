"""Generate the toolbar icons (red record dot on a white rounded square). Stdlib only."""
import os, struct, zlib

def png(size, path):
    rows = []
    c = (size - 1) / 2
    r_dot = size * 0.30
    r_ring = size * 0.46
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if d <= r_dot:
                px = (217, 48, 37, 255)          # red dot
            elif d <= r_ring:
                px = (255, 255, 255, 255)        # white disc
            elif d <= r_ring + max(1, size * 0.04):
                px = (95, 99, 104, 255)          # grey outline
            else:
                px = (0, 0, 0, 0)
            row += bytes(px)
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)
    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)))
        f.write(chunk(b"IDAT", raw))
        f.write(chunk(b"IEND", b""))

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
for s in (16, 48, 128):
    png(s, os.path.join(here, f"icon{s}.png"))
print("icons written")
