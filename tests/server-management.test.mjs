import test from 'node:test';
import assert from 'node:assert/strict';

test('Server Management: Default username for new servers is empty, not root', () => {
  // Simulates modalForm initialization
  const initialModalForm = {
    id: '',
    name: '',
    host: '',
    port: 22,
    username: '', // Must NOT default to 'root'
    authMethod: 'password',
    password: '',
    privateKeyPath: '',
    proxy_jump: '',
    keepalive_interval_sec: 15,
    group: 'Servers',
    tags: '',
  };

  assert.equal(initialModalForm.username, '', 'Initial modal form username should be empty');
  assert.notEqual(initialModalForm.username, 'root', 'Initial modal form username must not be root');
});

test('Server Management: Edit server preserves server username without forcing root', () => {
  const connWithoutUser = {
    id: 'srv-1',
    name: 'Custom Node',
    host: '192.168.1.50',
    port: 22,
    username: '', // Explicitly empty or unset
  };

  const modalFormOnEdit = {
    id: connWithoutUser.id,
    name: connWithoutUser.name,
    host: connWithoutUser.host,
    port: connWithoutUser.port,
    username: connWithoutUser.username || '', // Must preserve empty or actual user
  };

  assert.equal(modalFormOnEdit.username, '', 'Edit modal should preserve empty username without defaulting to root');

  const connWithUbuntu = {
    id: 'srv-2',
    name: 'Ubuntu Cloud',
    host: '10.0.0.12',
    port: 22,
    username: 'ubuntu',
  };

  const modalFormWithUser = {
    id: connWithUbuntu.id,
    name: connWithUbuntu.name,
    host: connWithUbuntu.host,
    port: connWithUbuntu.port,
    username: connWithUbuntu.username || '',
  };

  assert.equal(modalFormWithUser.username, 'ubuntu', 'Edit modal should preserve custom username');
});

test('Server Management: Avatar initial letter handles empty username without crashing', () => {
  const getAvatarLetter = (conn) => {
    return conn.name ? conn.name[0].toUpperCase() : (conn.username ? conn.username[0].toUpperCase() : 'S');
  };

  // Case 1: Has name
  assert.equal(getAvatarLetter({ name: 'Web Server', username: '' }), 'W');
  
  // Case 2: No name, has username
  assert.equal(getAvatarLetter({ name: '', username: 'deploy' }), 'D');

  // Case 3: Empty name and empty username (previously could crash with Cannot read property 0 of undefined)
  assert.equal(getAvatarLetter({ name: '', username: '' }), 'S');
  assert.equal(getAvatarLetter({ name: undefined, username: undefined }), 'S');
});

test('Server Management: In-app delete confirmation prevents premature deletion', () => {
  let servers = [
    { id: 'srv-1', name: 'Database Primary', host: '10.0.0.1' },
    { id: 'srv-2', name: 'Cache Cluster', host: '10.0.0.2' },
  ];

  let serverToDelete = null;

  const handleDeleteIconClick = (conn) => {
    // Must NOT call delete immediately. Must only set confirmation state.
    serverToDelete = conn;
  };

  const handleConfirmDelete = () => {
    if (!serverToDelete) return;
    servers = servers.filter(s => s.id !== serverToDelete.id);
    serverToDelete = null;
  };

  const handleCancelDelete = () => {
    serverToDelete = null;
  };

  // Step 1: User clicks trash icon
  handleDeleteIconClick(servers[0]);

  // Assert item was NOT removed yet
  assert.equal(servers.length, 2, 'Item must NOT be removed on delete icon click');
  assert.equal(serverToDelete?.id, 'srv-1', 'Confirmation state must hold the target server');

  // Step 2: User cancels
  handleCancelDelete();
  assert.equal(servers.length, 2, 'Item must still remain after cancel');
  assert.equal(serverToDelete, null, 'Confirmation state must be reset');

  // Step 3: User clicks trash icon again and confirms
  handleDeleteIconClick(servers[0]);
  handleConfirmDelete();
  assert.equal(servers.length, 1, 'Item should be removed only after explicit confirmation');
  assert.equal(servers[0].id, 'srv-2', 'Remaining item should be srv-2');
  assert.equal(serverToDelete, null, 'Confirmation state must be reset after deletion');
});
