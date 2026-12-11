export interface D1Config {
  accountId: string;
  databaseId: string;
  apiToken: string;
}

const globalD1 = globalThis as typeof globalThis & {
  __nadidonorD1SchemaReady?: boolean;
  __nadidonorD1Queue?: Promise<void>;
};

export function getD1Config(): D1Config | null {
  const accountId = (process.env['CLOUDFLARE_ACCOUNT_ID'] || '').trim();
  const databaseId = (process.env['CLOUDFLARE_D1_DATABASE_ID'] || '').trim();
  const apiToken = (process.env['CLOUDFLARE_API_TOKEN'] || '').trim();

  if (!accountId || !databaseId || !apiToken) return null;

  // Strict ID validation so URL path cannot be manipulated
  if (!/^[a-f0-9]{16,64}$/i.test(accountId) || !/^[a-f0-9-]{16,64}$/i.test(databaseId)) {
    return null;
  }

  return { accountId, databaseId, apiToken };
}

export function isD1Configured(): boolean {
  return getD1Config() !== null;
}

export async function queryD1<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const cfg = getD1Config();
  if (!cfg) {
    throw new Error('Cloudflare D1 belum dikonfigurasi.');
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/d1/database/${cfg.databaseId}/query`;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
      });

      const payload = (await resp.json().catch(() => null)) as {
        success?: boolean;
        errors?: Array<{ message?: string }>;
        result?: Array<{ success?: boolean; results?: T[] }>;
      } | null;

      if (resp.ok && payload?.success) {
        return payload.result?.[0]?.results ?? [];
      }

      const errText =
        payload?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
        `HTTP ${resp.status}`;
      lastError = new Error(`Cloudflare D1 error: ${errText}`);

      if ((resp.status === 429 || resp.status >= 500) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        continue;
      }
      throw lastError;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Cloudflare D1 network error');
      if (attempt < 2 && !lastError.message.startsWith('Cloudflare D1 error:')) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new Error('Cloudflare D1 query failed');
}

export async function ensureD1Schema(): Promise<boolean> {
  if (!isD1Configured()) return false;
  if (globalD1.__nadidonorD1SchemaReady) return true;

  await queryD1(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      provider TEXT NOT NULL DEFAULT 'email',
      password_hash TEXT,
      blood_type TEXT,
      phone TEXT,
      city TEXT,
      linked_donor_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    )
  `);

  await queryD1(`
    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'avatar',
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  await queryD1(`
    CREATE TABLE IF NOT EXISTS app_collections (
      collection_key TEXT PRIMARY KEY,
      json_data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await queryD1(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL
    )
  `);

  globalD1.__nadidonorD1SchemaReady = true;
  return true;
}

export function enqueueD1Task(task: () => Promise<void>): void {
  const prev = globalD1.__nadidonorD1Queue ?? Promise.resolve();
  globalD1.__nadidonorD1Queue = prev
    .then(task)
    .catch((err) => {
      console.error('Cloudflare D1 sync error:', err);
    });
}
