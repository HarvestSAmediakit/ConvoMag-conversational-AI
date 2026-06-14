import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import Database from 'better-sqlite3';
import * as schema from './schema';

let pool: any = null;
let dbInstance: ReturnType<typeof drizzle> | null = null;
let sqliteDb: Database.Database | null = null;

// Initialize SQLite fallback database
const initSqliteDb = () => {
  if (sqliteDb) return;
  
  // Use file-based sqlite for persistence across dev server restarts!
  sqliteDb = new Database('convomag.db');
  
  const initSql = `
    CREATE TABLE IF NOT EXISTS publishers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS magazines (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      publisher_id TEXT NOT NULL,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      cover_url TEXT,
      pdf_url TEXT,
      status TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
      ai_enabled BOOLEAN DEFAULT 0 NOT NULL,
      ai_personality TEXT,
      ai_context TEXT,
      tts_enabled BOOLEAN DEFAULT 0 NOT NULL,
      chat_enabled BOOLEAN DEFAULT 0 NOT NULL,
      view_count INTEGER DEFAULT 0 NOT NULL,
      listen_count INTEGER DEFAULT 0 NOT NULL,
      page_count INTEGER DEFAULT 0,
      theme_background TEXT DEFAULT 'slate',
      sound_enabled BOOLEAN DEFAULT 1,
      logo_url TEXT,
      rtl BOOLEAN DEFAULT 0,
      page_transitions_speed INTEGER DEFAULT 1000
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS bookshelves (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      publisher_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookshelf_magazines (
      bookshelf_id TEXT NOT NULL,
      mag_id TEXT NOT NULL,
      position INTEGER DEFAULT 0 NOT NULL,
      PRIMARY KEY (bookshelf_id, mag_id)
    );

    CREATE TABLE IF NOT EXISTS docupipe_extractions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_default',
      file_name TEXT NOT NULL,
      schema_id TEXT,
      schema_name TEXT,
      document_id TEXT,
      job_id TEXT,
      standardization_id TEXT,
      status TEXT NOT NULL,
      result_json TEXT,
      error TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS knowledge_chunks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      embedding TEXT NOT NULL,
      metadata TEXT,
      page_number INTEGER DEFAULT 1,
      bounding_box TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS chunk_embeddings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      chunk_id TEXT NOT NULL,
      embedding TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      stripe_customer_id TEXT NOT NULL,
      stripe_subscription_id TEXT NOT NULL,
      plan TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at DATETIME,
      ended_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      uid TEXT UNIQUE,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      tenant_id TEXT NOT NULL DEFAULT 'tenant_default',
      email_verified BOOLEAN DEFAULT 0,
      mfa_enabled BOOLEAN DEFAULT 0,
      mfa_secret TEXT,
      last_login_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS advertisers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_default',
      name TEXT NOT NULL,
      contact_email TEXT,
      crm_integration TEXT,
      lead_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT,
      resource_id TEXT,
      metadata TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forms_legal_consents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      consent_type TEXT NOT NULL,
      version TEXT NOT NULL,
      ip_address TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS advertiser_products (
      id TEXT PRIMARY KEY,
      advertiser_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agri_insights (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      topic TEXT NOT NULL,
      content TEXT NOT NULL,
      region TEXT,
      source TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_agents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      personality TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enterprise_kb (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      file_type TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      extraction_status TEXT DEFAULT 'pending',
      vector_status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS generated_ecosystems (
      id TEXT PRIMARY KEY,
      magazine_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      website_status TEXT DEFAULT 'none',
      website_url TEXT,
      podcast_status TEXT DEFAULT 'none',
      social_pack_json TEXT,
      seo_pack_json TEXT,
      last_generated_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS white_label_configs (
      tenant_id TEXT PRIMARY KEY,
      brand_name TEXT,
      logo_url TEXT,
      primary_color TEXT,
      custom_domain TEXT,
      support_email TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );

    CREATE TABLE IF NOT EXISTS video_summaries (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      youtube_url TEXT,
      transcript TEXT,
      summary TEXT,
      highlights TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `;
  
  sqliteDb.exec(initSql);
  console.log('[SQLite Setup] SQLite local fallback database initialized and structured.');
};

// PostgreSQL to SQLite translation function
const translatePostgresToSqlite = (sql: string, params: any[]): { sql: string, params: any[] } => {
  let finalSql = sql.trim();
  let finalParams = [...params];
  
  if (finalSql.toUpperCase().startsWith('INSERT INTO')) {
    const returningMatch = finalSql.match(/\s+returning\s+.+$/i);
    const sqlWithoutReturning = returningMatch ? finalSql.substring(0, returningMatch.index) : finalSql;
    
    const match = sqlWithoutReturning.match(/insert\s+into\s+["']?([a-zA-Z0-9_\-]+)["']?\s*\((.+?)\)\s*values\s*\((.+?)\)/i);
    if (match) {
      const tableName = match[1];
      const colsStr = match[2];
      const valsStr = match[3];
      
      const columns = colsStr.split(',').map(s => s.trim().replace(/["']/g, ''));
      const values = valsStr.split(',').map(s => s.trim());
      
      const nonDefaultCols: string[] = [];
      const nonDefaultVals: string[] = [];
      const newParams: any[] = [];
      
      for (let i = 0; i < columns.length; i++) {
        const col = columns[i];
        const val = values[i];
        
        if (val.toLowerCase() === 'default') {
          continue;
        }
        
        nonDefaultCols.push(`"${col}"`);
        nonDefaultVals.push('?');
        
        const phMatch = val.match(/\$(\d+)/);
        if (phMatch) {
          const idx = parseInt(phMatch[1], 10) - 1;
          newParams.push(params[idx]);
        } else {
          newParams.push(val.replace(/['"]/g, ''));
        }
      }
      
      const returningClause = returningMatch ? returningMatch[0] : '';
      finalSql = `INSERT INTO "${tableName}" (${nonDefaultCols.join(', ')}) VALUES (${nonDefaultVals.join(', ')}) ${returningClause}`;
      finalParams = newParams;
    }
  }
  
  // Replace PG placeholders ($1, $2, ...) with SQLite ?
  finalSql = finalSql.replace(/\$(\d+)/g, '?');
  
  const mappedParams = finalParams.map(p => {
    if (typeof p === 'boolean') {
      return p ? 1 : 0;
    }
    if (p instanceof Date) {
      return p.toISOString();
    }
    return p;
  });
  
  return { sql: finalSql, params: mappedParams };
};

// Custom PG Pool Mock subclass delegating entirely to SQLite
class SQLitePgPoolProxy {
  on() { return this; }
  async connect() {
    return {
      query: async (queryTextOrObj: any, values?: any[]) => {
        return this.query(queryTextOrObj, values);
      },
      release: () => {}
    };
  }
  
  query(queryTextOrObj: any, values?: any[]) {
    initSqliteDb();
    const originalSql = typeof queryTextOrObj === 'string' ? queryTextOrObj : queryTextOrObj.text;
    const originalParams = values || (queryTextOrObj && queryTextOrObj.values) || [];
    
    const { sql, params } = translatePostgresToSqlite(originalSql, originalParams);
    
    try {
      const stmt = sqliteDb!.prepare(sql);
      let rows: any[] = [];
      const isSelectOrReturning = sql.trim().toUpperCase().startsWith('SELECT') || sql.includes('RETURNING') || sql.includes('returning');
      
      if (isSelectOrReturning) {
        const rawRows = stmt.all(params);
        if (queryTextOrObj && queryTextOrObj.rowMode === 'array') {
          const cols = stmt.columns();
          rows = rawRows.map(row => cols.map(c => row[c.name]));
        } else {
          rows = rawRows;
        }
      } else {
        stmt.run(params);
      }
      return { rows };
    } catch (err: any) {
      console.error('[DB FALLBACK MOCK SQL ERROR]:', err.message);
      console.error(' - Original SQL:', originalSql);
      console.error(' - Translated SQL:', sql);
      throw err;
    }
  }
  
  async end() {
    if (sqliteDb) {
      sqliteDb.close();
      sqliteDb = null;
    }
  }
}

// Lazy initialization function
export const getDb = () => {
  if (!dbInstance) {
    const dbUrl = process.env.DATABASE_URL;
    const sqlHost = process.env.SQL_HOST;

    const useSqliteFallback = !sqlHost || !dbUrl || dbUrl === 'base' || dbUrl === 'ai-studio-f833fa6d';

    if (useSqliteFallback) {
      console.log('[DB index] Pivoting to local structured SQLite persistent database via PG pool mock to guarantee connectivity.');
      initSqliteDb();
      pool = new SQLitePgPoolProxy();
      dbInstance = drizzle(pool as any, { schema });
    } else {
      const dbConfig: any = {
        connectionTimeoutMillis: 15000,
      };

      if (sqlHost) {
        dbConfig.host = sqlHost;
        dbConfig.user = process.env.SQL_USER;
        dbConfig.password = process.env.SQL_PASSWORD;
        dbConfig.database = process.env.SQL_DB_NAME;
      } else {
        dbConfig.connectionString = dbUrl;
      }

      try {
        console.log('[DB index] Attempting to initialize PostgreSQL connection pool...');
        pool = new Pool(dbConfig);
        
        pool.on('error', (err: any) => {
          console.error('Unexpected error on idle SQL pool client:', err);
        });

        dbInstance = drizzle(pool, { schema });
      } catch (err) {
        console.error('Failed to initialize connection pool. Fallback to SQLITE.', err);
        initSqliteDb();
        pool = new SQLitePgPoolProxy();
        dbInstance = drizzle(pool as any, { schema });
      }
    }
  }
  return dbInstance;
};

export const db = new Proxy({} as any, {
  get: (target, prop, receiver) => {
    const inst = getDb();
    if (!inst) throw new Error('Database is not configured.');
    return Reflect.get(inst, prop, receiver);
  },
});

export const getPool = () => {
  getDb();
  return pool!;
};

export { pool };
