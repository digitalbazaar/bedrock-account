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
const DEFINITIONS = {
  [FREE_ID]: {id: FREE_ID, name: 'Free', policy: FREE_POLICY},
  [LEGACY_ID]: {id: LEGACY_ID, name: 'Legacy', policy: LEGACY_POLICY},
  [PARTNER_ID]: {id: PARTNER_ID, name: 'Partner', policy: PARTNER_POLICY}
};
const EMAIL_PATTERNS = [
  {pattern: '@partner\\.tenant\\.example$', policyId: PARTNER_ID},
  {pattern: '@(.+\\.)?tenant\\.example$', policyId: LEGACY_ID}
];

function management({
  policyDefinitions = DEFINITIONS,
  defaultPolicies = {default: FREE_ID},
  emailPatterns = EMAIL_PATTERNS,
  accounts = {}
} = {}) {
  return {
    policyDefinitions,
    defaultPolicies,
    policyAssignments: {emailPatterns, accounts}
  };
}

const POLICIES_CONFIG = management();
// no policies defined
const NO_POLICIES_CONFIG = management({
  policyDefinitions: {}, defaultPolicies: {}, emailPatterns: []
});

async function withPolicyManagement(policyManagement, fn) {
  const original = config.account.policyManagement;
  config.account.policyManagement = structuredClone(policyManagement);
  try {
    return await fn();
  } finally {
    config.account.policyManagement = original;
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(LEGACY_POLICY);
      });
    });
    it('falls back to the default policy with no assigned one', async () => {
      const {id} = await insertAccount({email: 'b@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
      });
    });
    it('returns an empty policy when none are defined', async () => {
      const {id} = await insertAccount({email: 'c@tenant.example'});
      await withPolicyManagement(NO_POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        config.account.policyManagement.policyDefinitions[FREE_ID].policy =
          {meters: {create: {x: true}}};
        (await brAccount.getPolicy({id})).should.deep.equal(
          {meters: {create: {x: true}}});
      });
    });
    it('lets an explicit policy win over the assigned one', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'f@other.example', meta: {policy, policyId: FREE_ID}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(policy);
      });
    });
    it('does not store a policy on insert', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        const err = await expectError(() => brAccount.getPolicy({id}));
        err.name.should.equal('InvalidStateError');
      });
    });
    it('returns a copy of the assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'i@other.example', meta: {policyId: FREE_ID}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        const policy = await brAccount.getPolicy({id});
        policy.meters.create.changed = true;
        should.not.exist(config.account.policyManagement
          .policyDefinitions[FREE_ID].policy.meters.create.changed);
      });
    });
  });

  describe('legacy cutoff', () => {
    const CUTOFF_ID = 'urn:uuid:7c1c3b8e-1f0e-4f0a-9d55-6a8f6c1e2b04';
    const LEGACY_CUTOFF_POLICY = {meters: {create: {'legacy-product': true}}};
    function withCutoff(createdBefore, {accounts} = {}) {
      return management({
        policyDefinitions: {
          ...DEFINITIONS,
          [CUTOFF_ID]: {
            id: CUTOFF_ID, name: 'Legacy cutoff', policy: LEGACY_CUTOFF_POLICY
          }
        },
        defaultPolicies: {
          default: FREE_ID,
          legacy: {createdBefore, policyId: CUTOFF_ID}
        },
        accounts
      });
    }

    it('wins over the assigned policy before the cutoff', async () => {
      const {id} = await insertAccount({
        email: 'a@other.example', meta: {policyId: FREE_ID}
      });
      await withPolicyManagement(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(
          LEGACY_CUTOFF_POLICY);
      });
    });
    it('uses the assigned policy after the cutoff', async () => {
      const {id} = await insertAccount({
        email: 'b@other.example', meta: {policyId: FREE_ID}
      });
      await withPolicyManagement(withCutoff(1), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
      });
    });
    it('lets an explicit policy win over the cutoff', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'c@other.example', meta: {policy, policyId: FREE_ID}
      });
      await withPolicyManagement(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(policy);
      });
    });
    it('merges an override on top of the legacy policy', async () => {
      const {id} = await insertAccount({
        email: 'd@other.example', meta: {policyId: FREE_ID}
      });
      const override = {profiles: {limits: {profileAgents: 3}}};
      await withPolicyManagement(withCutoff(
        Date.now() + 60000, {accounts: {[id]: override}}), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal({
          ...LEGACY_CUTOFF_POLICY, ...override
        });
      });
    });
  });

  describe('policyAssignments.accounts', () => {
    it('merges an override on top of an assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'a@other.example', meta: {policyId: FREE_ID}
      });
      const override = {meters: {create: {'paid-product': true}}};
      await withPolicyManagement(
        management({accounts: {[id]: override}}), async () => {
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
      await withPolicyManagement(
        {...NO_POLICIES_CONFIG,
          policyAssignments: {emailPatterns: [], accounts: {[id]: override}}},
        async () => {
          (await brAccount.getPolicy({id})).should.deep.equal(
            {meters: {create: {b: true}}, other: true});
        });
    });
    it('merges an override on top of the default policy', async () => {
      const {id} = await insertAccount({email: 'c@other.example'});
      const override = {meters: {create: {b: true}}};
      await withPolicyManagement(
        management({accounts: {[id]: override}}), async () => {
          (await brAccount.getPolicy({id})).should.deep.equal(
            {...FREE_POLICY, ...override});
        });
    });
    it('does not apply another account\'s override', async () => {
      const {id} = await insertAccount({email: 'd@other.example'});
      await withPolicyManagement(
        management({accounts: {'urn:uuid:other': {x: true}}}), async () => {
          (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
        });
    });
  });

  describe('selectPolicyId()', () => {
    function select(account, options) {
      return brAccount.selectPolicyId({account: {id: 'x', ...account},
        ...options});
    }

    it('selects the policy of a matching email pattern', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'a@tenant.example'}).should.equal(LEGACY_ID);
      });
    });
    it('ignores case', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'A@TENANT.EXAMPLE'}).should.equal(LEGACY_ID);
      });
    });
    it('uses the first matching pattern', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        // both patterns match; the partner pattern is listed first
        select({email: 'a@partner.tenant.example'}).should.equal(PARTNER_ID);
        select({email: 'a@sub.tenant.example'}).should.equal(LEGACY_ID);
      });
    });
    it('does not match a domain that only ends like a pattern', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'a@eviltenant.example'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy when nothing matches', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'a@other.example'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy for a telephone-only account', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({telephone: '+15555550100'}).should.equal(FREE_ID);
      });
    });
    it('selects the default policy when matchEmail is false', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'a@tenant.example'}, {matchEmail: false})
          .should.equal(FREE_ID);
      });
    });
    it('throws when policies are not configured', async () => {
      const err = await expectError(() => withPolicyManagement(
        NO_POLICIES_CONFIG, () => select({email: 'a@tenant.example'})));
      err.name.should.equal('NotSupportedError');
    });
  });

  describe('assignPolicy()', () => {
    it('assigns and stores the selected policy', async () => {
      const {id} = await insertAccount({email: 'a@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: LEGACY_ID, assigned: true});
        const {meta} = await brAccount.get({id});
        meta.policyId.should.equal(LEGACY_ID);
      });
    });
    it('assigns the default policy when matchEmail is false', async () => {
      const {id} = await insertAccount({email: 'b@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id, matchEmail: false}))
          .should.deep.equal({policyId: FREE_ID, assigned: true});
      });
    });
    it('keeps an existing policy', async () => {
      const {id} = await insertAccount({
        email: 'c@tenant.example', meta: {policyId: FREE_ID}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: FREE_ID, assigned: false});
      });
    });
    it('does not change the policy when the email changes later', async () => {
      const account = await insertAccount({email: 'd@other.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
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
      await withPolicyManagement(management({
        defaultPolicies: {
          default: FREE_ID, legacy: {createdBefore, policyId: LEGACY_ID}
        }
      }), async () => {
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
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicies()).should.deep.equal({
          assigned: {[FREE_ID]: 1},
          skipped: [],
          explicitPolicy: []
        });
      });
    });
  });

  describe('_validatePolicyConfig()', () => {
    function validate(policyManagement) {
      return brAccount._validatePolicyConfig(
        {accountConfig: {policyManagement}});
    }
    function withDefinitions(policyDefinitions) {
      return management({policyDefinitions});
    }

    it('accepts the default config', async () => {
      brAccount._validatePolicyConfig(
        {accountConfig: structuredClone(config.account)});
    });
    it('accepts a valid policies config', async () => {
      validate(POLICIES_CONFIG);
    });
    it('accepts policies with a legacy cutoff', async () => {
      validate(management({
        defaultPolicies: {
          default: FREE_ID, legacy: {createdBefore: 1, policyId: LEGACY_ID}
        }
      }));
    });
    it('accepts account overrides with no policies defined', async () => {
      validate({...NO_POLICIES_CONFIG, policyAssignments: {
        emailPatterns: [], accounts: {'urn:uuid:a': {x: true}}
      }});
    });
    it('rejects policy definitions given as an array', async () => {
      const err = await expectError(() => validate(
        withDefinitions(Object.values(DEFINITIONS))));
      err.message.should.include('keyed by policy ID');
    });
    it('rejects a policy ID that is not a urn:uuid', async () => {
      const err = await expectError(() => validate(withDefinitions({
        free: {id: 'free', name: 'Free', policy: {}}
      })));
      err.message.should.include('"urn:uuid:"');
    });
    it('rejects a policy whose id does not match its key', async () => {
      const err = await expectError(() => validate(withDefinitions({
        ...DEFINITIONS,
        [FREE_ID]: {id: LEGACY_ID, name: 'Free', policy: {}}
      })));
      err.message.should.include('must equal its key');
    });
    it('rejects a policy without a name', async () => {
      const err = await expectError(() => validate(withDefinitions({
        ...DEFINITIONS,
        [FREE_ID]: {id: FREE_ID, name: '', policy: {}}
      })));
      err.message.should.include(`["${FREE_ID}"].name`);
    });
    it('rejects a policy definition without a policy object', async () => {
      await expectError(() => validate(withDefinitions({
        ...DEFINITIONS,
        [FREE_ID]: {id: FREE_ID, name: 'Free'}
      })));
    });
    it('rejects a default that is not a policy ID', async () => {
      const err = await expectError(() => validate(management(
        {defaultPolicies: {default: 'urn:uuid:unknown'}})));
      err.message.should.include('defaultPolicies.default');
    });
    it('rejects a missing default', async () => {
      const err = await expectError(() => validate(management(
        {defaultPolicies: {}})));
      err.message.should.include('defaultPolicies.default');
    });
    it('rejects a default when no policies are defined', async () => {
      const err = await expectError(() => validate(
        {...NO_POLICIES_CONFIG, defaultPolicies: {default: FREE_ID}}));
      err.message.should.include('defaultPolicies.default');
    });
    it('rejects a legacy cutoff without a policy ID', async () => {
      const err = await expectError(() => validate(management({
        defaultPolicies: {default: FREE_ID, legacy: {createdBefore: 1}}
      })));
      err.message.should.include('defaultPolicies.legacy.policyId');
    });
    it('rejects a legacy cutoff that is not a timestamp', async () => {
      const err = await expectError(() => validate(management({
        defaultPolicies: {
          default: FREE_ID,
          legacy: {createdBefore: '2026-01-01', policyId: LEGACY_ID}
        }
      })));
      err.message.should.include('defaultPolicies.legacy.createdBefore');
    });
    it('rejects an email pattern mapped to an unknown policy', async () => {
      const err = await expectError(() => validate(management({
        emailPatterns: [{pattern: '@a\\.example$', policyId: 'urn:uuid:x'}]
      })));
      err.message.should.include('emailPatterns[0].policyId');
    });
    it('rejects an invalid regular expression', async () => {
      const err = await expectError(() => validate(management({
        emailPatterns: [{pattern: '@(a\\.example$', policyId: LEGACY_ID}]
      })));
      err.message.should.include('not a valid regular expression');
    });
    it('rejects an empty pattern', async () => {
      const err = await expectError(() => validate(management({
        emailPatterns: [{pattern: '', policyId: LEGACY_ID}]
      })));
      err.message.should.include('emailPatterns[0].pattern');
    });
    it('rejects an account override that is not an object', async () => {
      await expectError(() => validate(management({
        accounts: {'urn:uuid:a': 'free'}
      })));
    });
  });
});
