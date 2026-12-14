/*
 * Copyright (c) 2018-2026 Digital Bazaar, Inc. All rights reserved.
 */
import {config} from '@bedrock/core';

config.account = {
  policyManagement: {
    // policy ID => `{id, name, policy}`; `id` must equal its key; accounts
    // store the ID in `meta.policy.id`; empty disables policy assignment
    policyDefinitions: {},
    defaultPolicies: {
      // policy ID for accounts with no assigned policy or no matching email
      default: undefined,
      legacy: {
        // Unix timestamp in milliseconds. Undefined disables the cutoff.
        createdBefore: undefined,
        // policy ID for accounts created before the cutoff
        policyId: undefined
      }
    },
    policyAssignments: {
      // `{pattern, policyId}` entries; first case-insensitive match on the
      // account's email wins
      emailPatterns: [],
      // account ID => policy, merged on top (shallow)
      accounts: {}
    }
  }
};
