const test = require('node:test');
const assert = require('node:assert/strict');
const { SupabaseRecordStore, createRecordStore } = require('../lib/record-store');

function createFakeSupabaseClient() {
  const tables = {
    ts_users: [],
    ts_requests: [],
    ts_complaints: []
  };

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.op = 'select';
      this.payload = null;
      this.filters = [];
      this.orderBy = null;
      this.mode = 'many';
    }

    select() { return this; }

    insert(payload) {
      this.op = 'insert';
      this.payload = payload;
      return this;
    }

    update(payload) {
      this.op = 'update';
      this.payload = payload;
      return this;
    }

    eq(col, val) {
      this.filters.push(row => row[col] === val);
      return this;
    }

    is(col, val) {
      this.filters.push(row => row[col] === val);
      return this;
    }

    order(col, { ascending = true } = {}) {
      this.orderBy = { col, ascending };
      return this;
    }

    single() {
      this.mode = 'single';
      return this.execute();
    }

    maybeSingle() {
      this.mode = 'maybeSingle';
      return this.execute();
    }

    then(resolve, reject) {
      return this.execute().then(resolve, reject);
    }

    async execute() {
      const rows = tables[this.table];
      const matches = () => rows.filter(row => this.filters.every(fn => fn(row)));

      if (this.op === 'insert') {
        const record = structuredClone(this.payload);
        if (this.table === 'ts_users' && rows.some(r => r.role === record.role && r.username === record.username)) {
          return { data: null, error: { code: '23505', message: 'duplicate key value' } };
        }
        if (this.table === 'ts_complaints' && rows.some(r => r.request_id === record.request_id)) {
          return { data: null, error: { code: '23505', message: 'duplicate complaint' } };
        }
        rows.push(record);
        return { data: structuredClone(record), error: null };
      }

      if (this.op === 'update') {
        const matched = matches();
        for (const row of matched) Object.assign(row, structuredClone(this.payload));
        if (this.mode === 'maybeSingle') return { data: matched[0] ? structuredClone(matched[0]) : null, error: null };
        if (this.mode === 'single') return { data: structuredClone(matched[0]), error: null };
        return { data: structuredClone(matched), error: null };
      }

      let result = matches();
      if (this.orderBy) {
        const { col, ascending } = this.orderBy;
        result = [...result].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (ascending ? 1 : -1));
      }
      if (this.mode === 'maybeSingle') return { data: result[0] ? structuredClone(result[0]) : null, error: null };
      if (this.mode === 'single') return { data: structuredClone(result[0]), error: null };
      return { data: structuredClone(result), error: null };
    }
  }

  return {
    from(table) {
      return new QueryBuilder(table);
    }
  };
}

test('SupabaseRecordStore maps users, requests, visits, drafts, and complaints cleanly', async () => {
  const store = new SupabaseRecordStore('https://example.supabase.co', 'service-key', createFakeSupabaseClient());

  const asha = await store.createUser({
    id: 'saroja',
    role: 'asha',
    username: 'saroja',
    name: 'Saroja',
    loginEnabled: true,
    passwordHash: 'hash1',
    passwordSalt: 'salt1'
  });
  assert.equal(asha.id, 'saroja');
  assert.equal(asha.passwordHash, 'hash1');

  await assert.rejects(
    () => store.createUser({ id: 'saroja', role: 'asha', username: 'saroja', name: 'Saroja' }),
    { code: 'USER_EXISTS' }
  );

  const mother = await store.createUser({
    id: 1700000000001,
    role: 'mother',
    username: 'lakshmi',
    name: 'Lakshmi',
    ashaUsername: 'saroja',
    ashaPhone: '9999999999',
    stage: 'postpartum',
    day: 3,
    deliveryDays: 3,
    babyMonths: 0,
    babyDays: 3,
    motherCondition: 'Recovering',
    babyCondition: 'Feeding well',
    loginEnabled: true,
    passwordHash: 'mhash',
    passwordSalt: 'msalt',
    hist: [],
    ref: false
  });
  assert.equal(mother.id, 1700000000001);
  assert.equal(mother.visitDraft, undefined);

  const req = await store.createRequest({
    id: 'req-1',
    username: 'lakshmi',
    target: 'child',
    description: 'Fever',
    symptoms: ['fever'],
    facility: 'facilityPhc',
    createdAt: '2026-11-30T10:00:00.000Z',
    severity: 'yel',
    complaintAt: null
  });
  assert.equal(req.visitedAt, undefined);

  const drafted = await store.saveVisitDraft('lakshmi', { motherCondition: 'Checking' });
  assert.equal(drafted.visitDraft.motherCondition, 'Checking');

  const visitedMother = await store.addVisit('lakshmi', {
    createdAt: '2026-11-30T11:00:00.000Z',
    requestId: 'req-1',
    tri: 'grn',
    motherCondition: 'Stable'
  });
  assert.equal(visitedMother.visitDraft, undefined);
  assert.equal(visitedMother.hist.length, 1);
  assert.equal(visitedMother.motherCondition, 'Stable');
  assert.equal((await store.getRequest('lakshmi', 'req-1')).visitedAt, '2026-11-30T11:00:00.000Z');

  await assert.rejects(
    () => store.markRequestVisited('lakshmi', 'req-1', '2026-11-30T12:00:00.000Z'),
    { code: 'VISIT_EXISTS' }
  );

  const req2 = await store.createRequest({
    id: 'req-2',
    username: 'lakshmi',
    target: 'mother',
    description: 'Delayed visit',
    symptoms: [],
    facility: 'facilityDiscuss',
    createdAt: '2026-11-28T10:00:00.000Z',
    severity: 'grn',
    complaintAt: null
  });

  const complaint = await store.createComplaint({
    id: 'comp-1',
    requestId: req2.id,
    username: 'lakshmi',
    note: 'Still waiting',
    createdAt: '2026-11-30T12:00:00.000Z',
    sentToPanchayat: false
  });
  assert.equal(complaint.requestId, 'req-2');
  assert.equal((await store.getRequest('lakshmi', 'req-2')).complaintAt, '2026-11-30T12:00:00.000Z');

  await assert.rejects(
    () => store.createComplaint({
      id: 'comp-2',
      requestId: req2.id,
      username: 'lakshmi',
      note: 'Duplicate',
      createdAt: '2026-11-30T12:05:00.000Z',
      sentToPanchayat: false
    }),
    { code: 'COMPLAINT_EXISTS' }
  );

  const referred = await store.markReferred('lakshmi');
  assert.equal(referred.ref, true);
  assert.equal((await store.listMothers('saroja')).length, 1);
});

test('createRecordStore validates partial Supabase configuration', () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
    assert.throws(() => createRecordStore(), /SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/);
  } finally {
    process.env.SUPABASE_URL = prevUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});
