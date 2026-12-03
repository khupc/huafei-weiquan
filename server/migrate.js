// 建表：node migrate.js（读 DATABASE_URL）。可重复执行。
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

async function migrate(connectionString) {
  const c = new Client({ connectionString });
  await c.connect();
  try { await c.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')); } finally { await c.end(); }
}

module.exports = { migrate };

if (require.main === module) {
  migrate(process.env.DATABASE_URL).then(() => console.log('schema ok')).catch(e => { console.error(e.message); process.exit(1); });
}
