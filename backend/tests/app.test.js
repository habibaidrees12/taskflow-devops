// Unit tests for the API. They use in-memory fakes for PostgreSQL and Redis,
// so they run anywhere (including the Jenkins "Test" stage) in a few seconds.
const request = require('supertest');
const { createApp, TASKS_CACHE_KEY } = require('../src/app');

function fakeDb() {
  let tasks = [];
  let nextId = 1;
  return {
    up: true,
    async ping() {
      if (!this.up) throw new Error('db down');
      return true;
    },
    async listTasks() {
      return [...tasks].reverse();
    },
    async createTask(title) {
      const t = { id: nextId++, title, completed: false, created_at: new Date().toISOString() };
      tasks.push(t);
      return t;
    },
    async updateTask(id, completed) {
      const t = tasks.find((x) => x.id === id);
      if (!t) return null;
      t.completed = completed;
      return t;
    },
    async deleteTask(id) {
      const before = tasks.length;
      tasks = tasks.filter((x) => x.id !== id);
      return tasks.length < before;
    },
    async stats() {
      return { total: tasks.length, completed: tasks.filter((t) => t.completed).length };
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
    async get(k) {
      if (!this.up) throw new Error('redis down');
      return store.has(k) ? JSON.parse(store.get(k)) : null;
    },
    async set(k, v) {
      if (!this.up) throw new Error('redis down');
      store.set(k, JSON.stringify(v));
    },
    async del(k) {
      if (!this.up) throw new Error('redis down');
      store.delete(k);
    },
    async incr(k) {
      if (!this.up) throw new Error('redis down');
      const n = (Number(store.get(k)) || 0) + 1;
      store.set(k, String(n));
      return n;
    },
  };
}

const config = { appVersion: 'test-1', nodeEnv: 'test', cacheTtlSeconds: 30 };
let db, cache, app;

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

  test('GET /api/health returns 503 when the database is down', async () => {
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

  test('GET /api/info returns the app version', async () => {
    const res = await request(app).get('/api/info');
    expect(res.status).toBe(200);
    expect(res.body.app).toBe('TaskFlow');
    expect(res.body.version).toBe('test-1');
  });
});

describe('tasks CRUD', () => {
  test('creates a task', async () => {
    const res = await request(app).post('/api/tasks').send({ title: '  Write Jenkinsfile  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, title: 'Write Jenkinsfile', completed: false });
  });

  test('rejects a missing title', async () => {
    const res = await request(app).post('/api/tasks').send({});
    expect(res.status).toBe(400);
  });

  test('rejects a title longer than 200 characters', async () => {
    const res = await request(app).post('/api/tasks').send({ title: 'x'.repeat(201) });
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

  test('lists tasks from the database first, then from the cache', async () => {
    await request(app).post('/api/tasks').send({ title: 'A' });
    const first = await request(app).get('/api/tasks');
    expect(first.body.source).toBe('database');
    expect(first.body.tasks).toHaveLength(1);

    const second = await request(app).get('/api/tasks');
    expect(second.body.source).toBe('cache');
    expect(second.body.tasks).toHaveLength(1);
  });

  test('creating a task clears the cached list', async () => {
    await request(app).get('/api/tasks'); // fills cache
    expect(cache.store.has(TASKS_CACHE_KEY)).toBe(true);
    await request(app).post('/api/tasks').send({ title: 'B' });
    expect(cache.store.has(TASKS_CACHE_KEY)).toBe(false);
    const res = await request(app).get('/api/tasks');
    expect(res.body.source).toBe('database');
    expect(res.body.tasks).toHaveLength(1);
  });

  test('still serves tasks when Redis is down', async () => {
    await request(app).post('/api/tasks').send({ title: 'C' });
    cache.up = false;
    const res = await request(app).get('/api/tasks');
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('database');
  });

  test('marks a task as completed', async () => {
    await request(app).post('/api/tasks').send({ title: 'D' });
    const res = await request(app).patch('/api/tasks/1').send({ completed: true });
    expect(res.status).toBe(200);
    expect(res.body.completed).toBe(true);
  });

  test('PATCH validates input and returns 404 for unknown tasks', async () => {
    expect((await request(app).patch('/api/tasks/abc').send({ completed: true })).status).toBe(400);
    expect((await request(app).patch('/api/tasks/1').send({ completed: 'yes' })).status).toBe(400);
    expect((await request(app).patch('/api/tasks/99').send({ completed: true })).status).toBe(404);
  });

  test('deletes a task', async () => {
    await request(app).post('/api/tasks').send({ title: 'E' });
    expect((await request(app).delete('/api/tasks/1')).status).toBe(204);
    expect((await request(app).delete('/api/tasks/1')).status).toBe(404);
  });
});

describe('stats and fallbacks', () => {
  test('GET /api/stats counts tasks and page views', async () => {
    await request(app).post('/api/tasks').send({ title: 'F' });
    await request(app).post('/api/tasks').send({ title: 'G' });
    await request(app).patch('/api/tasks/1').send({ completed: true });

    const res = await request(app).get('/api/stats');
    expect(res.body).toEqual({ total: 2, completed: 1, pending: 1, pageViews: 1 });
    const again = await request(app).get('/api/stats');
    expect(again.body.pageViews).toBe(2);
  });

  test('unknown API routes return 404 JSON', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not found');
  });
});
