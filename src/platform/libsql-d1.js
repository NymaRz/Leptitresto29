// Adaptateur : la même interface que Cloudflare D1 (prepare/bind/first/all/run/batch),
// au-dessus d'une base libSQL hébergée chez Turso. Utilisé par la version Netlify du site.

const plain = (value) => (typeof value === 'bigint' ? Number(value) : value);

function rowsOf(rs) {
  return rs.rows.map((row) => Object.fromEntries(rs.columns.map((column, i) => [column, plain(row[i])])));
}

function resultOf(rs) {
  return {
    success: true,
    results: rowsOf(rs),
    meta: { changes: rs.rowsAffected, last_row_id: rs.lastInsertRowid == null ? null : Number(rs.lastInsertRowid) },
  };
}

const argument = (value) => {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
};

export function d1FromLibsql(client) {
  class Statement {
    constructor(sql, args = []) {
      this.sql = sql;
      this.args = args;
    }
    bind(...args) { return new Statement(this.sql, args.map(argument)); }
    toLibsql() { return { sql: this.sql, args: this.args }; }
    async all() { return resultOf(await client.execute(this.toLibsql())); }
    async run() { return resultOf(await client.execute(this.toLibsql())); }
    async first() { return rowsOf(await client.execute(this.toLibsql()))[0] ?? null; }
  }
  return {
    prepare: (sql) => new Statement(sql),
    // Comme D1 : les requêtes d'un lot passent ensemble, dans une seule transaction.
    async batch(statements) {
      const results = await client.batch(statements.map((s) => s.toLibsql()), 'write');
      return results.map(resultOf);
    },
  };
}
