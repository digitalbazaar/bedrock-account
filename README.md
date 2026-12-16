# bedrock-account
User accounts for Bedrock Applications

## Account policy

Policies are configured under `config.account.policyManagement`:

```js
config.account.policyManagement = {
  // policy ID => policy definition; `id` must equal its key
  policyDefinitions: {
    'urn:uuid:<free uuid>': {
      id: 'urn:uuid:<free uuid>', name: 'Free', policy: {/* ... */}
    },
    'urn:uuid:<legacy uuid>': {
      id: 'urn:uuid:<legacy uuid>', name: 'Legacy', policy: {/* ... */}
    }
  },
  defaultPolicies: {
    // policy ID for accounts with no assigned policy or no matching email
    default: 'urn:uuid:<free uuid>',
    // accounts created before `createdBefore` (Unix ms) get this policy
    legacy: {createdBefore: undefined, policyId: undefined}
  },
  policyAssignments: {
    // tested in order against the full email, ignoring case; first match wins
    emailPatterns: [
      {pattern: '@example\\.com$', policyId: 'urn:uuid:<legacy uuid>'}
    ],
    // account ID => policy, merged on top of the account's policy (shallow)
    accounts: {}
  }
};
```

Each definition's `id` is a `urn:uuid:` and `name` is a label. An account
stores its policy's ID in `meta.policy.id`, so a change to a definition
applies to every account assigned to it. Policy assignment is off while
`policyDefinitions` is empty. Every policy ID the config names must be
defined, and `defaultPolicies.default` is required once any policy is defined.
The config is checked at startup.

`getPolicy({id, record})` takes either an account ID or a fetched
record and returns a copy of the account's policy:

1. When `meta.policy` has an `id` and policies are defined, the policy with
   that ID, with the other properties of `meta.policy` merged on top
   (shallow).
2. When `meta.policy` has no `id`, `meta.policy` as is.
3. Otherwise, for an account created before
   `defaultPolicies.legacy.createdBefore`, the policy named by
   `defaultPolicies.legacy.policyId`.
4. Otherwise the policy named by `defaultPolicies.default`, or `{}` if it is
   unset.

Any `policyAssignments.accounts` entry for the account is merged on top,
shallowly.

- `selectPolicyId({account, meta, verifiedEmail})` returns the policy ID for an
  account without reading or writing anything: the legacy policy for an
  account created before the cutoff, otherwise the first matching
  `emailPatterns` entry, otherwise `defaultPolicies.default`. Emails are
  matched only when the caller passes the email it verified as
  `verifiedEmail`. If that is not the account's current email, a
  `NotAllowedError` is thrown.
- `assignPolicy({id, verifiedEmail})` stores the selected ID as
  `meta.policy.id` on an account with no `meta.policy`. An existing
  `meta.policy` is never changed by it, so a later email change does not
  change the policy. Because the legacy cutoff is applied when the policy is
  assigned, moving the cutoff later does not move accounts that already have
  a stored policy.

## API Reference
## Modules

<dl>
<dt><a href="#module_bedrock-account">bedrock-account</a></dt>
<dd></dd>
</dl>

## Typedefs

<dl>
<dt><a href="#ExplainObject">ExplainObject</a> : <code>object</code></dt>
<dd><p>An object containing information on the query plan.</p>
</dd>
<dt><a href="#ExplainObject">ExplainObject</a> : <code>object</code></dt>
<dd><p>An object containing information on the query plan.</p>
</dd>
<dt><a href="#ExplainObject">ExplainObject</a> : <code>object</code></dt>
<dd><p>An object containing information on the query plan.</p>
</dd>
</dl>

<a name="module_bedrock-account"></a>

## bedrock-account

* [bedrock-account](#module_bedrock-account)
    * [.insert(options)](#module_bedrock-account.insert) ⇒ <code>Promise</code>
    * [.exists(options)](#module_bedrock-account.exists) ⇒ <code>Promise</code>
    * [.get(options)](#module_bedrock-account.get) ⇒ <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject)
    * [.getPolicy(options)](#module_bedrock-account.getPolicy) ⇒ <code>Promise.&lt;object&gt;</code>
    * [.selectPolicyId(options)](#module_bedrock-account.selectPolicyId) ⇒ <code>string</code>
    * [.assignPolicy(options)](#module_bedrock-account.assignPolicy) ⇒ <code>Promise.&lt;object&gt;</code>
    * [.getAll(options)](#module_bedrock-account.getAll) ⇒ <code>Promise</code>
    * [.update(options)](#module_bedrock-account.update) ⇒ <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject)
    * [.setStatus(options)](#module_bedrock-account.setStatus) ⇒ <code>Promise</code>

<a name="module_bedrock-account.insert"></a>

### bedrock-account.insert(options) ⇒ <code>Promise</code>
Inserts a new account. The account must contain `id`.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> - Resolves to the database account record.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| options.account | <code>object</code> | The account containing at least the   minimum required data. |
| [options.meta] | <code>object</code> | The meta information to include. |

<a name="module_bedrock-account.exists"></a>

### bedrock-account.exists(options) ⇒ <code>Promise</code>
Check for the existence of an account. Naming both an email and a telephone
number throws; a lookup can only resolve one unique field at a time.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> - Resolves to a boolean indicating account existence.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| [options.id] | <code>string</code> |  | The ID of the account to check. |
| [options.email] | <code>string</code> |  | The email address for the account. |
| [options.telephone] | <code>string</code> |  | The telephone number for the account. |
| [options.status] | <code>string</code> | <code>&quot;active&quot;</code> | The status to check for   (options: 'active', deleted'). |

<a name="module_bedrock-account.get"></a>

### bedrock-account.get(options) ⇒ <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject)
Retrieves an account by ID, email, or telephone number. Naming both an email
and a telephone number throws; a lookup only supports using a single unique
field at a time.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject) - - Returns a Promise that resolves to
  the account record (`{account, meta}`) or an ExplainObject if
  `explain=true`.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| [options.id] | <code>string</code> |  | The ID of the account to retrieve. |
| [options.email] | <code>string</code> |  | The email of the account to retrieve. |
| [options.telephone] | <code>string</code> |  | The telephone number of the account to   retrieve. |
| [options.explain] | <code>boolean</code> | <code>false</code> | An optional explain boolean. |

<a name="module_bedrock-account.getPolicy"></a>

### bedrock-account.getPolicy(options) ⇒ <code>Promise.&lt;object&gt;</code>
Gets an account's policy, which might be dynamically computed from
what is stored and / or configuration rules. A `meta.policy` with an `id`
gives the definition with that ID, with the rest of `meta.policy` merged
on top (shallow). A `meta.policy` without an `id` is used as is. With no
`meta.policy`, the `defaultPolicies.legacy` cutoff applies, then
`defaultPolicies.default`. Any `policyAssignments.accounts` entry is merged
on top.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise.&lt;object&gt;</code> - A copy of the account policy.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| [options.id] | <code>string</code> | The account ID. |
| [options.record] | <code>object</code> | An already fetched account record. |

<a name="module_bedrock-account.selectPolicyId"></a>

### bedrock-account.selectPolicyId(options) ⇒ <code>string</code>
Selects a policy ID for an account: the legacy policy for an account
created before the `defaultPolicies.legacy` cutoff, otherwise the first
matching `emailPatterns` entry, otherwise the default. Emails are matched
only if `verifiedEmail` is given. Does not read or write the account.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>string</code> - The policy ID.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| options.account | <code>object</code> | The account. |
| options.meta | <code>object</code> | The account's meta. |
| [options.verifiedEmail] | <code>string</code> | The email address that the caller   has verified, e.g., during authentication. A `NotAllowedError` is thrown   if it is needed and is not the account's current email. |

<a name="module_bedrock-account.assignPolicy"></a>

### bedrock-account.assignPolicy(options) ⇒ <code>Promise.&lt;object&gt;</code>
Selects the account policy ID for the account associated with `id` (using
`selectPolicyId()`) and stores it in that account's record, unless the
account already has a `meta.policy` (with or without an `id`).

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise.&lt;object&gt;</code> - `{policyId, assigned}`; `policyId` is undefined
  for an existing `meta.policy` without an `id`; note that it is possible
  for `assigned` to be `false` but for another concurrent process to
  have assigned a policy ID to the account while this function executed.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| options.id | <code>string</code> | The account ID. |
| [options.verifiedEmail] | <code>string</code> | Passed to `selectPolicyId()`; if   it throws because the account's email has changed, nothing is stored. |

<a name="module_bedrock-account.getAll"></a>

### bedrock-account.getAll(options) ⇒ <code>Promise</code>
Retrieves all accounts matching the given query.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> - Resolves to the records that matched the query.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| [options.query] | <code>object</code> | <code>{}</code> | The query to use. |
| [options.options] | <code>object</code> | <code>{}</code> | The options (eg: 'sort', 'limit'). |
| [options._allowPending] | <code>boolean</code> | <code>false</code> | For internal use only;   allows finding records that are in the process of being created. |

<a name="module_bedrock-account.update"></a>

### bedrock-account.update(options) ⇒ <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject)
Updates an account by overwriting it with new `account` and / or `meta`
information. In both cases, the expected `sequence` must match the existing
account, but if `meta` is being overwritten, `sequence` can be omitted and
the value from `meta.sequence` will be used. Every update increments the
account's `meta.sequence` by one.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> \| [<code>ExplainObject</code>](#ExplainObject) - - Returns a Promise that resolves to
  `true` if the update succeeds or an ExplainObject if `explain=true`.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| [options.account] | <code>object</code> |  | The new account information to use. |
| [options.id] | <code>string</code> | <code>&quot;account?.id&quot;</code> | The ID of the account to update. |
| [options.meta] | <code>object</code> |  | The new meta information to use. |
| [options.sequence] | <code>number</code> |  | The sequence number that must match the   current record prior to the update if given; can be omitted if `meta` is   given and has, instead, the new `sequence` number (which must be one more   than the existing `sequence` number). |

<a name="module_bedrock-account.setStatus"></a>

### bedrock-account.setStatus(options) ⇒ <code>Promise</code>
Sets an account's status.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise</code> - Resolves once the operation completes.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| options.id | <code>string</code> | The account ID. |
| options.status | <code>string</code> | The status. |

<a name="ExplainObject"></a>

## ExplainObject : <code>object</code>
An object containing information on the query plan.

**Kind**: global typedef  
<a name="ExplainObject"></a>

## ExplainObject : <code>object</code>
An object containing information on the query plan.

**Kind**: global typedef  
<a name="ExplainObject"></a>

## ExplainObject : <code>object</code>
An object containing information on the query plan.

**Kind**: global typedef  
