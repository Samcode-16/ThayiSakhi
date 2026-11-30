const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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
    await this.client.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK: userKey('mother', username), SK: 'PROFILE' },
      UpdateExpression: 'SET ref = :ref',
      ExpressionAttributeValues: { ':ref': true }
    }));
    return this.getUser('mother', username);
  }
}

function createRecordStore() {
  const tableName = process.env.DYNAMODB_TABLE;
  if (tableName) {
    const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';
    return new DynamoRecordStore(tableName, region);
  }
  const filePath = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'thayisakhi.json');
  return new LocalRecordStore(filePath);
}

module.exports = { createRecordStore };
