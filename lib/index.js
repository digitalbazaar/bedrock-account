/*!
 * Copyright (c) 2018-2026 Digital Bazaar, Inc.
 */
import * as bedrock from '@bedrock/core';
import * as database from '@bedrock/mongodb';
import assert from 'assert-plus';
import {logger} from './logger.js';
import {RecordCollection} from './RecordCollection.js';

// load config defaults
import './config.js';

/**
 * @module bedrock-account
 */

// exported for testing purposes only
// each has a proxy collection named `account-<field>`; note: any future
// additions to this array are insufficient to add a new field as a full
// feature, other API changes below will also be required
export const _UNIQUE_FIELDS = Object.freeze(['email', 'telephone']);

const {config, util: {BedrockError}} = bedrock;

let ACCOUNT_STORAGE;

bedrock.events.on('bedrock.init', () => {
  _validatePolicyConfig({accountConfig: config.account});
});

bedrock.events.on('bedrock-mongodb.ready', async () => {
  ACCOUNT_STORAGE = new RecordCollection({
    collectionName: 'account',
    sequenceInData: false,
    uniqueFields: [..._UNIQUE_FIELDS]
  });
  await ACCOUNT_STORAGE.initialize();
});

/**
 * Inserts a new account. The account must contain `id`.
 *
 * @param {object} options - The options to use.
 * @param {object} options.account - The account containing at least the
 *   minimum required data.
 * @param {object} [options.meta] - The meta information to include.
 *
 * @returns {Promise} Resolves to the database account record.
 */
export async function insert({account, meta} = {}) {
  _assertAccount(account);
  if(meta !== undefined) {
    assert.object(meta, 'meta');
  }

  meta = {...meta, status: 'active'};

  // emit `insertEvent` with clone of `account`
  account = structuredClone(account);
  const eventData = {
    account,
    meta,
    // data to pass to `postInsert`, but do not insert into database
    postInsert: {
      /* <module-name>: <module-specific data> */
    }
  };
  await bedrock.events.emit('bedrock-account.insert', eventData);

  // replay assertions post event emission
  _assertAccount(account);
  assert.string(meta.status, 'meta.status');

  logger.info('attempting to insert an account', {account});

  // prepare the account record
  const now = Date.now();
  meta = {...meta, created: now, updated: now, sequence: 0};
  let record = {account, meta};

  // insert the record
  record = await ACCOUNT_STORAGE.insert({record});

  // emit `postInsert` event with updated record data
  eventData.account = structuredClone(record.account);
  eventData.meta = structuredClone(record.meta);
  await bedrock.events.emit('bedrock-account.postInsert', eventData);

  return record;
}

/**
 * Check for the existence of an account. Naming both an email and a telephone
 * number throws; a lookup can only resolve one unique field at a time.
 *
 * @param {object} options - The options to use.
 * @param {string} [options.id] - The ID of the account to check.
 * @param {string} [options.email] - The email address for the account.
 * @param {string} [options.telephone] - The telephone number for the account.
 * @param {string} [options.status=active] - The status to check for
 *   (options: 'active', deleted').
 *
 * @returns {Promise} Resolves to a boolean indicating account existence.
 */
export async function exists({id, email, telephone, status = 'active'} = {}) {
  _assertLookupParams({id, email, telephone});
  assert.string(status, 'status');

  try {
    // can't use `ACCOUNT_STORAGE.exists`; must check `meta.status` field
    const pick = _pickUniqueField({email, telephone});
    const record = await ACCOUNT_STORAGE.get({id, ...pick});
    return record.meta.status === status;
  } catch(e) {
    if(e.name === 'NotFoundError') {
      return false;
    }
    throw e;
  }
}

/**
 * Retrieves an account by ID, email, or telephone number. Naming both an email
 * and a telephone number throws; a lookup only supports using a single unique
 * field at a time.
 *
 * @param {object} options - The options to use.
 * @param {string} [options.id] - The ID of the account to retrieve.
 * @param {string} [options.email] - The email of the account to retrieve.
 * @param {string} [options.telephone] - The telephone number of the account to
 *   retrieve.
 * @param {boolean} [options.explain=false] - An optional explain boolean.
 *
 * @returns {Promise | ExplainObject} - Returns a Promise that resolves to
 *   the account record (`{account, meta}`) or an ExplainObject if
 *   `explain=true`.
 */
export async function get({id, email, telephone, explain = false} = {}) {
  _assertLookupParams({id, email, telephone});
  assert.bool(explain, 'explain');

  const pick = _pickUniqueField({email, telephone});
  if(explain) {
    if(id !== undefined) {
      return ACCOUNT_STORAGE.helper.get({id, explain});
    }
    const proxyCollection = ACCOUNT_STORAGE.proxyCollections.get(
      pick.uniqueField);
    return proxyCollection.get({...pick, explain});
  }

  return ACCOUNT_STORAGE.get({id, ...pick});
}

/**
 * Gets an account's policy, which might be dynamically computed from
 * what is stored and / or configuration rules. A `meta.policy` with an `id`
 * gives the definition with that ID, with the rest of `meta.policy` merged
 * on top (shallow). A `meta.policy` without an `id` is used as is. With no
 * `meta.policy`, the `defaultPolicies.legacy` cutoff applies, then
 * `defaultPolicies.default`. Any `policyAssignments.accounts` entry is merged
 * on top.
 *
 * @param {object} options - The options to use.
 * @param {string} [options.id] - The account ID.
 * @param {object} [options.record] - An already fetched account record.
 *
 * @returns {Promise<object>} A copy of the account policy.
 */
export async function getPolicy({id, record} = {}) {
  if((!id && !record) || (id && record)) {
    throw new TypeError('Pass either "id" or "record".');
  }
  if(!record) {
    record = await get({id});
  }
  assert.object(record, 'record');
  assert.object(record.meta, 'record.meta');

  const {meta} = record;
  const {defaultPolicies, policyAssignments} = _getPolicyManagement();
  let policy;
  const {id: storedId, ...stored} = meta.policy ?? {};
  if(meta.policy && storedId === undefined) {
    // explicit policy with no definition, used as is
    ({policy} = meta);
  } else {
    let policyId;
    if(storedId !== undefined && _policiesEnabled()) {
      policyId = storedId;
    } else {
      const createdBefore = _getLegacyCutoff();
      policyId = createdBefore && meta.created < createdBefore ?
        defaultPolicies?.legacy?.policyId : defaultPolicies?.default;
    }
    const base = policyId === undefined ?
      {} : _getPolicyDefinition({policyId}).policy;
    policy = {...base, ...stored};
  }

  const override = policyAssignments?.accounts?.[record.account.id];
  if(override) {
    policy = {...policy, ...override};
  }

  return structuredClone(policy);
}

/**
 * Selects a policy ID for an account: the legacy policy for an account
 * created before the `defaultPolicies.legacy` cutoff, otherwise the first
 * matching `emailPatterns` entry, otherwise the default. Emails are matched
 * only if `verifiedEmail` is given. Does not read or write the account.
 *
 * @param {object} options - The options to use.
 * @param {object} options.account - The account.
 * @param {object} options.meta - The account's meta.
 * @param {string} [options.verifiedEmail] - The email address that the caller
 *   has verified, e.g., during authentication. A `NotAllowedError` is thrown
 *   if it is needed and is not the account's current email.
 *
 * @returns {string} The policy ID.
 */
export function selectPolicyId({account, meta, verifiedEmail} = {}) {
  assert.object(account, 'account');
  assert.object(meta, 'meta');
  if(verifiedEmail !== undefined) {
    assert.string(verifiedEmail, 'verifiedEmail');
  }
  const {defaultPolicies, policyAssignments} = _assertPoliciesEnabled();
  const createdBefore = _getLegacyCutoff();
  if(createdBefore && meta.created < createdBefore) {
    return defaultPolicies?.legacy?.policyId;
  }
  if(verifiedEmail === undefined) {
    return defaultPolicies?.default;
  }
  // the email might have changed since it was verified
  if(verifiedEmail !== account.email) {
    throw new BedrockError(
      'The account email does not match the verified email.', {
        name: 'NotAllowedError',
        details: {httpStatusCode: 403, public: false}
      });
  }
  for(const {pattern, policyId} of policyAssignments?.emailPatterns ?? []) {
    if(_compileEmailPattern({pattern}).test(verifiedEmail)) {
      return policyId;
    }
  }
  return defaultPolicies?.default;
}

/**
 * Selects the account policy ID for the account associated with `id` (using
 * `selectPolicyId()`) and stores it in that account's record, unless the
 * account already has a `meta.policy` (with or without an `id`).
 *
 * @param {object} options - The options to use.
 * @param {string} options.id - The account ID.
 * @param {string} [options.verifiedEmail] - Passed to `selectPolicyId()`; if
 *   it throws because the account's email has changed, nothing is stored.
 *
 * @returns {Promise<object>} `{policyId, assigned}`; `policyId` is undefined
 *   for an existing `meta.policy` without an `id`; note that it is possible
 *   for `assigned` to be `false` but for another concurrent process to
 *   have assigned a policy ID to the account while this function executed.
 */
export async function assignPolicy({id, verifiedEmail} = {}) {
  assert.string(id, 'id');
  if(verifiedEmail !== undefined) {
    assert.string(verifiedEmail, 'verifiedEmail');
  }
  _assertPoliciesEnabled();
  while(true) {
    const {account, meta} = await get({id});
    if(meta.policy) {
      return {policyId: meta.policy.id, assigned: false};
    }
    const policyId = selectPolicyId({account, meta, verifiedEmail});
    try {
      await update({
        id,
        meta: {...meta, policy: {id: policyId}, sequence: meta.sequence + 1}
      });
      return {policyId, assigned: true};
    } catch(e) {
      if(e.name !== 'InvalidStateError') {
        throw e;
      }
      // another update won; read again and check the policy ID
    }
  }
}

/**
 * Checks the policy config on `bedrock.init`.
 *
 * @private
 *
 * @param {object} options - The options to use.
 * @param {object} options.accountConfig - The `account` config to check.
 */
export function _validatePolicyConfig({accountConfig} = {}) {
  assert.object(accountConfig, 'accountConfig');
  const prefix = 'config.account.policyManagement';
  const {policyManagement = {}} = accountConfig;
  assert.object(policyManagement, prefix);
  const {
    policyDefinitions = {}, defaultPolicies = {}, policyAssignments = {}
  } = policyManagement;
  if(Array.isArray(policyDefinitions)) {
    throw new Error(
      `"${prefix}.policyDefinitions" must be an object keyed by policy ID.`);
  }
  assert.object(policyDefinitions, `${prefix}.policyDefinitions`);
  assert.object(defaultPolicies, `${prefix}.defaultPolicies`);
  assert.object(policyAssignments, `${prefix}.policyAssignments`);

  for(const [key, entry] of Object.entries(policyDefinitions)) {
    const name = `${prefix}.policyDefinitions["${key}"]`;
    if(!key.startsWith('urn:uuid:')) {
      throw new Error(
        `Policy ID "${key}" in "${prefix}.policyDefinitions" must be a ` +
        '"urn:uuid:" string.');
    }
    assert.object(entry, name);
    if(entry.id !== key) {
      throw new Error(`"${name}.id" must equal its key.`);
    }
    if(typeof entry.name !== 'string' || entry.name === '') {
      throw new Error(`"${name}.name" must be a non-empty string.`);
    }
    assert.object(entry.policy, `${name}.policy`);
  }
  const ids = new Set(Object.keys(policyDefinitions));

  // a default is needed to assign policies once any are defined
  if(ids.size > 0 || defaultPolicies.default !== undefined) {
    _assertPolicyId({
      policyId: defaultPolicies.default, ids,
      name: `${prefix}.defaultPolicies.default`
    });
  }
  const {legacy = {}} = defaultPolicies;
  assert.object(legacy, `${prefix}.defaultPolicies.legacy`);
  if(legacy.createdBefore !== undefined &&
    !_isTimestamp(legacy.createdBefore)) {
    throw new Error(
      `"${prefix}.defaultPolicies.legacy.createdBefore" must be a Unix ` +
      'timestamp in milliseconds.');
  }
  if(legacy.createdBefore !== undefined || legacy.policyId !== undefined) {
    _assertPolicyId({
      policyId: legacy.policyId, ids,
      name: `${prefix}.defaultPolicies.legacy.policyId`
    });
  }

  const {emailPatterns = [], accounts = {}} = policyAssignments;
  assert.array(emailPatterns, `${prefix}.policyAssignments.emailPatterns`);
  for(const [index, rule] of emailPatterns.entries()) {
    const name = `${prefix}.policyAssignments.emailPatterns[${index}]`;
    assert.object(rule, name);
    if(typeof rule.pattern !== 'string' || rule.pattern === '') {
      throw new Error(`"${name}.pattern" must be a non-empty string.`);
    }
    try {
      _compileEmailPattern({pattern: rule.pattern});
    } catch(e) {
      throw new Error(
        `"${name}.pattern" is not a valid regular expression: ${e.message}`);
    }
    _assertPolicyId({policyId: rule.policyId, ids, name: `${name}.policyId`});
  }
  assert.object(accounts, `${prefix}.policyAssignments.accounts`);
  for(const [accountId, override] of Object.entries(accounts)) {
    assert.object(
      override, `${prefix}.policyAssignments.accounts["${accountId}"]`);
  }
}

/**
 * Retrieves all accounts matching the given query.
 *
 * @param {object} options - The options to use.
 * @param {object} [options.query={}] - The query to use.
 * @param {object} [options.options={}] - The options (eg: 'sort', 'limit').
 * @param {boolean} [options._allowPending=false] - For internal use only;
 *   allows finding records that are in the process of being created.
 *
 * @returns {Promise} Resolves to the records that matched the query.
 */
export async function getAll({
  query = {}, options = {}, _allowPending = false
} = {}) {
  assert.object(query, 'query');
  assert.object(options, 'options');
  assert.bool(_allowPending, '_allowPending');
  if(!_allowPending) {
    query = {...query, 'meta.state': {$ne: 'pending'}};
  }
  return database.collections.account.find(query, options).toArray();
}

/**
 * Updates an account by overwriting it with new `account` and / or `meta`
 * information. In both cases, the expected `sequence` must match the existing
 * account, but if `meta` is being overwritten, `sequence` can be omitted and
 * the value from `meta.sequence` will be used. Every update increments the
 * account's `meta.sequence` by one.
 *
 * @param {object} options - The options to use.
 * @param {object} [options.account] - The new account information to use.
 * @param {string} [options.id=account?.id] - The ID of the account to update.
 * @param {object} [options.meta] - The new meta information to use.
 * @param {number} [options.sequence] - The sequence number that must match the
 *   current record prior to the update if given; can be omitted if `meta` is
 *   given and has, instead, the new `sequence` number (which must be one more
 *   than the existing `sequence` number).
 *
 * @returns {Promise | ExplainObject} - Returns a Promise that resolves to
 *   `true` if the update succeeds or an ExplainObject if `explain=true`.
 */
export async function update({account, id = account?.id, meta, sequence} = {}) {
  assert.string(id, 'id');
  if(account !== undefined) {
    _assertAccount(account);
    if(account.id !== id) {
      throw new TypeError('"id" must equal "account.id".');
    }
  }
  if(meta !== undefined) {
    assert.object(meta, 'meta');
  }
  if(sequence !== undefined) {
    assert.number(sequence, 'sequence');
  }

  return ACCOUNT_STORAGE.update(
    {id, data: account, meta, expectedSequence: sequence});
}

/**
 * Sets an account's status.
 *
 * @param {object} options - The options to use.
 * @param {string} options.id - The account ID.
 * @param {string} options.status - The status.
 *
 * @returns {Promise} Resolves once the operation completes.
 */
export async function setStatus({id, status} = {}) {
  assert.string(id, 'id');
  assert.string(status, 'status');

  const {meta} = await ACCOUNT_STORAGE.get({id});
  meta.status = status;
  meta.sequence++;
  await ACCOUNT_STORAGE.update({id, meta});
}

function _assertPoliciesEnabled() {
  if(!_policiesEnabled()) {
    throw new BedrockError('Account policies are not configured.', {
      name: 'NotSupportedError',
      details: {httpStatusCode: 500, public: false}
    });
  }
  return _getPolicyManagement();
}

function _assertPolicyId({policyId, ids, name}) {
  if(typeof policyId !== 'string' || !ids.has(policyId)) {
    throw new Error(
      `"${name}" must be the ID of a policy in ` +
      '"config.account.policyManagement.policyDefinitions".');
  }
}

function _compileEmailPattern({pattern}) {
  return new RegExp(pattern, 'i');
}

function _getPolicyDefinition({policyId}) {
  const {policyDefinitions = {}} = _getPolicyManagement();
  if(!Object.hasOwn(policyDefinitions, policyId)) {
    throw new BedrockError(`Unknown account policy "${policyId}".`, {
      name: 'InvalidStateError',
      details: {httpStatusCode: 500, public: false}
    });
  }
  return policyDefinitions[policyId];
}

function _getPolicyManagement() {
  return config.account?.policyManagement ?? {};
}

function _policiesEnabled() {
  const {policyDefinitions} = _getPolicyManagement();
  return !!policyDefinitions && Object.keys(policyDefinitions).length > 0;
}

// returns the legacy cutoff, if set
function _getLegacyCutoff() {
  const createdBefore =
    _getPolicyManagement().defaultPolicies?.legacy?.createdBefore;
  if(createdBefore && !_isTimestamp(createdBefore)) {
    throw new BedrockError('Invalid account policy cutoff.', {
      name: 'InvalidStateError',
      details: {httpStatusCode: 500, public: false}
    });
  }
  return createdBefore;
}

function _isTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function _assertAccount(account) {
  assert.object(account, 'account');
  assert.string(account.id, 'account.id');
  for(const uniqueField of _UNIQUE_FIELDS) {
    if(account[uniqueField] !== undefined) {
      assert.string(account[uniqueField], `account.${uniqueField}`);
    }
  }
}

function _assertLookupParams(params) {
  let any;
  for(const uniqueField of ['id', ..._UNIQUE_FIELDS]) {
    const value = params[uniqueField];
    if(value !== undefined) {
      assert.string(value, uniqueField);
      any = value;
    }
  }
  if(any === undefined) {
    const quotedKeys = _UNIQUE_FIELDS.map(k => `"${k}"`).join(' or ');
    throw new Error(`Either "id" or one of ${quotedKeys} is required.`);
  }
}

function _pickUniqueField(fields) {
  const given = [...Object.entries(fields)]
    .filter(([, uniqueValue]) => uniqueValue !== undefined);
  if(given.length > 1) {
    const quotedKeys = given.map(([k]) => `"${k}"`).join(' or ');
    throw new Error(`Only one of ${quotedKeys} may be given.`);
  }
  if(given.length === 0) {
    return {};
  }
  const [[uniqueField, uniqueValue]] = given;
  return {uniqueField, uniqueValue};
}

/**
 * An object containing information on the query plan.
 *
 * @typedef {object} ExplainObject
 */
