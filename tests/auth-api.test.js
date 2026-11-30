const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thayisakhi-api-'));
process.env.DATA_FILE = path.join(tempDir, 'records.json');
process.env.DYNAMODB_TABLE = '';
process.env.COOKIE_SECURE = 'false';

const { app, ready } = require('../server');
const { store } = require('../lib/api');
const { verifyPassword } = require('../lib/passwords');

test('assigned accounts use password hashes and complaints stay stored after 24 hours', async t => {
  await ready;
  const server = app.listen(0);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    if (fs.existsSync(process.env.DATA_FILE)) fs.rmSync(process.env.DATA_FILE);
    fs.rmdirSync(tempDir);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body, cookie) => fetch(base + url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });

  const unauthenticated = await fetch(base + '/api/asha/mothers');
  assert.equal(unauthenticated.status, 401);

  const ashaLogin = await post('/api/auth/login', { role: 'asha', username: 'asha1', password: '1234' });
  assert.equal(ashaLogin.status, 200);
  const ashaCookie = ashaLogin.headers.get('set-cookie').split(';')[0];

  const created = await post('/api/asha/mothers', {
    name: 'Demo Mother',
    day: 1,
    ashaPhone: '9999999999'
  }, ashaCookie);
  assert.equal(created.status, 201);
  const { mother, credentials } = await created.json();
  assert.equal(mother.name, 'Demo Mother');
  assert.equal(mother.passwordHash, undefined);
  assert.equal(mother.passwordSalt, undefined);
  const storedUser = await store.getUser('mother', credentials.username);
  assert.notEqual(storedUser.passwordHash, credentials.password);
  assert.ok(verifyPassword(credentials.password, storedUser));

  const wrongRole = await fetch(base + '/api/asha/mothers', {
    headers: { Cookie: (await post('/api/auth/login', {
      role: 'mother', username: 'lakshmi', password: '1234'
    })).headers.get('set-cookie').split(';')[0] }
  });
  assert.equal(wrongRole.status, 403);

  const motherLogin = await post('/api/auth/login', {
    role: 'mother',
    username: credentials.username,
    password: credentials.password
  });
  assert.equal(motherLogin.status, 200);
  const motherCookie = motherLogin.headers.get('set-cookie').split(';')[0];

  const submitted = await post('/api/mother/requests', {
    target: 'child',
    description: 'The baby is not feeding well',
    symptoms: ['feed'],
    facility: 'facilityPhc'
  }, motherCookie);
  assert.equal(submitted.status, 201);
  const { request } = await submitted.json();
  assert.equal(request.severity, undefined);
  const motherRequests = await fetch(base + '/api/mother/requests', {
    headers: { Cookie: motherCookie }
  });
  assert.equal((await motherRequests.json()).requests[0].severity, undefined);
  const ashaRoster = await fetch(base + '/api/asha/mothers', {
    headers: { Cookie: ashaCookie }
  });
  const ashaData = await ashaRoster.json();
  const staffRequest = ashaData.mothers.find(item => item.username === credentials.username).requests[0];
  assert.equal(staffRequest.severity, 'red');

  const tooEarly = await post(`/api/mother/requests/${request.id}/complaint`, { note: 'No visit yet' }, motherCookie);
  assert.equal(tooEarly.status, 409);

  const savedRequest = store.data.requests.find(item => item.id === request.id);
  savedRequest.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  store.persist();

  const complaintResponse = await post(`/api/mother/requests/${request.id}/complaint`, {
    note: 'ದಯವಿಟ್ಟು ನನ್ನ ದೂರು ದಾಖಲಿಸಿ'
  }, motherCookie);
  assert.equal(complaintResponse.status, 201);
  const { complaint } = await complaintResponse.json();
  assert.equal(complaint.sentToPanchayat, false);
  assert.equal(store.data.complaints.length, 1);
  assert.equal(store.data.complaints[0].note, 'ದಯವಿಟ್ಟು ನನ್ನ ದೂರು ದಾಖಲಿಸಿ');

  const duplicate = await post(`/api/mother/requests/${request.id}/complaint`, {
    note: 'Duplicate'
  }, motherCookie);
  assert.equal(duplicate.status, 409);

  const secondRequestResponse = await post('/api/mother/requests', {
    target: 'mother',
    description: 'Follow-up needed',
    symptoms: [],
    facility: 'facilityDiscuss'
  }, motherCookie);
  const { request: visitedRequest } = await secondRequestResponse.json();
  const visitResponse = await post(`/api/asha/requests/${visitedRequest.id}/visited`, {}, ashaCookie);
  assert.equal(visitResponse.status, 200);

  const savedVisitedRequest = store.data.requests.find(item => item.id === visitedRequest.id);
  const requestTime = Date.now() - 25 * 60 * 60 * 1000;
  savedVisitedRequest.createdAt = new Date(requestTime).toISOString();
  savedVisitedRequest.visitedAt = new Date(requestTime + 60 * 60 * 1000).toISOString();
  store.persist();

  const visitedComplaint = await post(`/api/mother/requests/${visitedRequest.id}/complaint`, {
    note: 'A visit was already completed'
  }, motherCookie);
  assert.equal(visitedComplaint.status, 409);
});
