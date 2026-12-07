import { sshExec } from '../../../lib/tauri-bridge';

export interface SshHttpResponse {
  statusCode: number;
  statusText: string;
  contentType: string;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
  bytesReceived: number;
  executedCommand: string;
  isHtml: boolean;
  isJson: boolean;
}

const ALLOWED_HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'HEAD', 'PATCH', 'OPTIONS'] as const;
export type SafeHttpMethod = typeof ALLOWED_HTTP_METHODS[number];

/**
 * Normalizes input text into a complete HTTP/HTTPS URL.
 * Strictly disarms dangerous schemes (javascript:, data:, file:, vbscript:, blob:, etc.).
 */
export function normalizeTargetUrl(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const target = input.replace(/[\r\n\t\0]/g, '').trim();
  if (!target) return '';

  // Reject dangerous schemes
  const lower = target.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('ms-msdt:') ||
    lower.startsWith('view-source:')
  ) {
    return 'about:blank';
  }

  if (target === 'about:newtab' || target === 'about:blank') {
    return target;
  }

  if (target.startsWith('http://') || target.startsWith('https://')) {
    return target;
  }

  // Pure port like "8080" or ":8080"
  if (/^:?\d+$/.test(target)) {
    const port = target.replace(':', '');
    const num = parseInt(port, 10);
    if (num > 0 && num <= 65535) {
      return `http://127.0.0.1:${num}`;
    }
  }

  // IP addresses or localhost
  const isIpOrLocal = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(target) || 
                      /^localhost(:\d+)?(\/.*)?$/i.test(target) || 
                      /^127\.0\.0\.1(:\d+)?(\/.*)?$/.test(target) ||
                      /^0\.0\.0\.0(:\d+)?(\/.*)?$/.test(target) ||
                      /^\[[0-9a-fA-F:]+\](:\d+)?(\/.*)?$/.test(target);

  if (isIpOrLocal) {
    return `http://${target}`;
  }

  // Multi-word searches without dot/colon
  if (/\s/.test(target) || (!target.includes('.') && !target.includes(':'))) {
    return `https://www.google.com/search?q=${encodeURIComponent(target)}`;
  }

  // Default standard web domains to HTTPS
  return `https://${target}`;
}

/**
 * Builds a sanitized, shell-safe cURL command string.
 * Strictly escapes header keys and values, validates method, and clamps timeout.
 */
export function buildSafeCurlCommand(
  url: string,
  method: string = 'GET',
  headers: Record<string, string> = {},
  body?: string,
  timeoutSeconds: number = 20
): string {
  const targetUrl = normalizeTargetUrl(url);
  const normalizedMethod = (method || 'GET').toUpperCase();
  const safeMethod = ALLOWED_HTTP_METHODS.includes(normalizedMethod as SafeHttpMethod)
    ? normalizedMethod
    : 'GET';

  const defaultHeaders: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 SSHDesktop/2.0',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,text/plain,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    ...headers
  };

  const headerFlags: string[] = [];
  for (const [k, v] of Object.entries(defaultHeaders)) {
    // Only accept valid RFC header key names
    if (/^[a-zA-Z0-9_-]+$/.test(k)) {
      const sanitizedVal = String(v).replace(/[\r\n]/g, ' ').replace(/'/g, "'\\''");
      headerFlags.push(`-H '${k}: ${sanitizedVal}'`);
    }
  }

  const safeUrl = targetUrl.replace(/'/g, "'\\''");
  let bodyFlag = '';
  if (body && (safeMethod === 'POST' || safeMethod === 'PUT' || safeMethod === 'PATCH')) {
    const safeBody = body.replace(/'/g, "'\\''");
    bodyFlag = `--data '${safeBody}'`;
  }

  const clampedTimeout = Math.max(1, Math.min(60, Number(timeoutSeconds) || 20));

  return `curl -s -i -k -L --compressed --max-time ${clampedTimeout} -X ${safeMethod} ${headerFlags.join(' ')} ${bodyFlag} '${safeUrl}' 2>/dev/null`.replace(/\s+/g, ' ');
}

/**
 * Execute HTTP request on the remote Linux server via SSH cURL gateway.
 * The request is executed directly from the SSH server's network stack,
 * reaching both public URLs and private/internal IPs from the server's perspective.
 */
export async function fetchViaSshGateway(
  connId: string,
  url: string,
  method: SafeHttpMethod = 'GET',
  headers: Record<string, string> = {},
  body?: string
): Promise<SshHttpResponse> {
  const startTime = Date.now();
  const targetUrl = normalizeTargetUrl(url);
  const curlCmd = buildSafeCurlCommand(targetUrl, method, headers, body, 20);

  const result = await sshExec(connId, curlCmd);
  const latencyMs = Date.now() - startTime;
  const rawOutput = result.stdout || '';

  if (result.exit_code !== 0 && !rawOutput) {
    const errText = result.stderr ? result.stderr.trim() : '';
    if (result.exit_code === 127 || errText.includes('command not found')) {
      throw new Error(`cURL is not installed on remote server. Please install curl (e.g. 'apt install curl' or 'yum install curl') to use server-side HTTP inspection.`);
    }
    throw new Error(errText || `Could not reach ${targetUrl} via SSH server. Remote host or port may be unreachable, filtered by firewall, or timed out.`);
  }

  return parseRawCurlResponse(rawOutput, targetUrl, latencyMs, curlCmd);
}

/**
 * Parse raw cURL -i response (headers + body)
 */
export function parseRawCurlResponse(
  raw: string,
  targetUrl: string,
  latencyMs: number,
  executedCommand: string
): SshHttpResponse {
  let lastHeaderBlock = '';
  let bodyStartIndex = 0;

  const statusRegex = /^HTTP\/[\d.]+\s+(\d+)\s*(.*)/im;
  const doubleBreakRegex = /\r?\n\r?\n/g;
  let match: RegExpExecArray | null;
  let prevIndex = 0;

  while ((match = doubleBreakRegex.exec(raw)) !== null) {
    const candidateHeader = raw.slice(prevIndex, match.index).trim();
    if (statusRegex.test(candidateHeader)) {
      lastHeaderBlock = candidateHeader;
      bodyStartIndex = match.index + match[0].length;
    }
    prevIndex = match.index + match[0].length;
  }

  const body = raw.slice(bodyStartIndex);
  const headerLines = lastHeaderBlock ? lastHeaderBlock.split(/\r?\n/) : [];
  const statusLine = headerLines[0] || 'HTTP/1.1 200 OK';
  const statusMatch = statusLine.match(/HTTP\/[\d.]+\s+(\d+)\s*(.*)/i);
  const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : 200;
  const statusText = statusMatch ? (statusMatch[2] || 'OK').trim() : 'OK';

  const headersMap: Record<string, string> = {};
  for (let i = 1; i < headerLines.length; i++) {
    const line = headerLines[i].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim().toLowerCase();
      const val = line.slice(colonIdx + 1).trim();
      headersMap[key] = val;
    }
  }

  const contentType = (headersMap['content-type'] || 'text/html').toLowerCase();
  const trimmedBody = body.trim();
  const isHtml = contentType.includes('html') || 
                 trimmedBody.startsWith('<!DOCTYPE') || 
                 trimmedBody.startsWith('<html') ||
                 trimmedBody.includes('<body');
  const isJson = contentType.includes('json') || 
                 (trimmedBody.startsWith('{') && trimmedBody.endsWith('}')) || 
                 (trimmedBody.startsWith('[') && trimmedBody.endsWith(']'));

  return {
    statusCode,
    statusText,
    contentType,
    headers: headersMap,
    body,
    latencyMs,
    bytesReceived: raw.length,
    executedCommand,
    isHtml,
    isJson,
  };
}

/**
 * Prepare and sanitize HTML to be rendered in sandboxed iframe:
 * - Adds <base href="..."> so relative paths resolve to target origin
 * - Strips meta CSP / X-Frame-Options tags that would block iframe execution
 * - Injects navigation interception script to route link clicks and form submits via SSH server
 */
export function prepareHtmlForSandbox(html: string, currentUrl: string): string {
  try {
    const urlObj = new URL(currentUrl);
    const origin = urlObj.origin;
    const pathname = urlObj.pathname;
    const basePath = pathname.endsWith('/') ? pathname : pathname.substring(0, pathname.lastIndexOf('/') + 1) || '/';
    const baseUrl = `${origin}${basePath}`;

    // Script to intercept navigation inside iframe and communicate with parent
    const interceptScript = `
      <script>
        (function() {
          // Intercept all link clicks
          document.addEventListener('click', function(e) {
            var target = e.target;
            while (target && target.tagName !== 'A') {
              target = target.parentElement;
            }
            if (target && target.href) {
              var href = target.getAttribute('href') || '';
              if (href.startsWith('#') || href.startsWith('javascript:')) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              window.parent.postMessage({
                type: 'sshdesktop-browser-navigate',
                url: target.href
              }, '*');
            }
          }, true);

          // Intercept all form submissions
          document.addEventListener('submit', function(e) {
            var form = e.target;
            if (form && form.action) {
              e.preventDefault();
              e.stopPropagation();
              var actionUrl = form.action;
              var method = (form.method || 'GET').toUpperCase();
              var formData = new FormData(form);
              var params = new URLSearchParams(formData).toString();
              if (method === 'GET') {
                var separator = actionUrl.indexOf('?') >= 0 ? '&' : '?';
                window.parent.postMessage({
                  type: 'sshdesktop-browser-navigate',
                  url: actionUrl + separator + params
                }, '*');
              } else {
                window.parent.postMessage({
                  type: 'sshdesktop-browser-submit',
                  url: actionUrl,
                  method: method,
                  body: params
                }, '*');
              }
            }
          }, true);
        })();
      </script>
    `;

    // Strip meta tags that could prevent iframe from executing scripts or embedding
    let modifiedHtml = html.replace(/<meta[^>]*http-equiv=["']?(content-security-policy|x-frame-options)["']?[^>]*>/gi, '');

    const baseTag = `<base href="${baseUrl}">\n`;

    const headMatch = modifiedHtml.match(/<head\b[^>]*>/i);
    if (headMatch && headMatch.index !== undefined) {
      const insertIdx = headMatch.index + headMatch[0].length;
      modifiedHtml = modifiedHtml.slice(0, insertIdx) + `\n${baseTag}${interceptScript}` + modifiedHtml.slice(insertIdx);
    } else {
      const htmlMatch = modifiedHtml.match(/<html\b[^>]*>/i);
      if (htmlMatch && htmlMatch.index !== undefined) {
        const insertIdx = htmlMatch.index + htmlMatch[0].length;
        modifiedHtml = modifiedHtml.slice(0, insertIdx) + `\n<head>\n${baseTag}${interceptScript}</head>` + modifiedHtml.slice(insertIdx);
      } else {
        modifiedHtml = `${baseTag}${interceptScript}\n${modifiedHtml}`;
      }
    }

    return modifiedHtml;
  } catch {
    return html;
  }
}
