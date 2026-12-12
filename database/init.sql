
-- TaskFlow upgraded database schema

CREATE TABLE IF NOT EXISTS tasks (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    description TEXT DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'todo'
        CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
    priority VARCHAR(10) NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('high', 'medium', 'low')),
    due_date DATE,
    assignee VARCHAR(100) DEFAULT ''
);

-- Upgrade existing database safely
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'todo';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS priority VARCHAR(10) DEFAULT 'medium';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assignee VARCHAR(100) DEFAULT '';

-- Mark previously completed tasks as done
UPDATE tasks
SET status = 'done'
WHERE completed = TRUE AND status = 'todo';

ALTER TABLE tasks ALTER COLUMN status SET DEFAULT 'todo';
ALTER TABLE tasks ALTER COLUMN status SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_created_at
ON tasks (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_status
ON tasks (status);

CREATE INDEX IF NOT EXISTS idx_tasks_priority
ON tasks (priority);

-- Sample tasks are inserted only when the table is empty
INSERT INTO tasks (title, completed)
SELECT sample.title, sample.completed
FROM (VALUES
    ('Install Docker Desktop', TRUE),
    ('Push the project to GitHub', FALSE),
    ('Configure the Jenkins pipeline', FALSE),
    ('Add the GitHub webhook', FALSE)
) AS sample(title, completed)
WHERE NOT EXISTS (SELECT 1 FROM tasks);
