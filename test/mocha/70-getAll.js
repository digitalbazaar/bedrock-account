/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import * as brAccount from '@bedrock/account';
import * as database from '@bedrock/mongodb';
import * as helpers from './helpers.js';

describe('getAll', () => {
  let pendingId;
  let activeId;
  before(async () => {
    await helpers.removeCollections();
    const pending = helpers.createAccount('pending@getall.example');
    const active = helpers.createAccount('active@getall.example');
    await brAccount.insert({account: pending});
    await brAccount.insert({account: active});
    // mark one account as still being created
    await database.collections.account.updateOne(
      {'account.id': pending.id}, {$set: {_pending: true}});
    pendingId = pending.id;
    activeId = active.id;
  });

  it('excludes accounts that are still being created', async () => {
    const records = await brAccount.getAll({
      query: {'account.email': /@getall\.example$/}
    });
    records.map(({account}) => account.id).should.deep.equal([activeId]);
  });
  it('includes them when `_allowPending` is set', async () => {
    const records = await brAccount.getAll({
      query: {'account.email': /@getall\.example$/},
      options: {sort: {'account.email': 1}},
      _allowPending: true
    });
    records.map(({account}) => account.id).should.deep.equal(
      [activeId, pendingId]);
  });
});
