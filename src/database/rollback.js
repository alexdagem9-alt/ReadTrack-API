import { pathToFileURL } from 'node:url';
import pool from '../config/db.js';
import { down as rollbackDigitalLibraryUpgrade } from './migrations/002_digital_library_upgrade.js';

export async function runRollback() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(847291)');
    await rollbackDigitalLibraryUpgrade(client);
    await client.query('COMMIT');
    console.log('Digital library upgrade migration rolled back successfully.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Rollback failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runRollback()
    .then(() => pool.end())
    .catch(() => process.exit(1));
}
