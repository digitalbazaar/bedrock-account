/*
 * Copyright (c) 2018-2026 Digital Bazaar, Inc. All rights reserved.
 */
import {config} from '@bedrock/core';

config.account = {
  // fallback for accounts with no explicit `meta.policy` and no assigned
  // `meta.policyId`; `default` cannot be set together with `policies`
  policyDefaults: {
    // set a default to store a snapshot on new accounts
    default: undefined,
    legacy: {
      // Unix timestamp in milliseconds. Undefined disables the cutoff.
      createdBefore: undefined,
      policy: {}
    }
  },
  // account policies, each `{id, name, policy}`, where `id` is a `urn:uuid:`
  // and `name` is a label; an account stores only its policy's ID
  // (`meta.policyId`) and the policy is read from here, so changes apply to
  // every account assigned to it; undefined disables policies
  policies: undefined,
  // how an account's policy is chosen when one is assigned
  policyAssignment: {
    // ID of the policy for accounts that match no rule below
    default: undefined,
    // ordered list of `{pattern, policy}`; `pattern` is a regular expression
    // string tested against the account's full email, ignoring case, and
    // `policy` is a policy ID; the first match wins
    emailPatterns: []
  },
  // account ID => policy merged on top of the account's policy (shallow)
  policyOverrides: {}
};
