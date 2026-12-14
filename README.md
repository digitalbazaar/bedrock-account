# bedrock-account
User accounts for Bedrock Applications

## Account policy

`getPolicy({id, record})` takes either an account ID or a fetched
record and returns a copy of the account's policy:

1. An explicit `meta.policy` wins.
2. Otherwise, for an account created before
   `config.account.policyDefaults.legacy.createdBefore`, the legacy policy
   (`policyDefaults.legacy.policy`). The cutoff is checked whenever the
   policy is read, ahead of any assigned policy.
3. Otherwise, when `config.account.policies` is set and the account has a
   `meta.policyId`, the policy with that ID.
4. Otherwise the configured default (`policyDefaults.default`), or `{}` if it
   is unset.

Any `config.account.policyOverrides` entry for the account (account ID =>
policy) is merged on top, shallowly.

### Policies

`config.account.policies` is a list of `{id, name, policy}`, where `id` is a
`urn:uuid:` and `name` is a label. An account stores only its policy's ID,
so a change to a policy in config applies to every account assigned to it.
Policies are off while `policies` is undefined.

`config.account.policyAssignment` chooses the policy an account is assigned:

```js
config.account.policyAssignment = {
  // policy ID for accounts that match no pattern
  default: 'urn:uuid:<free policy uuid>',
  // tested in order against the full email, ignoring case; first match wins
  emailPatterns: [
    {pattern: '@example\\.com$', policy: 'urn:uuid:<legacy policy uuid>'}
  ]
};
```

- `selectPolicyId({account, matchEmail})` returns the policy ID for an
  account without reading or writing anything. With `matchEmail: false`, it
  returns the default.
- `assignPolicy({id, matchEmail})` stores the selected ID in `meta.policyId`
  on an account that has none. An assigned policy is never changed by it, so
  a later email change does not change the policy.
- `assignPolicies()` assigns a policy to every account that has none, for a
  one-time migration. When the legacy cutoff is set, it skips accounts
  created at or after it that have never completed a login
  (no `meta.firstAuthenticated`), because their email has not been proven;
  they are assigned at their first login instead. It lists the skipped
  accounts, and the accounts that have an explicit `meta.policy`, which
  keeps winning over the assigned policy.

The policy config is checked at startup. `policyDefaults.default` cannot be
set together with `policies`, because its copy is stored in each new
account's `meta.policy` and would win over the assigned policy.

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
    * [.assignPolicies()](#module_bedrock-account.assignPolicies) ⇒ <code>Promise.&lt;object&gt;</code>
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
what is stored and / or configuration rules. A stored `meta.policy` wins.
Otherwise, an account created before `policyDefaults.legacy.createdBefore`
gets `policyDefaults.legacy.policy`. Otherwise, when `policies` is
configured and the account has a `meta.policyId`, the policy with that ID
is used. Otherwise the default policy from `policyDefaults` is used. Any
`policyOverrides` entry for the account is merged on top (shallow).

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise.&lt;object&gt;</code> - A copy of the account policy.  

| Param | Type | Description |
| --- | --- | --- |
| options | <code>object</code> | The options to use. |
| [options.id] | <code>string</code> | The account ID. |
| [options.record] | <code>object</code> | An already fetched account record. |

<a name="module_bedrock-account.selectPolicyId"></a>

### bedrock-account.selectPolicyId(options) ⇒ <code>string</code>
Selects the policy for an account from the configured `policyAssignment`:
the policy of the first `emailPatterns` entry that matches the account's
email, or the default policy. Accounts without an email, and calls with
`matchEmail` set to `false`, get the default policy. Nothing is read or
written.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>string</code> - The policy ID.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| options.account | <code>object</code> |  | The account. |
| [options.matchEmail] | <code>boolean</code> | <code>true</code> | Whether the account's email   may select a policy; pass `false` when the email has not been proven. |

<a name="module_bedrock-account.assignPolicy"></a>

### bedrock-account.assignPolicy(options) ⇒ <code>Promise.&lt;object&gt;</code>
Assigns a policy to an account that has none, using `selectPolicyId()`,
and stores its ID in `meta.policyId`. An account that already has a policy
ID keeps it; a repeat or concurrent call does not change it.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise.&lt;object&gt;</code> - Resolves to `{policyId, assigned}`, where
  `assigned` is `true` only if this call stored the policy ID.  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| options | <code>object</code> |  | The options to use. |
| options.id | <code>string</code> |  | The account ID. |
| [options.matchEmail] | <code>boolean</code> | <code>true</code> | Passed to `selectPolicyId()`. |

<a name="module_bedrock-account.assignPolicies"></a>

### bedrock-account.assignPolicies() ⇒ <code>Promise.&lt;object&gt;</code>
Assigns a policy to every account that has none, for a one-time migration
when policies are turned on. Each account is assigned with
`assignPolicy()`, so running it again, or while accounts log in, is safe.
When `policyDefaults.legacy.createdBefore` is set, an account created at or
after it that has never completed a login (no `meta.firstAuthenticated`)
is skipped, because its email has not been proven; it is assigned at its
first login instead. Also reports the accounts that have an explicit
`meta.policy`, which keeps winning over the assigned policy.

**Kind**: static method of [<code>bedrock-account</code>](#module_bedrock-account)  
**Returns**: <code>Promise.&lt;object&gt;</code> - Resolves to `{assigned, skipped,
  explicitPolicy}`, where `assigned` maps a policy ID to the number of
  accounts this call assigned to it, `skipped` lists the IDs of accounts
  skipped because they have not logged in since the cutoff, and
  `explicitPolicy` lists the IDs of accounts with an explicit
  `meta.policy`.  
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
the value from `meta.sequence` will be used.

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
