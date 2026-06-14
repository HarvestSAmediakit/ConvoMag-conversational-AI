import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

console.log('--- DATABASE CONFIG IN SEVER ---');
console.log('DATABASE_URL:', process.env.DATABASE_URL);
console.log('SQL_HOST:', process.env.SQL_HOST);
console.log('SQL_USER:', process.env.SQL_USER);
console.log('SQL_DB_NAME:', process.env.SQL_DB_NAME);
console.log('PORT:', process.env.PORT);

async function testConnection() {
  const dbUrl = process.env.DATABASE_URL;
  const sqlHost = process.env.SQL_HOST;
  
  const dbConfig: any = {};
  if (sqlHost) {
    dbConfig.host = sqlHost;
    dbConfig.user = process.env.SQL_USER;
    dbConfig.password = process.env.SQL_PASSWORD;
    dbConfig.database = process.env.SQL_DB_NAME;
  } else if (dbUrl) {
    dbConfig.connectionString = dbUrl;
  } else {
    console.log('No SQL_HOST or DATABASE_URL provided');
    return;
  }
  
  console.log('Attempting to connect with config:', {
    host: dbConfig.host || 'from URL',
    user: dbConfig.user || 'from URL',
    database: dbConfig.database || 'from URL'
  });
  
  const pool = new Pool(dbConfig);
  try {
    const start = Date.now();
    const res = await pool.query('SELECT NOW()');
    console.log('SUCCESS! SELECT NOW() returned:', res.rows[0], 'in', Date.now() - start, 'ms');
  } catch (err: any) {
    console.error('CONNECTION FAILURE:', err.message);
    console.error(err);
  } finally {
    await pool.end();
  }
}

testConnection();
