/* eslint-env jest */
/* An in-memory SQLite for op-sqlite, one database per open(), so two clients in one test are two phones. Required from jest.mock factories, which cannot import. */
module.exports = {
  sqlite: () => {
    const { DatabaseSync } = require('node:sqlite');
    const toNode = (value) => {
      if (value instanceof ArrayBuffer) return new Uint8Array(value);
      if (value === undefined) return null;
      if (typeof value === 'boolean') return value ? 1 : 0;
      return value;
    };
    const fromNode = (row) => {
      const out = {};
      for (const [key, value] of Object.entries(row)) {
        out[key] = value instanceof Uint8Array ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
      }
      return out;
    };
    return {
      // A database PER open(), so two clients in one file are two phones.
      open: () => {
        const db = new DatabaseSync(':memory:');
        const run = (sql, params) => {
          const statement = db.prepare(sql);
          const bound = params.map(toNode);
          if (/^\s*(select|pragma|with)/i.test(sql)) return { rows: statement.all(...bound).map(fromNode) };
          const info = statement.run(...bound);
          return { rows: [], rowsAffected: Number(info.changes ?? 0) };
        };
        return {
          executeSync: (sql, params = []) => run(sql, params),
          execute: async (sql, params = []) => run(sql, params),
          close: () => undefined,
        };
      },
      IOS_LIBRARY_PATH: 'library',
    };
  },
};
