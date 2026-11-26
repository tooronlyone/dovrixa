import { neon } from '@neondatabase/serverless';
import { readFile, unlink } from 'node:fs/promises';
process.loadEnvFile('.env.local');
const config=JSON.parse(await readFile('.tooling/feature-test.json','utf8'));
if(!/^chatbox_test_\d+$/.test(config.database)) throw new Error('Refusing to remove an unexpected database');
const sql=neon(process.env.DATABASE_URL!);
await sql.query(`DROP DATABASE ${config.database} WITH (FORCE)`);
await unlink('.tooling/feature-test.json');
console.log('Disposable feature-test database and temporary session file removed.');
