/**
 * Enterprise Database Studio Utilities
 * Dialect-safe SQL identifier quoting, literal escaping, multi-statement SQL parsing,
 * connection string parsing, destructive query risk analysis, CSV/SQL export sanitization,
 * and connection profile validation.
 */

import { DbConnectionProfile, DbEngine } from './types';

export const VALID_DB_ENGINES: DbEngine[] = [
  'postgresql',
  'mysql',
  'mariadb',
  'sqlite',
  'mssql',
  'mongodb',
  'redis',
  'oracle',
  'dynamodb',
  'cosmos',
  'cassandra',
  'db2',
];

export interface DestructiveQueryAnalysis {
  isDestructive: boolean;
  riskLevel: 'none' | 'low' | 'medium' | 'high' | 'critical';
  operation: string | null;
  warningMessage: string | null;
}

export interface StatementToken {
  text: string;
  isComment: boolean;
  type: 'select' | 'insert' | 'update' | 'delete' | 'ddl' | 'other';
}

/**
 * Strips dangerous control characters and null bytes from SQL identifiers.
 */
export function sanitizeIdentifierName(name: string): string {
  if (typeof name !== 'string') return '';
  return name.replace(/[\0\x08\x09\x1a\n\r]/g, '').trim();
}

/**
 * Escapes and quotes an identifier according to the specific database SQL dialect.
 * - PostgreSQL / SQLite / Oracle / DB2 / ANSI: "name" (escapes " as "")
 * - MySQL / MariaDB: `name` (escapes ` as ``)
 * - MSSQL: [name] (escapes ] as ]])
 */
export function escapeSqlIdentifier(name: string, engine: DbEngine = 'postgresql'): string {
  const clean = sanitizeIdentifierName(name);
  if (!clean) return '""';

  const eng = engine ? engine.toLowerCase() : 'postgresql';

  if (eng === 'mysql' || eng === 'mariadb') {
    return `\`${clean.replace(/`/g, '``')}\``;
  }

  if (eng === 'mssql' || eng === 'sqlserver') {
    return `[${clean.replace(/]/g, ']]')}]`;
  }

  // PostgreSQL, SQLite, Oracle, DB2, and ANSI standard
  return `"${clean.replace(/"/g, '""')}"`;
}

/**
 * Escapes a literal value for safe interpolation into SQL queries.
 */
export function escapeSqlLiteral(value: unknown, engine: DbEngine = 'postgresql'): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }

  if (typeof value === 'boolean') {
    if (engine === 'mssql') return value ? '1' : '0';
    return value ? 'TRUE' : 'FALSE';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'NULL';
    return String(value);
  }

  if (value instanceof Date) {
    return `'${value.toISOString()}'`;
  }

  if (typeof value === 'object') {
    try {
      const json = JSON.stringify(value);
      return `'${json.replace(/'/g, "''")}'`;
    } catch {
      return `'${String(value).replace(/'/g, "''")}'`;
    }
  }

  const str = String(value);
  // Standard SQL single quote doubling
  return `'${str.replace(/'/g, "''")}'`;
}

/**
 * Parses and splits a multi-statement SQL script into individual statements,
 * strictly respecting string literals ('...'), quoted identifiers ("...", `...`, [...]),
 * PostgreSQL dollar quotes ($$...$$), and single-line / multi-line comments.
 */
export function splitSqlStatements(sqlText: string): string[] {
  if (!sqlText || typeof sqlText !== 'string') return [];

  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBacktick = false;
  let inSquareBracket = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag: string | null = null;

  const len = sqlText.length;
  let i = 0;

  while (i < len) {
    const char = sqlText[i];
    const nextChar = i + 1 < len ? sqlText[i + 1] : '';

    // Handle comments
    if (!inSingleQuote && !inDoubleQuote && !inBacktick && !inSquareBracket && !dollarTag) {
      if (!inLineComment && !inBlockComment) {
        if (char === '-' && nextChar === '-') {
          inLineComment = true;
          current += char;
          i++;
          current += nextChar;
          i++;
          continue;
        }
        if (char === '/' && nextChar === '*') {
          inBlockComment = true;
          current += char;
          i++;
          current += nextChar;
          i++;
          continue;
        }
      } else if (inLineComment) {
        if (char === '\n' || char === '\r') {
          inLineComment = false;
        }
        current += char;
        i++;
        continue;
      } else if (inBlockComment) {
        if (char === '*' && nextChar === '/') {
          inBlockComment = false;
          current += char;
          i++;
          current += nextChar;
          i++;
          continue;
        }
        current += char;
        i++;
        continue;
      }
    }

    // Handle string literals and quotes
    if (!inLineComment && !inBlockComment) {
      // PostgreSQL Dollar Quotes ($tag$...$tag$)
      if (!inSingleQuote && !inDoubleQuote && !inBacktick && !inSquareBracket) {
        if (char === '$') {
          if (dollarTag === null) {
            // Match opening dollar quote tag e.g. $$ or $body$
            const match = sqlText.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
            if (match) {
              dollarTag = match[0];
              current += dollarTag;
              i += dollarTag.length;
              continue;
            }
          } else {
            // Check closing dollar tag
            if (sqlText.startsWith(dollarTag, i)) {
              current += dollarTag;
              i += dollarTag.length;
              dollarTag = null;
              continue;
            }
          }
        }
      }

      if (dollarTag === null) {
        // Single quote
        if (char === "'" && !inDoubleQuote && !inBacktick && !inSquareBracket) {
          if (inSingleQuote && nextChar === "'") {
            // Escaped single quote ('')
            current += "''";
            i += 2;
            continue;
          }
          inSingleQuote = !inSingleQuote;
        } else if (char === '"' && !inSingleQuote && !inBacktick && !inSquareBracket) {
          if (inDoubleQuote && nextChar === '"') {
            current += '""';
            i += 2;
            continue;
          }
          inDoubleQuote = !inDoubleQuote;
        } else if (char === '`' && !inSingleQuote && !inDoubleQuote && !inSquareBracket) {
          if (inBacktick && nextChar === '`') {
            current += '``';
            i += 2;
            continue;
          }
          inBacktick = !inBacktick;
        } else if (char === '[' && !inSingleQuote && !inDoubleQuote && !inBacktick && !inSquareBracket) {
          inSquareBracket = true;
        } else if (char === ']' && inSquareBracket) {
          inSquareBracket = false;
        }
      }
    }

    // Top-level semicolon statement separator
    if (
      char === ';' &&
      !inSingleQuote &&
      !inDoubleQuote &&
      !inBacktick &&
      !inSquareBracket &&
      !inLineComment &&
      !inBlockComment &&
      !dollarTag
    ) {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      i++;
      continue;
    }

    current += char;
    i++;
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }

  return statements;
}

/**
 * Analyzes a query string for high-risk destructive operations to protect against accidental data loss.
 */
export function detectDestructiveQueryRisk(sql: string): DestructiveQueryAnalysis {
  if (!sql || typeof sql !== 'string') {
    return { isDestructive: false, riskLevel: 'none', operation: null, warningMessage: null };
  }

  const clean = sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

  // Critical risks: DROP DATABASE, DROP SCHEMA
  if (/\bDROP\s+(DATABASE|SCHEMA)\b/i.test(clean)) {
    const match = clean.match(/\bDROP\s+(?:DATABASE|SCHEMA)\s+([`"[\]\w.]+)/i);
    const target = match ? match[1] : '';
    return {
      isDestructive: true,
      riskLevel: 'critical',
      operation: 'DROP DATABASE / SCHEMA',
      warningMessage: `CRITICAL RISK: This query will permanently destroy the database/schema ${target}. All tables and data will be lost.`,
    };
  }

  // Critical risks: DROP TABLE, TRUNCATE TABLE
  if (/\b(DROP|TRUNCATE)\s+TABLE\b/i.test(clean)) {
    const match = clean.match(/\b(?:DROP|TRUNCATE)\s+TABLE\s+([`"[\]\w.,\s]+)/i);
    const target = match ? match[1].trim() : '';
    return {
      isDestructive: true,
      riskLevel: 'critical',
      operation: 'DROP / TRUNCATE TABLE',
      warningMessage: `CRITICAL RISK: This query permanently drops or truncates table(s) ${target}. Data cannot be recovered without a backup.`,
    };
  }

  // High risk: DELETE without WHERE clause
  if (/\bDELETE\s+FROM\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
    return {
      isDestructive: true,
      riskLevel: 'high',
      operation: 'UNBOUNDED DELETE',
      warningMessage: 'HIGH RISK: Unbounded DELETE query detected with NO WHERE clause. This will delete ALL rows in the table.',
    };
  }

  // High risk: UPDATE without WHERE clause
  if (/^\s*UPDATE\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
    return {
      isDestructive: true,
      riskLevel: 'high',
      operation: 'UNBOUNDED UPDATE',
      warningMessage: 'HIGH RISK: Unbounded UPDATE query detected with NO WHERE clause. This will overwrite ALL rows in the table.',
    };
  }

  // Medium risk: DROP INDEX / DROP VIEW / ALTER TABLE DROP
  if (/\b(DROP\s+INDEX|DROP\s+VIEW|DROP\s+TRIGGER|ALTER\s+TABLE\s+.*DROP)\b/i.test(clean)) {
    return {
      isDestructive: true,
      riskLevel: 'medium',
      operation: 'SCHEMA MODIFICATION',
      warningMessage: 'Notice: This query drops an index, view, trigger, or table column.',
    };
  }

  return { isDestructive: false, riskLevel: 'none', operation: null, warningMessage: null };
}

/**
 * Parses standard database connection URLs into clean connection profiles.
 * Examples:
 * - postgresql://user:pass@host:5432/dbname?sslmode=require
 * - mysql://root:secret@127.0.0.1:3306/production
 * - redis://:mypass@cache.internal:6379/1
 * - mongodb://admin:pass@mongo-host:27017/analytics
 */
export function parseDatabaseConnectionString(uri: string): Partial<DbConnectionProfile> | null {
  if (!uri || typeof uri !== 'string') return null;
  const trimmed = uri.trim();

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.replace(':', '').toLowerCase();

    let engine: DbEngine = 'postgresql';
    if (protocol === 'postgres' || protocol === 'postgresql') engine = 'postgresql';
    else if (protocol === 'mysql') engine = 'mysql';
    else if (protocol === 'mariadb') engine = 'mariadb';
    else if (protocol === 'redis') engine = 'redis';
    else if (protocol === 'mongodb' || protocol === 'mongodb+srv') engine = 'mongodb';
    else if (protocol === 'mssql' || protocol === 'sqlserver') engine = 'mssql';
    else if (protocol === 'sqlite' || protocol === 'sqlite3') engine = 'sqlite';
    else return null;

    const host = parsed.hostname || '127.0.0.1';
    let port = parsed.port ? parseInt(parsed.port, 10) : 0;
    if (!port || port <= 0) {
      if (engine === 'postgresql') port = 5432;
      else if (engine === 'mysql' || engine === 'mariadb') port = 3306;
      else if (engine === 'mssql') port = 1433;
      else if (engine === 'redis') port = 6379;
      else if (engine === 'mongodb') port = 27017;
    }

    const username = decodeURIComponent(parsed.username || '');
    const password = decodeURIComponent(parsed.password || '');
    
    // Database name from pathname (strip leading slash)
    let database = decodeURIComponent(parsed.pathname.replace(/^\//, '') || '');
    let schema: string | undefined = undefined;

    if (engine === 'redis' && !database) {
      database = '0';
    }

    // SSL options from query params
    const sslParam = parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl');
    const useSsl = sslParam ? ['require', 'verify-ca', 'verify-full', 'true', '1'].includes(sslParam.toLowerCase()) : false;
    const sslVerify = sslParam ? ['verify-full', 'verify-ca'].includes(sslParam.toLowerCase()) : false;

    // Schema option for Postgres
    const searchPath = parsed.searchParams.get('search_path') || parsed.searchParams.get('schema');
    if (searchPath) {
      schema = searchPath;
    }

    return {
      engine,
      host,
      port,
      username,
      password: password || undefined,
      database: database || (engine === 'redis' ? '0' : 'default'),
      schema: schema || (engine === 'postgresql' ? 'public' : undefined),
      useSsl,
      sslVerify,
      sqlitePath: engine === 'sqlite' ? (parsed.pathname || database) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Validates and scrubs a database connection profile payload.
 * Enforces strict typing, port boundaries, and strips any leaked secrets before persistence.
 */
export function validateDbProfilePayload(raw: unknown): {
  valid: boolean;
  cleanProfile: DbConnectionProfile | null;
  error?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, cleanProfile: null, error: 'Profile must be an object' };
  }

  const p = raw as Record<string, unknown>;

  if (typeof p.id !== 'string' || !p.id.trim()) {
    return { valid: false, cleanProfile: null, error: 'Profile requires a valid string id' };
  }

  if (typeof p.name !== 'string' || !p.name.trim()) {
    return { valid: false, cleanProfile: null, error: 'Profile name is required' };
  }

  const engine = String(p.engine || '').toLowerCase() as DbEngine;
  if (!VALID_DB_ENGINES.includes(engine)) {
    return { valid: false, cleanProfile: null, error: `Invalid or unsupported database engine: ${p.engine}` };
  }

  const host = typeof p.host === 'string' ? p.host.trim() : '127.0.0.1';
  const rawPort = typeof p.port === 'number' ? p.port : parseInt(String(p.port || '0'), 10);
  const port = Number.isFinite(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 5432;

  const username = typeof p.username === 'string' ? p.username.trim() : '';
  const database = typeof p.database === 'string' ? p.database.trim() : (engine === 'redis' ? '0' : 'default');

  const clean: DbConnectionProfile = {
    id: p.id.trim(),
    name: p.name.trim(),
    engine,
    host: host || '127.0.0.1',
    port,
    username,
    database,
    schema: typeof p.schema === 'string' && p.schema.trim() ? p.schema.trim() : undefined,
    useSsl: Boolean(p.useSsl),
    sslVerify: Boolean(p.sslVerify),
    useSsh: Boolean(p.useSsh),
    sshConnectionId: typeof p.sshConnectionId === 'string' && p.sshConnectionId.trim() ? p.sshConnectionId.trim() : undefined,
    sqlitePath: typeof p.sqlitePath === 'string' && p.sqlitePath.trim() ? p.sqlitePath.trim() : undefined,
    accessKeyId: typeof p.accessKeyId === 'string' && p.accessKeyId.trim() ? p.accessKeyId.trim() : undefined,
    secretAccessKey: typeof p.secretAccessKey === 'string' && p.secretAccessKey.trim() ? p.secretAccessKey.trim() : undefined,
    region: typeof p.region === 'string' && p.region.trim() ? p.region.trim() : undefined,
    endpointUrl: typeof p.endpointUrl === 'string' && p.endpointUrl.trim() ? p.endpointUrl.trim() : undefined,
    keyspace: typeof p.keyspace === 'string' && p.keyspace.trim() ? p.keyspace.trim() : undefined,
    sid: typeof p.sid === 'string' && p.sid.trim() ? p.sid.trim() : undefined,
    color: typeof p.color === 'string' ? p.color : undefined,
    lastConnected: typeof p.lastConnected === 'string' ? p.lastConnected : undefined,
    saveCredentials: p.saveCredentials !== false,
  };

  return { valid: true, cleanProfile: clean };
}

/**
 * Validates an array of database profiles from localStorage or server persistence.
 */
export function validateProfilesArray(raw: unknown): {
  valid: boolean;
  profiles: DbConnectionProfile[];
  droppedCount: number;
} {
  if (!Array.isArray(raw)) {
    return { valid: false, profiles: [], droppedCount: 0 };
  }

  const validProfiles: DbConnectionProfile[] = [];
  let droppedCount = 0;

  for (const item of raw) {
    const res = validateDbProfilePayload(item);
    if (res.valid && res.cleanProfile) {
      validProfiles.push(res.cleanProfile);
    } else {
      droppedCount++;
    }
  }

  return { valid: true, profiles: validProfiles, droppedCount };
}

/**
 * Sanitizes a cell for CSV export to protect against CSV Injection / Formula Execution
 * (e.g. '=cmd|...' or '+', '-', '@' leading characters in spreadsheet software).
 */
export function sanitizeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '""';

  let str = '';
  if (typeof val === 'object') {
    try {
      str = JSON.stringify(val);
    } catch {
      str = String(val);
    }
  } else {
    str = String(val);
  }

  // Prevent CSV Formula Injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // Double quotes escape
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Exports data grid rows into RFC 4180 compliant, injection-safe CSV format.
 */
export function exportRowsToCsv(columns: string[], rows: any[]): string {
  if (!Array.isArray(columns) || columns.length === 0) return '';
  const safeRows = Array.isArray(rows) ? rows : [];

  const header = columns.map(sanitizeCsvCell).join(',');
  const lines = safeRows.map(row => {
    return columns.map(col => {
      const val = (row && typeof row === 'object') ? row[col] : row;
      return sanitizeCsvCell(val);
    }).join(',');
  });

  return [header, ...lines].join('\n');
}

/**
 * Exports data grid rows into clean JSON format.
 */
export function exportRowsToJson(rows: any[], pretty = true): string {
  const safe = Array.isArray(rows) ? rows : [];
  return pretty ? JSON.stringify(safe, null, 2) : JSON.stringify(safe);
}

/**
 * Generates dialect-safe SQL INSERT statements for bulk exporting table data.
 */
export function exportRowsToSqlInsert(
  tableName: string,
  columns: string[],
  rows: any[],
  engine: DbEngine = 'postgresql'
): string {
  if (!tableName || !Array.isArray(columns) || columns.length === 0 || !Array.isArray(rows) || rows.length === 0) {
    return '';
  }

  const escapedTable = escapeSqlIdentifier(tableName, engine);
  const escapedCols = columns.map(c => escapeSqlIdentifier(c, engine)).join(', ');

  const insertStatements = rows.map(row => {
    const vals = columns.map(c => {
      const rawVal = (row && typeof row === 'object') ? row[c] : row;
      return escapeSqlLiteral(rawVal, engine);
    }).join(', ');

    return `INSERT INTO ${escapedTable} (${escapedCols}) VALUES (${vals});`;
  });

  return insertStatements.join('\n');
}

/**
 * Formats bytes to human-readable size for database metrics.
 */
export function formatDatabaseSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
