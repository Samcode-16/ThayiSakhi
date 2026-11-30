const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const {
  DynamoDBClient
} = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
  TransactWriteCommand
} = require('@aws-sdk/lib-dynamodb');

const userKey = (role, username) => `USER#${role}#${username}`;
const requestKey = (createdAt, id) => `REQUEST#${createdAt}#${id}`;

class LocalRecordStore {
  constructor(filePath) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) this.write({ users: [], requests: [], complaints: [] });
    this.data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    this.data.users = Array.isArray(this.data.users) ? this.data.users : [];
    this.data.requests = Array.isArray(this.data.requests) ? this.data.requests : [];
    this.data.complaints = Array.isArray(this.data.complaints) ? this.data.complaints : [];
  }

  write(data) {
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  persist() {
    this.write(this.data);
  }

  async getUser(role, username) {
    return this.data.users.find(user => user.role === role && user.username === username) || null;
  }

  async updateUser(role, username, updates) {
    const user = await this.getUser(role, username);
    if (!user) throw Object.assign(new Error('User not found'), { code: 'NOT_FOUND' });
    Object.assign(user, updates);
    this.persist();
    return user;
  }

  async createUser(user) {
    if (await this.getUser(user.role, user.username)) {
      throw Object.assign(new Error('User ID already exists'), { code: 'USER_EXISTS' });
    }
    this.data.users.push(user);
    this.persist();
    return user;
  }

  async listMothers(ashaUsername) {
    return this.data.users.filter(user => user.role === 'mother' && user.ashaUsername === ashaUsername);
  }

  async listRequests() {
    return this.data.requests;
  }

  async listComplaints() {
    return this.data.complaints;
  }

  async getRequest(username, id) {
    return this.data.requests.find(request => request.username === username && request.id === id) || null;
  }

  async createRequest(request) {
    this.data.requests.push(request);
    this.persist();
    return request;
  }

  async markRequestVisited(username, id, visitedAt) {
    const request = await this.getRequest(username, id);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request.visitedAt) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    request.visitedAt = visitedAt;
    this.persist();
    return request;
  }

  async respondToRequest(username, id, response) {
    const request = await this.getRequest(username, id);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    request.ashaResponse = response;
    this.persist();
    return request;
  }

  async saveVisitDraft(username, draft) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    user.visitDraft = { ...draft, updatedAt: new Date().toISOString() };
    this.persist();
    return user;
  }

  async createComplaint(complaint) {
    if (this.data.complaints.some(item => item.requestId === complaint.requestId)) {
      throw Object.assign(new Error('A complaint already exists for this request'), { code: 'COMPLAINT_EXISTS' });
    }
    this.data.complaints.push(complaint);
    const request = this.data.requests.find(item => item.id === complaint.requestId);
    if (request) request.complaintAt = complaint.createdAt;
    this.persist();
    return complaint;
  }

  async addVisit(username, visit) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    const request = visit.requestId ? await this.getRequest(username, visit.requestId) : null;
    if (visit.requestId && !request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request && request.visitedAt) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    user.hist = [...(user.hist || []), visit];
    if (visit.motherCondition) user.motherCondition = visit.motherCondition;
    if (visit.babyCondition) user.babyCondition = visit.babyCondition;
    user.currentConditionUpdatedAt = visit.createdAt;
    delete user.visitDraft;
    if (request) request.visitedAt = visit.createdAt;
    this.persist();
    return user;
  }

  async markReferred(username) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    user.ref = true;
    this.persist();
    return user;
  }
}

class DynamoRecordStore {
  constructor(tableName, region) {
    this.tableName = tableName;
    this.client = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
      marshallOptions: { removeUndefinedValues: true }
    });
  }

  async getUser(role, username) {
    const result = await this.client.send(new GetCommand({
      TableName: this.tableName,
      Key: { PK: userKey(role, username), SK: 'PROFILE' }
    }));
    return result.Item || null;
  }

  async updateUser(role, username, updates) {
    const user = await this.getUser(role, username);
    if (!user) throw Object.assign(new Error('User not found'), { code: 'NOT_FOUND' });
    const item = { ...user, ...updates, PK: userKey(role, username), SK: 'PROFILE', itemType: 'user' };
    await this.client.send(new PutCommand({ TableName: this.tableName, Item: item }));
    return item;
  }

  async createUser(user) {
    try {
      await this.client.send(new PutCommand({
        TableName: this.tableName,
        Item: { ...user, PK: userKey(user.role, user.username), SK: 'PROFILE', itemType: 'user' },
        ConditionExpression: 'attribute_not_exists(PK)'
      }));
      return user;
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        throw Object.assign(new Error('User ID already exists'), { code: 'USER_EXISTS' });
      }
      throw error;
    }
  }

  async scanItems(filterExpression, expressionAttributeValues) {
    const items = [];
    let lastKey;
    do {
      const result = await this.client.send(new ScanCommand({
        TableName: this.tableName,
        FilterExpression: filterExpression,
        ExpressionAttributeValues: expressionAttributeValues,
        ...(filterExpression.includes('#role') ? { ExpressionAttributeNames: { '#role': 'role' } } : {}),
        ExclusiveStartKey: lastKey
      }));
      items.push(...(result.Items || []));
      lastKey = result.LastEvaluatedKey;
    } while (lastKey);
    return items;
  }

  async listMothers(ashaUsername) {
    const items = await this.scanItems('itemType = :type AND #role = :role AND ashaUsername = :asha', {
      ':type': 'user',
      ':role': 'mother',
      ':asha': ashaUsername
    });
    return items.map(({ PK, SK, itemType, ...user }) => user);
  }

  async listRequests() {
    return this.scanItems('itemType = :type', { ':type': 'request' });
  }

  async listComplaints() {
    return this.scanItems('itemType = :type', { ':type': 'complaint' });
  }

  async getRequest(username, id) {
    const result = await this.client.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :request)',
      ExpressionAttributeValues: {
        ':pk': userKey('mother', username),
        ':request': 'REQUEST#'
      }
    }));
    return (result.Items || []).find(item => item.id === id) || null;
  }

  async createRequest(request) {
    const item = {
      ...request,
      PK: userKey('mother', request.username),
      SK: requestKey(request.createdAt, request.id),
      itemType: 'request'
    };
    if (!item.complaintAt) delete item.complaintAt;
    if (!item.visitedAt) delete item.visitedAt;
    await this.client.send(new PutCommand({ TableName: this.tableName, Item: item }));
    return request;
  }

  async markRequestVisited(username, id, visitedAt) {
    const request = await this.getRequest(username, id);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    try {
      await this.client.send(new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: request.PK, SK: request.SK },
        UpdateExpression: 'SET visitedAt = :visitedAt',
        ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(visitedAt)',
        ExpressionAttributeValues: { ':visitedAt': visitedAt }
      }));
      return { ...request, visitedAt };
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
      }
      throw error;
    }
  }

  async respondToRequest(username, id, response) {
    const request = await this.getRequest(username, id);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    await this.client.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK: request.PK, SK: request.SK },
      UpdateExpression: 'SET ashaResponse = :response',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeValues: { ':response': response }
    }));
    return { ...request, ashaResponse: response };
  }

  async saveVisitDraft(username, draft) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    const visitDraft = { ...draft, updatedAt: new Date().toISOString() };
    await this.client.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK: userKey('mother', username), SK: 'PROFILE' },
      UpdateExpression: 'SET visitDraft = :draft',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeValues: { ':draft': visitDraft }
    }));
    return { ...user, visitDraft };
  }

  async createComplaint(complaint) {
    const request = await this.getRequest(complaint.username, complaint.requestId);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request.complaintAt) {
      throw Object.assign(new Error('A complaint already exists for this request'), { code: 'COMPLAINT_EXISTS' });
    }
    const complaintId = crypto.randomUUID();
    const complaintItem = {
      ...complaint,
      PK: 'COMPLAINT',
      SK: `CREATED#${complaint.createdAt}#${complaintId}`,
      itemType: 'complaint'
    };
    await this.client.send(new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: this.tableName,
            Item: complaintItem,
            ConditionExpression: 'attribute_not_exists(PK)'
          }
        },
        {
          Update: {
            TableName: this.tableName,
            Key: { PK: request.PK, SK: request.SK },
            UpdateExpression: 'SET complaintAt = :createdAt',
            ConditionExpression: 'attribute_not_exists(complaintAt)',
            ExpressionAttributeValues: { ':createdAt': complaint.createdAt }
          }
        }
      ]
    }));
    return complaint;
  }

  async addVisit(username, visit) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    const request = visit.requestId ? await this.getRequest(username, visit.requestId) : null;
    if (visit.requestId && !request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request && request.visitedAt) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    const updated = { ...user, hist: [...(user.hist || []), visit] };
    if (visit.motherCondition) updated.motherCondition = visit.motherCondition;
    if (visit.babyCondition) updated.babyCondition = visit.babyCondition;
    updated.currentConditionUpdatedAt = visit.createdAt;
    delete updated.visitDraft;
    const set = ['hist = :hist', 'currentConditionUpdatedAt = :createdAt'];
    const values = { ':hist': updated.hist, ':createdAt': visit.createdAt };
    if (visit.motherCondition) {
      set.push('motherCondition = :motherCondition');
      values[':motherCondition'] = visit.motherCondition;
    }
    if (visit.babyCondition) {
      set.push('babyCondition = :babyCondition');
      values[':babyCondition'] = visit.babyCondition;
    }
    const profileUpdate = {
      Update: {
        TableName: this.tableName,
        Key: { PK: userKey('mother', username), SK: 'PROFILE' },
        UpdateExpression: `SET ${set.join(', ')} REMOVE visitDraft`,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: values
      }
    };
    if (request) {
      await this.client.send(new TransactWriteCommand({
        TransactItems: [
          profileUpdate,
          {
            Update: {
              TableName: this.tableName,
              Key: { PK: request.PK, SK: request.SK },
              UpdateExpression: 'SET visitedAt = :visitedAt',
              ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(visitedAt)',
              ExpressionAttributeValues: { ':visitedAt': visit.createdAt }
            }
          }
        ]
      }));
      request.visitedAt = visit.createdAt;
    } else {
      await this.client.send(new UpdateCommand(profileUpdate.Update));
    }
    return updated;
  }

  async markReferred(username) {
    try {
      await this.client.send(new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: userKey('mother', username), SK: 'PROFILE' },
        UpdateExpression: 'SET #ref = :ref',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: { '#ref': 'ref' },
        ExpressionAttributeValues: { ':ref': true }
      }));
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
      }
      throw error;
    }
    return this.getUser('mother', username);
  }
}

function userToRow(user) {
  return {
    role: user.role,
    username: user.username,
    user_id: String(user.id ?? user.username),
    name: user.name,
    name_en: user.nameEn ?? null,
    asha_username: user.ashaUsername ?? null,
    asha_phone: user.ashaPhone ?? null,
    stage: user.stage ?? null,
    day: user.day ?? null,
    pregnancy_months: user.pregnancyMonths ?? null,
    pregnancy_days: user.pregnancyDays ?? null,
    delivery_days: user.deliveryDays ?? null,
    baby_months: user.babyMonths ?? null,
    baby_days: user.babyDays ?? null,
    mother_condition: user.motherCondition ?? null,
    baby_condition: user.babyCondition ?? null,
    current_condition_updated_at: user.currentConditionUpdatedAt ?? null,
    login_enabled: user.loginEnabled !== false,
    password_hash: user.passwordHash ?? null,
    password_salt: user.passwordSalt ?? null,
    ref: Boolean(user.ref),
    hist: Array.isArray(user.hist) ? user.hist : [],
    visit_draft: user.visitDraft ?? null
  };
}

function rowToUser(row) {
  if (!row) return null;
  const user = {
    id: /^\d+$/.test(String(row.user_id)) ? Number(row.user_id) : row.user_id,
    role: row.role,
    username: row.username,
    name: row.name,
    loginEnabled: row.login_enabled !== false,
    passwordHash: row.password_hash ?? null,
    passwordSalt: row.password_salt ?? null,
    ref: Boolean(row.ref),
    hist: Array.isArray(row.hist) ? row.hist : []
  };
  if (row.name_en != null) user.nameEn = row.name_en;
  if (row.asha_username != null) user.ashaUsername = row.asha_username;
  if (row.asha_phone != null) user.ashaPhone = row.asha_phone;
  if (row.stage != null) user.stage = row.stage;
  if (row.day != null) user.day = row.day;
  if (row.pregnancy_months != null) user.pregnancyMonths = row.pregnancy_months;
  if (row.pregnancy_days != null) user.pregnancyDays = row.pregnancy_days;
  if (row.delivery_days != null) user.deliveryDays = row.delivery_days;
  if (row.baby_months != null) user.babyMonths = row.baby_months;
  if (row.baby_days != null) user.babyDays = row.baby_days;
  if (row.mother_condition != null) user.motherCondition = row.mother_condition;
  if (row.baby_condition != null) user.babyCondition = row.baby_condition;
  if (row.current_condition_updated_at != null) user.currentConditionUpdatedAt = row.current_condition_updated_at;
  if (row.visit_draft != null) user.visitDraft = row.visit_draft;
  return user;
}

function requestToRow(request) {
  return {
    id: request.id,
    username: request.username,
    target: request.target,
    description: request.description,
    symptoms: Array.isArray(request.symptoms) ? request.symptoms : [],
    facility: request.facility,
    created_at: request.createdAt,
    severity: request.severity,
    visited_at: request.visitedAt ?? null,
    complaint_at: request.complaintAt ?? null,
    asha_response: request.ashaResponse ?? null
  };
}

function rowToRequest(row) {
  if (!row) return null;
  const request = {
    id: row.id,
    username: row.username,
    target: row.target,
    description: row.description,
    symptoms: Array.isArray(row.symptoms) ? row.symptoms : [],
    facility: row.facility,
    createdAt: row.created_at,
    severity: row.severity,
    complaintAt: row.complaint_at ?? null
  };
  if (row.visited_at != null) request.visitedAt = row.visited_at;
  if (row.asha_response != null) request.ashaResponse = row.asha_response;
  return request;
}

function complaintToRow(complaint) {
  return {
    id: complaint.id,
    request_id: complaint.requestId,
    username: complaint.username,
    note: complaint.note,
    created_at: complaint.createdAt,
    sent_to_panchayat: Boolean(complaint.sentToPanchayat)
  };
}

function rowToComplaint(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestId: row.request_id,
    username: row.username,
    note: row.note,
    createdAt: row.created_at,
    sentToPanchayat: Boolean(row.sent_to_panchayat)
  };
}

function throwIfSupabaseError(error) {
  if (!error) return;
  throw Object.assign(new Error(error.message || 'Supabase database error'), { code: error.code });
}

class SupabaseRecordStore {
  constructor(url, serviceRoleKey, client = null) {
    const baseUrl = client ? url : new URL(String(url).trim()).origin;
    this.client = client || createClient(baseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }

  async getUser(role, username) {
    const { data, error } = await this.client
      .from('ts_users')
      .select('*')
      .eq('role', role)
      .eq('username', username)
      .maybeSingle();
    throwIfSupabaseError(error);
    return rowToUser(data);
  }

  async updateUser(role, username, updates) {
    const existing = await this.getUser(role, username);
    if (!existing) throw Object.assign(new Error('User not found'), { code: 'NOT_FOUND' });
    const row = userToRow({ ...existing, ...updates, role, username });
    const { data, error } = await this.client
      .from('ts_users')
      .update(row)
      .eq('role', role)
      .eq('username', username)
      .select('*')
      .single();
    throwIfSupabaseError(error);
    return rowToUser(data);
  }

  async createUser(user) {
    const { data, error } = await this.client
      .from('ts_users')
      .insert(userToRow(user))
      .select('*')
      .single();
    if (error && error.code === '23505') {
      throw Object.assign(new Error('User ID already exists'), { code: 'USER_EXISTS' });
    }
    throwIfSupabaseError(error);
    return rowToUser(data);
  }

  async listMothers(ashaUsername) {
    const { data, error } = await this.client
      .from('ts_users')
      .select('*')
      .eq('role', 'mother')
      .eq('asha_username', ashaUsername)
      .order('created_at', { ascending: true });
    throwIfSupabaseError(error);
    return (data || []).map(rowToUser);
  }

  async listRequests() {
    const { data, error } = await this.client
      .from('ts_requests')
      .select('*')
      .order('created_at', { ascending: true });
    throwIfSupabaseError(error);
    return (data || []).map(rowToRequest);
  }

  async listComplaints() {
    const { data, error } = await this.client
      .from('ts_complaints')
      .select('*')
      .order('created_at', { ascending: true });
    throwIfSupabaseError(error);
    return (data || []).map(rowToComplaint);
  }

  async getRequest(username, id) {
    const { data, error } = await this.client
      .from('ts_requests')
      .select('*')
      .eq('username', username)
      .eq('id', id)
      .maybeSingle();
    throwIfSupabaseError(error);
    return rowToRequest(data);
  }

  async createRequest(request) {
    const { data, error } = await this.client
      .from('ts_requests')
      .insert(requestToRow(request))
      .select('*')
      .single();
    throwIfSupabaseError(error);
    return rowToRequest(data);
  }

  async markRequestVisited(username, id, visitedAt) {
    const existing = await this.getRequest(username, id);
    if (!existing) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (existing.visitedAt) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    const { data, error } = await this.client
      .from('ts_requests')
      .update({ visited_at: visitedAt })
      .eq('username', username)
      .eq('id', id)
      .is('visited_at', null)
      .select('*')
      .maybeSingle();
    throwIfSupabaseError(error);
    if (!data) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    return rowToRequest(data);
  }

  async respondToRequest(username, id, response) {
    const { data, error } = await this.client
      .from('ts_requests')
      .update({ asha_response: response })
      .eq('username', username)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwIfSupabaseError(error);
    if (!data) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    return rowToRequest(data);
  }

  async saveVisitDraft(username, draft) {
    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    const visitDraft = { ...draft, updatedAt: new Date().toISOString() };
    const { data, error } = await this.client
      .from('ts_users')
      .update({ visit_draft: visitDraft })
      .eq('role', 'mother')
      .eq('username', username)
      .select('*')
      .single();
    throwIfSupabaseError(error);
    return rowToUser(data);
  }

  async createComplaint(complaint) {
    if (typeof this.client.rpc === 'function') {
      const { data, error } = await this.client.rpc('ts_create_complaint', {
        p_id: complaint.id,
        p_request_id: complaint.requestId,
        p_username: complaint.username,
        p_note: complaint.note,
        p_created_at: complaint.createdAt,
        p_sent_to_panchayat: Boolean(complaint.sentToPanchayat)
      });
      if (!error) return rowToComplaint(data);
      if (error.code === 'P0002') throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
      if (error.code === '23505') {
        throw Object.assign(new Error('A complaint already exists for this request'), { code: 'COMPLAINT_EXISTS' });
      }
      if (error.code !== 'PGRST202') throwIfSupabaseError(error);
    }

    const request = await this.getRequest(complaint.username, complaint.requestId);
    if (!request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request.complaintAt) {
      throw Object.assign(new Error('A complaint already exists for this request'), { code: 'COMPLAINT_EXISTS' });
    }
    const { data, error } = await this.client
      .from('ts_complaints')
      .insert(complaintToRow(complaint))
      .select('*')
      .single();
    if (error && error.code === '23505') {
      throw Object.assign(new Error('A complaint already exists for this request'), { code: 'COMPLAINT_EXISTS' });
    }
    throwIfSupabaseError(error);
    const { error: updateError } = await this.client
      .from('ts_requests')
      .update({ complaint_at: complaint.createdAt })
      .eq('id', complaint.requestId);
    if (updateError) {
      try {
        await this.client.from('ts_complaints').delete().eq('id', complaint.id);
      } catch {}
      throwIfSupabaseError(updateError);
    }
    return rowToComplaint(data);
  }

  async addVisit(username, visit) {
    if (typeof this.client.rpc === 'function') {
      const { data, error } = await this.client.rpc('ts_add_visit', {
        p_username: username,
        p_visit: visit
      });
      if (!error) return rowToUser(data);
      if (error.code === 'P0002') {
        throw Object.assign(new Error(error.message || 'Record not found'), { code: 'NOT_FOUND' });
      }
      if (error.code === '23505') {
        throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
      }
      if (error.code !== 'PGRST202') throwIfSupabaseError(error);
    }

    const user = await this.getUser('mother', username);
    if (!user) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    const request = visit.requestId ? await this.getRequest(username, visit.requestId) : null;
    if (visit.requestId && !request) throw Object.assign(new Error('Request not found'), { code: 'NOT_FOUND' });
    if (request && request.visitedAt) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });

    if (request) {
      const { data: visitedRow, error: visitError } = await this.client
        .from('ts_requests')
        .update({ visited_at: visit.createdAt })
        .eq('username', username)
        .eq('id', request.id)
        .is('visited_at', null)
        .select('id')
        .maybeSingle();
      throwIfSupabaseError(visitError);
      if (!visitedRow) throw Object.assign(new Error('A visit has already been recorded'), { code: 'VISIT_EXISTS' });
    }

    const patch = {
      hist: [...(user.hist || []), visit],
      current_condition_updated_at: visit.createdAt,
      visit_draft: null
    };
    if (visit.motherCondition) patch.mother_condition = visit.motherCondition;
    if (visit.babyCondition) patch.baby_condition = visit.babyCondition;

    const { data, error } = await this.client
      .from('ts_users')
      .update(patch)
      .eq('role', 'mother')
      .eq('username', username)
      .select('*')
      .single();
    if (error) {
      if (request) {
        try {
          await this.client.from('ts_requests').update({ visited_at: null }).eq('username', username).eq('id', request.id);
        } catch {}
      }
      throwIfSupabaseError(error);
    }
    return rowToUser(data);
  }

  async markReferred(username) {
    const { data, error } = await this.client
      .from('ts_users')
      .update({ ref: true })
      .eq('role', 'mother')
      .eq('username', username)
      .select('*')
      .maybeSingle();
    throwIfSupabaseError(error);
    if (!data) throw Object.assign(new Error('Mother not found'), { code: 'NOT_FOUND' });
    return rowToUser(data);
  }
}

function createRecordStore() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl || supabaseKey) {
    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to connect to Supabase.');
    }
    return new SupabaseRecordStore(supabaseUrl, supabaseKey);
  }
  const tableName = process.env.DYNAMODB_TABLE;
  if (tableName) {
    const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';
    return new DynamoRecordStore(tableName, region);
  }
  if (process.env.VERCEL && !process.env.DATA_FILE) {
    throw new Error('Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or DYNAMODB_TABLE) on Vercel; local JSON storage is ephemeral.');
  }
  const filePath = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'thayisakhi.json');
  return new LocalRecordStore(filePath);
}

module.exports = { createRecordStore, SupabaseRecordStore, DynamoRecordStore };
