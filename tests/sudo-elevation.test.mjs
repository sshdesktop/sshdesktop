import test from 'node:test';
import assert from 'node:assert/strict';

// Test Sudo Interactive Authentication Detection Logic
function isPasswordRequiredOutput(out) {
  const lower = (out || '').toLowerCase();
  return lower.includes('password is required') ||
    lower.includes('password required') ||
    lower.includes('a password is required') ||
    lower.includes('no password was provided') ||
    lower.includes('interactive authentication is required') ||
    lower.includes('interactive authentication required') ||
    lower.includes('terminal is required') ||
    lower.includes('a terminal is required') ||
    lower.includes('askpass');
}

function parsePrivilegeError(rawStderr) {
  const lower = (rawStderr || '').toLowerCase();
  if (lower.includes('not in the sudoers file') || lower.includes('is not allowed to execute')) {
    return { type: 'not_in_sudoers', requiresPassword: false };
  }
  if (lower.includes('effective uid is not 0') || lower.includes('nosuid')) {
    return { type: 'broken_suid', requiresPassword: false };
  }
  if (isPasswordRequiredOutput(lower)) {
    return { type: 'password_required', requiresPassword: true };
  }
  return { type: 'command_error', requiresPassword: false };
}

test('Sudo Detection: detects all Linux PAM/systemd interactive authentication signatures', () => {
  // Real error messages reported by systemctl, ufw, apt, dnf, systemd
  const testCases = [
    {
      input: 'Installation of ufw failed (code 1): sudo: interactive authentication is required',
      expected: true,
    },
    {
      input: 'systemctl enable nginx.service failed: sudo: interactive authentication is required',
      expected: true,
    },
    {
      input: 'sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper',
      expected: true,
    },
    {
      input: 'Failed to enable unit: Interactive authentication required.',
      expected: true,
    },
    {
      input: 'sudo: a password is required',
      expected: true,
    },
    {
      input: 'sudo: no password was provided',
      expected: true,
    },
    {
      input: 'sudo: askpass: no askpass program configured',
      expected: true,
    },
    {
      input: 'Permission Denied: Sudo password required for user \'deploy\', but no password is saved in session.',
      expected: true,
    },
    {
      input: 'Job for nginx.service failed because the control process exited with error code.',
      expected: false,
    },
    {
      input: 'E: Unable to locate package nonexistent-pkg',
      expected: false,
    },
  ];

  for (const tc of testCases) {
    assert.equal(
      isPasswordRequiredOutput(tc.input),
      tc.expected,
      `Failed pattern matching for input: "${tc.input}"`
    );
  }
});

test('Sudo Error Classification: distinguishes missing sudoers, broken suid, and password prompt', () => {
  assert.equal(
    parsePrivilegeError('user deploy is not in the sudoers file. This incident will be reported.').type,
    'not_in_sudoers'
  );
  assert.equal(
    parsePrivilegeError('sudo: effective UID is not 0, is /usr/bin/sudo on a file system with the \'nosuid\' option set?').type,
    'broken_suid'
  );
  assert.equal(
    parsePrivilegeError('sudo: interactive authentication is required').type,
    'password_required'
  );
  assert.equal(
    parsePrivilegeError('systemctl enable nginx.service failed: sudo: interactive authentication is required').requiresPassword,
    true
  );
});

test('Bridge Event Dispatcher: detects interactive authentication errors for modal auto-prompt', () => {
  let dispatchedEvent = null;
  const mockWindow = {
    dispatchEvent: (evt) => {
      dispatchedEvent = evt;
    }
  };

  function testBridgeErrorHandler(cmd, errMsg) {
    const upper = (errMsg || '').toUpperCase();
    const isSudoAuthRequired =
      upper.includes('INTERACTIVE AUTHENTICATION IS REQUIRED') ||
      upper.includes('INTERACTIVE AUTHENTICATION REQUIRED') ||
      upper.includes('SUDO PASSWORD REQUIRED') ||
      upper.includes('SUDO: A TERMINAL IS REQUIRED') ||
      upper.includes('A PASSWORD IS REQUIRED') ||
      upper.includes('PERMISSION DENIED: SUDO PASSWORD REQUIRED');

    if (isSudoAuthRequired) {
      mockWindow.dispatchEvent({
        type: 'sshdesktop:open-sudo-auth',
        detail: {
          actionName: `Privileged Operation (${cmd.replace(/_/g, ' ')})`,
          appName: 'Administrator Privileges',
        }
      });
    }
  }

  testBridgeErrorHandler('service_action', 'systemctl enable nginx.service failed: sudo: interactive authentication is required');
  assert.ok(dispatchedEvent !== null);
  assert.equal(dispatchedEvent.type, 'sshdesktop:open-sudo-auth');
  assert.equal(dispatchedEvent.detail.appName, 'Administrator Privileges');
  assert.equal(dispatchedEvent.detail.actionName, 'Privileged Operation (service action)');

  dispatchedEvent = null;
  testBridgeErrorHandler('package_install', 'Installation of ufw failed (code 1): sudo: interactive authentication is required');
  assert.ok(dispatchedEvent !== null);
  assert.equal(dispatchedEvent.detail.actionName, 'Privileged Operation (package install)');
});
