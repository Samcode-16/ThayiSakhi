const crypto = require('crypto');

const KEY_LENGTH = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH);
  return {
    passwordSalt: salt.toString('hex'),
    passwordHash: hash.toString('hex')
  };
}

function verifyPassword(password, record) {
  if (!record || !record.passwordSalt || !record.passwordHash) return false;
  const salt = Buffer.from(record.passwordSalt, 'hex');
  const expected = Buffer.from(record.passwordHash, 'hex');
  if (expected.length !== KEY_LENGTH) return false;
  const actual = crypto.scryptSync(password, salt, KEY_LENGTH);
  return crypto.timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, verifyPassword };
