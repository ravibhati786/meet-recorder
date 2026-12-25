// Meet Recorder – write the length into a recorded WebM file.
// Chrome's MediaRecorder never writes a Duration, so players have to guess
// and often show a recording as a few minutes long. This reads the last
// timestamp in the file and adds a Duration element to the Segment Info.
// Only the start of the file is rebuilt; the Segment has an unknown size and the
// file has no Cues, so no other offsets need changing.

(() => {
  const INFO = [0x15, 0x49, 0xa9, 0x66];
  const CLUSTER = [0x1f, 0x43, 0xb6, 0x75];
  const DURATION = 0x4489;
  const TIMECODE_SCALE = 0x2ad7b1;

  function idAt(b, i) {
    const first = b[i];
    const len = first >= 0x80 ? 1 : first >= 0x40 ? 2 : first >= 0x20 ? 3 : first >= 0x10 ? 4 : 0;
    if (!len || i + len > b.length) return null;
    let id = 0;
    for (let k = 0; k < len; k++) id = id * 256 + b[i + k];
    return { id, len };
  }

  // EBML variable-length size. Returns { value, len }, value -1 = unknown.
  function sizeAt(b, i) {
    const first = b[i];
    let len = 1;
    while (len <= 8 && !(first & (0x100 >> len))) len++;
    if (len > 8 || i + len > b.length) return null;
    let value = first & (0xff >> len);
    let allOnes = value === 0xff >> len;
    for (let k = 1; k < len; k++) {
      value = value * 256 + b[i + k];
      if (b[i + k] !== 0xff) allOnes = false;
    }
    return { value: allOnes ? -1 : value, len };
  }

  function uintAt(b, i, len) {
    let v = 0;
    for (let k = 0; k < len; k++) v = v * 256 + b[i + k];
    return v;
  }

  function findLast(b, pattern) {
    for (let i = b.length - pattern.length; i >= 0; i--) {
      let ok = true;
      for (let k = 0; k < pattern.length && ok; k++) ok = b[i + k] === pattern[k];
      if (ok) return i;
    }
    return -1;
  }

  function concat(arrays) {
    const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of arrays) {
      out.set(a, o);
      o += a.length;
    }
    return out;
  }

  // Last block time in timecode units (ms by default), from the last Cluster.
  function lastTimecode(tail) {
    let at = tail.length;
    // A cluster id can appear by chance inside frame data: try earlier ones
    // until one parses as Cluster → Timecode.
    for (let tries = 0; tries < 8; tries++) {
      const c = findLast(tail.subarray(0, at), CLUSTER);
      if (c < 0) return null;
      at = c;
      const size = sizeAt(tail, c + 4);
      if (!size) continue;
      let i = c + 4 + size.len;
      if (tail[i] !== 0xe7) continue;
      const tcSize = sizeAt(tail, i + 1);
      if (!tcSize || tcSize.value > 8) continue;
      const clusterTime = uintAt(tail, i + 1 + tcSize.len, tcSize.value);
      i += 1 + tcSize.len + tcSize.value;
      let last = clusterTime;
      // Walk the cluster's blocks for the latest relative timestamp.
      while (i < tail.length) {
        const id = idAt(tail, i);
        if (!id) break;
        const sz = sizeAt(tail, i + id.len);
        if (!sz || sz.value < 0) break;
        const body = i + id.len + sz.len;
        if (body + sz.value > tail.length) break;
        if (id.id === 0xa3) {
          const track = sizeAt(tail, body);
          if (track) {
            const p = body + track.len;
            const rel = ((tail[p] << 8) | tail[p + 1]) << 16 >> 16;
            last = Math.max(last, clusterTime + rel);
          }
        } else if (id.id === 0x1f43b675) {
          break;
        }
        i = body + sz.value;
      }
      return last;
    }
    return null;
  }

  function encodeSize(n) {
    for (let len = 1; len <= 8; len++) {
      if (n < 2 ** (7 * len) - 1) {
        const out = new Uint8Array(len);
        let v = n;
        for (let k = len - 1; k >= 0; k--) {
          out[k] = v % 256;
          v = Math.floor(v / 256);
        }
        out[0] |= 0x80 >> (len - 1);
        return out;
      }
    }
    throw new Error('size too large');
  }

  // parts: Uint8Array[] (the recorder's chunks, in order). Returns a new
  // array with a rebuilt first chunk, or the same array if it can't patch.
  function fixWebmDuration(chunks, fallbackMs) {
    let parts = chunks;
    try {
      // The first chunk can be just a few bytes (e.g. recording starts on a
      // still screen), so join chunks until the whole header is in one piece.
      let lead = 0;
      let leadBytes = 0;
      while (lead < chunks.length && leadBytes < 4096) leadBytes += chunks[lead++].length;
      if (lead > 1) parts = [concat(chunks.slice(0, lead)), ...chunks.slice(lead)];
      const head = parts[0];
      const infoAt = findLast(head.subarray(0, Math.min(head.length, 4096)), INFO);
      if (infoAt < 0) return parts;
      const infoSize = sizeAt(head, infoAt + 4);
      if (!infoSize || infoSize.value < 0) return parts;
      const bodyStart = infoAt + 4 + infoSize.len;
      const bodyEnd = bodyStart + infoSize.value;
      if (bodyEnd > head.length) return parts;

      // Already has a Duration? Leave it alone. Read the timecode scale.
      let scale = 1000000;
      for (let i = bodyStart; i < bodyEnd; ) {
        const id = idAt(head, i);
        const sz = id && sizeAt(head, i + id.len);
        if (!sz || sz.value < 0) return parts;
        if (id.id === DURATION) return parts;
        if (id.id === TIMECODE_SCALE) scale = uintAt(head, i + id.len + sz.len, sz.value);
        i += id.len + sz.len + sz.value;
      }

      // The last chunks hold the last cluster (Chrome starts one at least every ~32 s).
      let tailBytes = 0;
      let from = parts.length;
      while (from > 0 && tailBytes < 64 * 1024 * 1024 && parts.length - from < 64) tailBytes += parts[--from].length;
      let units = lastTimecode(concat(parts.slice(from)));
      if (units == null && fallbackMs) units = (fallbackMs * 1e6) / scale;
      if (!units) return parts;

      const duration = new Uint8Array(11);
      duration.set([0x44, 0x89, 0x88]);
      new DataView(duration.buffer).setFloat64(3, units);
      const body = concat([head.subarray(bodyStart, bodyEnd), duration]);
      const rebuilt = concat([head.subarray(0, infoAt + 4), encodeSize(body.length), body, head.subarray(bodyEnd)]);
      return [rebuilt, ...parts.slice(1)];
    } catch {
      return parts;
    }
  }

  globalThis.fixWebmDuration = fixWebmDuration;
})();
