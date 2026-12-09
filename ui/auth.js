// The login gate, account screen, and the admin-only Users page.
const authScreen = document.getElementById('auth-screen');

const authCode = e => e && typeof e === 'object' ? String(e.code ?? '') : String(e ?? '').split(':')[0].trim();
const authMessage = e => e && typeof e === 'object' ? String(e.message ?? 'Something went wrong.') : String(e ?? 'Something went wrong.').replace(/^[a-z_]+:\s*/i, '');
const authErr = message => `<p class="auth-error" role="alert">${esc(message)}</p>`;

function authBrand(subtitle) {
  return `<div class="auth-brand"><span class="auth-mark" aria-hidden="true">R</span><div><b>RasenPlay</b><small>${esc(subtitle)}</small></div></div>`;
}

function showAuthScreen(html) {
  document.body.classList.add('auth-locked');
  authScreen.hidden = false;
  authScreen.innerHTML = `<div class="auth-wrap">${html}</div>`;
  authScreen.querySelector('input')?.focus({ preventScroll: true });
}

function hideAuthScreen() {
  authScreen.hidden = true;
  authScreen.innerHTML = '';
  document.body.classList.remove('auth-locked');
}

async function startAuth() {
  document.body.classList.add('auth-locked');
  let state;
  try {
    state = await invoke('auth_state');
  } catch (e) {
    // A failed read is not the same as no server configured, so don't overwrite the saved address.
    return showStartError(authMessage(e));
  }
  authServer = state?.serverUrl ?? '';
  if (!state?.serverUrl) return showServerSetup();
  if (!state.user) return showLogin();
  authUser = state.user;
  authOffline = !!state.offline;
  applyServerPresets(state.servers);
  if (state.user.mustChangePassword) return showForcedPassword();
  await enterApp();
  validateLater();
}

function validateLater() {
  invoke('auth_validate').then(async result => {
    if (!result?.user) return;
    const wasOffline = authOffline;
    const changed = authUser?.role !== result.user.role || authUser?.displayName !== result.user.displayName || authUser?.avatar !== result.user.avatar || wasOffline !== !!result.offline;
    const serversChanged = JSON.stringify(serverPresets) !== JSON.stringify(result.servers ?? []);
    authUser = result.user;
    authOffline = !!result.offline;
    if (result.servers) applyServerPresets(result.servers);
    document.body.classList.toggle('offline', authOffline);
    if (result.user.mustChangePassword) return showForcedPassword();
    if (changed) await refreshUser().catch(console.warn);
    if ((changed || serversChanged) && (location.hash === '#/settings' || location.hash === '#/users')) route({ soft: true });
  }).catch(e => {
    const code = authCode(e);
    if (['auth_required', 'auth_expired', 'account_disabled', 'invalid_credentials', 'forbidden'].includes(code)) lockApp(authMessage(e));
  });
}

async function enterApp() {
  hideAuthScreen();
  document.body.dataset.account = authUser?.id ?? '';
  document.body.classList.toggle('signed-in', !!authUser);
  document.body.classList.toggle('offline', authOffline);
  await Promise.all([refreshUser().catch(console.warn), refreshMdb().catch(console.warn)]);
  route();
  syncInBackground().catch(console.warn);
  checkAppUpdate(false).then(u => {
    if (!u?.available) return;
    try {
      if (sessionStorage.getItem('update-notified') === u.latest) return;
      sessionStorage.setItem('update-notified', u.latest);
    } catch {}
    toast(`Update ${u.latest} is available — open Settings to download`);
  }).catch(console.warn);
}

function lockApp(message = '') {
  authUser = null;
  authOffline = false;
  user = null;
  lib = null;
  applyServerPresets([]);
  airingToday = new Map();
  airingTodayDay = '';
  localFilters.clear();
  if (avatarUrl) URL.revokeObjectURL(avatarUrl);
  avatarUrl = null;
  document.body.classList.remove('signed-in', 'playing', 'mini-player', 'offline');
  delete document.body.dataset.account;
  playerHost.hidden = true;
  playerHost.innerHTML = '';
  app = main;
  app.innerHTML = '';
  showLogin(message);
}

function showStartError(message) {
  showAuthScreen(`${authBrand('Starting up')}
    <div class="auth-card">
      <h1>Could not start</h1>
      <p class="muted">RasenPlay could not read its saved account.</p>
      ${authErr(message)}
      <div class="auth-actions">
        <button class="btn primary" type="button" id="auth-start-retry">Try again</button>
        <button class="btn" type="button" id="auth-start-server">Use another server</button>
      </div>
    </div>`);
  authScreen.querySelector('#auth-start-retry').onclick = () => startAuth().catch(console.warn);
  authScreen.querySelector('#auth-start-server').onclick = () => showServerSetup();
}

function showServerSetup(error = '') {
  showAuthScreen(`${authBrand('Connect to your account server')}
    <div class="auth-card">
      <h1>Account server</h1>
      <p class="muted">RasenPlay accounts are managed by an admin on your own server. Enter its address once on this ${isMobile ? 'device' : 'PC'}.</p>
      <form id="auth-server-form" class="auth-form">
        <label class="form-field"><b>Server address</b>
          <input id="auth-server" type="url" inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://accounts.example.com" required></label>
        <div id="auth-server-error" role="alert">${error ? authErr(error) : ''}</div>
        <button class="btn primary" type="submit">Continue</button>
      </form>
      <p class="auth-help">HTTPS is required, except for a server running on localhost.</p>
    </div>`);
  const form = authScreen.querySelector('#auth-server-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const slot = authScreen.querySelector('#auth-server-error');
    button.disabled = true;
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_set_server', { url: form.querySelector('#auth-server').value });
      authServer = result?.serverUrl ?? '';
      applyServerPresets([]);
      showLogin();
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
      button.disabled = false;
      form.querySelector('#auth-server').focus();
    }
  };
}

function showLogin(error = '') {
  const host = (() => {
    try { return new URL(authServerUrl()).host; } catch { return 'your account server'; }
  })();
  showAuthScreen(`${authBrand(host)}
    <div class="auth-card">
      <h1>Sign in</h1>
      <p class="muted">Use the account your admin created. There is no self-registration.</p>
      <form id="auth-login-form" class="auth-form">
        <label class="form-field"><b>Username</b>
          <input id="auth-username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label class="form-field"><b>Password</b>
          <input id="auth-password" type="password" autocomplete="current-password" required></label>
        <div id="auth-login-error" role="alert">${error ? authErr(error) : ''}</div>
        <button class="btn primary" type="submit">Sign in</button>
      </form>
      <div class="auth-links"><button type="button" class="link-btn" id="auth-change-server">Change server</button></div>
    </div>`);
  const form = authScreen.querySelector('#auth-login-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const slot = authScreen.querySelector('#auth-login-error');
    button.disabled = true;
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_login', {
        username: form.querySelector('#auth-username').value.trim(),
        password: form.querySelector('#auth-password').value,
      });
      authUser = result.user;
      authOffline = false;
      applyServerPresets(result.servers);
      form.querySelector('#auth-password').value = '';
      if (result.user.mustChangePassword) return showForcedPassword();
      await enterApp();
      validateLater();
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
      button.disabled = false;
      form.querySelector('#auth-password').value = '';
      form.querySelector('#auth-password').focus();
    }
  };
  authScreen.querySelector('#auth-change-server').onclick = () => showServerSetup();
}

function showForcedPassword(error = '') {
  showAuthScreen(`${authBrand(`Signed in as ${authUser?.displayName ?? authUser?.username ?? ''}`)}
    <div class="auth-card">
      <h1>Choose a new password</h1>
      <p class="muted">This account was created or reset by an admin, so it needs a password only you know before it can be used.</p>
      <form id="auth-new-password" class="auth-form">
        <label class="form-field"><b>Current password</b>
          <input id="auth-current" type="password" autocomplete="current-password" required></label>
        <label class="form-field"><b>New password</b>
          <input id="auth-next" type="password" autocomplete="new-password" minlength="12" required></label>
        <label class="form-field"><b>Confirm new password</b>
          <input id="auth-confirm" type="password" autocomplete="new-password" minlength="12" required></label>
        <p class="muted auth-hint">12–128 characters.</p>
        <div id="auth-password-error" role="alert">${error ? authErr(error) : ''}</div>
        <button class="btn primary" type="submit">Save and continue</button>
      </form>
      <div class="auth-links"><button type="button" class="link-btn" id="auth-signout-now">Sign out</button></div>
    </div>`);
  const form = authScreen.querySelector('#auth-new-password');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const slot = authScreen.querySelector('#auth-password-error');
    const next = form.querySelector('#auth-next').value;
    if (next !== form.querySelector('#auth-confirm').value) {
      slot.innerHTML = authErr('The two new passwords do not match.');
      return;
    }
    button.disabled = true;
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_change_password', {
        currentPassword: form.querySelector('#auth-current').value,
        newPassword: next,
      });
      if (result?.user) authUser = result.user;
      if (result?.servers) applyServerPresets(result.servers);
      authUser.mustChangePassword = false;
      await enterApp();
      validateLater();
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
      button.disabled = false;
    }
  };
  authScreen.querySelector('#auth-signout-now').onclick = async () => {
    await invoke('auth_logout').catch(() => {});
    lockApp();
  };
}

let authServer = '';
function authServerUrl() {
  return authServer;
}

// ---------- profile editors

function openProfileEditor() {
  if (!authUser) return;
  if (authOffline) return toast('Reconnect to the account server to edit your profile.');
  const d = drawer({
    title: 'Edit profile',
    width: 460,
    body: `<form id="profile-form">
      <label class="form-field"><b>Display name</b>
        <input id="profile-name" type="text" maxlength="50" value="${esc(authUser.displayName)}" required></label>
      <p class="muted profile-username">@${esc(authUser.username)} · usernames can't be changed</p>
      <b>Profile picture</b>
      ${avatarGallery(authUser.avatar)}
      <div id="profile-error" role="alert"></div>
      <div class="card-actions"><button type="button" class="btn" data-close-profile>Cancel</button><button type="submit" class="btn primary">Save</button></div>
    </form>`,
  });
  d.querySelector('[data-close-profile]').onclick = () => d.close();
  d.querySelector('#profile-form').onsubmit = async ev => {
    ev.preventDefault();
    const slot = d.querySelector('#profile-error');
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_update_profile', {
        displayName: d.querySelector('#profile-name').value.trim(),
        avatar: d.querySelector('input[name="avatar"]:checked')?.value ?? authUser.avatar,
      });
      authUser = result.user;
      d.close();
      toast('Profile updated');
      route({ soft: true });
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
    }
  };
}

function openPasswordEditor() {
  if (!authUser) return;
  if (authOffline) return toast('Reconnect to the account server to change your password.');
  const d = drawer({
    title: 'Change password',
    width: 440,
    body: `<form id="password-form">
      <label class="form-field"><b>Current password</b><input id="password-current" type="password" autocomplete="current-password" required></label>
      <label class="form-field"><b>New password</b><input id="password-next" type="password" autocomplete="new-password" minlength="12" required></label>
      <label class="form-field"><b>Confirm new password</b><input id="password-confirm" type="password" autocomplete="new-password" minlength="12" required></label>
      <p class="muted auth-hint">12–128 characters. Other devices will be signed out.</p>
      <div id="password-error" role="alert"></div>
      <div class="card-actions"><button type="button" class="btn" data-close-password>Cancel</button><button type="submit" class="btn primary">Change password</button></div>
    </form>`,
  });
  d.querySelector('[data-close-password]').onclick = () => d.close();
  d.querySelector('#password-form').onsubmit = async ev => {
    ev.preventDefault();
    const slot = d.querySelector('#password-error');
    const next = d.querySelector('#password-next').value;
    if (next !== d.querySelector('#password-confirm').value) {
      slot.innerHTML = authErr('The two new passwords do not match.');
      return;
    }
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_change_password', {
        currentPassword: d.querySelector('#password-current').value,
        newPassword: next,
      });
      if (result?.user) authUser = result.user;
      d.close();
      toast('Password changed');
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
    }
  };
}

// ---------- admin: Users

const userRoleLabel = role => role === 'admin' ? 'Admin' : 'User';
const userLastSeen = at => at ? fullDate(new Date(at * 1000).toISOString()) : 'Never';

function userRow(u) {
  return `<div class="user-row" data-user="${esc(u.id)}">
    ${avatarMarkup(u.avatar, u.displayName, 'medium')}
    <div class="user-who"><b>${esc(u.displayName)}</b><span class="muted">@${esc(u.username)}</span></div>
    <span class="role-badge${u.role === 'admin' ? ' admin' : ''}">${userRoleLabel(u.role)}</span>
    <span class="status-badge${u.active ? ' on' : ''}">${u.active ? 'Active' : 'Inactive'}</span>
    <span class="muted user-last">Last login: ${esc(userLastSeen(u.lastLoginAt))}</span>
    <div class="row-actions">
      <button type="button" class="btn" data-edit-user="${esc(u.id)}">Edit</button>
      <button type="button" class="btn" data-reset-user="${esc(u.id)}">Reset password</button>
    </div>
  </div>`;
}

Object.assign(pages, {
  async users() {
    if (authUser?.role !== 'admin') {
      location.replace('#/');
      return;
    }
    app.innerHTML = `<div class="page"><div class="card-head"><div><h1>Users</h1><p class="muted">Only admins create accounts. Deactivated accounts can't sign in.</p></div><button type="button" class="btn primary" id="new-user-btn">${icon('plus')}New user</button></div>
      <div id="user-list"><p class="muted">Loading…</p></div></div>`;
    const draw = async () => {
      try {
        const data = await invoke('auth_admin_list_users');
        const list = document.getElementById('user-list');
        if (!list) return;
        list.innerHTML = (data.users ?? []).map(userRow).join('') || '<p class="muted">No accounts yet.</p>';
        list.querySelectorAll('[data-edit-user]').forEach(button => {
          button.onclick = () => openUserEditor(data.users.find(u => u.id === button.dataset.editUser));
        });
        list.querySelectorAll('[data-reset-user]').forEach(button => {
          button.onclick = () => resetUserPassword(data.users.find(u => u.id === button.dataset.resetUser));
        });
      } catch (e) {
        const list = document.getElementById('user-list');
        if (list) list.innerHTML = authErr(authMessage(e));
      }
    };
    document.getElementById('new-user-btn').onclick = () => openNewUser(draw);
    await draw();
  },
});
pages.users.bar = { title: 'Users', back: true };

function openNewUser(done) {
  const d = drawer({
    title: 'New account',
    width: 480,
    body: `<form id="new-user-form">
      <label class="form-field"><b>Username</b>
        <input id="new-username" type="text" pattern="[A-Za-z0-9._-]{3,32}" maxlength="32" autocomplete="off" spellcheck="false" required>
        <small class="muted">3–32 letters, numbers, dots, dashes or underscores. It can't be changed later.</small></label>
      <label class="form-field"><b>Password</b>
        <span class="inline-field"><input id="new-password" type="text" autocomplete="new-password" minlength="12" spellcheck="false" required><button type="button" class="btn" id="gen-password">Generate</button></span>
        <small class="muted">12–128 characters. The person must change it at first sign-in.</small></label>
      <label class="form-field"><b>Role</b>
        <select id="new-role"><option value="user">User</option><option value="admin">Admin</option></select></label>
      <label class="check"><input type="checkbox" id="new-active" checked><span>Active (can sign in)</span></label>
      <div id="new-user-error" role="alert"></div>
      <div class="card-actions"><button type="button" class="btn" data-close-new>Cancel</button><button type="submit" class="btn primary">Create account</button></div>
    </form>`,
  });
  d.querySelector('[data-close-new]').onclick = () => d.close();
  d.querySelector('#gen-password').onclick = () => {
    d.querySelector('#new-password').value = generatePassword();
    d.querySelector('#new-password').focus();
    d.querySelector('#new-password').select();
  };
  d.querySelector('#new-user-form').onsubmit = async ev => {
    ev.preventDefault();
    const slot = d.querySelector('#new-user-error');
    slot.innerHTML = '';
    try {
      const result = await invoke('auth_admin_create_user', {
        body: {
          username: d.querySelector('#new-username').value.trim(),
          password: d.querySelector('#new-password').value,
          role: d.querySelector('#new-role').value,
          active: d.querySelector('#new-active').checked,
        },
      });
      d.close();
      done?.();
      if (result.generatedPassword) showGeneratedPassword('Account created', result.user.username, result.generatedPassword);
      else toast('Account created');
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
    }
  };
}

function openUserEditor(user) {
  const d = drawer({
    title: `Edit @${user.username}`,
    width: 440,
    body: `<form id="edit-user-form">
      <p class="muted">Usernames can't be changed. Display name and picture belong to the person using the account.</p>
      <label class="form-field"><b>Role</b>
        <select id="edit-role"><option value="user"${user.role === 'user' ? ' selected' : ''}>User</option><option value="admin"${user.role === 'admin' ? ' selected' : ''}>Admin</option></select></label>
      <label class="check"><input type="checkbox" id="edit-active"${user.active ? ' checked' : ''}><span>Active (can sign in)</span></label>
      <div id="edit-user-error" role="alert"></div>
      <div class="card-actions"><button type="button" class="btn" data-close-edit>Cancel</button><button type="submit" class="btn primary">Save</button></div>
    </form>`,
  });
  d.querySelector('[data-close-edit]').onclick = () => d.close();
  d.querySelector('#edit-user-form').onsubmit = async ev => {
    ev.preventDefault();
    const slot = d.querySelector('#edit-user-error');
    slot.innerHTML = '';
    try {
      await invoke('auth_admin_update_user', {
        id: user.id,
        body: { role: d.querySelector('#edit-role').value, active: d.querySelector('#edit-active').checked },
      });
      d.close();
      toast('Account updated');
      route({ soft: true });
    } catch (e) {
      slot.innerHTML = authErr(authMessage(e));
    }
  };
}

function resetUserPassword(user) {
  modal({
    title: 'Reset password?',
    body: `<p class="muted">A new password will be generated for <b>${esc(user.displayName)}</b> (@${esc(user.username)}). Every signed-in device for this account will be signed out.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Reset password', primary: true, onClick: async () => {
      try {
        const result = await invoke('auth_admin_reset_password', { id: user.id, body: {} });
        showGeneratedPassword('Password reset', user.username, result.generatedPassword);
        route({ soft: true });
      } catch (e) {
        toast(authMessage(e));
      }
    } }],
  });
}

function showGeneratedPassword(title, username, password) {
  const d = modal({
    title,
    body: `<p class="muted">Give this password to <b>@${esc(username)}</b>. It is shown once; the account must change it at first sign-in.</p>
      <div class="generated-password"><code id="generated-password">${esc(password)}</code><button type="button" class="btn" id="copy-password">Copy</button></div>`,
    actions: [{ label: 'Done', primary: true }],
  });
  d.querySelector('#copy-password').onclick = async () => {
    try { await navigator.clipboard.writeText(password); toast('Password copied'); } catch { toast('Select the password and copy it.'); }
  };
}

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let password = '';
  for (const byte of bytes) password += alphabet[byte % alphabet.length];
  return `Rz${password.slice(0, 17)}a9`;
}
