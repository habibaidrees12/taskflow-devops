
const API = '/api';

let projects = [];
let currentProject = null;
let tasks = [];
let editingProjectId = null;
let editingTaskId = null;
let draggedTaskId = null;

const $ = id => document.getElementById(id);

async function api(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || data.message || `Request failed: ${response.status}`);
  }

  return data;
}

function toast(message) {
  const element = $('toast');
  element.textContent = message;
  element.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.add('hidden'), 3000);
}

function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function showProjects() {
  $('projectsView').classList.remove('hidden');
  $('boardView').classList.add('hidden');
  $('pageTitle').textContent = 'My Projects';
  $('projectForm').classList.add('hidden');
  currentProject = null;
}

async function loadProjects() {
  try {
    const data = await api('/projects');
    projects = Array.isArray(data) ? data : (data.projects || []);
    renderProjects();
  } catch (error) {
    toast(error.message);
  }
}

function renderProjects() {
  const grid = $('projectsGrid');
  grid.innerHTML = '';

  $('projectsEmpty').classList.toggle('hidden', projects.length > 0);

  projects.forEach(project => {
    const total = Number(project.total_tasks || 0);
    const completed = Number(project.completed_tasks || 0);
    const percentage = total ? Math.round(completed / total * 100) : 0;

    const card = document.createElement('article');
    card.className = 'project-card';

    card.innerHTML = `
      <h3>${escapeHTML(project.name)}</h3>
      <p>${escapeHTML(project.description || 'No description added.')}</p>
      <div class="project-meta">
        <span>${total} tasks</span>
        <span>${percentage}% complete</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${percentage}%"></div>
      </div>
      <div class="project-actions">
        <button class="open-project">Open Board</button>
        <button class="edit-project">Edit</button>
        <button class="delete-project">Delete</button>
      </div>
    `;

    card.querySelector('.open-project').onclick = () => openProject(project.id);
    card.querySelector('.edit-project').onclick = () => editProject(project);
    card.querySelector('.delete-project').onclick = () => deleteProject(project);

    grid.appendChild(card);
  });
}

$('showProjectForm').onclick = () => {
  editingProjectId = null;
  $('projectFormTitle').textContent = 'Create New Project';
  $('projectName').value = '';
  $('projectDescription').value = '';
  $('projectForm').classList.remove('hidden');
  $('projectName').focus();
};

$('cancelProject').onclick = () => {
  $('projectForm').classList.add('hidden');
};

function editProject(project) {
  editingProjectId = project.id;
  $('projectFormTitle').textContent = 'Edit Project';
  $('projectName').value = project.name || '';
  $('projectDescription').value = project.description || '';
  $('projectForm').classList.remove('hidden');
  $('projectName').focus();
}

$('projectForm').onsubmit = async event => {
  event.preventDefault();

  const body = {
    name: $('projectName').value.trim(),
    description: $('projectDescription').value.trim()
  };

  if (!body.name) return;

  try {
    if (editingProjectId) {
      await api(`/projects/${editingProjectId}`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      toast('Project updated');
    } else {
      await api('/projects', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      toast('Project created');
    }

    $('projectForm').classList.add('hidden');
    editingProjectId = null;
    await loadProjects();
  } catch (error) {
    toast(error.message);
  }
};

async function deleteProject(project) {
  if (!confirm(`Delete "${project.name}"?`)) return;

  try {
    await api(`/projects/${project.id}`, { method: 'DELETE' });
    toast('Project deleted');
    await loadProjects();
  } catch (error) {
    toast(error.message);
  }
}

async function openProject(id) {
  try {
    const data = await api(`/projects/${id}/tasks`);
    currentProject = data.project;
    tasks = data.tasks || [];

    $('projectsView').classList.add('hidden');
    $('boardView').classList.remove('hidden');
    $('pageTitle').textContent = currentProject.name;
    $('boardProjectName').textContent = currentProject.name;
    $('boardProjectDescription').textContent = currentProject.description || '';

    $('taskForm').classList.add('hidden');
    $('taskSearch').value = '';
    $('priorityFilter').value = 'all';

    renderTasks();
  } catch (error) {
    toast(error.message);
  }
}

$('backToProjects').onclick = async () => {
  showProjects();
  await loadProjects();
};

$('showTaskForm').onclick = () => {
  editingTaskId = null;
  $('taskFormTitle').textContent = 'Create Task';
  $('taskTitle').value = '';
  $('taskDescription').value = '';
  $('taskPriority').value = 'medium';
  $('taskDueDate').value = '';
  $('taskForm').classList.remove('hidden');
  $('taskTitle').focus();
};

$('cancelTask').onclick = () => {
  $('taskForm').classList.add('hidden');
};

$('taskForm').onsubmit = async event => {
  event.preventDefault();
  if (!currentProject) return;

  const body = {
    title: $('taskTitle').value.trim(),
    description: $('taskDescription').value.trim(),
    priority: $('taskPriority').value,
    due_date: $('taskDueDate').value || null,
    project_id: Number(currentProject.id)
  };

  if (!body.title) return;

  try {
    if (editingTaskId) {
      await api(`/tasks/${editingTaskId}`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      toast('Task updated');
    } else {
      await api('/tasks', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      toast('Task created');
    }

    editingTaskId = null;
    $('taskForm').classList.add('hidden');
    await loadProjectTasks();
  } catch (error) {
    toast(error.message);
  }
};

async function loadProjectTasks() {
  if (!currentProject) return;

  try {
    const data = await api(`/projects/${currentProject.id}/tasks`);
    tasks = data.tasks || [];
    renderTasks();
  } catch (error) {
    toast(error.message);
  }
}

function normalizeStatus(status) {
  const value = String(status || 'todo').toLowerCase().replace(/[\s-]+/g, '_');

  if (['completed', 'complete', 'done'].includes(value)) return 'done';
  if (['inprogress', 'in_progress', 'in progress'].includes(value)) return 'in_progress';
  if (['review'].includes(value)) return 'review';
  return 'todo';
}

function renderTasks() {
  const lists = {
    todo: $('todoList'),
    in_progress: $('progressList'),
    review: $('reviewList'),
    done: $('doneList')
  };

  Object.values(lists).forEach(list => list.innerHTML = '');

  const search = $('taskSearch').value.toLowerCase();
  const priority = $('priorityFilter').value;

  const filtered = tasks.filter(task => {
    const matchesSearch =
      String(task.title || '').toLowerCase().includes(search) ||
      String(task.description || '').toLowerCase().includes(search);

    const matchesPriority = priority === 'all' ||
      String(task.priority || 'medium').toLowerCase() === priority;

    return matchesSearch && matchesPriority;
  });

  const counts = { todo: 0, in_progress: 0, review: 0, done: 0 };

  filtered.forEach(task => {
    const status = normalizeStatus(task.status);
    counts[status]++;

    const card = document.createElement('article');
    card.className = 'task-card';
    card.draggable = true;

    const dueDate = task.due_date ? String(task.due_date).slice(0, 10) : '';
    const isOverdue = dueDate &&
      new Date(`${dueDate}T23:59:59`) < new Date() &&
      status !== 'done';

    const taskPriority = ['low', 'medium', 'high'].includes(
      String(task.priority || '').toLowerCase()
    ) ? String(task.priority).toLowerCase() : 'medium';

    card.innerHTML = `
      <h4>${escapeHTML(task.title)}</h4>
      <p>${escapeHTML(task.description || '')}</p>
      <span class="priority priority-${taskPriority}">${taskPriority}</span>
      ${dueDate ? `<p class="${isOverdue ? 'overdue' : ''}">Due: ${escapeHTML(dueDate)} ${isOverdue ? '• Overdue' : ''}</p>` : ''}
      <div class="task-footer">
        <select class="status-select" aria-label="Task status">
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="review">Review</option>
          <option value="done">Done</option>
        </select>
        <div class="task-actions">
          <button class="edit-task" title="Edit task">Edit</button>
          <button class="delete-task" title="Delete task">Delete</button>
        </div>
      </div>
    `;

    const statusSelect = card.querySelector('.status-select');
    statusSelect.value = status;
    statusSelect.onchange = () => updateTask(task.id, { status: statusSelect.value });

    card.querySelector('.edit-task').onclick = () => editTask(task);
    card.querySelector('.delete-task').onclick = () => deleteTask(task);

    card.ondragstart = () => {
      draggedTaskId = task.id;
      card.classList.add('dragging');
    };

    card.ondragend = () => card.classList.remove('dragging');

    lists[status].appendChild(card);
  });

  $('countTodo').textContent = counts.todo;
  $('countProgress').textContent = counts.in_progress;
  $('countReview').textContent = counts.review;
  $('countDone').textContent = counts.done;
}

function editTask(task) {
  editingTaskId = task.id;
  $('taskFormTitle').textContent = 'Edit Task';
  $('taskTitle').value = task.title || '';
  $('taskDescription').value = task.description || '';
  $('taskPriority').value = ['low', 'medium', 'high'].includes(task.priority)
    ? task.priority : 'medium';
  $('taskDueDate').value = task.due_date
    ? String(task.due_date).slice(0, 10) : '';
  $('taskForm').classList.remove('hidden');
  $('taskTitle').focus();
}

async function updateTask(id, changes) {
  try {
    await api(`/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(changes)
    });
    await loadProjectTasks();
  } catch (error) {
    toast(error.message);
  }
}

async function deleteTask(task) {
  if (!confirm(`Delete "${task.title}"?`)) return;

  try {
    await api(`/tasks/${task.id}`, { method: 'DELETE' });
    toast('Task deleted');
    await loadProjectTasks();
  } catch (error) {
    toast(error.message);
  }
}

$('taskSearch').oninput = renderTasks;
$('priorityFilter').onchange = renderTasks;

document.querySelectorAll('.task-list').forEach(list => {
  list.ondragover = event => event.preventDefault();

  list.ondrop = async event => {
    event.preventDefault();

    if (!draggedTaskId) return;

    const status = list.dataset.status;
    const id = draggedTaskId;
    draggedTaskId = null;

    await updateTask(id, { status });
  };
});

$('themeToggle').onclick = () => {
  document.body.classList.toggle('dark');

  const dark = document.body.classList.contains('dark');
  $('themeToggle').textContent = dark ? '☀ Light mode' : '☾ Dark mode';

  try {
    localStorage.setItem('taskflow-theme', dark ? 'dark' : 'light');
  } catch {}
};

try {
  if (localStorage.getItem('taskflow-theme') === 'dark') {
    document.body.classList.add('dark');
    $('themeToggle').textContent = '☀ Light mode';
  }
} catch {}

showProjects();
loadProjects();
