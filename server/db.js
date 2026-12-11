const fs = require('node:fs');
const path = require('node:path');
const { Pool, types } = require('pg');

// A deadline is a calendar date. Keep it as 'YYYY-MM-DD' text, so pg never shifts it into the server's own timezone.
types.setTypeParser(types.builtins.DATE, (value) => value);

const defaultCertificatePath = path.join(__dirname, '..', 'certs', 'supabase-ca.crt');

function connectionSettings(connectionString) {
  const url = new URL(connectionString);
  // pg lets sslmode in the address override the ssl settings below, so certificate checking is set here only.
  url.searchParams.delete('sslmode');
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (isLocal) {
    return { connectionString: url.toString(), ssl: false };
  }
  // Supabase signs its certificate with its own root. Checking against it proves we are talking to our database.
  const certificatePath = process.env.DATABASE_CA_CERT_PATH || defaultCertificatePath;
  return { connectionString: url.toString(), ssl: { ca: fs.readFileSync(certificatePath, 'utf8') } };
}

// The rest of the app talks to the database only through query() and transaction(),
// so tests can hand in an in-memory Postgres with the same two functions.
function createDatabase(connectionString) {
  const pool = new Pool({
    ...connectionSettings(connectionString),
    // Supabase's free tier allows few connections, so keep the pool small.
    max: 5,
  });
  pool.on('error', (error) => console.error('Database connection dropped:', error.message));

  return {
    query: (text, params) => pool.query(text, params),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await work({ query: (text, params) => client.query(text, params) });
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

module.exports = { createDatabase };
