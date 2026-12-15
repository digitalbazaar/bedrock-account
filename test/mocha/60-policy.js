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
        email: 'a@other.example', meta: {policy: {id: LEGACY_ID}}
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
        email: 'd@other.example', meta: {policy: {id: FREE_ID}}
      });
      (await brAccount.getPolicy({id})).should.deep.equal({});
    });
    it('reads the policy from config at call time', async () => {
      const {id} = await insertAccount({
        email: 'e@other.example', meta: {policy: {id: FREE_ID}}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        config.account.policyManagement.policyDefinitions[FREE_ID].policy =
          {meters: {create: {x: true}}};
        (await brAccount.getPolicy({id})).should.deep.equal(
          {meters: {create: {x: true}}});
      });
    });
    it('merges stored properties over the definition', async () => {
      const meters = {create: {explicit: true}};
      const {id} = await insertAccount({
        email: 'f@other.example', meta: {policy: {id: FREE_ID, meters}}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(
          {...FREE_POLICY, meters});
      });
    });
    it('uses a stored policy without an ID as is', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'j@other.example', meta: {policy}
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
      });
    });
    it('throws on an assigned policy that is not configured', async () => {
      const {id} = await insertAccount({
        email: 'h@other.example',
        meta: {
          policy: {id: 'urn:uuid:00000000-0000-0000-0000-000000000000'}
        }
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        const err = await expectError(() => brAccount.getPolicy({id}));
        err.name.should.equal('InvalidStateError');
      });
    });
    it('returns a copy of the assigned policy', async () => {
      const {id} = await insertAccount({
        email: 'i@other.example', meta: {policy: {id: FREE_ID}}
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

    it('applies to an account with no stored policy', async () => {
      const {id} = await insertAccount({email: 'a@other.example'});
      await withPolicyManagement(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(
          LEGACY_CUTOFF_POLICY);
      });
    });
    it('uses the default policy after the cutoff', async () => {
      const {id} = await insertAccount({email: 'b@other.example'});
      await withPolicyManagement(withCutoff(1), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
      });
    });
    it('lets a stored policy ID win over the cutoff', async () => {
      const {id} = await insertAccount({
        email: 'c@other.example', meta: {policy: {id: FREE_ID}}
      });
      await withPolicyManagement(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(FREE_POLICY);
      });
    });
    it('lets a stored policy without an ID win over the cutoff', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'e@other.example', meta: {policy}
      });
      await withPolicyManagement(withCutoff(Date.now() + 60000), async () => {
        (await brAccount.getPolicy({id})).should.deep.equal(policy);
      });
    });
    it('merges an override on top of the legacy policy', async () => {
      const {id} = await insertAccount({email: 'd@other.example'});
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
        email: 'a@other.example', meta: {policy: {id: FREE_ID}}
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
    // the account's email is verified unless `options` says otherwise
    function select(account, options) {
      return brAccount.selectPolicyId({account: {id: 'x', ...account},
        meta: {created: Date.now()}, verifiedEmail: account.email,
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
    it('selects the default policy without a verified email', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        select({email: 'a@tenant.example'}, {verifiedEmail: undefined})
          .should.equal(FREE_ID);
      });
    });
    it('throws when the verified email is not the account\'s', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        for(const account of [
          {email: 'a@tenant.example'}, {telephone: '+15555550100'}
        ]) {
          const err = await expectError(
            () => select(account, {verifiedEmail: 'a@other.example'}));
          err.name.should.equal('NotAllowedError');
        }
      });
    });
    it('throws when the verified email is not a string', async () => {
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        const err = await expectError(
          () => select({email: 'a@tenant.example'}, {verifiedEmail: null}));
        err.message.should.include('verifiedEmail');
      });
    });
    it('selects the legacy policy before the cutoff', async () => {
      const cutoff = management({
        defaultPolicies: {
          default: FREE_ID,
          legacy: {createdBefore: Date.now() + 60000, policyId: LEGACY_ID}
        }
      });
      await withPolicyManagement(cutoff, async () => {
        select({email: 'a@partner.tenant.example'}).should.equal(LEGACY_ID);
        select({email: 'a@other.example'}).should.equal(LEGACY_ID);
      });
    });
    it('ignores the cutoff for accounts created after it', async () => {
      const cutoff = management({
        defaultPolicies: {
          default: FREE_ID, legacy: {createdBefore: 1, policyId: LEGACY_ID}
        }
      });
      await withPolicyManagement(cutoff, async () => {
        select({email: 'a@partner.tenant.example'}).should.equal(PARTNER_ID);
        select({email: 'a@other.example'}).should.equal(FREE_ID);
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
      const {id, email} = await insertAccount({email: 'a@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id, verifiedEmail: email}))
          .should.deep.equal({policyId: LEGACY_ID, assigned: true});
        const {meta} = await brAccount.get({id});
        meta.policy.should.deep.equal({id: LEGACY_ID});
      });
    });
    it('assigns the default policy without a verified email', async () => {
      const {id} = await insertAccount({email: 'b@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: FREE_ID, assigned: true});
      });
    });
    it('assigns nothing when the email changed after it was verified',
      async () => {
        const account = await insertAccount({email: 'h@other.example'});
        const {id, email: verifiedEmail} = account;
        await brAccount.update({
          account: {...account, email: 'h@tenant.example'}, sequence: 0
        });
        await withPolicyManagement(POLICIES_CONFIG, async () => {
          const err = await expectError(
            () => brAccount.assignPolicy({id, verifiedEmail}));
          err.name.should.equal('NotAllowedError');
        });
        should.not.exist((await brAccount.get({id})).meta.policy);
      });
    it('assigns nothing when the email changes before a retry', async () => {
      const account = await insertAccount({email: 'i@other.example'});
      const {id, email: verifiedEmail} = account;
      const {meta} = await brAccount.get({id});
      // change the email after `assignPolicy()` reads the account and before
      // it writes, so its first write fails and it reads the account again
      const collection = database.collections.account;
      const {updateOne} = collection;
      let changed = false;
      collection.updateOne = async function(...args) {
        collection.updateOne = updateOne;
        await brAccount.update({
          account: {...account, email: 'i@tenant.example'},
          meta: {...meta, sequence: meta.sequence + 1}
        });
        changed = true;
        return updateOne.apply(collection, args);
      };
      try {
        await withPolicyManagement(POLICIES_CONFIG, async () => {
          const err = await expectError(
            () => brAccount.assignPolicy({id, verifiedEmail}));
          err.name.should.equal('NotAllowedError');
        });
      } finally {
        collection.updateOne = updateOne;
      }
      changed.should.equal(true);
      should.not.exist((await brAccount.get({id})).meta.policy);
    });
    it('keeps an existing policy', async () => {
      const {id, email: verifiedEmail} = await insertAccount({
        email: 'c@tenant.example', meta: {policy: {id: FREE_ID}}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id, verifiedEmail}))
          .should.deep.equal({policyId: FREE_ID, assigned: false});
      });
    });
    it('keeps a stored policy without an ID', async () => {
      const policy = {meters: {create: {explicit: true}}};
      const {id} = await insertAccount({
        email: 'f@tenant.example', meta: {policy}
      });
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        (await brAccount.assignPolicy({id})).should.deep.equal(
          {policyId: undefined, assigned: false});
        (await brAccount.get({id})).meta.policy.should.deep.equal(policy);
      });
    });
    it('assigns the legacy policy before the cutoff', async () => {
      const {id, email: verifiedEmail} = await insertAccount(
        {email: 'g@partner.tenant.example'});
      const cutoff = management({
        defaultPolicies: {
          default: FREE_ID,
          legacy: {createdBefore: Date.now() + 60000, policyId: LEGACY_ID}
        }
      });
      await withPolicyManagement(cutoff, async () => {
        (await brAccount.assignPolicy({id, verifiedEmail}))
          .should.deep.equal({policyId: LEGACY_ID, assigned: true});
        (await brAccount.getPolicy({id})).should.deep.equal(LEGACY_POLICY);
      });
    });
    it('does not change the policy when the email changes later', async () => {
      const account = await insertAccount({email: 'd@other.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        await brAccount.assignPolicy(
          {id: account.id, verifiedEmail: account.email});
        const {meta} = await brAccount.get({id: account.id});
        await brAccount.update({
          account: {...account, email: 'd@tenant.example'},
          sequence: meta.sequence
        });
        (await brAccount.assignPolicy({
          id: account.id, verifiedEmail: 'd@tenant.example'
        })).should.deep.equal({policyId: FREE_ID, assigned: false});
        (await brAccount.getPolicy({id: account.id})).should.deep.equal(
          FREE_POLICY);
      });
    });
    it('assigns once when called concurrently', async () => {
      const {id, email: verifiedEmail} = await insertAccount(
        {email: 'e@tenant.example'});
      await withPolicyManagement(POLICIES_CONFIG, async () => {
        const results = await Promise.all([
          brAccount.assignPolicy({id, verifiedEmail}),
          brAccount.assignPolicy({id, verifiedEmail}),
          brAccount.assignPolicy({id, verifiedEmail})
        ]);
        results.filter(r => r.assigned).length.should.equal(1);
        results.every(r => r.policyId === LEGACY_ID).should.equal(true);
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
