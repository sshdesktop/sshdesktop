import test from 'node:test';
import assert from 'node:assert/strict';

function stripAnsi(text) {
  return text
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '');
}

function parseAsciicast(content) {
  if (!content || !content.trim()) {
    return { header: { version: 2, width: 80, height: 24, title: 'Empty Recording' }, frames: [], duration: 0 };
  }

  const trimmed = content.trim();

  // 1. Asciicast v1 format (single JSON object with stdout array)
  if (trimmed.startsWith('{') && trimmed.includes('"stdout":')) {
    try {
      const v1 = JSON.parse(trimmed);
      const frames = [];
      if (Array.isArray(v1.stdout)) {
        for (const item of v1.stdout) {
          if (Array.isArray(item) && item.length >= 2) {
            frames.push({
              time: Number(item[0]) || 0,
              type: 'o',
              data: String(item[1]),
            });
          }
        }
      }
      const duration = Number(v1.duration) || (frames.length > 0 ? frames[frames.length - 1].time : 0);
      return {
        header: {
          version: 1,
          width: v1.width || 80,
          height: v1.height || 24,
          title: v1.title || 'Session Recording',
        },
        frames,
        duration,
      };
    } catch {}
  }

  // 2. Asciicast v2 format (line-delimited JSON)
  const lines = content.split('\n');
  let header = { version: 2, width: 80, height: 24, title: 'Session Recording' };
  const frames = [];
  let headerParsed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      // Normalize hex escapes e.g. \x1b -> \u001b for JSON standard compliance
      const normalizedLine = line.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1');
      const parsed = JSON.parse(normalizedLine);
      if (!headerParsed && !Array.isArray(parsed) && (parsed.version !== undefined || parsed.width !== undefined)) {
        header = { ...header, ...parsed };
        headerParsed = true;
      } else if (Array.isArray(parsed) && parsed.length >= 3) {
        frames.push({
          time: Number(parsed[0]) || 0,
          type: String(parsed[1]),
          data: String(parsed[2]),
        });
      } else if (Array.isArray(parsed) && parsed.length === 2) {
        frames.push({
          time: Number(parsed[0]) || 0,
          type: 'o',
          data: String(parsed[1]),
        });
      }
    } catch {}
  }

  // 3. Fallback: if no JSON frames were parsed, treat content as raw text
  if (frames.length === 0 && trimmed.length > 0) {
    frames.push({ time: 0, type: 'o', data: content });
  }

  const duration = frames.length > 0 ? frames[frames.length - 1].time : 0;
  return { header, frames, duration };
}

test('Asciicast Parser - parses standard asciicast v2 stream with multi-line output', () => {
  const v2Cast = [
    '{"version": 2, "width": 120, "height": 34, "title": "Production Deployment"}',
    '[0.0, "o", "Connected to prod-app-01\\r\\n"]',
    '[0.5, "o", "$ sudo systemctl status nginx\\r\\n"]',
    '[1.2, "o", "\\x1b[32m● nginx.service - Active (running)\\x1b[0m\\r\\n"]',
    '[2.0, "o", "$ exit\\r\\n"]'
  ].join('\n');

  const parsed = parseAsciicast(v2Cast);
  assert.equal(parsed.header.version, 2);
  assert.equal(parsed.header.width, 120);
  assert.equal(parsed.header.height, 34);
  assert.equal(parsed.frames.length, 4);
  assert.equal(parsed.duration, 2.0);
  assert.equal(parsed.frames[0].time, 0.0);
  assert.equal(parsed.frames[0].data, 'Connected to prod-app-01\r\n');
});

test('Asciicast Parser - parses legacy asciicast v1 JSON format', () => {
  const v1Cast = JSON.stringify({
    version: 1,
    width: 80,
    height: 24,
    duration: 3.5,
    title: "Legacy Run",
    stdout: [
      [0.1, "echo hello\r\n"],
      [0.4, "hello\r\n"]
    ]
  });

  const parsed = parseAsciicast(v1Cast);
  assert.equal(parsed.header.version, 1);
  assert.equal(parsed.frames.length, 2);
  assert.equal(parsed.duration, 3.5);
  assert.equal(parsed.frames[1].data, "hello\r\n");
});

test('Asciicast Parser - fallbacks safely on plain text terminal logs without crashing', () => {
  const rawLog = "Last login: Sun Nov 29 17:30:00 on pts/0\nubuntu@host:~$ uptime\n 17:31:00 up 10 days\n";
  const parsed = parseAsciicast(rawLog);

  assert.equal(parsed.frames.length, 1);
  assert.equal(parsed.frames[0].time, 0);
  assert.equal(parsed.frames[0].data, rawLog);
});

test('stripAnsi - cleans ANSI color codes and cursor escape sequences for plain text export', () => {
  const ansiText = "\x1b[1;32m[SUCCESS]\x1b[0m Node \x1b[36mdeployed\x1b[0m in 14ms\r\n";
  const cleaned = stripAnsi(ansiText);
  assert.equal(cleaned, "[SUCCESS] Node deployed in 14ms\r\n");
});
