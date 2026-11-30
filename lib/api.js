const crypto = require('crypto');
const express = require('express');
const { createRecordStore } = require('./record-store');
const { hashPassword, verifyPassword } = require('./passwords');
const { parseSpeech, triage } = require('../i18n');

const router = express.Router();
const store = createRecordStore();
const revokedTokens = new Map();
const loginFailures = new Map();
let lastMotherId = 0;
let fallbackSessionSecret = null;
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
const REQUEST_SIGNS = new Set(['bleed', 'fever', 'head', 'feed', 'breath', 'fits', 'jaun']);
const FACILITIES = new Set(['facilityPhc', 'facilityTaluk', 'facilityDistrict', 'facilityDiscuss']);

const hoursAgo = hours => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
const daysAgo = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const demoMothers = [
  { id: 1, username: 'lakshmi', name: 'ಲಕ್ಷ್ಮಿ', nameEn: 'Lakshmi', stage: 'postpartum', day: 3, deliveryDays: 3, babyMonths: 0, babyDays: 3, motherCondition: 'Recovering after delivery', babyCondition: 'Fever; feeding less than usual', hist: [{ d: 'ದಿನ 2', createdAt: daysAgo(2), signs: ['fever'], tri: 'yel', txt: '', temp: '100.2' }] },
  { id: 2, username: 'sunitha', name: 'ಸುನೀತಾ', nameEn: 'Sunitha', stage: 'postpartum', day: 14, deliveryDays: 14, babyMonths: 0, babyDays: 14, motherCondition: 'Stable; mild tiredness', babyCondition: 'Feeding well', hist: [{ d: 'ದಿನ 7', createdAt: daysAgo(7), signs: [], tri: 'grn', txt: '', temp: '98.4' }] },
  { id: 3, username: 'geetha', name: 'ಗೀತಾ', nameEn: 'Geetha', stage: 'postpartum', day: 28, deliveryDays: 28, babyMonths: 0, babyDays: 28, motherCondition: 'Needs follow-up for headache', babyCondition: 'Feeding well', hist: [{ d: 'ದಿನ 20', createdAt: daysAgo(8), signs: ['feed', 'bleed'], tri: 'red', txt: '', temp: '99.0' }], ref: true },
  { id: 4, username: 'kavya', name: 'ಕಾವ್ಯ', nameEn: 'Kavya', stage: 'pregnant', pregnancyMonths: 7, pregnancyDays: 12, day: 1, motherCondition: 'Reports headache; BP follow-up needed', babyCondition: '', hist: [{ d: 'ಪರಿಶೀಲನೆ', createdAt: daysAgo(4), signs: ['head'], tri: 'yel', txt: 'Follow-up BP check', temp: '' }] },
  { id: 5, username: 'nirmala', name: 'ನಿರ್ಮಲಾ', nameEn: 'Nirmala', stage: 'pregnant', pregnancyMonths: 9, pregnancyDays: 2, day: 1, motherCondition: 'Stable; due for check-up', babyCondition: '', hist: [{ d: 'ಪರಿಶೀಲನೆ', createdAt: daysAgo(3), signs: [], tri: 'grn', txt: '', temp: '' }] },
  { id: 6, username: 'shobha', name: 'ಶೋಭಾ', nameEn: 'Shobha', stage: 'postpartum', day: 62, deliveryDays: 62, babyMonths: 2, babyDays: 2, motherCondition: 'Recovering well', babyCondition: 'Mild jaundice; follow-up requested', hist: [{ d: 'ದಿನ 45', createdAt: daysAgo(2), signs: ['jaun'], tri: 'yel', txt: '', temp: '' }] }
];

const demoRequests = [
  { id: 'demo-request-lakshmi', username: 'lakshmi', target: 'child', description: 'Baby has fever and is feeding less than usual.', symptoms: ['fever', 'feed'], facility: 'facilityPhc', createdAt: hoursAgo(2), severity: 'red', complaintAt: null },
  { id: 'demo-request-geetha', username: 'geetha', target: 'mother', description: 'Severe headache and blurred vision since this morning.', symptoms: ['head'], facility: 'facilityDistrict', createdAt: hoursAgo(4), severity: 'red', complaintAt: null },
  { id: 'demo-request-shobha', username: 'shobha', target: 'child', description: 'Baby looks yellow; requesting a follow-up check.', symptoms: ['jaun'], facility: 'facilityDiscuss', createdAt: hoursAgo(6), severity: 'yel', complaintAt: null }
];

async function initialize() {
  const cloudConfigured = !!(process.env.DYNAMODB_TABLE || process.env.SUPABASE_URL);
  const ashaUsername = cloudConfigured ? process.env.ASHA_BOOTSTRAP_USERNAME : 'saroja';
  const ashaPassword = cloudConfigured ? process.env.ASHA_BOOTSTRAP_PASSWORD : '3456';
  if (cloudConfigured && (!ashaUsername || !ashaPassword)) {
    console.warn('[init] Cloud database configured without ASHA_BOOTSTRAP_USERNAME / ASHA_BOOTSTRAP_PASSWORD; no initial ASHA account was bootstrapped.');
  }
  if (ashaUsername && ashaPassword) {
    const ashaUser = await store.getUser('asha', ashaUsername);
    const seedProfile = cloudConfigured
      ? { name: 'ASHA Worker', loginEnabled: true }
      : { name: 'ಸರೋಜಾ', nameEn: 'Saroja', loginEnabled: true };
    if (!ashaUser) {
      await store.createUser({
        id: ashaUsername,
        role: 'asha',
        username: ashaUsername,
        ...seedProfile,
        ...hashPassword(ashaPassword)
      });
    } else if (!cloudConfigured || ashaUser.loginEnabled !== true) {
      await store.updateUser('asha', ashaUsername, {
        ...seedProfile,
        ...(!verifyPassword(ashaPassword, ashaUser) ? hashPassword(ashaPassword) : {})
      });
    }
  }
  if (cloudConfigured) return;
  const previousAsha = await store.getUser('asha', 'asha1');
  if (previousAsha) {
    await store.updateUser('asha', 'asha1', { loginEnabled: false, passwordHash: null, passwordSalt: null });
  }
  for (const mother of demoMothers) {
    const profile = {
      stage: mother.stage,
      deliveryDays: mother.deliveryDays,
      pregnancyMonths: mother.pregnancyMonths,
      pregnancyDays: mother.pregnancyDays,
      babyMonths: mother.babyMonths,
      babyDays: mother.babyDays,
      motherCondition: mother.motherCondition,
      babyCondition: mother.babyCondition
    };
    const existing = await store.getUser('mother', mother.username);
    const loginEnabled = mother.username === 'lakshmi';
    if (!existing) {
      await store.createUser({
        ...mother,
        role: 'mother',
        ashaUsername: 'saroja',
        ashaPhone: '',
        loginEnabled,
        ref: !!mother.ref,
        ...(loginEnabled ? hashPassword('1234') : { passwordHash: null, passwordSalt: null })
      });
    } else {
      const missingProfile = Object.fromEntries(
        Object.entries(profile).filter(([key, value]) => existing[key] === undefined && value !== undefined)
      );
      if (existing.ashaUsername !== 'saroja') missingProfile.ashaUsername = 'saroja';
      if (existing.loginEnabled !== loginEnabled) missingProfile.loginEnabled = loginEnabled;
      if (loginEnabled && !verifyPassword('1234', existing)) {
        Object.assign(missingProfile, hashPassword('1234'));
      } else if (!loginEnabled) {
        missingProfile.passwordHash = null;
        missingProfile.passwordSalt = null;
      }
      const history = (existing.hist || []).map((visit, index) =>
        visit.createdAt ? visit : { ...visit, createdAt: daysAgo(index + 2) }
      );
      if (history.some((visit, index) => visit.createdAt !== existing.hist[index]?.createdAt)) {
        missingProfile.hist = history;
      }
      if (Object.keys(missingProfile).length) await store.updateUser('mother', mother.username, missingProfile);
    }
  }
  for (const request of demoRequests) {
    if (!(await store.getRequest(request.username, request.id))) await store.createRequest(request);
  }
}

const ready = initialize();

function safeUser(user) {
  const { passwordHash, passwordSalt, loginEnabled, PK, SK, itemType, ...profile } = user;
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

function getSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const seed = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.ASHA_BOOTSTRAP_PASSWORD;
  if (seed) return crypto.createHmac('sha256', 'thayisakhi-session-v1').update(seed).digest('hex');
  if (!fallbackSessionSecret) fallbackSessionSecret = crypto.randomBytes(32).toString('hex');
  return fallbackSessionSecret;
}

function signSessionToken(role, username, expiresAt) {
  const payload = Buffer.from(JSON.stringify({
    role,
    username,
    exp: expiresAt,
    jti: crypto.randomBytes(12).toString('base64url')
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1 || token.indexOf('.', dot + 1) !== -1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !['mother', 'asha'].includes(data.role) || typeof data.username !== 'string') return null;
    if (typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    if (data.jti && revokedTokens.has(data.jti)) return null;
    return { role: data.role, username: data.username, expiresAt: data.exp, jti: data.jti };
  } catch {
    return null;
  }
}

function revokeSessionToken(token) {
  const session = verifySessionToken(token);
  if (!session || !session.jti) return;
  const now = Date.now();
  if (revokedTokens.size > 500) {
    for (const [id, exp] of revokedTokens) if (exp <= now) revokedTokens.delete(id);
  }
  revokedTokens.set(session.jti, session.expiresAt);
}

function isSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return Boolean(req && (req.secure || req.headers['x-forwarded-proto'] === 'https'));
}

function cookieOptions(req) {
  const secure = isSecureCookie(req);
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE / 1000}${secure ? '; Secure' : ''}`;
}

function setSessionCookie(res, token, req) {
  res.setHeader('Set-Cookie', `thayi_session=${encodeURIComponent(token)}; ${cookieOptions(req)}`);
}

function clearSessionCookie(res, req) {
  const secure = isSecureCookie(req);
  res.setHeader('Set-Cookie', `thayi_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
}

function requireAuth(req, res, next) {
  const token = parseCookies(req.headers.cookie).thayi_session;
  const session = verifySessionToken(token);
  if (!session) {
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
  const now = Date.now();
  if (loginFailures.size > 500) {
    for (const [k, entry] of loginFailures) {
      if (now - entry.lastFailure >= 15 * 60 * 1000) loginFailures.delete(k);
    }
  }
  const failures = loginFailures.get(key);
  if (failures && failures.count >= 5 && now - failures.lastFailure < 15 * 60 * 1000) {
    return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  }
  const user = await store.getUser(role, username);
  if (!user || user.loginEnabled === false || !verifyPassword(password, user)) {
    loginFailures.set(key, {
      count: failures && now - failures.lastFailure < 15 * 60 * 1000 ? failures.count + 1 : 1,
      lastFailure: now
    });
    return res.status(401).json({ error: 'The user ID or password is incorrect.' });
  }
  loginFailures.delete(key);
  const expiresAt = Date.now() + SESSION_MAX_AGE;
  const token = signSessionToken(role, username, expiresAt);
  setSessionCookie(res, token, req);
  const profile = safeUser(user);
  if (role === 'mother') profile.requests = publicRequests(await store.listRequests(), username);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: profile });
}));

router.get('/api/auth/session', requireAuth, asyncRoute(async (req, res) => {
  await ready;
  const user = await store.getUser(req.auth.role, req.auth.username);
  if (!user || user.loginEnabled === false) return res.status(401).json({ error: 'The account is no longer available.' });
  const profile = safeUser(user);
  if (req.auth.role === 'mother') profile.requests = publicRequests(await store.listRequests(), req.auth.username);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: profile });
}));

router.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie).thayi_session;
  if (token) revokeSessionToken(token);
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
  const stageValue = req.body && req.body.stage;
  if (stageValue && !['pregnant', 'postpartum'].includes(stageValue)) {
    return res.status(400).json({ error: 'Choose pregnant or postpartum care.' });
  }
  const stage = stageValue || 'postpartum';
  const customUsername = String((req.body && req.body.username) || '').trim().toLowerCase();
  const customPassword = String((req.body && req.body.password) || '');
  if (!name || name.length > 100) return res.status(400).json({ error: 'Enter a mother name (up to 100 characters).' });
  if (!/^\+?[0-9\s()-]{8,20}$/.test(ashaPhone)) return res.status(400).json({ error: 'Enter a valid ASHA worker phone number.' });
  if ((customUsername && !customPassword) || (!customUsername && customPassword)) {
    return res.status(400).json({ error: 'Enter both a user ID and password, or leave both blank for generated credentials.' });
  }
  if (customUsername && !/^[a-z0-9_-]{3,48}$/.test(customUsername)) {
    return res.status(400).json({ error: 'User IDs must be 3–48 characters using letters, numbers, underscores, or hyphens.' });
  }
  if (customPassword && (customPassword.length < 8 || customPassword.length > 128)) {
    return res.status(400).json({ error: 'Choose a password between 8 and 128 characters.' });
  }
  const numericField = (field, fallback, min, max, label) => {
    const raw = req.body && req.body[field];
    const value = raw === undefined || raw === '' ? fallback : Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw Object.assign(new Error(`Enter a valid ${label}.`), { code: 'INVALID_INPUT' });
    }
    return value;
  };
  const pregnancyMonths = stage === 'pregnant' ? numericField('pregnancyMonths', 1, 1, 9, 'pregnancy month') : undefined;
  const pregnancyDays = stage === 'pregnant' ? numericField('pregnancyDays', 0, 0, 30, 'pregnancy days') : undefined;
  const deliveryDays = stage === 'postpartum'
    ? numericField('deliveryDays', req.body && req.body.day ? Number(req.body.day) : 1, 0, 3650, 'days since delivery')
    : undefined;
  const babyMonths = stage === 'postpartum' ? numericField('babyMonths', 0, 0, 60, 'baby age in months') : undefined;
  const babyDays = stage === 'postpartum' ? numericField('babyDays', 0, 0, 30, 'baby age in days') : undefined;
  const motherCondition = String((req.body && req.body.motherCondition) || '').trim();
  const babyCondition = String((req.body && req.body.babyCondition) || '').trim();
  if (motherCondition.length > 500 || babyCondition.length > 500) {
    return res.status(400).json({ error: 'Condition notes must be 500 characters or fewer.' });
  }
  let user;
  let password;
  for (let attempt = 0; attempt < 4; attempt++) {
    const username = customUsername || `mother${crypto.randomBytes(4).toString('hex')}`;
    password = customPassword || String(crypto.randomInt(10000000, 100000000));
    lastMotherId = Math.max(lastMotherId + 1, Date.now() * 1000);
    user = {
      id: lastMotherId,
      role: 'mother',
      username,
      name,
      day: stage === 'postpartum' ? deliveryDays : 1,
      stage,
      pregnancyMonths,
      pregnancyDays,
      deliveryDays,
      babyMonths,
      babyDays,
      motherCondition,
      babyCondition,
      ashaPhone,
      ashaUsername: req.auth.username,
      loginEnabled: true,
      hist: [],
      ref: false,
      ...hashPassword(password)
    };
    try {
      await store.createUser(user);
      break;
    } catch (error) {
      if (error.code !== 'USER_EXISTS' || customUsername || attempt === 3) throw error;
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

router.post('/api/asha/requests/:id/response', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const request = (await store.listRequests()).find(item => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  const mother = await store.getUser('mother', request.username);
  if (!mother || mother.ashaUsername !== req.auth.username) {
    return res.status(404).json({ error: 'Request not found in your roster.' });
  }
  if (request.visitedAt) return res.status(409).json({ error: 'A visit has already been recorded for this request.' });
  const status = req.body && req.body.status;
  if (!['on-my-way', 'scheduled'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid visit response.' });
  }
  const response = { status, sentAt: new Date().toISOString() };
  const updated = await store.respondToRequest(request.username, request.id, response);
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
  const parsed = parseSpeech(description);
  const effectiveSigns = [...new Set([...symptoms, ...parsed.signs])];
  const severity = parsed.emerg ? 'red' : triage(effectiveSigns, parsed.bp);
  const createdAt = new Date().toISOString();
  const request = {
    id: crypto.randomUUID(),
    username: req.auth.username,
    target,
    description,
    symptoms,
    facility,
    createdAt,
    severity,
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
  const requestId = String(body.requestId || '').trim();
  if (requestId.length > 80) return res.status(400).json({ error: 'Invalid request reference.' });
  const visit = {
    createdAt: new Date().toISOString(),
    requestId: requestId || undefined,
    d: String(body.d || '').slice(0, 40),
    signs: Array.isArray(body.signs) ? [...new Set(body.signs.filter(sign => REQUEST_SIGNS.has(sign)))] : [],
    tri: ['red', 'yel', 'grn'].includes(body.tri) ? body.tri : 'grn',
    txt: String(body.txt || '').slice(0, 1000),
    temp: String(body.temp || '').slice(0, 16),
    wt: String(body.wt || '').slice(0, 16),
    bp: String(body.bp || '').slice(0, 16),
    motherCondition: String(body.motherCondition || '').trim().slice(0, 500),
    babyCondition: String(body.babyCondition || '').trim().slice(0, 500),
    actions: String(body.actions || '').trim().slice(0, 1000),
    recommendation: String(body.recommendation || '').trim().slice(0, 1000)
  };
  const updated = await store.addVisit(username, visit);
  res.json({ mother: safeUser(updated) });
}));

router.put('/api/asha/mothers/:username/visit-draft', requireAuth, requireRole('asha'), asyncRoute(async (req, res) => {
  await ready;
  const username = String(req.params.username || '').toLowerCase();
  const user = await store.getUser('mother', username);
  if (!user || user.ashaUsername !== req.auth.username) return res.status(404).json({ error: 'Mother not found in your roster.' });
  const body = req.body || {};
  const draft = {
    requestId: String(body.requestId || '').slice(0, 80),
    d: String(body.d || '').slice(0, 40),
    signs: Array.isArray(body.signs) ? [...new Set(body.signs.filter(sign => REQUEST_SIGNS.has(sign)))] : [],
    tri: ['red', 'yel', 'grn'].includes(body.tri) ? body.tri : 'grn',
    txt: String(body.txt || '').slice(0, 1000),
    temp: String(body.temp || '').slice(0, 16),
    wt: String(body.wt || '').slice(0, 16),
    bp: String(body.bp || '').slice(0, 16),
    motherCondition: String(body.motherCondition || '').trim().slice(0, 500),
    babyCondition: String(body.babyCondition || '').trim().slice(0, 500),
    actions: String(body.actions || '').trim().slice(0, 1000),
    recommendation: String(body.recommendation || '').trim().slice(0, 1000)
  };
  if (draft.requestId) {
    const request = await store.getRequest(username, draft.requestId);
    if (!request || request.visitedAt) return res.status(400).json({ error: 'Choose a pending request for this visit draft.' });
  }
  const updated = await store.saveVisitDraft(username, draft);
  res.json({ visitDraft: updated.visitDraft });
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
  if (error.code === 'INVALID_INPUT') return res.status(400).json({ error: error.message });
  if (error.code === 'USER_EXISTS' || error.code === 'COMPLAINT_EXISTS' || error.code === 'VISIT_EXISTS') {
    return res.status(409).json({ error: error.message });
  }
  if (error.code === 'NOT_FOUND') return res.status(404).json({ error: error.message });
  console.error('[api] Request failed:', error.message || error);
  res.status(503).json({ error: 'The data service is unavailable. Please try again.' });
});

module.exports = { router, ready, store, requireAuth };
