// End-to-end smoke test, run by Jenkins after deployment.
// It goes through the FRONTEND (Nginx), so it proves the whole chain works:
//   Nginx -> Backend API -> PostgreSQL + Redis
// Usage: node scripts/smoke-test.js http://frontend   (default: http://localhost)
// Uses only built-in Node.js features (fetch), so it runs in the production image.

const BASE = (process.argv[2] || process.env.SMOKE_BASE_URL || 'http://localhost').replace(/\/$/, '');
const EXPECTED_VERSION = process.env.EXPECTED_VERSION || '';

let failures = 0;
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name} ${detail}`);
  }
}

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON (e.g. the HTML page) */
  }
  return { status: res.status, text, json };
}

async function main() {
  console.log(`Smoke testing ${BASE}`);

  const page = await call('GET', '/');
  check('frontend serves the web page', page.status === 200 && page.text.includes('TaskFlow'), `(status ${page.status})`);

  const health = await call('GET', '/api/health');
  check('API health is ok', health.status === 200 && health.json?.status === 'ok', JSON.stringify(health.json));
  check('database is up', health.json?.services?.database === 'up');
  check('redis is up', health.json?.services?.redis === 'up');
  if (EXPECTED_VERSION) {
    check(`deployed version is ${EXPECTED_VERSION}`, health.json?.version === EXPECTED_VERSION, `(got ${health.json?.version})`);
  }

  const title = `smoke-test ${new Date().toISOString()}`;
  const created = await call('POST', '/api/tasks', { title });
  check('create task (POST)', created.status === 201 && created.json?.title === title, `(status ${created.status})`);
  const id = created.json?.id;

  const list1 = await call('GET', '/api/tasks');
  check('task is listed (GET)', list1.status === 200 && list1.json?.tasks?.some((t) => t.id === id));

  const list2 = await call('GET', '/api/tasks');
  check('second read comes from Redis cache', list2.json?.source === 'cache', `(source ${list2.json?.source})`);

  const updated = await call('PATCH', `/api/tasks/${id}`, { completed: true });
  check('complete task (PATCH)', updated.status === 200 && updated.json?.completed === true);

  const deleted = await call('DELETE', `/api/tasks/${id}`);
  check('delete task (DELETE)', deleted.status === 204);

  const stats = await call('GET', '/api/stats');
  check('stats endpoint works', stats.status === 200 && typeof stats.json?.total === 'number');

  if (failures) {
    console.log(`\nSMOKE TEST FAILED: ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nSMOKE TEST PASSED');
}

main().catch((err) => {
  console.error('SMOKE TEST ERROR:', err.message);
  process.exit(1);
});
