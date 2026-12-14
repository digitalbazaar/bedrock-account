/*
 * Copyright (c) 2018-2026 Digital Bazaar, Inc. All rights reserved.
 */
import {config} from '@bedrock/core';

config.account = {
  // fallback policy; `default` cannot be combined with `policies`
  policyDefaults: {
    // set a default to store a snapshot on new accounts
    default: undefined,
    legacy: {
      // Unix timestamp in milliseconds. Undefined disables the cutoff.
      createdBefore: undefined,
      policy: {}
    }
  },
  // `{id, name, policy}` entries; accounts store the `id` in
  // `meta.policyId`; undefined disables policies
  policies: undefined,
  policyAssignment: {
    // policy ID for accounts that match no email pattern
    default: undefined,
    // `{pattern, policy}` entries; first case-insensitive match on the
    // account's email wins
    emailPatterns: []
  },
  // account ID => policy, merged on top (shallow)
  policyOverrides: {}
};
