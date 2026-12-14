/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import * as brAccount from '@bedrock/account';
import * as database from '@bedrock/mongodb';
import * as helpers from './helpers.js';
import {config} from '@bedrock/core';

const FREE_ID = 'urn:uuid:7c1c3b8e-1f0e-4f0a-9d55-6a8f6c1e2b01';
const LEGACY_ID = 'urn:uuid:7c1c3b8e-1f0e-4f0a-9d55-6a8f6c1e2b02';
const PARTNER_ID = 'urn:uuid:7c1c3b8e-1f0e-4f0a-9d55-6a8f6c1e2b03';
const FREE_POLICY = {
  meters: {create: {'free-product': true}},
  profiles: {limits: {profileAgents: 1}}
};
const LEGACY_POLICY = {};
const PARTNER_POLICY = {meters: {create: {'partner-product': true}}};
const POLICIES_CONFIG = {
  policies: [
    {id: FREE_ID, name: 'Free', policy: FREE_POLICY},
    {id: LEGACY_ID, name: 'Legacy', policy: LEGACY_POLICY},
    {id: PARTNER_ID, name: 'Partner', policy: PARTNER_POLICY}
  ],
  policyAssignment: {
    default: FREE_ID,
    emailPatterns: [
      {pattern: '@partner\\.tenant\\.example$', policy: PARTNER_ID},
      {pattern: '@(.+\\.)?tenant\\.example$', policy: LEGACY_ID}
    ]
  }
};

async function withAccountConfig(changes, fn) {
  const original = config.account;
  config.account = {...structuredClone(original), ...structuredClone(changes)};
  try {
    return await fn();
  } finally {
    config.account = original;
  }
}

async function insertAccount({email, telephone, meta} = {}) {
  const account = helpers.createAccount(email, {telephone});
  await brAccount.insert({account, meta});
  return account;
}

async function expectError(fn) {
  let err;
  try {
    await fn();
  } catch(e) {
    err = e;
  }
  should.exist(err);
  return err;
}

describe('account policies', () => {
  beforeEach(async () => {
    await helpers.removeCollections();
  });

  describe('getPolicy()', () => {
    it('uses the assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'a@other.example', meta: {policyId: LEGACY_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(LEGACY_POLICY);
      });
    });
    it('falls back to policyDefaults with no assigned policy', async () => {
      const {id} = await insertAccount({email: 'b@tenant.example'});
      await withAccountConfig({
        ...POLICIES_CONFIG,
        policyDefaults: {legacy: {createdBefore: Date.now() + 60000,
          policy: {fallback: true}}}
      }, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal({fallback: true});
      });
    });
    it('falls back to an empty policy by default', async () => {
      const {id} = await insertAccount({email: 'c@tenant.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal({});
      });
    });
    it('ignores the policy ID when policies are not configured', async () => {
      const {id} = await insertAccount({
        email: 'd@other.example', meta: {policyId: FREE_ID}
      });
      (await brAccount.getPolicy({id})).should.deep.equal({});
    });
    it('reads the policy from config at call time', async () => {
      const {id} = await insertAccount({
        email: 'e@other.example', meta: {policyId: FREE_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        config.account.policies[0].policy = {meters: {create: {x: true}}};
        (await brAccount.getPolicy({id})).should.deep.equal(
          {meters: {create: {x: true}}});
      });
    });
    it('lets an explicit policy win over the assigned one', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'f@other.example', meta: {policy, policyId: FREE_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(policy);
      });
    });
    it('does not store a policy on insert with policies on', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        const {id} = await insertAccount({email: 'g@other.example'});
        const {meta} = await brAccount.get({id});
        should.not.exist(meta.policy);
        should.not.exist(meta.policyId);
      });
    });
    it('throws on an assigned policy that is not configured', async () => {
      const {id} = await insertAccount({
        email: 'h@other.example',
        meta: {policyId: 'urn:uuid:00000000-0000-0000-0000-000000000000'}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        const err = await expectError(() => brAccount.getPolicy({id}));
        err.name.should.equal('InvalidStateError');
      });
    });
    it('returns a copy of the assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'i@other.example', meta: {policyId: FREE_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        const policy = await brAccount.getPolicy({id});
        policy.meters.create.changed = true;
        should.not.exist(
          config.account.policies[0].policy.meters.create.changed);
      });
    });
  });

  describe('legacy cutoff', () => {
    const LEGACY_CUTOFF_POLICY = {meters: {create: {'legacy-product': true}}};
    function withCutoff(createdBefore) {
      return {
        ...POLICIES_CONFIG,
        policyDefaults: {
          legacy: {createdBefore, policy: LEGACY_CUTOFF_POLICY}
        }
      };
    }

    it('wins over the assigned policy before the cutoff', async () => {
      const {id} = await insertAccount({
        email: 'a@other.example', meta: {policyId: FREE_ID}
      });
      await withAccountConfig(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(
          LEGACY_CUTOFF_POLICY);
      });
    });
    it('uses the assigned policy after the cutoff', async () => {
      const {id} = await insertAccount({
        email: 'b@other.example', meta: {policyId: FREE_ID}
      });
      await withAccountConfig(withCutoff(1), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
      });
    });
    it('lets an explicit policy win over the cutoff', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'c@other.example', meta: {policy, policyId: FREE_ID}
      });
      await withAccountConfig(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(policy);
      });
    });
    it('merges an override on top of the legacy policy', async () => {
      const {id} = await insertAccount({
        email: 'd@other.example', meta: {policyId: FREE_ID}
      });
      const override = {profiles: {limits: {profileAgents: 3}}};
      await withAccountConfig({
        ...withCutoff(Date.now() + 60000),
        policyOverrides: {[id]: override}
      }, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal({
          ...LEGACY_CUTOFF_POLICY, ...override
        });
      });
    });
  });

  describe('policyOverrides', () => {
    it('merges an override on top of an assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'a@other.example', meta: {policyId: FREE_ID}
      });
      const override = {meters: {create: {'paid-product': true}}};
      await withAccountConfig(
        {...POLICIES_CONFIG, policyOverrides: {[id]: override}}, async () => {
          (await brAccount.getPolicy({id})).should.deep.equal({
            ...FREE_POLICY, ...override
          });
        });
    });
    it('merges an override on top of an explicit policy', async () => {
      const policy = {meters: {create: {a: true}}, other: true};
      const {id} = await insertAccount({
        email: 'b@other.example', meta: {policy}
      });
      const override = {meters: {create: {b: true}}};
      await withAccountConfig({policyOverrides: {[id]: override}}, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(
          {meters: {create: {b: true}}, other: true});
      });
    });
    it('merges an override on top of the policyDefaults result', async () => {
      const {id} = await insertAccount({email: 'c@other.example'});
      const override = {meters: {create: {b: true}}};
      await withAccountConfig({policyOverrides: {[id]: override}}, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(override);
      });
    });
    it('does not apply another account\'s override', async () => {
      const {id} = await insertAccount({email: 'd@other.example'});
      await withAccountConfig(
        {policyOverrides: {'urn:uuid:other': {x: true}}}, async () => {
          (await brAccount.getPolicy({id})).should.deep.equal({});
        });
    });
  });

  describe('selectPolicyId()', () => {
    function select(account, options) {
      return brAccount.selectPolicyId({account: {id: 'x', ...account},
        ...options});
    }

    it('selects the policy of a matching email pattern', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({email: 'a@tenant.example'}).should.equal(LEGACY_ID);
      });
    });
    it('ignores case', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({email: 'A@TENANT.EXAMPLE'}).should.equal(LEGACY_ID);
      });
    });
    it('uses the first matching pattern', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        // both patterns match; the partner pattern is listed first
        select({email: 'a@partner.tenant.example'}).should.equal(PARTNER_ID);
        select({email: 'a@sub.tenant.example'}).should.equal(LEGACY_ID);
      });
    });
    it('does not match a domain that only ends like a pattern', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({email: 'a@eviltenant.example'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy when nothing matches', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({email: 'a@other.example'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy for a telephone-only account', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({telephone: '+15555550100'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy when matchEmail is false', async () => {
      await withAccountConfig(POLICIES_CONFIG, async () => {
        select({email: 'a@tenant.example'}, {matchEmail: false})
          .should.equal(FREE_ID);
      });
    });
    it('throws when policies are not configured', async () => {
      const err = await expectError(() => select({email: 'a@tenant.example'}));
      err.name.should.equal('NotSupportedError');
    });
  });

  describe('assignPolicy()', () => {
    it('assigns and stores the selected policy', async () => {
      const {id} = await insertAccount({email: 'a@tenant.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: LEGACY_ID, assigned: true});
        const {meta} = await brAccount.get({id});
        meta.policyId.should.equal(LEGACY_ID);
      });
    });
    it('assigns the default policy when matchEmail is false', async () => {
      const {id} = await insertAccount({email: 'b@tenant.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id, matchEmail: false}))
          .should.deep.equal({policyId: FREE_ID, assigned: true});
      });
    });
    it('keeps an existing policy', async () => {
      const {id} = await insertAccount({
        email: 'c@tenant.example', meta: {policyId: FREE_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: FREE_ID, assigned: false});
      });
    });
    it('does not change the policy when the email changes later', async () => {
      const account = await insertAccount({email: 'd@other.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        await brAccount.assignPolicy({id: account.id});
        const {meta} = await brAccount.get({id: account.id});
        await brAccount.update({
          account: {...account, email: 'd@tenant.example'},
          sequence: meta.sequence
        });
        (await brAccount.assignPolicy({id: account.id})).should.deep.equal(
          {policyId: FREE_ID, assigned: false});
        (await brAccount.getPolicy({id: account.id})).should.deep.equal(
          FREE_POLICY);
      });
    });
    it('assigns once when called concurrently', async () => {
      const {id} = await insertAccount({email: 'e@tenant.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        const results = await Promise.all([
          brAccount.assignPolicy({id}),
          brAccount.assignPolicy({id}),
          brAccount.assignPolicy({id})
        ]);
        results.filter(r => r.assigned).length.should.equal(1);
        results.every(r => r.policyId === LEGACY_ID).should.equal(true);
      });
    });
  });

  describe('assignPolicies()', () => {
    it('assigns a policy to every account without one', async () => {
      await insertAccount({email: 'a@tenant.example'});
      await insertAccount({email: 'b@other.example'});
      await insertAccount({telephone: '+15555550101'});
      const {id: keptId} = await insertAccount({
        email: 'c@other.example', meta: {policyId: LEGACY_ID}
      });
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicies()).should.deep.equal({
          assigned: {[LEGACY_ID]: 1, [FREE_ID]: 2},
          skipped: [],
          explicitPolicy: []
        });
        (await brAccount.get({id: keptId})).meta.policyId
          .should.equal(LEGACY_ID);
        // a second run has nothing left to assign
        (await brAccount.assignPolicies()).should.deep.equal(
          {assigned: {}, skipped: [], explicitPolicy: []});
      });
    });
    it('reports accounts with an explicit policy', async () => {
      const {id} = await insertAccount({
        email: 'd@other.example', meta: {policy: {x: true}}
      });
      await insertAccount({email: 'e@other.example'});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicies()).should.deep.equal({
          assigned: {[FREE_ID]: 2},
          skipped: [],
          explicitPolicy: [id]
        });
      });
    });
    it('skips accounts since the cutoff that never logged in', async () => {
      const {id: oldId} = await insertAccount({email: 'h@tenant.example'});
      const createdBefore = Date.now() + 1;
      await new Promise(resolve => setTimeout(resolve, 5));
      const {id: newId} = await insertAccount({email: 'i@tenant.example'});
      const {id: loggedInId} = await insertAccount({
        email: 'j@tenant.example', meta: {firstAuthenticated: Date.now()}
      });
      await withAccountConfig({
        ...POLICIES_CONFIG,
        policyDefaults: {legacy: {createdBefore, policy: {}}}
      }, async () => {
        (await brAccount.assignPolicies()).should.deep.equal({
          assigned: {[LEGACY_ID]: 2},
          skipped: [newId],
          explicitPolicy: []
        });
        should.not.exist((await brAccount.get({id: newId})).meta.policyId);
        (await brAccount.get({id: oldId})).meta.policyId
          .should.equal(LEGACY_ID);
        (await brAccount.get({id: loggedInId})).meta.policyId
          .should.equal(LEGACY_ID);
      });
    });
    it('skips an account that is still being created', async () => {
      const {id: pendingId} = await insertAccount({
        email: 'f@tenant.example', meta: {policy: {x: true}}
      });
      await insertAccount({email: 'g@other.example'});
      await database.collections.account.updateOne(
        {'account.id': pendingId}, {$set: {_pending: true}});
      await withAccountConfig(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicies()).should.deep.equal({
          assigned: {[FREE_ID]: 1},
          skipped: [],
          explicitPolicy: []
        });
      });
    });
  });

  describe('_validatePolicyConfig()', () => {
    function validate(changes) {
      return brAccount._validatePolicyConfig(
        {accountConfig: {...structuredClone(config.account), ...changes}});
    }
    function withPolicies(policies) {
      return {...POLICIES_CONFIG, policies};
    }
    function withAssignment(policyAssignment) {
      return {...POLICIES_CONFIG, policyAssignment};
    }

    it('accepts the default config', async () => {
      validate({});
    });
    it('accepts a valid policies config', async () => {
      validate(POLICIES_CONFIG);
    });
    it('accepts policies with a legacy cutoff', async () => {
      validate({
        ...POLICIES_CONFIG,
        policyDefaults: {legacy: {createdBefore: 1, policy: {}}}
      });
    });
    it('rejects policies combined with a policyDefaults default', async () => {
      const err = await expectError(() => validate({
        ...POLICIES_CONFIG,
        policyDefaults: {default: {}, legacy: {policy: {}}}
      }));
      err.message.should.include('cannot be combined');
    });
    it('rejects policies that are not an array', async () => {
      await expectError(() => validate(withPolicies({})));
    });
    it('rejects a policy ID that is not a urn:uuid', async () => {
      const err = await expectError(() => validate(withPolicies([
        {id: 'free', name: 'Free', policy: {}}
      ])));
      err.message.should.include('policies[0].id');
    });
    it('rejects a policy ID used twice', async () => {
      const err = await expectError(() => validate(withPolicies([
        ...POLICIES_CONFIG.policies,
        {id: FREE_ID, name: 'Free again', policy: {}}
      ])));
      err.message.should.include('more than once');
    });
    it('rejects a policy without a name', async () => {
      const err = await expectError(() => validate(withPolicies([
        {id: FREE_ID, name: '', policy: {}}
      ])));
      err.message.should.include('policies[0].name');
    });
    it('rejects a policy entry without a policy object', async () => {
      await expectError(() => validate(withPolicies([
        {id: FREE_ID, name: 'Free'}
      ])));
    });
    it('rejects a default that is not a policy ID', async () => {
      const err = await expectError(() => validate(withAssignment(
        {default: 'urn:uuid:unknown', emailPatterns: []})));
      err.message.should.include('policyAssignment.default');
    });
    it('rejects a missing default', async () => {
      const err = await expectError(() => validate(withAssignment(
        {emailPatterns: []})));
      err.message.should.include('policyAssignment.default');
    });
    it('rejects an email pattern mapped to an unknown policy', async () => {
      const err = await expectError(() => validate(withAssignment({
        default: FREE_ID,
        emailPatterns: [{pattern: '@a\\.example$', policy: 'urn:uuid:x'}]
      })));
      err.message.should.include('emailPatterns[0].policy');
    });
    it('rejects an invalid regular expression', async () => {
      const err = await expectError(() => validate(withAssignment({
        default: FREE_ID,
        emailPatterns: [{pattern: '@(a\\.example$', policy: LEGACY_ID}]
      })));
      err.message.should.include('not a valid regular expression');
    });
    it('rejects an empty pattern', async () => {
      const err = await expectError(() => validate(withAssignment({
        default: FREE_ID,
        emailPatterns: [{pattern: '', policy: LEGACY_ID}]
      })));
      err.message.should.include('emailPatterns[0].pattern');
    });
  });
});
