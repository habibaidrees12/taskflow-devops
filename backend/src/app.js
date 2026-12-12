const express = require('express');
const os = require('os');

const TASKS_CACHE_KEY = 'tasks:all';
const PROJECTS_CACHE_KEY = 'projects:all';

function createApp({ db, cache, config }) {
  const app = express();
  let pageViews = 0;

  app.use(express.json({ limit: '10kb' }));

  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
  });

  const wrap = (handler) => (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

  const invalidate = async (...keys) => {
    for (const key of keys) {
      try {
        await cache.del(key);
      } catch (err) {
        console.error('[cache] invalidation failed:', err.message);
      }
    }
  };

  const invalidateTasks = () => invalidate(TASKS_CACHE_KEY);
  const invalidateProjects = () =>
    invalidate(PROJECTS_CACHE_KEY, TASKS_CACHE_KEY);

  const parseId = (value) => {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  const validStatuses = ['todo', 'in_progress', 'review', 'done'];
  const validPriorities = ['high', 'medium', 'low'];
  const validProjectStatuses = ['active', 'completed', 'archived'];

  function validateTask(data, isUpdate = false) {
    const errors = [];

    if (!isUpdate || Object.hasOwn(data, 'title')) {
      if (typeof data.title !== 'string' || !data.title.trim()) {
        errors.push('Title is required.');
      } else if (data.title.trim().length > 200) {
        errors.push('Title must be 200 characters or less.');
      }
    }

    if (Object.hasOwn(data, 'description') &&
        typeof data.description !== 'string') {
      errors.push('Description must be text.');
    }

    if (Object.hasOwn(data, 'status') &&
        !validStatuses.includes(data.status)) {
      errors.push('Invalid task status.');
    }

    if (Object.hasOwn(data, 'priority') &&
        !validPriorities.includes(data.priority)) {
      errors.push('Invalid task priority.');
    }

    if (Object.hasOwn(data, 'assignee') &&
        typeof data.assignee !== 'string') {
      errors.push('Assignee must be text.');
    }

    if (Object.hasOwn(data, 'project_id') &&
        data.project_id !== null &&
        (!Number.isInteger(data.project_id) || data.project_id < 1)) {
      errors.push('Invalid project ID.');
    }

    if (Object.hasOwn(data, 'due_date') &&
        data.due_date !== null &&
        (typeof data.due_date !== 'string' ||
         !/^\d{4}-\d{2}-\d{2}$/.test(data.due_date))) {
      errors.push('Due date must use YYYY-MM-DD format or be null.');
    }

    if (Object.hasOwn(data, 'completed') &&
        typeof data.completed !== 'boolean') {
      errors.push('Completed must be true or false.');
    }

    return errors;
  }

  function validateProject(data, isUpdate = false) {
    const errors = [];

    if (!isUpdate || Object.hasOwn(data, 'name')) {
      if (typeof data.name !== 'string' || !data.name.trim()) {
        errors.push('Project name is required.');
      } else if (data.name.trim().length > 150) {
        errors.push('Project name must be 150 characters or less.');
      }
    }

    if (Object.hasOwn(data, 'description') &&
        typeof data.description !== 'string') {
      errors.push('Project description must be text.');
    }

    if (Object.hasOwn(data, 'status') &&
        !validProjectStatuses.includes(data.status)) {
      errors.push('Invalid project status.');
    }

    for (const key of ['start_date', 'end_date']) {
      if (Object.hasOwn(data, key) &&
          data[key] !== null &&
          (typeof data[key] !== 'string' ||
           !/^\d{4}-\d{2}-\d{2}$/.test(data[key]))) {
        errors.push(`${key} must use YYYY-MM-DD format or be null.`);
      }
    }

    if (data.start_date && data.end_date &&
        data.end_date < data.start_date) {
      errors.push('End date cannot be before start date.');
    }

    return errors;
  }

  // HEALTH
  app.get('/api/health/live', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/health', wrap(async (req, res) => {
    const services = {
      backend: 'up',
      database: 'up',
      redis: 'up',
    };

    try {
      await db.ping();
    } catch {
      services.database = 'down';
    }

    try {
      await cache.ping();
    } catch {
      services.redis = 'down';
    }

    const healthy = Object.values(services).every(
      (value) => value === 'up'
    );

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'error',
      services,
      version: config.appVersion,
    });
  }));

  app.get('/api/info', (req, res) => {
    res.json({
      app: 'TaskFlow',
      version: config.appVersion,
      environment: config.nodeEnv,
      hostname: os.hostname(),
    });
  });

  // PROJECTS
  app.get('/api/projects', wrap(async (req, res) => {
    let projects;

    try {
      projects = await cache.get(PROJECTS_CACHE_KEY);
    } catch (err) {
      console.error('[cache] read failed:', err.message);
    }

    if (projects) {
      return res.json({ source: 'cache', projects });
    }

    projects = await db.listProjects();

    try {
      await cache.set(
        PROJECTS_CACHE_KEY,
        projects,
        config.cacheTtl
      );
    } catch (err) {
      console.error('[cache] write failed:', err.message);
    }

    res.json({ source: 'database', projects });
  }));

  app.post('/api/projects', wrap(async (req, res) => {
    const data = req.body || {};
    const errors = validateProject(data);

    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    const project = await db.createProject({
      ...data,
      name: data.name.trim(),
    });

    await invalidateProjects();
    res.status(201).json(project);
  }));

  app.get('/api/projects/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const project = await db.getProject(id);

    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    res.json(project);
  }));

  app.patch('/api/projects/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const data = req.body || {};
    const allowed = [
      'name', 'description', 'status', 'start_date', 'end_date',
    ];

    const fields = {};
    for (const key of allowed) {
      if (Object.hasOwn(data, key)) {
        fields[key] = data[key];
      }
    }

    if (!Object.keys(fields).length) {
      return res.status(400).json({ error: 'No valid fields provided.' });
    }

    const errors = validateProject(fields, true);
    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    if (fields.name) fields.name = fields.name.trim();

    const project = await db.updateProject(id, fields);

    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    await invalidateProjects();
    res.json(project);
  }));

  app.delete('/api/projects/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    if (id === 1) {
      return res.status(400).json({
        error: 'The default workspace cannot be deleted.',
      });
    }

    const deleted = await db.deleteProject(id);

    if (!deleted) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    await invalidateProjects();
    res.status(204).send();
  }));

  app.get('/api/projects/:id/tasks', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const project = await db.getProject(id);

    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    const tasks = await db.listProjectTasks(id);
    res.json({ project, tasks });
  }));

  // TASKS
  app.get('/api/tasks', wrap(async (req, res) => {
    let tasks;

    try {
      tasks = await cache.get(TASKS_CACHE_KEY);
    } catch (err) {
      console.error('[cache] read failed:', err.message);
    }

    if (tasks) {
      return res.json({ source: 'cache', tasks });
    }

    tasks = await db.listTasks();

    try {
      await cache.set(TASKS_CACHE_KEY, tasks, config.cacheTtl);
    } catch (err) {
      console.error('[cache] write failed:', err.message);
    }

    res.json({ source: 'database', tasks });
  }));

  app.post('/api/tasks', wrap(async (req, res) => {
    const data = req.body || {};
    const errors = validateTask(data);

    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    const extraFields = {
      description: data.description || '',
      status: data.status || 'todo',
      priority: data.priority || 'medium',
      due_date: data.due_date || null,
      assignee: data.assignee || '',
      project_id: data.project_id || 1,
    };

    const task = await db.createTask(data.title.trim(), extraFields);

    await invalidateTasks();
    await invalidate(PROJECTS_CACHE_KEY);
    res.status(201).json(task);
  }));

  app.patch('/api/tasks/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const data = req.body || {};
    const allowed = [
      'title', 'description', 'status', 'priority',
      'due_date', 'assignee', 'completed', 'project_id',
    ];

    const fields = {};
    for (const key of allowed) {
      if (Object.hasOwn(data, key)) fields[key] = data[key];
    }

    if (!Object.keys(fields).length) {
      return res.status(400).json({ error: 'No valid fields provided.' });
    }

    const errors = validateTask(fields, true);
    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    if (fields.title) fields.title = fields.title.trim();

    const updateData =
      Object.keys(fields).length === 1 &&
      typeof fields.completed === 'boolean'
        ? fields.completed
        : fields;

    const task = await db.updateTask(id, updateData);

    if (!task) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    await invalidateTasks();
    await invalidate(PROJECTS_CACHE_KEY);
    res.json(task);
  }));

  app.delete('/api/tasks/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const deleted = await db.deleteTask(id);

    if (!deleted) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    await invalidateTasks();
    await invalidate(PROJECTS_CACHE_KEY);
    res.status(204).send();
  }));

  // STATS
  app.get('/api/stats', wrap(async (req, res) => {
    pageViews++;
    const stats = await db.stats();

    res.json({
      total: stats.total,
      completed: stats.completed,
      pending: stats.total - stats.completed,
      pageViews,
    });
  }));

  // UNKNOWN ROUTES
  app.use((req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'invalid JSON body' });
    }

    console.error('[error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = {
  createApp,
  TASKS_CACHE_KEY,
  PROJECTS_CACHE_KEY,
};
