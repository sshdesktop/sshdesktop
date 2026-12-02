/**
 * Service Manager Enterprise Utilities, Templates, Directive Suggestions & Systemd INI Parser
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

export type ServiceTemplateType = 'node' | 'python' | 'binary' | 'worker' | 'docker' | 'oneshot' | 'custom';

export interface ServiceTemplate {
  id: ServiceTemplateType;
  label: string;
  shortLabel: string;
  description: string;
  badgeColor: string;
  gradientClass: string;
  defaultUser: string;
  defaultWorkingDir: string;
  defaultExecStart: string;
  defaultEnv: string;
  restartPolicy: 'always' | 'on-failure' | 'no';
  generateUnitContent: (config: {
    serviceName: string;
    description: string;
    user: string;
    workingDir: string;
    execStart: string;
    restartPolicy: string;
    envVars?: string;
    hardening?: boolean;
  }) => string;
}

const formatEnvLines = (envVars?: string): string => {
  if (!envVars) return '';
  return envVars
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && l.includes('='))
    .map(l => `Environment=${l.includes(' ') && !l.startsWith('"') ? `"${l}"` : l}`)
    .join('\n');
};

const HARDENING_BLOCK = `NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full`;

export const SERVICE_TEMPLATES: Record<ServiceTemplateType, ServiceTemplate> = {
  node: {
    id: 'node',
    label: 'Node.js / Next.js Web App',
    shortLabel: 'Node.js',
    description: 'Production Node.js service with automated recovery and journalctl logging',
    badgeColor: 'from-emerald-500/25 to-teal-500/20 border-emerald-400/40 text-emerald-300',
    gradientClass: 'from-emerald-600 to-teal-600',
    defaultUser: 'www-data',
    defaultWorkingDir: '/var/www/my-app',
    defaultExecStart: '/usr/bin/node server.js',
    defaultEnv: 'NODE_ENV=production\nPORT=3000',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} Node.js Application`}
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${user || 'www-data'}
WorkingDirectory=${workingDir || '/var/www/my-app'}
ExecStart=${execStart || '/usr/bin/node server.js'}
Restart=${restartPolicy || 'always'}
RestartSec=5s
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal
SyslogIdentifier=${serviceName.replace(/\.service$/, '')}
${hardening ? `${HARDENING_BLOCK}\n` : ''}
[Install]
WantedBy=multi-user.target
`;
    },
  },
  python: {
    id: 'python',
    label: 'Python / FastAPI / Gunicorn',
    shortLabel: 'Python',
    description: 'Python web server, FastAPI, Uvicorn, or Gunicorn daemon',
    badgeColor: 'from-amber-500/25 to-yellow-500/20 border-amber-400/40 text-amber-300',
    gradientClass: 'from-amber-500 to-orange-500',
    defaultUser: 'www-data',
    defaultWorkingDir: '/opt/my-python-app',
    defaultExecStart: '/opt/my-python-app/venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000',
    defaultEnv: 'PYTHONUNBUFFERED=1\nENVIRONMENT=production',
    restartPolicy: 'on-failure',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} Python Daemon`}
After=network-online.target

[Service]
Type=simple
User=${user || 'www-data'}
WorkingDirectory=${workingDir || '/opt/my-python-app'}
ExecStart=${execStart || '/usr/bin/python3 main.py'}
Restart=${restartPolicy || 'on-failure'}
RestartSec=5s
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal
SyslogIdentifier=${serviceName.replace(/\.service$/, '')}
${hardening ? `${HARDENING_BLOCK}\n` : ''}
[Install]
WantedBy=multi-user.target
`;
    },
  },
  binary: {
    id: 'binary',
    label: 'Go / Rust / Native Binary',
    shortLabel: 'Go / Rust',
    description: 'High-performance compiled binary with tuned file descriptor limits',
    badgeColor: 'from-cyan-500/25 to-blue-500/20 border-cyan-400/40 text-cyan-300',
    gradientClass: 'from-cyan-500 to-blue-600',
    defaultUser: 'root',
    defaultWorkingDir: '/usr/local/bin',
    defaultExecStart: '/usr/local/bin/my-service --port 8080',
    defaultEnv: 'GIN_MODE=release\nRUST_LOG=info',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} Native Service`}
After=network-online.target remote-fs.target

[Service]
Type=simple
User=${user || 'root'}
WorkingDirectory=${workingDir || '/usr/local/bin'}
ExecStart=${execStart || '/usr/local/bin/my-service'}
Restart=${restartPolicy || 'always'}
RestartSec=3s
LimitNOFILE=65535
LimitNPROC=4096
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal
${hardening ? `${HARDENING_BLOCK}\n` : ''}
[Install]
WantedBy=multi-user.target
`;
    },
  },
  worker: {
    id: 'worker',
    label: 'Queue / Background Worker',
    shortLabel: 'Worker',
    description: 'Long-running BullMQ, Celery, or Redis queue consumer with graceful stop',
    badgeColor: 'from-purple-500/25 to-fuchsia-500/20 border-purple-400/40 text-purple-300',
    gradientClass: 'from-purple-600 to-fuchsia-600',
    defaultUser: 'www-data',
    defaultWorkingDir: '/var/www/worker',
    defaultExecStart: '/usr/bin/node worker.js',
    defaultEnv: 'NODE_ENV=production\nWORKER_CONCURRENCY=4',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} Background Worker`}
After=network-online.target redis-server.service

[Service]
Type=simple
User=${user || 'www-data'}
WorkingDirectory=${workingDir || '/var/www/worker'}
ExecStart=${execStart || '/usr/bin/node worker.js'}
Restart=${restartPolicy || 'always'}
RestartSec=5s
TimeoutStopSec=30s
KillSignal=SIGTERM
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal
${hardening ? `${HARDENING_BLOCK}\n` : ''}
[Install]
WantedBy=multi-user.target
`;
    },
  },
  docker: {
    id: 'docker',
    label: 'Docker Stack / Container',
    shortLabel: 'Docker',
    description: 'Systemd-managed Docker container or Docker Compose lifecycle',
    badgeColor: 'from-sky-500/25 to-indigo-500/20 border-sky-400/40 text-sky-300',
    gradientClass: 'from-sky-500 to-indigo-600',
    defaultUser: 'root',
    defaultWorkingDir: '/opt/docker-stack',
    defaultExecStart: '/usr/bin/docker compose up --remove-orphans',
    defaultEnv: 'COMPOSE_PROJECT_NAME=app',
    restartPolicy: 'always',
    generateUnitContent: ({ serviceName, description, workingDir, execStart, restartPolicy, envVars }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} Docker Runner`}
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=simple
TimeoutStartSec=0
Restart=${restartPolicy || 'always'}
RestartSec=5s
WorkingDirectory=${workingDir || '/opt/docker-stack'}
ExecStart=${execStart || '/usr/bin/docker compose up --remove-orphans'}
ExecStop=/usr/bin/docker compose down
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`;
    },
  },
  oneshot: {
    id: 'oneshot',
    label: 'One-Shot Maintenance Task',
    shortLabel: 'One-Shot',
    description: 'Synchronous single-execution script (backup, cleanup, migration)',
    badgeColor: 'from-rose-500/25 to-orange-500/20 border-rose-400/40 text-rose-300',
    gradientClass: 'from-rose-500 to-orange-500',
    defaultUser: 'root',
    defaultWorkingDir: '/usr/local/bin',
    defaultExecStart: '/usr/local/bin/backup.sh',
    defaultEnv: '',
    restartPolicy: 'no',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, envVars }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || `${serviceName} One-Shot Task`}
After=network-online.target

[Service]
Type=oneshot
User=${user || 'root'}
WorkingDirectory=${workingDir || '/usr/local/bin'}
ExecStart=${execStart || '/usr/local/bin/backup.sh'}
RemainAfterExit=no
${envBlock ? `${envBlock}\n` : ''}StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`;
    },
  },
  custom: {
    id: 'custom',
    label: 'Custom Minimal Service',
    shortLabel: 'Custom',
    description: 'Clean standard systemd unit ready for full customization',
    badgeColor: 'from-slate-500/25 to-indigo-500/20 border-slate-400/40 text-slate-200',
    gradientClass: 'from-slate-600 to-indigo-600',
    defaultUser: 'root',
    defaultWorkingDir: '/opt/app',
    defaultExecStart: '/usr/bin/env bash -c "echo Service Running"',
    defaultEnv: '',
    restartPolicy: 'on-failure',
    generateUnitContent: ({ serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening }) => {
      const envBlock = formatEnvLines(envVars);
      return `[Unit]
Description=${description || serviceName}
After=network.target

[Service]
Type=simple
User=${user || 'root'}
WorkingDirectory=${workingDir || '/opt/app'}
ExecStart=${execStart || '/usr/bin/echo "Service running"'}
Restart=${restartPolicy || 'on-failure'}
${envBlock ? `${envBlock}\n` : ''}${hardening ? `${HARDENING_BLOCK}\n` : ''}
[Install]
WantedBy=multi-user.target
`;
    },
  },
};

export type DirectiveCategory = 'lifecycle' | 'execution' | 'resources' | 'security' | 'dependencies';

export interface DirectiveSuggestion {
  id: string;
  label: string;
  section: 'Unit' | 'Service' | 'Install';
  directive: string;
  snippet: string;
  description: string;
  category: DirectiveCategory;
  chipClass: string;
}

export const SYSTEMD_DIRECTIVE_SUGGESTIONS: DirectiveSuggestion[] = [
  {
    id: 'restart-always',
    label: 'Auto-Restart Always',
    section: 'Service',
    directive: 'Restart',
    snippet: 'Restart=always\nRestartSec=5s',
    description: 'Automatically restart service 5s after any exit or crash',
    category: 'lifecycle',
    chipClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25',
  },
  {
    id: 'restart-failure',
    label: 'Restart On Failure',
    section: 'Service',
    directive: 'Restart',
    snippet: 'Restart=on-failure\nRestartSec=5s',
    description: 'Restart only when exiting with non-zero status or signal',
    category: 'lifecycle',
    chipClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25',
  },
  {
    id: 'start-limit',
    label: 'Crash Loop Guard',
    section: 'Unit',
    directive: 'StartLimitIntervalSec',
    snippet: 'StartLimitIntervalSec=60\nStartLimitBurst=5',
    description: 'Prevent infinite crash loops (max 5 restarts per 60s)',
    category: 'lifecycle',
    chipClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25',
  },
  {
    id: 'env-prod',
    label: 'NODE_ENV=production',
    section: 'Service',
    directive: 'Environment',
    snippet: 'Environment="NODE_ENV=production"',
    description: 'Inject production environment variable',
    category: 'execution',
    chipClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25',
  },
  {
    id: 'env-file',
    label: 'Load .env File',
    section: 'Service',
    directive: 'EnvironmentFile',
    snippet: 'EnvironmentFile=-/etc/default/myapp.env',
    description: 'Load KEY=VALUE secrets from disk (- ignores missing file)',
    category: 'execution',
    chipClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25',
  },
  {
    id: 'exec-reload',
    label: 'Graceful HUP Reload',
    section: 'Service',
    directive: 'ExecReload',
    snippet: 'ExecReload=/bin/kill -HUP $MAINPID',
    description: 'Support zero-downtime `systemctl reload`',
    category: 'execution',
    chipClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25',
  },
  {
    id: 'journal-log',
    label: 'Journalctl Logging',
    section: 'Service',
    directive: 'StandardOutput',
    snippet: 'StandardOutput=journal\nStandardError=journal',
    description: 'Stream stdout and stderr cleanly into systemd journald',
    category: 'resources',
    chipClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
  },
  {
    id: 'limit-nofile',
    label: 'LimitNOFILE=65535',
    section: 'Service',
    directive: 'LimitNOFILE',
    snippet: 'LimitNOFILE=65535',
    description: 'Raise max open file descriptors for high-concurrency servers',
    category: 'resources',
    chipClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
  },
  {
    id: 'memory-cap',
    label: 'Memory Cap (1G)',
    section: 'Service',
    directive: 'MemoryMax',
    snippet: 'MemoryHigh=768M\nMemoryMax=1G',
    description: 'Protect host RAM with soft & hard cgroup memory ceilings',
    category: 'resources',
    chipClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
  },
  {
    id: 'cpu-quota',
    label: 'CPUQuota=80%',
    section: 'Service',
    directive: 'CPUQuota',
    snippet: 'CPUQuota=80%',
    description: 'Prevent CPU starvation by capping service CPU share',
    category: 'resources',
    chipClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
  },
  {
    id: 'sandbox-hardening',
    label: 'Security Sandbox',
    section: 'Service',
    directive: 'NoNewPrivileges',
    snippet: 'NoNewPrivileges=true\nPrivateTmp=true\nProtectSystem=full',
    description: 'Block privilege escalation, isolate /tmp, protect /usr & /etc',
    category: 'security',
    chipClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30 hover:bg-fuchsia-500/25',
  },
  {
    id: 'protect-home',
    label: 'ProtectHome=true',
    section: 'Service',
    directive: 'ProtectHome',
    snippet: 'ProtectHome=true',
    description: 'Make /home, /root, and /run/user inaccessible to service',
    category: 'security',
    chipClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30 hover:bg-fuchsia-500/25',
  },
  {
    id: 'after-net',
    label: 'Wait for Network',
    section: 'Unit',
    directive: 'After',
    snippet: 'After=network-online.target\nWants=network-online.target',
    description: 'Start only after server networking is fully online',
    category: 'dependencies',
    chipClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/25',
  },
  {
    id: 'wanted-multi',
    label: 'Multi-User Boot Target',
    section: 'Install',
    directive: 'WantedBy',
    snippet: 'WantedBy=multi-user.target',
    description: 'Required for `systemctl enable` autostart on server boot',
    category: 'dependencies',
    chipClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/25',
  },
];

export const CREATE_FIELD_SUGGESTIONS = {
  users: ['www-data', 'ubuntu', 'node', 'nginx', 'postgres', 'root'],
  workingDirs: ['/var/www/app', '/opt/services/app', '/srv/app', '/usr/local/bin', '/home/ubuntu/app'],
  execStarts: [
    { label: 'Node.js', cmd: '/usr/bin/node dist/index.js' },
    { label: 'NPM Start', cmd: '/usr/bin/npm run start' },
    { label: 'PM2/Bun', cmd: '/usr/local/bin/bun run server.ts' },
    { label: 'Python Uvicorn', cmd: '/opt/app/venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000' },
    { label: 'Gunicorn', cmd: '/opt/app/venv/bin/gunicorn -w 4 -b 0.0.0.0:8000 app:app' },
    { label: 'Docker Compose', cmd: '/usr/bin/docker compose up --remove-orphans' },
  ],
  envPresets: [
    { label: 'Node Prod :3000', value: 'NODE_ENV=production\nPORT=3000' },
    { label: 'Python FastAPI', value: 'PYTHONUNBUFFERED=1\nENVIRONMENT=production\nPORT=8000' },
    { label: 'Debug Logs', value: 'LOG_LEVEL=debug\nRUST_LOG=info' },
  ],
};

export interface ParsedSystemdUnit {
  description: string;
  after: string;
  wants: string;
  requires: string;
  type: string;
  user: string;
  group: string;
  workingDirectory: string;
  execStart: string;
  execReload: string;
  execStop: string;
  restart: string;
  restartSec: string;
  environmentLines: string[];
  environmentFile: string;
  limitNoFile: string;
  memoryMax: string;
  standardOutput: string;
  noNewPrivileges: boolean;
  privateTmp: boolean;
  protectSystem: boolean;
  wantedBy: string;
}

/**
 * Parses raw systemd .service INI content into structured fields for the visual editor.
 */
export function parseSystemdUnit(raw: string): ParsedSystemdUnit {
  const result: ParsedSystemdUnit = {
    description: '',
    after: '',
    wants: '',
    requires: '',
    type: 'simple',
    user: '',
    group: '',
    workingDirectory: '',
    execStart: '',
    execReload: '',
    execStop: '',
    restart: '',
    restartSec: '',
    environmentLines: [],
    environmentFile: '',
    limitNoFile: '',
    memoryMax: '',
    standardOutput: '',
    noNewPrivileges: false,
    privateTmp: false,
    protectSystem: false,
    wantedBy: '',
  };

  let currentSection = '';
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const secMatch = line.match(/^\[([A-Za-z0-9_-]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1];
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();

    if (currentSection === 'Unit') {
      if (key === 'Description') result.description = val;
      else if (key === 'After') result.after = val;
      else if (key === 'Wants') result.wants = val;
      else if (key === 'Requires') result.requires = val;
    } else if (currentSection === 'Service') {
      if (key === 'Type') result.type = val;
      else if (key === 'User') result.user = val;
      else if (key === 'Group') result.group = val;
      else if (key === 'WorkingDirectory') result.workingDirectory = val;
      else if (key === 'ExecStart') result.execStart = val;
      else if (key === 'ExecReload') result.execReload = val;
      else if (key === 'ExecStop') result.execStop = val;
      else if (key === 'Restart') result.restart = val;
      else if (key === 'RestartSec') result.restartSec = val;
      else if (key === 'Environment') result.environmentLines.push(val);
      else if (key === 'EnvironmentFile') result.environmentFile = val;
      else if (key === 'LimitNOFILE') result.limitNoFile = val;
      else if (key === 'MemoryMax') result.memoryMax = val;
      else if (key === 'StandardOutput') result.standardOutput = val;
      else if (key === 'NoNewPrivileges') result.noNewPrivileges = /^(true|yes|1)$/i.test(val);
      else if (key === 'PrivateTmp') result.privateTmp = /^(true|yes|1)$/i.test(val);
      else if (key === 'ProtectSystem') result.protectSystem = /^(full|strict|true|yes)$/i.test(val);
    } else if (currentSection === 'Install') {
      if (key === 'WantedBy') result.wantedBy = val;
    }
  }
  return result;
}

/**
 * Inserts or updates a directive inside the exact target `[Section]` block of a systemd unit file.
 */
export function upsertUnitDirective(
  content: string,
  section: 'Unit' | 'Service' | 'Install',
  key: string,
  value: string
): string {
  const lines = content.split(/\r?\n/);
  const sectionHeader = `[${section}]`;
  let secStart = -1;
  let secEnd = lines.length;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === sectionHeader) {
      secStart = i;
      continue;
    }
    if (secStart !== -1 && /^\[[A-Za-z0-9_-]+\]$/.test(trimmed)) {
      secEnd = i;
      break;
    }
  }

  const trimmedVal = value.trim();
  if (secStart === -1) {
    if (!trimmedVal) return content;
    const base = content.trimEnd();
    return `${base ? `${base}\n\n` : ''}${sectionHeader}\n${key}=${trimmedVal}\n`;
  }

  const keyRegex = new RegExp(`^\\s*${key}\\s*=`);
  let foundIdx = -1;
  for (let i = secStart + 1; i < secEnd; i++) {
    if (keyRegex.test(lines[i])) {
      foundIdx = i;
      break;
    }
  }

  if (foundIdx !== -1) {
    if (!trimmedVal) {
      lines.splice(foundIdx, 1);
    } else {
      lines[foundIdx] = `${key}=${trimmedVal}`;
    }
    return lines.join('\n');
  }

  if (!trimmedVal) return content;

  // Insert right before the trailing blank lines of the section
  let insertIdx = secEnd;
  while (insertIdx > secStart + 1 && lines[insertIdx - 1].trim() === '') {
    insertIdx--;
  }
  lines.splice(insertIdx, 0, `${key}=${trimmedVal}`);
  return lines.join('\n');
}

/**
 * Inserts a multi-line suggestion snippet cleanly into its target `[Section]` block, avoiding exact duplicate lines.
 */
export function insertSnippetInSection(
  content: string,
  section: 'Unit' | 'Service' | 'Install',
  snippet: string
): string {
  const snippetLines = snippet.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let next = content;
  for (const sLine of snippetLines) {
    const eqIdx = sLine.indexOf('=');
    if (eqIdx === -1) continue;
    const key = sLine.slice(0, eqIdx).trim();
    const val = sLine.slice(eqIdx + 1).trim();
    if (key === 'Environment') {
      // Environment= can appear multiple times; append if exact line isn't already present
      const existing = next.split(/\r?\n/).map(l => l.trim());
      if (!existing.includes(sLine)) {
        next = appendLineToSection(next, section, sLine);
      }
    } else {
      next = upsertUnitDirective(next, section, key, val);
    }
  }
  return next;
}

function appendLineToSection(content: string, section: 'Unit' | 'Service' | 'Install', line: string): string {
  const lines = content.split(/\r?\n/);
  const sectionHeader = `[${section}]`;
  let secStart = -1;
  let secEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === sectionHeader) {
      secStart = i;
      continue;
    }
    if (secStart !== -1 && /^\[[A-Za-z0-9_-]+\]$/.test(trimmed)) {
      secEnd = i;
      break;
    }
  }
  if (secStart === -1) {
    const base = content.trimEnd();
    return `${base ? `${base}\n\n` : ''}${sectionHeader}\n${line}\n`;
  }
  let insertIdx = secEnd;
  while (insertIdx > secStart + 1 && lines[insertIdx - 1].trim() === '') {
    insertIdx--;
  }
  lines.splice(insertIdx, 0, line);
  return lines.join('\n');
}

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
