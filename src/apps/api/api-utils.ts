import { ApiTabState, ApiCollection, ApiEnvironment, ApiHeader, ApiQueryParam, HttpMethod, BodyType, SavedRequest } from './types';

/**
 * Parses a cURL command into an ApiTabState partial
 */
export function parseCurlCommand(curlStr: string): Partial<ApiTabState> {
  if (!curlStr || typeof curlStr !== 'string') {
    throw new Error('Empty cURL command');
  }

  // Normalize multi-line cURL with backslash continuations
  const normalized = curlStr
    .replace(/\\\r?\n\s*/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();

  if (!/^curl\b/i.test(normalized)) {
    throw new Error("Command must start with 'curl'");
  }

  // Tokenize preserving single and double quoted strings
  const tokens: string[] = [];
  const tokenRegex = /[^\s"']+|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match[1] !== undefined) {
      // Double quoted
      tokens.push(match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    } else if (match[2] !== undefined) {
      // Single quoted
      tokens.push(match[2].replace(/'\\''/g, "'"));
    } else {
      tokens.push(match[0]);
    }
  }

  let method: HttpMethod = 'GET';
  let url = '';
  const headers: ApiHeader[] = [];
  let rawBody = '';
  let bodyType: BodyType = 'none';

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];

    if (t === '-X' || t === '--request') {
      if (i + 1 < tokens.length) {
        const m = tokens[++i].toUpperCase();
        if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(m)) {
          method = m as HttpMethod;
        }
      }
    } else if (t === '-H' || t === '--header') {
      if (i + 1 < tokens.length) {
        const rawHeader = tokens[++i];
        const colonIdx = rawHeader.indexOf(':');
        if (colonIdx > 0) {
          const key = rawHeader.slice(0, colonIdx).trim();
          const value = rawHeader.slice(colonIdx + 1).trim();
          headers.push({ key, value, enabled: true });
        }
      }
    } else if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') {
      if (i + 1 < tokens.length) {
        rawBody = tokens[++i];
        if (method === 'GET') method = 'POST';
        bodyType = 'raw';
        try {
          JSON.parse(rawBody);
          bodyType = 'json';
        } catch {}
      }
    } else if (t === '--url') {
      if (i + 1 < tokens.length) {
        url = tokens[++i];
      }
    } else if (t === '-u' || t === '--user') {
      if (i + 1 < tokens.length) {
        const userPass = tokens[++i];
        const colonIdx = userPass.indexOf(':');
        const user = colonIdx >= 0 ? userPass.slice(0, colonIdx) : userPass;
        const pass = colonIdx >= 0 ? userPass.slice(colonIdx + 1) : '';
        const b64 = btoa(`${user}:${pass}`);
        headers.push({ key: 'Authorization', value: `Basic ${b64}`, enabled: true });
      }
    } else if (!t.startsWith('-') && !url && (t.startsWith('http://') || t.startsWith('https://') || t.includes('.'))) {
      url = t;
    }
  }

  // Parse query parameters from URL if present
  const { baseUrl, params } = parseQueryParamsFromUrl(url);

  return {
    method,
    url: baseUrl,
    headers,
    queryParams: params,
    rawBody,
    bodyType: rawBody ? bodyType : 'none',
  };
}

/**
 * Extracts base URL and query parameters from a full URL string
 */
export function parseQueryParamsFromUrl(fullUrl: string): { baseUrl: string; params: ApiQueryParam[] } {
  if (!fullUrl) return { baseUrl: '', params: [] };

  const qIdx = fullUrl.indexOf('?');
  if (qIdx === -1) {
    return { baseUrl: fullUrl, params: [] };
  }

  const baseUrl = fullUrl.slice(0, qIdx);
  const queryString = fullUrl.slice(qIdx + 1);
  const params: ApiQueryParam[] = [];

  const pairs = queryString.split('&');
  for (const p of pairs) {
    if (!p) continue;
    const eqIdx = p.indexOf('=');
    if (eqIdx === -1) {
      params.push({ key: decodeURIComponent(p), value: '', enabled: true });
    } else {
      const key = decodeURIComponent(p.slice(0, eqIdx));
      const value = decodeURIComponent(p.slice(eqIdx + 1));
      params.push({ key, value, enabled: true });
    }
  }

  return { baseUrl, params };
}

/**
 * Synchronizes a base URL with query parameter list
 */
export function syncUrlWithQueryParams(baseUrl: string, params: ApiQueryParam[]): string {
  const cleanBase = baseUrl ? baseUrl.split('?')[0] : '';
  const enabledParams = (params || []).filter(p => p.enabled && p.key.trim());

  if (enabledParams.length === 0) {
    return cleanBase;
  }

  const searchParams = new URLSearchParams();
  for (const p of enabledParams) {
    searchParams.append(p.key.trim(), p.value || '');
  }

  const queryStr = searchParams.toString();
  return queryStr ? `${cleanBase}?${queryStr}` : cleanBase;
}

/**
 * Formats a clean cURL command string from an ApiTabState
 */
export function buildCurlSnippet(tab: ApiTabState): string {
  const method = tab.method;
  const url = tab.url;
  const activeHeaders = tab.headers.filter(h => h.enabled && h.key.trim());

  let cmd = `curl -X ${method} \\\n  '${url}'`;

  // Include Auth header if defined
  if (tab.auth.type === 'bearer' && tab.auth.bearerToken?.trim()) {
    cmd += ` \\\n  -H 'Authorization: Bearer ${tab.auth.bearerToken.trim()}'`;
  } else if (tab.auth.type === 'basic' && tab.auth.basicUser) {
    const creds = btoa(`${tab.auth.basicUser}:${tab.auth.basicPass || ''}`);
    cmd += ` \\\n  -H 'Authorization: Basic ${creds}'`;
  } else if (tab.auth.type === 'apikey' && tab.auth.apiKeyName && tab.auth.apiKeyValue && tab.auth.apiKeyLocation !== 'query') {
    cmd += ` \\\n  -H '${tab.auth.apiKeyName}: ${tab.auth.apiKeyValue}'`;
  }

  for (const h of activeHeaders) {
    cmd += ` \\\n  -H '${h.key}: ${h.value}'`;
  }

  if (tab.bodyType !== 'none' && tab.rawBody?.trim()) {
    if (tab.bodyType === 'json') {
      if (!activeHeaders.some(h => h.key.toLowerCase() === 'content-type')) {
        cmd += ` \\\n  -H 'Content-Type: application/json'`;
      }
    }
    const escaped = tab.rawBody.replace(/'/g, "'\\''");
    cmd += ` \\\n  --data '${escaped}'`;
  }

  return cmd;
}

/**
 * Imports collections from Postman v2.1 or SSH Desktop JSON format
 */
export function importCollectionsFromJson(jsonContent: string): {
  collections: ApiCollection[];
  environments?: ApiEnvironment[];
} {
  if (!jsonContent || typeof jsonContent !== 'string') {
    throw new Error('Empty file content');
  }

  let parsed: any;
  try {
    parsed = JSON.parse(jsonContent);
  } catch (err: any) {
    throw new Error(`Invalid JSON format: ${err?.message || err}`);
  }

  // 1. SSH Desktop Bundle Format
  if (parsed.schema === 'sshdesktop-api-bundle-v1' || (Array.isArray(parsed.collections) && !parsed.info)) {
    const collections: ApiCollection[] = (parsed.collections || []).map((c: any) => ({
      id: c.id || `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: c.name || 'Imported Collection',
      description: c.description || '',
      requests: Array.isArray(c.requests) ? c.requests : [],
    }));
    return {
      collections,
      environments: Array.isArray(parsed.environments) ? parsed.environments : undefined,
    };
  }

  // 2. Postman Collection v2.0 / v2.1 Format
  if (parsed.info && (parsed.item || parsed.items)) {
    const colName = parsed.info.name || 'Postman Collection';
    const colDesc = typeof parsed.info.description === 'string' ? parsed.info.description : '';
    const items = parsed.item || parsed.items || [];

    const requests: SavedRequest[] = [];

    const traverseItems = (list: any[]) => {
      for (const item of list) {
        if (item.request) {
          const req = item.request;
          const method = (req.method || 'GET').toUpperCase() as HttpMethod;
          let rawUrl = '';
          if (typeof req.url === 'string') {
            rawUrl = req.url;
          } else if (req.url && req.url.raw) {
            rawUrl = req.url.raw;
          }

          const headers: ApiHeader[] = [];
          if (Array.isArray(req.header)) {
            for (const h of req.header) {
              if (h.key) {
                headers.push({
                  key: h.key,
                  value: h.value || '',
                  enabled: h.disabled !== true,
                });
              }
            }
          }

          let bodyType: BodyType = 'none';
          let rawBody = '';
          if (req.body) {
            if (req.body.mode === 'raw') {
              rawBody = req.body.raw || '';
              bodyType = 'raw';
              try {
                JSON.parse(rawBody);
                bodyType = 'json';
              } catch {}
            } else if (req.body.mode === 'urlencoded') {
              bodyType = 'x-www-form-urlencoded';
              rawBody = Array.isArray(req.body.urlencoded)
                ? req.body.urlencoded.map((u: any) => `${encodeURIComponent(u.key)}=${encodeURIComponent(u.value)}`).join('&')
                : '';
            }
          }

          let { baseUrl, params: queryParams } = parseQueryParamsFromUrl(rawUrl);
          if (queryParams.length === 0 && req.url && Array.isArray(req.url.query)) {
            queryParams = req.url.query.map((q: any) => ({
              key: q.key || '',
              value: q.value || '',
              enabled: q.disabled !== true,
            }));
          }

          let auth: any = { type: 'none' };
          if (req.auth) {
            if (req.auth.type === 'bearer' && Array.isArray(req.auth.bearer)) {
              const tokenObj = req.auth.bearer.find((b: any) => b.key === 'token');
              if (tokenObj?.value) {
                auth = { type: 'bearer', bearerToken: tokenObj.value };
              }
            } else if (req.auth.type === 'basic' && Array.isArray(req.auth.basic)) {
              const u = req.auth.basic.find((b: any) => b.key === 'username')?.value || '';
              const p = req.auth.basic.find((b: any) => b.key === 'password')?.value || '';
              auth = { type: 'basic', basicUser: u, basicPass: p };
            }
          }

          requests.push({
            id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: item.name || 'Imported Request',
            method,
            url: baseUrl || rawUrl,
            useSshTunnel: true,
            headers,
            queryParams,
            auth,
            bodyType,
            rawBody,
            formData: [],
            updatedAt: new Date().toISOString(),
          });
        } else if (Array.isArray(item.item)) {
          traverseItems(item.item);
        }
      }
    };

    traverseItems(items);

    const collection: ApiCollection = {
      id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: colName,
      description: colDesc,
      requests,
    };

    return { collections: [collection] };
  }

  // 3. Fallback: Array of collections
  if (Array.isArray(parsed)) {
    return {
      collections: parsed.map((c: any) => ({
        id: c.id || `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: c.name || 'Imported Collection',
        description: c.description || '',
        requests: Array.isArray(c.requests) ? c.requests : [],
      })),
    };
  }

  throw new Error('Unrecognized API collection file format');
}
