const crypto = require('crypto');
const express = require('express');
const { createRecordStore } = require('./record-store');
const { hashPassword, verifyPassword } = require('./passwords');

const router = express.Router();
const store = createRecordStore();
const sessions = new Map();
const loginFailures = new Map();
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
const REQUEST_SIGNS = new Set(['bleed', 'fever', 'head', 'feed', 'breath', 'fits', 'jaun']);
const FACILITIES = new Set(['facilityPhc', 'facilityTaluk', 'facilityDistrict', 'facilityDiscuss']);

const demoMothers = [
  { id: 1, username: 'lakshmi', name: 'ಲಕ್ಷ್ಮಿ', nameEn: 'Lakshmi', day: 3, hist: [{ d: 'ದಿನ 2', signs: ['fever'], tri: 'yel', txt: '', temp: '100.2' }] },
  { id: 2, username: 'sunitha', name: 'ಸುನೀತಾ', nameEn: 'Sunitha', day: 14, hist: [{ d: 'ದಿನ 7', signs: [], tri: 'grn', txt: '', temp: '98.4' }] },
  { id: 3, username: 'geetha', name: 'ಗೀತಾ', nameEn: 'Geetha', day: 28, hist: [{ d: 'ದಿನ 20', signs: ['feed', 'bleed'], tri: 'red', txt: '', temp: '99.0' }], ref: true }
];

async function initialize() {
  const cloudConfigured = !!process.env.DYNAMODB_TABLE;
  const ashaUsername = cloudConfigured ? process.env.ASHA_BOOTSTRAP_USERNAME : 'asha1';
  const ashaPassword = cloudConfigured ? process.env.ASHA_BOOTSTRAP_PASSWORD : '1234';
  if (ashaUsername && ashaPassword && !(await store.getUser('asha', ashaUsername))) {
    await store.createUser({
      id: ashaUsername,
      role: 'asha',
      username: ashaUsername,
      name: 'ASHA Worker',
      ...hashPassword(ashaPassword)
    });
  }
  if (cloudConfigured) return;
  for (const mother of demoMothers) {
    if (!(await store.getUser('mother', mother.username))) {
      await store.createUser({
        ...mother,
        role: 'mother',
        ashaUsername: 'asha1',
        ashaPhone: '',
        ref: !!mother.ref,
        ...hashPassword('1234')
      });
    }
  }
}

const ready = initialize();

function safeUser(user) {
  const { passwordHash, passwordSalt, PK, SK, itemType, ...profile } = user;
  return profile;
}

function parseCookies(header) {
  const result = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try {
      result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {}
  }
  return result;
}

function cookieOptions(req) {
  const secure = process.env.COOKIE_SECURE === 'true';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE / 1000}${secure ? '; Secure' : ''}`;
}

function setSessionCookie(res, token, req) {
  res.setHeader('Set-Cookie', `thayi_session=${encodeURIComponent(token)}; ${cookieOptions(req)}`);
}

function clearSessionCookie(res, req) {
  res.setHeader('Set-Cookie', `thayi_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`);
}

function requireAuth(req, res, next) {
  const token = parseCookies(req.headers.cookie).thayi_session;
  const session = token && sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
  req.auth = session;
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.auth || req.auth.role !== role) return res.status(403).json({ error: 'You do not have permission for this action.' });
    next();
  };
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function failureKey(req, role, username) {
  return `${req.ip || 'local'}:${role}:${username}`;
}

function publicRequests(requests, username, includeSeverity = false) {
  return requests.filter(request => request.username === username)
    .map(request => {
      const { PK, SK, itemType, severity, ...publicRequest } = request;
      return includeSeverity ? { ...publicRequest, ...(severity ? { severity } : {}) } : publicRequest;
    });
}

router.post('/api/auth/login', asyncRoute(async (req, res) => {
  await ready;
  const role = req.body && req.body.role;
  const username = String((req.body && req.body.username) || '').trim().toLowerCase();
  const password = String((req.body && req.body.password) || '');
  if (!['mother', 'asha'].includes(role) || !/^[a-z0-9_-]{3,48}$/.test(username) || !password || password.length > 256) {
    return res.status(400).json({ error: 'Enter a valid user ID and password.' });
  }
  const key = failureKey(req, role, username);
  const failures = loginFailures.get(key);
  if (failures && failures.count >= 5 && Date.now() - failures.lastFailure < 15 * 60 * 1000) {
    return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  }
  const user = await store.getUser(role, username);
  if (!verifyPassword(password, user)) {
    loginFailures.set(key, {
      count: failures && Date.now() - failures.lastFailure < 15 * 60 * 1000 ? failures.count + 1 : 1,
      lastFailure: Date.now()
    });
    return res.status(401).json({ error: 'The user ID or password is incorrect.' });
  }
  loginFailures.delete(key);
  const token = crypto.randomBytes(32).toString('base64url');
  for (const [id, session] of sessions) if (session.expiresAt <= Date.now()) sessions.delete(id);
  const session = { role, username, expiresAt: Date.now() + SESSION_MAX_AGE };
  sessions.set(token, session);
  setSessionCookie(res, token, req);
  const profile = safeUser(user);
  if (role === 'mother') profile.requests = publicRequests(await store.listRequests(), username);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: profile });
}));

router.get('/api/auth/session', requireAuth, asyncRoute(async (req, res) => {
  await ready;
  const user = await store.getUser(req.auth.role, req.auth.username);
  if (!user) return res.status(401).json({ error: 'The account is no longer available.' });
  const profile = safeUser(user);
  if (req.auth.role === 'mother') profile.requests = publicRequests(await store.listRequests(), req.auth.username);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: profile });
}));

router.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie).thayi_session;
  if (token) sessions.delete(token);
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

router.get('/api/asha/mothers', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const [mothers, requests, complaints] = await Promise.all([
    store.listMothers(req.auth.username),
    store.listRequests(),
    store.listComplaints()
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    mothers: mothers.map(mother => ({
      ...safeUser(mother),
      requests: publicRequests(requests, mother.username, true),
      complaints: complaints.filter(complaint => complaint.username === mother.username)
        .map(({ PK, SK, itemType, ...complaint }) => complaint)
    }))
  });
}));

router.post('/api/asha/mothers', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const name = String((req.body && req.body.name) || '').trim();
  const ashaPhone = String((req.body && req.body.ashaPhone) || '').trim();
  const day = Math.max(1, Math.min(280, Math.round(Number(req.body && req.body.day) || 1)));
  if (!name || name.length > 100) return res.status(400).json({ error: 'Enter a mother name (up to 100 characters).' });
  if (!/^\+?[0-9\s()-]{8,20}$/.test(ashaPhone)) return res.status(400).json({ error: 'Enter a valid ASHA worker phone number.' });
  let user;
  let password;
  for (let attempt = 0; attempt < 4; attempt++) {
    const username = `mother${crypto.randomBytes(4).toString('hex')}`;
    password = String(crypto.randomInt(10000000, 100000000));
    user = {
      id: Date.now() + attempt,
      role: 'mother',
      username,
      name,
      day,
      ashaPhone,
      ashaUsername: req.auth.username,
      hist: [],
      ref: false,
      ...hashPassword(password)
    };
    try {
      await store.createUser(user);
      break;
    } catch (error) {
      if (error.code !== 'USER_EXISTS' || attempt === 3) throw error;
    }
  }
  res.status(201).json({
    mother: safeUser(user),
    credentials: { username: user.username, password }
  });
}));

router.post('/api/asha/requests/:id/visited', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const request = (await store.listRequests()).find(item => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  const mother = await store.getUser('mother', request.username);
  if (!mother || mother.ashaUsername !== req.auth.username) {
    return res.status(404).json({ error: 'Request not found in your roster.' });
  }
  const updated = await store.markRequestVisited(request.username, request.id, new Date().toISOString());
  const { PK, SK, itemType, ...publicRequest } = updated;
  res.json({ request: publicRequest });
}));

router.get('/api/mother/requests', requireAuth, requireRole('mother'), asyncRoute(async (req, res) => {
  await ready;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ requests: publicRequests(await store.listRequests(), req.auth.username) });
}));

router.post('/api/mother/requests', requireAuth, requireRole('mother'), asyncRoute(async (req, res) => {
  await ready;
  const body = req.body || {};
  const description = String(body.description || '').trim();
  const target = body.target;
  const symptoms = Array.isArray(body.symptoms) ? [...new Set(body.symptoms.filter(sign => REQUEST_SIGNS.has(sign)))] : [];
  const facility = body.facility;
  if (!['mother', 'child', 'both'].includes(target)) return res.status(400).json({ error: 'Choose who needs support.' });
  if (!description || description.length > 500) return res.status(400).json({ error: 'Describe the problem (up to 500 characters).' });
  if (!FACILITIES.has(facility)) return res.status(400).json({ error: 'Choose a health centre or hospital.' });
  const createdAt = new Date().toISOString();
  const request = {
    id: crypto.randomUUID(),
    username: req.auth.username,
    target,
    description,
    symptoms,
    facility,
    createdAt,
    severity: symptoms.some(sign => ['bleed', 'head', 'feed', 'breath', 'fits'].includes(sign)) ? 'red' : symptoms.length ? 'yel' : 'grn',
    complaintAt: null
  };
  await store.createRequest(request);
  res.status(201).json({ request: publicRequests([request], req.auth.username)[0] });
}));

router.post('/api/mother/requests/:id/complaint', requireAuth, requireRole('mother'), asyncRoute(async (req, res) => {
  await ready;
  const request = await store.getRequest(req.auth.username, req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  const elapsed = Date.now() - new Date(request.createdAt).getTime();
  if (elapsed < 24 * 60 * 60 * 1000) {
    return res.status(409).json({ error: 'A complaint can be raised after 24 hours without a visit.' });
  }
  const visitedAt = request.visitedAt && new Date(request.visitedAt).getTime();
  if (visitedAt && visitedAt <= new Date(request.createdAt).getTime() + 24 * 60 * 60 * 1000) {
    return res.status(409).json({ error: 'A visit was recorded within 24 hours for this request.' });
  }
  if (request.complaintAt) return res.status(409).json({ error: 'A complaint has already been submitted for this request.' });
  const note = String((req.body && req.body.note) || '').trim();
  if (!note || note.length > 1000) return res.status(400).json({ error: 'Write a short complaint (up to 1000 characters).' });
  const complaint = {
    id: crypto.randomUUID(),
    requestId: request.id,
    username: req.auth.username,
    note,
    createdAt: new Date().toISOString(),
    sentToPanchayat: false
  };
  await store.createComplaint(complaint);
  res.status(201).json({ complaint });
}));

router.post('/api/asha/mothers/:username/visits', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const username = String(req.params.username || '').toLowerCase();
  const user = await store.getUser('mother', username);
  if (!user || user.ashaUsername !== req.auth.username) return res.status(404).json({ error: 'Mother not found in your roster.' });
  const body = req.body || {};
  const visit = {
    d: String(body.d || '').slice(0, 40),
    signs: Array.isArray(body.signs) ? [...new Set(body.signs.filter(sign => REQUEST_SIGNS.has(sign)))] : [],
    tri: ['red', 'yel', 'grn'].includes(body.tri) ? body.tri : 'grn',
    txt: String(body.txt || '').slice(0, 1000),
    temp: String(body.temp || '').slice(0, 16),
    wt: String(body.wt || '').slice(0, 16),
    bp: String(body.bp || '').slice(0, 16)
  };
  const updated = await store.addVisit(username, visit);
  res.json({ mother: safeUser(updated) });
}));

router.post('/api/asha/mothers/:username/refer', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const username = String(req.params.username || '').toLowerCase();
  const user = await store.getUser('mother', username);
  if (!user || user.ashaUsername !== req.auth.username) return res.status(404).json({ error: 'Mother not found in your roster.' });
  const updated = await store.markReferred(username);
  res.json({ mother: safeUser(updated) });
}));

router.use((error, _req, res, _next) => {
  if (error.code === 'USER_EXISTS' || error.code === 'COMPLAINT_EXISTS' || error.code === 'VISIT_EXISTS') {
    return res.status(409).json({ error: error.message });
  }
  if (error.code === 'NOT_FOUND') return res.status(404).json({ error: error.message });
  console.error('[api] Request failed:', error.message || error);
  res.status(503).json({ error: 'The data service is unavailable. Please try again.' });
});

module.exports = { router, ready, store };
