// Creates RentFlow's database and its three roles on a managed PostgreSQL, where
// there is no first-start script to do it (infrastructure/docker/postgres/init-roles.sh
// does the same for a container).
//
//   rentflow_migrator  owns the schema; used only to run migrations
//   rentflow_app       runtime role; row-level security is enforced
//   rentflow_platform  platform administration and cross-tenant jobs (BYPASSRLS)
//
// Reads DATABASE_ADMIN_URL (the database service's own superuser address) and
// DB_MIGRATOR_PASSWORD, DB_APP_PASSWORD, DB_PLATFORM_PASSWORD. Safe to repeat:
// it sets the passwords again each time, so changing a variable changes the role.
// Prints no credentials.
import pg from 'pg';

const DATABASE = process.env.DB_NAME ?? 'rentflow';
const ROLES = [
  {
    name: 'rentflow_migrator',
    options: 'LOGIN CREATEDB',
    password: process.env.DB_MIGRATOR_PASSWORD,
  },
  { name: 'rentflow_app', options: 'LOGIN', password: process.env.DB_APP_PASSWORD },
  {
    name: 'rentflow_platform',
    options: 'LOGIN BYPASSRLS',
    password: process.env.DB_PLATFORM_PASSWORD,
  },
];

const say = (message) => process.stdout.write(`bootstrap-roles: ${message}\n`);

const missing = [
  ...(process.env.DATABASE_ADMIN_URL ? [] : ['DATABASE_ADMIN_URL']),
  ...ROLES.filter((role) => !role.password).map(
    (role) => `DB_${role.name.replace('rentflow_', '').toUpperCase()}_PASSWORD`,
  ),
];
if (missing.length > 0) {
  process.stderr.write(`bootstrap-roles: missing ${missing.join(', ')}\n`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
await client.connect();
try {
  /** Builds a statement with identifiers and literals quoted by the server, then runs it. */
  const run = async (template, ...values) => {
    const { rows } = await client.query(
      `SELECT format($1, ${values.map((_, i) => `$${i + 2}::text`).join(', ')}) AS sql`,
      [template, ...values],
    );
    await client.query(rows[0].sql);
  };

  for (const role of ROLES) {
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [
      role.name,
    ]);
    await run(
      `${rowCount ? 'ALTER' : 'CREATE'} ROLE %I ${role.options} PASSWORD %L`,
      role.name,
      role.password,
    );
    say(`${role.name} ${rowCount ? 'kept' : 'created'}`);
  }

  const { rowCount: exists } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    DATABASE,
  ]);
  if (!exists) {
    // A managed superuser is often not a true one: it must hold the role to hand it a database.
    await run('GRANT %I TO CURRENT_USER', 'rentflow_migrator');
    await run('CREATE DATABASE %I OWNER %I', DATABASE, 'rentflow_migrator');
  }
  await run('REVOKE ALL ON DATABASE %I FROM PUBLIC', DATABASE);
  await run('GRANT CONNECT ON DATABASE %I TO rentflow_app, rentflow_platform', DATABASE);
  say(`database ${DATABASE} ${exists ? 'kept' : 'created'}`);
} finally {
  await client.end();
}
