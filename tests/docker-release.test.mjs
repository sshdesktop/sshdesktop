import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

test('server.js --healthcheck succeeds on live /api/health endpoint and fails when unreachable', async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: 'sshdesktop-backend', version: '1.0.0' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();

  try {
    await execFileAsync(process.execPath, [path.resolve('server.js'), '--healthcheck', '--port', String(port)], {
      timeout: 20000,
    });
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }

  await assert.rejects(
    execFileAsync(process.execPath, [path.resolve('server.js'), '--healthcheck', '--port', String(port)], {
      timeout: 20000,
    })
  );
});

test('Dockerfile, docker-compose.yml, .dockerignore, and release workflow implement enterprise container specs', () => {
  const dockerfile = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
  const compose = fs.readFileSync(path.resolve('docker-compose.yml'), 'utf8');
  const dockerignore = fs.readFileSync(path.resolve('.dockerignore'), 'utf8');
  const workflow = fs.readFileSync(path.resolve('.github/workflows/release.yml'), 'utf8');

  // Hardened non-root runtime with tini, volume, and built-in healthcheck
  assert.match(dockerfile, /FROM node:22-bookworm-slim AS builder/);
  assert.match(dockerfile, /FROM debian:bookworm-slim AS runtime/);
  assert.match(dockerfile, /apt-get upgrade -y --no-install-recommends/);
  assert.match(dockerfile, /USER 10001:10001/);
  assert.match(dockerfile, /EXPOSE 2222/);
  assert.match(dockerfile, /VOLUME \["\/var\/lib\/sshdesktop"\]/);
  assert.match(dockerfile, /HEALTHCHECK[\s\S]*--healthcheck/);
  assert.match(dockerfile, /ENTRYPOINT \["\/usr\/bin\/tini"/);

  // Security options in compose
  assert.match(compose, /image:\s*sshdesktop\/sshdesktop:latest/);
  assert.match(compose, /read_only:\s*true/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /--healthcheck/);

  // Keep secrets and heavy artifacts out of build context
  assert.match(dockerignore, /node_modules/);
  assert.match(dockerignore, /src-tauri/);
  assert.match(dockerignore, /\.sshdesktop/);

  // Multi-arch workflow pushes both GHCR and Docker Hub (when creds present) with Trivy scan & SBOM
  assert.match(workflow, /docker-build:/);
  assert.match(workflow, /docker-manifest:/);
  assert.match(workflow, /linux\/amd64/);
  assert.match(workflow, /linux\/arm64/);
  assert.match(workflow, /ghcr\.io\/sshdesktop\/sshdesktop/);
  assert.match(workflow, /docker\.io\/sshdesktop\/sshdesktop/);
  assert.match(workflow, /aquasecurity\/trivy-action/);
  assert.match(workflow, /sbom:\s*true/);
  assert.match(workflow, /provenance:\s*mode=max/);

  // Dev branch workflow publishes multi-arch dev images to Docker Hub on pushes to dev
  const devWorkflow = fs.readFileSync(path.resolve('.github/workflows/docker-dev.yml'), 'utf8');
  assert.match(devWorkflow, /branches:\s*\n\s*-\s*dev/);
  assert.match(devWorkflow, /docker\.io\/sshdesktop\/sshdesktop/);
  assert.match(devWorkflow, /aquasecurity\/trivy-action@v0\.36\.0/);
  assert.match(devWorkflow, /\$\{REPO\}:dev/);
});
