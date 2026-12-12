const { Pool } = require('pg');

function createDb(cfg) {
  const pool = new Pool({
    ...cfg,
    max: 10,
    connectionTimeoutMillis: 3000,
  });

  pool.on('error', (err) => {
    console.error('[postgres] idle client error:', err.message);
  });

  const taskFields = `
    id, title, completed, created_at,
    description, status, priority, due_date, assignee, project_id
  `;

  const projectFields = `
    id, name, description, status,
    start_date, end_date, created_at
  `;

  return {
    async ping() {
      await pool.query('SELECT 1');
      return true;
    },

    // PROJECTS
    async listProjects() {
      const { rows } = await pool.query(`
        SELECT p.*,
          COUNT(t.id)::int AS total_tasks,
          COUNT(t.id) FILTER (WHERE t.status = 'done')::int AS completed_tasks
        FROM projects p
        LEFT JOIN tasks t ON t.project_id = p.id
        GROUP BY p.id
        ORDER BY p.created_at DESC, p.id DESC
      `);
      return rows;
    },

    async getProject(id) {
      const { rows } = await pool.query(
        `SELECT ${projectFields} FROM projects WHERE id = $1`,
        [id]
      );
      return rows[0] || null;
    },

    async createProject(data) {
      const { rows } = await pool.query(
        `INSERT INTO projects (name, description, status, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${projectFields}`,
        [
          data.name.trim(),
          data.description || '',
          data.status || 'active',
          data.start_date || null,
          data.end_date || null,
        ]
      );
      return rows[0];
    },

    async updateProject(id, fields) {
      const allowed = ['name', 'description', 'status', 'start_date', 'end_date'];
      const keys = allowed.filter((key) => Object.hasOwn(fields, key));
      if (!keys.length) return null;

      const values = keys.map((key) => fields[key]);
      const assignments = keys.map((key, i) => `${key} = $${i + 2}`);

      const { rows } = await pool.query(
        `UPDATE projects SET ${assignments.join(', ')}
         WHERE id = $1 RETURNING ${projectFields}`,
        [id, ...values]
      );
      return rows[0] || null;
    },

    async deleteProject(id) {
      const { rowCount } = await pool.query(
        'DELETE FROM projects WHERE id = $1',
        [id]
      );
      return rowCount > 0;
    },

    async listProjectTasks(projectId) {
      const { rows } = await pool.query(
        `SELECT ${taskFields} FROM tasks
         WHERE project_id = $1
         ORDER BY created_at DESC, id DESC`,
        [projectId]
      );
      return rows;
    },

    // TASKS
    async listTasks() {
      const { rows } = await pool.query(
        `SELECT ${taskFields}
         FROM tasks
         ORDER BY created_at DESC, id DESC`
      );
      return rows;
    },

    async createTask(titleOrData, extraFields = {}) {
      const data = typeof titleOrData === 'string'
        ? { ...extraFields, title: titleOrData }
        : titleOrData;

      const status = data.status || 'todo';

      const { rows } = await pool.query(
        `INSERT INTO tasks
          (title, description, status, priority, due_date, assignee, completed, project_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${taskFields}`,
        [
          data.title,
          data.description || '',
          status,
          data.priority || 'medium',
          data.due_date || null,
          data.assignee || '',
          status === 'done',
          data.project_id || 1,
        ]
      );
      return rows[0];
    },

    async updateTask(id, fields) {
      const updates = typeof fields === 'boolean'
        ? { completed: fields }
        : { ...fields };

      if (
        typeof updates.completed === 'boolean' &&
        !Object.hasOwn(updates, 'status')
      ) {
        updates.status = updates.completed ? 'done' : 'todo';
      }

      if (Object.hasOwn(updates, 'status')) {
        updates.completed = updates.status === 'done';
      }

      const allowed = [
        'title', 'description', 'status', 'priority',
        'due_date', 'assignee', 'completed', 'project_id',
      ];

      const keys = allowed.filter((key) => Object.hasOwn(updates, key));
      if (!keys.length) return null;

      const values = keys.map((key) => updates[key]);
      const assignments = keys.map((key, i) => `${key} = $${i + 2}`);

      const { rows } = await pool.query(
        `UPDATE tasks SET ${assignments.join(', ')}
         WHERE id = $1 RETURNING ${taskFields}`,
        [id, ...values]
      );
      return rows[0] || null;
    },

    async deleteTask(id) {
      const { rowCount } = await pool.query(
        'DELETE FROM tasks WHERE id = $1',
        [id]
      );
      return rowCount > 0;
    },

    async stats() {
      const { rows } = await pool.query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE completed)::int AS completed
        FROM tasks
      `);
      return rows[0];
    },

    async close() {
      await pool.end();
    },
  };
}

module.exports = { createDb };
