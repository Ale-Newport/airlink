/**
 * Fixed-width integers in one byte string, for the realtime snapshots.
 *
 * A host streams its board fifteen times a second, and over Bluetooth every
 * snapshot that spills into a second ~180-byte packet doubles what that board
 * costs. As CBOR, a coordinate in integer thousandths is five bytes (a head
 * byte and a 32-bit word) the moment it passes 65 535 - which every position on
 * a 1000-unit table does - plus an array head for every group. Packed here,
 * the same coordinate is three bytes, because its RANGE is known: the field
 * stores `value - min` in just enough bytes for `max - min`.
 *
 * Exact, not approximate. The values are the same integers the CBOR form
 * carried, so `encodeState -> decodeState` still reproduces the state bit for
 * bit; only the framing changed.
 *
 * The decoder treats the bytes as hostile: the length must match the layout
 * exactly, and every field is range-checked against the same bounds the old
 * per-field `asInt` calls enforced.
 */
import type { CborValue } from '@airlink/core';
import { GameDecodeError } from '../engine.js';

export interface PackedField {
  /** For error messages. */
  readonly name: string;
  readonly min: number;
  readonly max: number;
}

/** Bytes needed to hold `max - min`. */
function widthOf(field: PackedField): number {
  const span = field.max - field.min;
  if (span < 0x100) return 1;
  if (span < 0x10000) return 2;
  if (span < 0x1000000) return 3;
  return 4;
}

/** Total bytes of a layout. */
export function packedSize(layout: readonly PackedField[]): number {
  let size = 0;
  for (const field of layout) size += widthOf(field);
  return size;
}

/**
 * Pack integers into a byte string, big-endian, each offset by its field's
 * minimum. Throws on a value the layout cannot carry: that is a bug in the
 * caller (a state the rules cannot reach), never something to send quietly.
 */
export function packInts(layout: readonly PackedField[], values: readonly number[]): Uint8Array {
  if (values.length !== layout.length) throw new Error('packInts: one value per field');
  const out = new Uint8Array(packedSize(layout));
  let at = 0;
  for (let i = 0; i < layout.length; i++) {
    const field = layout[i] as PackedField;
    const value = values[i] as number;
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      throw new Error(`packInts: ${field.name} = ${value} is outside ${field.min}..${field.max}`);
    }
    let rest = value - field.min;
    const width = widthOf(field);
    for (let b = width - 1; b >= 0; b--) {
      out[at + b] = rest % 256;
      rest = Math.floor(rest / 256);
    }
    at += width;
  }
  return out;
}

/** The inverse of `packInts`, refusing anything that is not exactly its shape. */
export function unpackInts(layout: readonly PackedField[], value: CborValue | undefined, what: string): number[] {
  if (!(value instanceof Uint8Array)) throw new GameDecodeError(`${what}: expected a byte string`);
  if (value.length !== packedSize(layout)) {
    throw new GameDecodeError(`${what}: expected ${packedSize(layout)} bytes, got ${value.length}`);
  }
  const out: number[] = [];
  let at = 0;
  for (const field of layout) {
    const width = widthOf(field);
    let raw = 0;
    for (let b = 0; b < width; b++) raw = raw * 256 + (value[at + b] as number);
    at += width;
    const n = raw + field.min;
    if (n > field.max) throw new GameDecodeError(`${what}.${field.name}: ${n} is above ${field.max}`);
    out.push(n);
  }
  return out;
}
