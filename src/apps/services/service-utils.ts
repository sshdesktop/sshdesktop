/**
 * Service Manager Enterprise Utilities & Systemd Command Builders
 */

export const sq = (s: string): string => `'${String(s).replace(/'/g, "'\\''")}'`;

/**
 * Validates systemd service unit name.
 * Systemd unit names may contain letters, digits, '.', '_', '-', and '@' for template instances.
 * They must not contain spaces, slashes, or shell metacharacters.
 */
export function isValidServiceName(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 256) return false;
  // Disallow path traversal, directory separators, and shell injection
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) return false;
  return /^[a-zA-Z0-9_.@-]+\.service$/.test(trimmed) || /^[a-zA-Z0-9_.@-]+$/.test(trimmed);
}

/**
 * Normalizes service unit name, ensuring a single '.service' suffix.
 */
export function normalizeServiceName(name: string): string {
  const trimmed = name.trim();
  return trimmed.endsWith('.service') ? trimmed : `${trimmed}.service`;
}

export type ServiceTemplateType = 'node' | 'python' | 'binary' | 'docker' | 'oneshot' | 'custom';

export interface ServiceTemplate {
  id: ServiceTemplateType;
  label: string;
  description: string;
  defaultUser: string;
  defaultWorkingDir: string;
  defaultExecStart: string;
  restartPolicy: 'always' | 'on-failure' | 'no';
  generateUnitContent: (config: {
    serviceName: string;
    description: string;
    user: string;
    workingDir: string;
    execStart: string;
    restartPolicy: string;
    envVars?: string;
  }) => string;
}

export const SERVICE_TEMPLATES: Record<ServiceTemplateType, ServiceTemplate> = {
  node: {
    id: 'node',
    label: 'Node.js Web App',
    description: 'Production Node.js service with automated restart and journalctl logging',
    defaultUser: 'www-data',
    defaultWorkingDir: '/var/www/my-app',
    defaultExecStart: '/usr/bin/node server.js',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars }) => `[Unit]
Description=${description || `${serviceName} Node.js Application`}
After=network.target

[Service]
Type=simple
User=${user || 'www-data'}
WorkingDirectory=${workingDir || '/var/www/my-app'}
ExecStart=${execStart || '/usr/bin/node server.js'}
Restart=${restartPolicy || 'always'}
RestartSec=5s
Environment=NODE_ENV=production
${envVars ? envVars.split('\n').filter(Boolean).map(e => `Environment=${e.trim()}`).join('\n') + '\n' : ''}StandardOutput=journal
StandardError=journal
SyslogIdentifier=${serviceName.replace(/\.service$/, '')}

[Install]
WantedBy=multi-user.target
`,
  },
  python: {
    id: 'python',
    label: 'Python Daemon / FastAPI',
    description: 'Python background worker, FastAPI, or Gunicorn daemon',
    defaultUser: 'www-data',
    defaultWorkingDir: '/opt/my-python-app',
    defaultExecStart: '/usr/bin/python3 main.py',
    restartPolicy: 'on-failure',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars }) => `[Unit]
Description=${description || `${serviceName} Python Daemon`}
After=network.target

[Service]
Type=simple
User=${user || 'www-data'}
WorkingDirectory=${workingDir || '/opt/my-python-app'}
ExecStart=${execStart || '/usr/bin/python3 main.py'}
Restart=${restartPolicy || 'on-failure'}
RestartSec=10s
Environment=PYTHONUNBUFFERED=1
${envVars ? envVars.split('\n').filter(Boolean).map(e => `Environment=${e.trim()}`).join('\n') + '\n' : ''}StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`,
  },
  binary: {
    id: 'binary',
    label: 'Go / Rust / Native Binary',
    description: 'High-performance compiled binary with high file-descriptor limits',
    defaultUser: 'root',
    defaultWorkingDir: '/usr/local/bin',
    defaultExecStart: '/usr/local/bin/my-service',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars }) => `[Unit]
Description=${description || `${serviceName} Native Service`}
After=network.target remote-fs.target

[Service]
Type=simple
User=${user || 'root'}
WorkingDirectory=${workingDir || '/usr/local/bin'}
ExecStart=${execStart || '/usr/local/bin/my-service'}
Restart=${restartPolicy || 'always'}
RestartSec=3s
LimitNOFILE=65535
LimitNPROC=4096
${envVars ? envVars.split('\n').filter(Boolean).map(e => `Environment=${e.trim()}`).join('\n') + '\n' : ''}StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`,
  },
  docker: {
    id: 'docker',
    label: 'Docker Container Runner',
    description: 'Systemd managed Docker container lifecycle',
    defaultUser: 'root',
    defaultWorkingDir: '/root',
    defaultExecStart: '/usr/bin/docker start -a my-container',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, workingDir, execStart, restartPolicy }) => `[Unit]
Description=${description || `${serviceName} Docker Wrapper`}
After=docker.service
Requires=docker.service

[Service]
TimeoutStartSec=0
Restart=${restartPolicy || 'always'}
WorkingDirectory=${workingDir || '/root'}
ExecStartPre=-/usr/bin/docker stop my-container
ExecStart=${execStart || '/usr/bin/docker start -a my-container'}
ExecStop=/usr/bin/docker stop -t 10 my-container

[Install]
WantedBy=multi-user.target
`,
  },
  oneshot: {
    id: 'oneshot',
    label: 'One-Shot Maintenance Script',
    description: 'Synchronous single-execution task (backup, cleanup, migration)',
    defaultUser: 'root',
    defaultWorkingDir: '/root',
    defaultExecStart: '/usr/local/bin/backup.sh',
    restartPolicy: 'no',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart }) => `[Unit]
Description=${description || `${serviceName} One-Shot Task`}
After=network.target

[Service]
Type=oneshot
User=${user || 'root'}
WorkingDirectory=${workingDir || '/root'}
ExecStart=${execStart || '/usr/local/bin/backup.sh'}
RemainAfterExit=no

[Install]
WantedBy=multi-user.target
`,
  },
  custom: {
    id: 'custom',
    label: 'Custom Minimal Service',
    description: 'Clean standard systemd unit ready for manual customization',
    defaultUser: 'root',
    defaultWorkingDir: '/root',
    defaultExecStart: '/usr/bin/echo "Service running"',
    restartPolicy: 'on-failure',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars }) => `[Unit]
Description=${description || serviceName}
After=network.target

[Service]
Type=simple
User=${user || 'root'}
WorkingDirectory=${workingDir || '/root'}
ExecStart=${execStart || '/usr/bin/echo "Service running"'}
Restart=${restartPolicy || 'on-failure'}
${envVars ? envVars.split('\n').filter(Boolean).map(e => `Environment=${e.trim()}`).join('\n') + '\n' : ''}
[Install]
WantedBy=multi-user.target
`,
  },
};

/**
 * UTF-8 safe base64 encoder
 */
export function toBase64Utf8(str: string): string {
  try {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    return btoa(unescape(encodeURIComponent(str)));
  }
}

/**
 * Builds atomic command to save a systemd unit file and reload systemd daemon
 */
export function buildSaveUnitCommand(filePath: string, unitContent: string): string {
  const b64 = toBase64Utf8(unitContent);
  const targetPath = filePath.trim();
  // Write to temporary file first, chmod 644, then atomic mv to destination
  const tmpPath = `/tmp/.systemd_unit_${Date.now()}.tmp`;
  return `sudo sh -c 'printf "%s" ${sq(b64)} | base64 -d > ${sq(tmpPath)} && chmod 644 ${sq(tmpPath)} && mv -f ${sq(tmpPath)} ${sq(targetPath)} && systemctl daemon-reload'`;
}

/**
 * Builds command to create, enable, and start a new service
 */
export function buildCreateServiceCommand(options: {
  serviceName: string;
  unitContent: string;
  enable?: boolean;
  start?: boolean;
}): string {
  const cleanName = normalizeServiceName(options.serviceName);
  if (!isValidServiceName(cleanName)) {
    throw new Error(`Invalid service unit name: ${options.serviceName}`);
  }

  const filePath = `/etc/systemd/system/${cleanName}`;
  let cmd = buildSaveUnitCommand(filePath, options.unitContent);

  if (options.enable) {
    cmd += ` && sudo systemctl enable ${sq(cleanName)}`;
  }
  if (options.start) {
    cmd += ` && sudo systemctl start ${sq(cleanName)}`;
  }

  return cmd;
}

/**
 * Builds command to kill a service with a specific Unix signal
 */
export function buildKillServiceCommand(serviceName: string, signal: 'SIGKILL' | 'SIGTERM' | 'SIGHUP'): string {
  const cleanName = normalizeServiceName(serviceName);
  if (!isValidServiceName(cleanName)) {
    throw new Error(`Invalid service name: ${serviceName}`);
  }
  return `sudo systemctl kill -s ${signal} ${sq(cleanName)}`;
}

/**
 * Builds command to mask or unmask a service
 */
export function buildMaskServiceCommand(serviceName: string, mask: boolean): string {
  const cleanName = normalizeServiceName(serviceName);
  if (!isValidServiceName(cleanName)) {
    throw new Error(`Invalid service name: ${serviceName}`);
  }
  return `sudo systemctl ${mask ? 'mask' : 'unmask'} ${sq(cleanName)}`;
}

/**
 * Builds command to delete a systemd unit file permanently
 */
export function buildDeleteServiceCommand(serviceName: string, filePath?: string): string {
  const cleanName = normalizeServiceName(serviceName);
  if (!isValidServiceName(cleanName)) {
    throw new Error(`Invalid service name: ${serviceName}`);
  }
  const targetPath = filePath && filePath.trim() ? filePath.trim() : `/etc/systemd/system/${cleanName}`;
  return `sudo sh -c 'systemctl stop ${sq(cleanName)} 2>/dev/null || true; systemctl disable ${sq(cleanName)} 2>/dev/null || true; rm -f ${sq(targetPath)} && systemctl daemon-reload && systemctl reset-failed 2>/dev/null || true'`;
}
