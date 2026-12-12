
// Unit tests for TaskFlow API using in-memory PostgreSQL and Redis fakes.
const request = require('supertest');
const {
  createApp,
  TASKS_CACHE_KEY,
  PROJECTS_CACHE_KEY,
} = require('../src/app');

function fakeDb() {
  let tasks = [];
  let projects = [
    {
      id: 1,
      name: 'My Workspace',
      description: 'Default project',
      status: 'active',
      start_date: null,
      end_date: null,
      created_at: new Date().toISOString(),
    },
  ];

  let nextTaskId = 1;
  let nextProjectId = 2;

  return {
    up: true,

    async ping() {
      if (!this.up) throw new Error('db down');
      return true;
    },

    // PROJECTS
    async listProjects() {
      return projects.map((p) => ({
        ...p,
        total_tasks: tasks.filter((t) => t.project_id === p.id).length,
        completed_tasks: tasks.filter(
          (t) => t.project_id === p.id && t.status === 'done'
        ).length,
      }));
    },

    async getProject(id) {
      return projects.find((p) => p.id === id) || null;
    },

    async createProject(data) {
      const project = {
        id: nextProjectId++,
        name: data.name,
        description: data.description || '',
        status: data.status || 'active',
        start_date: data.start_date || null,
        end_date: data.end_date || null,
        created_at: new Date().toISOString(),
      };
      projects.push(project);
      return project;
    },

    async updateProject(id, fields) {
      const project = projects.find((p) => p.id === id);
      if (!project) return null;
      Object.assign(project, fields);
      return project;
    },

    async deleteProject(id) {
      const exists = projects.some((p) => p.id === id);
      if (!exists) return false;

      projects = projects.filter((p) => p.id !== id);

      // Match PostgreSQL ON DELETE SET NULL behavior.
      tasks.forEach((task) => {
        if (task.project_id === id) task.project_id = null;
      });

      return true;
    },

    async listProjectTasks(projectId) {
      return tasks.filter((t) => t.project_id === projectId);
    },

    // TASKS
    async listTasks() {
      return [...tasks].reverse();
    },

    async createTask(titleOrData, extraFields = {}) {
      const data =
        typeof titleOrData === 'object'
          ? titleOrData
          : { ...extraFields, title: titleOrData };

      const task = {
        id: nextTaskId++,
        title: data.title,
        completed: data.status === 'done',
        created_at: new Date().toISOString(),
        description: data.description || '',
        status: data.status || 'todo',
        priority: data.priority || 'medium',
        due_date: data.due_date || null,
        assignee: data.assignee || '',
        project_id: data.project_id ?? 1,
      };

      tasks.push(task);
      return task;
    },

    
    async updateTask(id, fields) {
      const task = tasks.find((t) => t.id === id);
      if (!task) return null;

      // Handle boolean updates from the API.
      if (typeof fields === 'boolean') {
        task.completed = fields;
        task.status = fields ? 'done' : 'todo';
      } else {
        Object.assign(task, fields);

        if (Object.hasOwn(fields, 'completed')) {
          task.status = fields.completed ? 'done' : 'todo';
        }

        if (Object.hasOwn(fields, 'status')) {
          task.completed = fields.status === 'done';
        }
      }

      return task;
    },


    async deleteTask(id) {
      const before = tasks.length;
      tasks = tasks.filter((t) => t.id !== id);
      return tasks.length < before;
    },

    async stats() {
      return {
        total: tasks.length,
        completed: tasks.filter((t) => t.completed).length,
      };
    },
  };
}

function fakeCache() {
  const store = new Map();

  return {
    up: true,
    store,

    async ping() {
      if (!this.up) throw new Error('redis down');
      return true;
    },

    async get(key) {
      if (!this.up) throw new Error('redis down');
      return store.has(key) ? JSON.parse(store.get(key)) : null;
    },

    async set(key, value) {
      if (!this.up) throw new Error('redis down');
      store.set(key, JSON.stringify(value));
    },

    async del(key) {
      if (!this.up) throw new Error('redis down');
      store.delete(key);
    },

    async incr(key) {
      if (!this.up) throw new Error('redis down');
      const n = (Number(store.get(key)) || 0) + 1;
      store.set(key, String(n));
      return n;
    },
  };
}

const config = {
  appVersion: 'test-1',
  nodeEnv: 'test',
  cacheTtlSeconds: 30,
  cacheTtl: 30,
};

let db;
let cache;
let app;

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});

  db = fakeDb();
  cache = fakeCache();
  app = createApp({ db, cache, config });
});

afterEach(() => jest.restoreAllMocks());

describe('health endpoints', () => {
  test('GET /api/health/live returns ok', async () => {
    const res = await request(app).get('/api/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('GET /api/health reports all services up', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      services: { backend: 'up', database: 'up', redis: 'up' },
      version: 'test-1',
    });
  });

  test('GET /api/health returns 503 when database is down', async () => {
    db.up = false;
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.services.database).toBe('down');
  });

  test('GET /api/health returns 503 when Redis is down', async () => {
    cache.up = false;
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.services.redis).toBe('down');
  });

  test('GET /api/info returns app version', async () => {
    const res = await request(app).get('/api/info');
    expect(res.status).toBe(200);
    expect(res.body.app).toBe('TaskFlow');
    expect(res.body.version).toBe('test-1');
  });
});

describe('tasks CRUD', () => {
  test('creates a task', async () => {
    const res = await request(app)
      .post('/api/tasks')
      .send({ title: '  Write Jenkinsfile  ' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: 1,
      title: 'Write Jenkinsfile',
      completed: false,
    });
  });

  test('rejects missing title', async () => {
    const res = await request(app).post('/api/tasks').send({});
    expect(res.status).toBe(400);
  });

  test('rejects title longer than 200 characters', async () => {
    const res = await request(app)
      .post('/api/tasks')
      .send({ title: 'x'.repeat(201) });

    expect(res.status).toBe(400);
  });

  test('rejects invalid JSON', async () => {
    const res = await request(app)
      .post('/api/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title":');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid JSON body');
  });

  test('lists tasks from database then cache', async () => {
    await request(app).post('/api/tasks').send({ title: 'A' });

    const first = await request(app).get('/api/tasks');
    expect(first.body.source).toBe('database');
    expect(first.body.tasks).toHaveLength(1);

    const second = await request(app).get('/api/tasks');
    expect(second.body.source).toBe('cache');
    expect(second.body.tasks).toHaveLength(1);
  });

  test('creating task clears cached list', async () => {
    await request(app).get('/api/tasks');
    expect(cache.store.has(TASKS_CACHE_KEY)).toBe(true);

    await request(app).post('/api/tasks').send({ title: 'B' });
    expect(cache.store.has(TASKS_CACHE_KEY)).toBe(false);

    const res = await request(app).get('/api/tasks');
    expect(res.body.source).toBe('database');
  });

  test('serves tasks when Redis is down', async () => {
    await request(app).post('/api/tasks').send({ title: 'C' });
    cache.up = false;

    const res = await request(app).get('/api/tasks');
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('database');
  });

  test('marks task as completed', async () => {
    await request(app).post('/api/tasks').send({ title: 'D' });

    const res = await request(app)
      .patch('/api/tasks/1')
      .send({ completed: true });

    expect(res.status).toBe(200);
    expect(res.body.completed).toBe(true);
  });

  test('PATCH validates input and unknown tasks', async () => {
    expect(
      (await request(app).patch('/api/tasks/abc').send({ completed: true })).status
    ).toBe(400);

    expect(
      (await request(app).patch('/api/tasks/1').send({ completed: 'yes' })).status
    ).toBe(400);

    expect(
      (await request(app).patch('/api/tasks/99').send({ completed: true })).status
    ).toBe(404);
  });

  test('deletes a task', async () => {
    await request(app).post('/api/tasks').send({ title: 'E' });

    expect((await request(app).delete('/api/tasks/1')).status).toBe(204);
    expect((await request(app).delete('/api/tasks/1')).status).toBe(404);
  });
});

describe('projects CRUD', () => {
  test('lists projects from database and then cache', async () => {
    const first = await request(app).get('/api/projects');

    expect(first.status).toBe(200);
    expect(first.body.source).toBe('database');
    expect(first.body.projects).toHaveLength(1);

    const second = await request(app).get('/api/projects');
    expect(second.body.source).toBe('cache');
  });

  test('creates a project', async () => {
    const res = await request(app)
      .post('/api/projects')
      .send({ name: 'Website Redesign', description: 'New website' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: 2,
      name: 'Website Redesign',
      description: 'New website',
      status: 'active',
    });
  });

  test('rejects a project without a name', async () => {
    const res = await request(app)
      .post('/api/projects')
      .send({ description: 'Missing name' });

    expect(res.status).toBe(400);
  });

  test('gets project details', async () => {
    const res = await request(app).get('/api/projects/1');

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('My Workspace');
  });

  test('returns 404 for unknown project', async () => {
    const res = await request(app).get('/api/projects/99');
    expect(res.status).toBe(404);
  });

  test('updates a project', async () => {
    const res = await request(app)
      .patch('/api/projects/1')
      .send({ name: 'Updated Workspace' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Updated Workspace');
  });

  test('rejects invalid project status', async () => {
    const res = await request(app)
      .patch('/api/projects/1')
      .send({ status: 'unknown' });

    expect(res.status).toBe(400);
  });

  test('protects the default workspace from deletion', async () => {
    const res = await request(app).delete('/api/projects/1');
    expect(res.status).toBe(400);
  });

  test('deletes a non-default project', async () => {
    const created = await request(app)
      .post('/api/projects')
      .send({ name: 'Temporary Project' });

    const res = await request(app).delete(`/api/projects/${created.body.id}`);
    expect(res.status).toBe(204);
  });

  test('clears project cache after creating a project', async () => {
    await request(app).get('/api/projects');
    expect(cache.store.has(PROJECTS_CACHE_KEY)).toBe(true);

    await request(app)
      .post('/api/projects')
      .send({ name: 'Cache Test Project' });

    expect(cache.store.has(PROJECTS_CACHE_KEY)).toBe(false);
  });
});

describe('stats and fallbacks', () => {
  test('GET /api/stats counts tasks and page views', async () => {
    await request(app).post('/api/tasks').send({ title: 'F' });
    await request(app).post('/api/tasks').send({ title: 'G' });
    await request(app).patch('/api/tasks/1').send({ completed: true });

    const res = await request(app).get('/api/stats');

    expect(res.body).toEqual({
      total: 2,
      completed: 1,
      pending: 1,
      pageViews: 1,
    });

    const again = await request(app).get('/api/stats');
    expect(again.body.pageViews).toBe(2);
  });

  test('unknown API routes return 404 JSON', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not found');
  });
});
