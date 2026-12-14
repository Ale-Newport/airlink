/**
 * The receiving file store: where a transfer's bytes land, and how they become
 * one file.
 *
 * react-native-blob-util is replaced by an in-memory filesystem that keeps a
 * count of every call, because the calls are the cost - each one is a trip
 * across the bridge - and because the failure worth catching here is a file
 * that passes verification and is then put together wrongly.
 */
import { computeFileHash, type FileStore } from '@airlink/core';
import { IncomingPartStore } from '../src/screens/share/fileStore.js';

jest.mock('react-native-blob-util', () => {
  const core = jest.requireActual('@airlink/core') as typeof import('@airlink/core');
  const files = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const decode = (s: string) => core.fromBase64(s);
  const concat = (a: Uint8Array, b: Uint8Array) => {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  };
  const fs = {
    dirs: { DocumentDir: '/doc', CacheDir: '/cache' },
    exists: async (p: string) => files.has(p),
    mkdir: async () => undefined,
    ls: async (dir: string) =>
      [...files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)),
    stat: async (p: string) => ({ size: files.get(p)?.length ?? 0 }),
    writeFile: async (p: string, data: string) => {
      calls.push('writeFile');
      files.set(p, decode(data));
    },
    createFile: async (p: string, data: string) => {
      calls.push('createFile');
      files.set(p, decode(data));
    },
    readFile: async (p: string) => {
      calls.push('readFile');
      const f = files.get(p);
      if (!f) throw new Error(`no file ${p}`);
      return core.toBase64(f);
    },
    appendFile: async (p: string, data: string, encoding: string) => {
      calls.push(`appendFile:${encoding}`);
      const add = encoding === 'uri' ? files.get(data) : decode(data);
      if (!add) throw new Error(`no file ${data}`);
      files.set(p, concat(files.get(p) ?? new Uint8Array(0), add));
    },
    mv: async (from: string, to: string) => {
      calls.push('mv');
      const f = files.get(from);
      if (!f) throw new Error(`no file ${from}`);
      files.delete(from);
      files.set(to, f);
    },
    unlink: async (p: string) => {
      for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k);
    },
  };
  return { __esModule: true, default: { fs }, files, calls };
});

const blob = jest.requireMock('react-native-blob-util') as {
  files: Map<string, Uint8Array>;
  calls: string[];
};

function pattern(size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + (i >> 8) * 7) & 0xff;
  return out;
}

const GRID = 256;

/** Write `[start, end)` of `contents` as one chunk message, the way a transfer does. */
async function land(store: FileStore, contents: Uint8Array, start: number, end: number): Promise<void> {
  await store.writeChunk(start, contents.slice(start, end));
}

let nextId = 0;
async function openStore(fileBytes: number): Promise<IncomingPartStore> {
  blob.calls.length = 0;
  nextId += 1;
  return IncomingPartStore.open(`T${String(nextId).padStart(12, '0')}`, fileBytes);
}

describe('IncomingPartStore', () => {
  beforeEach(() => blob.files.clear());

  it('turns the verification pass into the finished file, with a move instead of an append per part', async () => {
    const contents = pattern(40 * GRID + 100);
    const store = await openStore(contents.length);
    // Out of order, as a selective acknowledgement allows.
    const runs: [number, number][] = [];
    for (let at = 0; at < contents.length; at += 4 * GRID) runs.push([at, Math.min(contents.length, at + 4 * GRID)]);
    for (const [start, end] of [...runs].reverse()) await land(store, contents, start, end);

    // What the protocol does before it reports the file complete.
    await computeFileHash(store, contents.length, GRID);
    blob.calls.length = 0;

    const path = await store.finalize('voice.m4a');
    expect(blob.files.get(path)).toEqual(contents);
    expect(blob.calls.filter((c) => c === 'appendFile:uri')).toHaveLength(0);
    expect(blob.calls.filter((c) => c === 'mv')).toHaveLength(1);
  });

  it('reads each part back once during verification, however many grid chunks it holds', async () => {
    const contents = pattern(64 * GRID);
    const store = await openStore(contents.length);
    for (let at = 0; at < contents.length; at += 16 * GRID) await land(store, contents, at, at + 16 * GRID);
    blob.calls.length = 0;
    await computeFileHash(store, contents.length, GRID);
    expect(blob.calls.filter((c) => c === 'readFile')).toHaveLength(4);
  });

  it('never repeats bytes when a re-sent run overlaps parts that had already landed', async () => {
    const contents = pattern(16 * GRID);
    const store = await openStore(contents.length);
    // Chunks 4..7 land on their own; then, after a link change, the sender
    // re-sends from chunk 0 with a longer run that covers them again...
    await land(store, contents, 4 * GRID, 8 * GRID);
    await land(store, contents, 0, 6 * GRID);
    // ...and the rest arrives.
    await land(store, contents, 8 * GRID, 16 * GRID);

    // No verification pass this time, so the parts themselves are joined.
    const path = await store.finalize('photo.jpg');
    expect(blob.files.get(path)).toEqual(contents);
  });

  it('does not use an assembly that a later write may have made stale', async () => {
    const contents = pattern(8 * GRID);
    const store = await openStore(contents.length);
    await land(store, contents, 0, 8 * GRID);
    await computeFileHash(store, contents.length, GRID);
    // A write after the pass: the pass no longer proves what is on disk.
    await land(store, contents, 4 * GRID, 8 * GRID);
    blob.calls.length = 0;

    const path = await store.finalize('notes.pdf');
    expect(blob.files.get(path)).toEqual(contents);
    expect(blob.calls).not.toContain('mv');
  });

  it('keeps a longer part when a shorter run is re-sent at the same offset', async () => {
    const contents = pattern(8 * GRID);
    const store = await openStore(contents.length);
    // Eight chunks in one L2CAP-sized run; then the link falls back and the
    // first two are sent again on their own.
    await land(store, contents, 0, 8 * GRID);
    await land(store, contents, 0, 2 * GRID);

    await computeFileHash(store, contents.length, GRID);
    const path = await store.finalize('clip.mp4');
    expect(blob.files.get(path)).toEqual(contents);
  });

  it('refuses to put together a file with a hole in it', async () => {
    const contents = pattern(8 * GRID);
    const store = await openStore(contents.length);
    await land(store, contents, 0, 2 * GRID);
    await land(store, contents, 4 * GRID, 8 * GRID);
    await expect(store.finalize('broken.bin')).rejects.toThrow(/nothing written/);
  });

  it('finishes an empty file', async () => {
    const store = await openStore(0);
    const path = await store.finalize('empty.txt');
    expect(blob.files.get(path)).toEqual(new Uint8Array(0));
  });
});
