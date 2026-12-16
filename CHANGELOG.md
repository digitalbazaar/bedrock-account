# bedrock-account ChangeLog

## 10.3.1 - 2026-12-dd

### Fixed
- Increment `meta.sequence` when `update()` is given `account` and `sequence`
  but not `meta`. The sequence was checked but left unchanged, so a concurrent
  update that had read the account before the change was not refused. A caller
  that makes more than one update must use the new sequence for each one;
  reusing an old sequence now throws an `InvalidStateError`.

## 10.3.0 - 2026-12-15

### Added
- Add policy definitions. `policyDefinitions` maps a `urn:uuid:` policy ID to
  `{id, name, policy}`, where `id` equals its key. An account stores its
  policy's ID in `meta.policy.id`, and `getPolicy()` reads that definition
  from config at call time, so a config change applies to every account
  assigned to it. Any other properties in `meta.policy` are merged over the
  definition (shallow). A `meta.policy` without an `id` is used as is. An
  account with no `meta.policy` gets the legacy policy if it was created
  before the legacy cutoff, otherwise `defaultPolicies.default`.
- Add `selectPolicyId()`, which picks a policy for an account: the legacy
  policy if the account was created before the legacy cutoff, otherwise the
  policy of the first `policyAssignments.emailPatterns` entry whose regular
  expression matches the account's full email (case ignored), otherwise
  `defaultPolicies.default`. Emails are matched only when the caller passes
  the email it verified as `verifiedEmail`; a `NotAllowedError` is thrown if
  that is not the account's current email.
- Add `assignPolicy()`, which stores the selected policy ID in
  `meta.policy.id` on an account that has no `meta.policy`. An existing
  `meta.policy` is never changed, so a later email change does not change
  the policy.
- Add `policyAssignments.accounts`, a per-account policy merged on top of
  the result of `getPolicy()` (shallow), so every caller sees the same policy.
- Check the policy config at startup: each `policyDefinitions` key is a
  `urn:uuid:` equal to its entry's `id`, every definition has a name, every
  policy ID the config names is defined, `defaultPolicies.default` is set
  once any policy is defined, the legacy cutoff is a timestamp, and every
  email pattern is a valid regular expression.

### Fixed
- Fix the configurable policy defaults added in 10.2.0, which stored a copy of
  the default policy on each new account, so a later config change did not
  reach those accounts:
  - Move all policy config under `config.account.policyManagement`, which has
    `policyDefinitions`, `defaultPolicies` and `policyAssignments`.
    `config.account.policyDefaults` is removed. The default and legacy
    policies are now given as policy IDs (`defaultPolicies.default`,
    `defaultPolicies.legacy.policyId`) that name an entry in
    `policyDefinitions`, instead of inline policies.
  - A new account no longer gets a copy of the default policy in
    `meta.policy`. `getPolicy()` reads the default policy from config at call
    time instead. Accounts that already have a `meta.policy` keep it.

## 10.2.0 - 2026-11-30

### Added
- Add `getPolicy()` and configurable policy defaults.

## 10.1.0 - 2026-11-07

### Added
- Support `telephone` as an account identifier alongside `email`. It is a
  unique field, so `get()` and `exists()` accept it and a duplicate is
  rejected the same way a duplicate email is. An account may carry either
  identifier or both. A lookup naming both is rejected: `get()` and `exists()`
  throw, because a proxy collection answers one field at a time and preferring
  one would return the wrong account to a caller whose two values disagree.
- Export `UNIQUE_FIELDS`, the account fields that identify an account on their
  own (`email`, `telephone`). Each has a proxy collection named
  `account-<field>`.

## 10.0.1 - 2026-11-07

### Changed
- Add module linting.

### Fixed
- Improve validation check to prohibit `null` values for optional parameters;
  only `undefined` is permitted for omission.
- Fix account updates that add/remove `email`.

## 10.0.0 - 2025-03-07

### Changed
- Update peer dependencies.
  - `@bedrock/core@6.3.0`.
  - **BREAKING**: `@bedrock/mongodb@11`.
    - Use MongoDB driver 6.x and update error names and details.
    - See changelog for details.
  - `@bedrock/validation@7.1.1`.
- Update dev dependencies.
- Update test dependencies.

## 9.1.1 - 2025-03-04

### Fixed
- Return passed `record` instead of resulting record from mongodb calls to
  enable using newer mongodb driver.
- Use `result.modifiedCount`, etc. to enable newer mongodb driver.
- Remove unused `background` option from mongodb index creation.

## 9.1.0 - 2024-10-15

### Changed
- Update dependencies.

## 9.0.0 - 2023-01-24

### Changed
- **BREAKING**: The database record and layout for this module has changed in
  ways that incompatible with any previous releases. Now the uniqueness
  constraint for account email addresses is enforced via a proxy collection
  and an internal transaction system. This enables the account collection (and
  the proxy collection) to be sharded.

### Removed
- **BREAKING**: The `patch` feature in the update API has been removed. Only
  overwrite w/sequence matching is permitted.

## 8.2.0 - 2022-12-11

### Added
- Add overwrite feature to `update`. Instead of using a
  JSON `patch`, the `account` and / or `meta` fields in
  an account record can be overwritten, provided that the
  sequence matches.

## 8.1.0 - 2022-12-11

### Added
- Add optional `explain` flag to `get()`.

## 8.0.0 - 2022-04-29

### Changed
- **BREAKING**: Update peer deps:
  - `@bedrock/core@6`
  - `@bedrock/mongodb@10`
  - `@bedrock/validation@7`.

## 7.0.0 - 2022-04-06

### Changed
- **BREAKING**: Rename package to `@bedrock/account`.
- **BREAKING**: Convert to module (ESM).
- **BREAKING**: Remove default export.
- **BREAKING**: Require node 14.x.

## 6.3.2 - 2022-03-24

### Fixed
- Fix `bedrock-mongodb` import.

## 6.3.1 - 2022-03-23

### Fixed
- Fix erroneous use of `exports`.

## 6.3.0 - 2022-03-23

### Changed
- Update peer deps:
  - `bedrock@4.5`.

## 6.2.0 - 2022-03-20

### Changed
- Update internals to use esm style and use `esm.js` to
  transpile to CommonJS.

## 6.1.0 - 2022-03-07

### Added
- Add option to pass `email` to `get()`.

## 6.0.0 - 2022-03-07

### Changed
- **BREAKING**: Remove deprecated `fields` option from `getAll`. Use
  `options.projection` instead.
- **BREAKING**: Update peer deps:
  - `bedrock@4.4`
  - `bedrock-validation@5.5`
  - `bedrock-mongodb@8.4`

### Removed
- **BREAKING**: Remove all usage of `bedrock-permission` including
  roles (e.g., `sysResourceRole`), `actor`, etc. All authz should
  be managed via HTTP (or other) APIs and technologies such as
  zcaps, meters, and oauth2.

## 5.0.0 - 2021-01-11

### Changed
- **BREAKING**: An email can have only one account linked to it.

## 4.2.0 - 2020-10-20

### Changed
- Update peer and test deps.
- Regenerate readme.

## 4.1.0 - 2020-07-07

### Changed
- Update peer deps, test deps and CI workflow.

### Fixed
- Fix usage of the MongoDB projection API.

## 4.0.0 - 2020-06-24

### Changed
- **BREAKING**: Remove dependency on bedrock-identity.
- **BREAKING**: Remove legacy callback APIs.

## 3.0.1 - 2020-06-18

### Fixed
- Fix validation of account data in the `update` API.

## 3.0.0 - 2020-06-09

### Changed
- **BREAKING**: Update `bedrock-mongodb` to ^7.0.0.
- Change mongo API calls to mongo driver 3.5.
- Parameter field to method find defaults to undefined.

### Added
- Find can take options.projections instead of fields.
- Find will throw if both options.projectsion & fields are defined.

## 2.2.0 - 2020-04-15

### Changed
- Setup CI and coverage workflow.

## 2.1.3 - 2019-11-13

### Changed
- Update dependencies.

## 2.1.2 - 2019-06-05

### Fixed
- Only disallow patching `id` on account, not other paths.

## 2.1.1 - 2019-02-11

### Changed
- Fixed error handling related to an invalid sequence on updates.
  See [issue #7](https://github.com/digitalbazaar/bedrock-account/issues/7).
- Added eslint-config-digitalbazaar to project with `.eslintrc.js` file.

## 2.1.0 - 2018-11-28

### Changed
- Use bedrock-validation@4.

## 2.0.0 - 2018-09-17

### Changed
- Use bedrock-validation 3.x.

## 1.0.0 - 2018-06-18

## 0.1.0 - 2018-05-08

### Added
- Added core files.

- See git history for changes.
