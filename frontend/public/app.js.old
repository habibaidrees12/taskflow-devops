
const $ = (id) => document.getElementById(id);

let allTasks = [];

async function api(method, path, body) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });

  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function getStatus(task) {
  if (task.status) return task.status;
  return task.completed ? 'done' : 'todo';
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderTasks() {
  const statuses = ['todo', 'in_progress', 'review', 'done'];

  statuses.forEach(status => {
    $(`list-${status}`).replaceChildren();
  });

  const search = $('search-input').value.trim().toLowerCase();
  const priorityFilter = $('priority-filter').value;

  const filtered = allTasks.filter(task => {
    const matchesSearch =
      task.title.toLowerCase().includes(search) ||
      (task.assignee || '').toLowerCase().includes(search);

    const matchesPriority =
      priorityFilter === 'all' ||
      (task.priority || 'medium') === priorityFilter;

    return matchesSearch && matchesPriority;
  });

  const counts = { todo: 0, in_progress: 0, review: 0, done: 0 };

  filtered.forEach(task => {
    const status = getStatus(task);
    if (!counts.hasOwnProperty(status)) return;

    counts[status]++;
    const card = makeElement('article', 'task-card');

    const priority = task.priority || 'medium';
    const badge = makeElement(
      'span',
      `priority priority-${priority}`,
      `${priority} priority`
    );

    const title = makeElement('h4', '', task.title);

    card.append(badge, title);

    if (task.description) {
      card.append(makeElement('p', 'task-description', task.description));
    }

    const meta = makeElement('div', 'task-meta');

    const assignee = makeElement(
      'span',
      '',
      `◉ ${task.assignee || 'Unassigned'}`
    );

    const dueDate = makeElement(
      'span',
      '',
      task.due_date ? `Due: ${String(task.due_date).slice(0, 10)}` : 'No deadline'
    );

    meta.append(assignee, dueDate);

    const actions = makeElement('div', 'task-actions');
    const statusSelect = document.createElement('select');

    [
      ['todo', 'To Do'],
      ['in_progress', 'In Progress'],
      ['review', 'Review'],
      ['done', 'Done']
    ].forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      statusSelect.append(option);
    });

    statusSelect.value = status;
    statusSelect.addEventListener('change', () => {
      updateTask(task.id, { status: statusSelect.value });
    });

    const deleteButton = makeElement('button', 'delete-button', 'Delete');
    deleteButton.type = 'button';
    deleteButton.addEventListener('click', () => deleteTask(task.id));

    actions.append(statusSelect, deleteButton);
    card.append(meta, actions);

    $(`list-${status}`).append(card);
  });

  statuses.forEach(status => {
    $(`count-${status}`).textContent = counts[status];

    if (counts[status] === 0) {
      $(`list-${status}`).append(
        makeElement('p', 'empty-message', 'No tasks here yet')
      );
    }
  });

  updateStats();
}

function updateStats() {
  const total = allTasks.length;
  const done = allTasks.filter(t => getStatus(t) === 'done').length;
  const progress = allTasks.filter(t => getStatus(t) === 'in_progress').length;
  const pending = allTasks.filter(t => getStatus(t) === 'todo').length;
  const percentage = total ? Math.round(done / total * 100) : 0;

  $('stat-total').textContent = total;
  $('stat-done').textContent = done;
  $('stat-progress').textContent = progress;
  $('stat-pending').textContent = pending;

  $('progress-percent').textContent = `${percentage}%`;
  $('progress-bar').style.width = `${percentage}%`;
}

async function loadTasks() {
  try {
    const data = await api('GET', '/tasks');
    allTasks = data.tasks || [];
    $('source').textContent =
      data.source === 'cache' ? 'Redis cache' : 'PostgreSQL';
    renderTasks();
    showError('');
  } catch (error) {
    showError(`Could not load tasks: ${error.message}`);
  }
}

async function addTask(event) {
  event.preventDefault();

  const title = $('task-input').value.trim();
  if (!title) return;

  const task = {
    title,
    assignee: $('task-assignee').value.trim(),
    priority: $('task-priority').value,
    due_date: $('task-date').value || null,
    status: 'todo',
    description: ''
  };

  try {
    await api('POST', '/tasks', task);
    $('task-form').reset();
    $('task-priority').value = 'medium';
    showError('');
    await loadTasks();
  } catch (error) {
    showError(error.message);
  }
}

async function updateTask(id, fields) {
  try {
    await api('PATCH', `/tasks/${id}`, fields);
    showError('');
    await loadTasks();
  } catch (error) {
    showError(error.message);
  }
}

async function deleteTask(id) {
  if (!confirm('Are you sure you want to delete this task?')) return;

  try {
    await api('DELETE', `/tasks/${id}`);
    showError('');
    await loadTasks();
  } catch (error) {
    showError(error.message);
  }
}

function setDot(id, state) {
  $(id).className =
    `dot ${state === 'up' ? 'dot-up' : state === 'down' ? 'dot-down' : ''}`;
}

async function loadHealth() {
  setDot('svc-frontend', 'up');

  try {
    const response = await fetch('/api/health');
    const health = await response.json();

    setDot('svc-backend', health.services.backend);
    setDot('svc-database', health.services.database);
    setDot('svc-redis', health.services.redis);

    const overall = $('overall');
    overall.textContent =
      health.status === 'ok' ? '● All systems operational' : '● System degraded';

    overall.className =
      `system-pill ${health.status === 'ok' ? '' : 'bad'}`;
  } catch {
    ['svc-backend', 'svc-database', 'svc-redis']
      .forEach(id => setDot(id, 'down'));

    $('overall').textContent = '● Backend unreachable';
    $('overall').className = 'system-pill bad';
  }
}

async function loadInfo() {
  try {
    const info = await api('GET', '/info');
    $('deployment-info').textContent =
      `Backend v${info.version} · ${info.hostname}`;
  } catch {
    $('deployment-info').textContent = '';
  }
}

$('task-form').addEventListener('submit', addTask);
$('search-input').addEventListener('input', renderTasks);
$('priority-filter').addEventListener('change', renderTasks);

loadTasks();
loadHealth();
loadInfo();

setInterval(loadHealth, 15000);
