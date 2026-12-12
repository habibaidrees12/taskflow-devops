
const express = require('express');
const os = require('os');

const TASKS_CACHE_KEY = 'tasks:all';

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

  const invalidateTasks = async () => {
    try {
      await cache.del(TASKS_CACHE_KEY);
    } catch (err) {
      console.error('[cache] invalidation failed:', err.message);
    }
  };

  const parseId = (value) => {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  const validStatuses = ['todo', 'in_progress', 'review', 'done'];
  const validPriorities = ['high', 'medium', 'low'];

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

  // Health checks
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

  // List tasks with Redis caching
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

  // Create task
  app.post('/api/tasks', wrap(async (req, res) => {
    const data = req.body || {};
    const errors = validateTask(data);

    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    const title = data.title.trim();
    const extraFields = {
      description: data.description || '',
      status: data.status || 'todo',
      priority: data.priority || 'medium',
      due_date: data.due_date || null,
      assignee: data.assignee || '',
    };

    // First argument remains compatible with the original API.
    const task = await db.createTask(title, extraFields);

    await invalidateTasks();
    res.status(201).json(task);
  }));

  // Update task
  app.patch('/api/tasks/:id', wrap(async (req, res) => {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const data = req.body || {};
    const allowed = [
      'title',
      'description',
      'status',
      'priority',
      'due_date',
      'assignee',
      'completed',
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

    const errors = validateTask(fields, true);

    if (errors.length) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    if (fields.title) {
      fields.title = fields.title.trim();
    }

    // Preserve compatibility with the original completed API.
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
    res.json(task);
  }));

  // Delete task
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
    res.status(204).send();
  }));

  // Statistics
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

  // Unknown routes
  app.use((req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  // Error handling
  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'invalid JSON body' });
    }

    console.error('[error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = { createApp, TASKS_CACHE_KEY };
