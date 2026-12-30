# Access

Who gets into the console and the API, what they may do there, and what each way in is guarded against. How to set sign-in up is in [People and roles](../docs/en/people.md) and [Company sign-in](../docs/en/sso/index.md). What a model key may use belongs to [requests.md](requests.md).

| Part | Code |
|---|---|
| Rights of each role | `Role.may` in `ix/src/core/core.blood` |
| Paths about signing in, and who may call them | `ix/src/access/api.blood` |
| Passwords, sessions, tokens, links | `ix/src/access` |
| OpenID Connect | `ix/src/access/oidc` |
| SCIM | `ix/src/access/scim` |
| Groups to roles and projects | `ix/src/access/rules.blood`, `ix/src/access/settling.blood` |
| Secrets that we keep for others | `ix/src/vault` |
| Audit log | `ix/src/store/audit.blood` |

## The first owner

A new installation belongs to nobody, and it may already be open to the internet. So the first owner needs a code that only the log and `ix setup` show. Each start replaces it, and it works once. The code is checked before the password is hashed: a stranger must not get us to do that work.

With `IX_OWNER_EMAIL` and the `IX_OIDC_` variables, the owner is whoever first signs in with that address. This sign-in provider has the ID `sso`, and the variables win over the console at every start.

- **One or two of the three `IX_OIDC_` variables:** the gateway does not start.
- **All three, but the provider cannot be saved,** for an issuer without HTTPS for example: the log says why, and the gateway runs with what was there before. Requests to models must not stop for that.
- **A wrong client secret** shows only when somebody signs in.

## Roles and rights

`Role.may` is the only table. The API checks each path against it, and `/api/state` tells the console what this person may do.

- **A new path in `manage` names its permission in its table.** One without a permission is open to everybody who has signed in, and its answer must then hold only what that person may see.
- **What a member may see is a condition in the query,** `Sight` in `ix/src/store/queries.blood`, not a filter on the page. A key out of sight does not exist for them: 404, not 403.
- **The last owner stays.** Neither the console nor a group nor the directory can demote or suspend them.
- **Members make as many keys as they like,** so a limit on one key would not hold them. Limits and access rules for members are set on the person and count for all their keys together.
- **When the owner keeps keys to admins,** a member can still turn a key off, but not on again and not loosen it. Otherwise they would undo what an admin has done.

## Secrets that we keep for others

Providers' keys, client secrets and webhook addresses have to be read again, so they are encrypted with AES-256-GCM. The encryption key lies outside the database. Each secret is bound to its row, `account:ID` for example, so it does not open in another one. It also carries a mark of the encryption key, because a lost key file and a damaged secret need different repairs.

Instead of a secret somebody can name a variable or a file that holds it, `env:NAME` or `file:/PATH`. Whoever names one also decides where its contents are sent, which leads to these rules:

| Rule | Otherwise |
|---|---|
| Only an owner may name a variable or a file, also when testing a provider | An admin sends everything the server keeps to an address of their own |
| Files only below `/run/secrets` or `IX_SECRETS_DIR`, after following links | Any file of the server can be sent out |
| Never a file in the data folder or `IX_SECRET_KEY_FILE`, even inside an allowed folder | Our database or encryption key is sent out as a provider's key |
| No variable whose name begins with `IX_` | Our own secrets are sent out |
| The refusal does not say whether a file outside those folders exists | It would answer questions about the server |

**A stored secret is not sent to a new address.** If the scheme, host or port of a provider changes, its accounts lose their keys, for owners too. Sending the key to one's own server would otherwise be a way to read it. The same holds for the issuer of a sign-in provider and the headers of a telemetry receiver, and for a new proxy in front of a provider without TLS. `ix apply` keeps the keys, because whoever runs it already works on the server, but its preview says that a secret goes to a new address.

Testing a provider that is not saved can reach into the company's network and leaves nothing else behind. So the test gets a line in the audit log: scheme, host and port, without the path, which can hold a secret.

## Passwords and links

- **Argon2id with 46 MiB and two passes.** At most two are checked at once, which also bounds the memory. The queue behind them holds 16 calls; the next one is told to come again.
- **Five tries are free, then 30 seconds, doubling up to 15 minutes.** A try is counted before it is checked. Counted after, a hundred at the same moment would all be free.
- **Nobody learns which addresses exist.** An unknown one takes just as long and gets the same answer. Unknown addresses share 512 counters, so inventing them fills no table.
- **A session alone cannot change how somebody signs in,** or a stolen session becomes a stolen account. Setting or removing a password and disconnecting a provider take the present password. Without one, or after a link from `ix login`, a sign-in within the last hour is enough. All other sessions end.
- **The last way to sign in stays.** Nobody can remove their own last one, and passwords or a provider cannot be turned off when no owner could sign in afterwards.
- **An invitation works once, within seven days, and only while its author may still invite that role.** A suspended admin's invitations stop with them. A new one to the same address replaces the old one, and deleting an API token closes those it has made.
- **`ix login` gives no link for somebody who is suspended.** It would be a way around the suspension.

## OpenID Connect

Sign-in uses the code flow with PKCE. In this section a provider is a sign-in provider. Its addresses come from its discovery document, read again when the last copy is a day old. If the provider does not answer then, the old addresses are used: providers move seldom and fail often.

### What stands in place of the signature

We do not check the signature of an ID token. [OpenID Connect Core, 3.1.3.7](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) lets the check of the server's certificate stand in for it when we fetch the token ourselves. With a provider on this computer that has no TLS, we trust the local connection instead. This holds only while three things stay true:

- **No token is accepted from a browser or a program.** Only a code is, and we redeem it ourselves.
- **An `https://` issuer may name only `https://` addresses.** OpenSSL checks their certificates as it does for providers of models. Plain HTTP is allowed only for `localhost`, `127.0.0.1` and `[::1]`, and only if the issuer uses it too.
- **The rest of the token is checked:** issuer, audience, expiry, `nonce` and `sub`. An `azp` has to name us, and an `iat` that can be read must not be in the future. Clocks may differ by two minutes.

The answer of `userinfo` counts only if its `sub` is the same as in the token. Otherwise somebody else's name and groups would come in.

### The way there and back

What we need when the browser comes back travels in an encrypted cookie. It is good for ten minutes, enough to find the phone with the second factor.

| Part | Guards against |
|---|---|
| `state` | An answer that was planted in a browser that never asked |
| `nonce` | A token from another sign-in |
| PKCE verifier | Somebody who catches the code |
| The provider's ID, and a callback address for each provider | Mix-up: the code of one provider redeemed at another. If the answer names an issuer in `iss`, that has to match too |
| Who pressed **Connect** | A page that sends your browser to `/auth/ID` and so connects its own account to yours |

The cookie is `SameSite=Lax`, because with `Strict` it would not come back from the provider's site. Nothing from the callback's address goes into the audit log except reasons from the standard: anybody can write there, and the log is kept for ever.

### Who is let in

`admit` in `ix/src/access/oidc/admit.blood` checks in this order:

1. The provider has to give an email address and confirm it, unless `trust_email` is on. If it left out groups that a rule needs, nobody gets in.
2. Do we know the issuer and `sub`? If not, the domain has to be allowed, and then we look for a person with this address.
3. What we found decides:

| Found | Decision |
|---|---|
| A suspended person | Refused |
| A person found by the address, who has another way to sign in | Refused, `account_exists` |
| A person who once came through this provider without being asked | Domain and groups are checked again. If either no longer lets them in, they are refused and their sessions end |
| Any other person | Let in |
| Nobody, but the address is the first owner's or has an invitation | Let in with that role |
| Nobody | A group's role, else the default role. Without either, a group that opens a project lets them in as a member. Otherwise refused |

- **A person is the issuer and `sub`, not the address.** An address can change and be given to somebody else.
- **An address alone opens only an account that has no other way in,** such as one the directory has just made. Otherwise a second provider that is easier to deceive would open it. Whoever has a way in connects the second one on their own page, and the address there has to be the same: the browser may be signed in at the provider as somebody else.
- **The domain is checked before the address is looked up.** Strangers get the same refusal whether somebody here has it or not.
- **Whoever was invited, came from the directory or is the first owner needs no group or default role to come back.** Somebody has already decided to let them in.

### What providers do differently

Real answers of each are in `tests/vectors/sign-in.json`. A new shape goes there first.

| Provider | Habit | Our answer |
|---|---|---|
| Google | A personal account can have a company's address and outlives the job | Without `hd`, only `gmail.com` addresses count as confirmed, unless `trust_email` is on |
| Google, GitLab.com, personal Microsoft accounts | Anybody can have one | Without a list of domains the default role alone lets nobody in. A group has to match a rule |
| Microsoft Entra | Leaves the groups out when there are more than 200 | Refused with `groups_missing` if the provider has group rules: guessing would give or take rights at random. Without rules the groups we saw last stay |
| Microsoft Entra | Confirms the address in `xms_edov` | Counts like `email_verified` |
| Microsoft Entra | `common` instead of a tenant in the issuer | Refused when it is entered: it stands for every organisation |
| Okta, Dex | Send groups only for the scope named like the claim | Asked for if the discovery document lists it. Many refuse a scope they do not know |
| Keycloak | Lists the scopes of all its applications together | After `invalid_scope` the message says what to change |
| Keycloak | Roles in `realm_access.roles` | The name is looked up whole first, then at each dot: `https://example.com/groups` has dots of its own |
| ZITADEL | Roles as an object | The names of its fields are the groups |
| Some | Take the client secret only in the body, though they list both ways | Asked again with the body. They check the secret first, so the code is still good |

A provider added in the console is off until a test sign-in has worked. One that nobody has tried could lock people out or let the wrong ones in. One from the variables or from `ix apply` is on at once, unless the setup file says otherwise.

## Groups to roles

Rules give a group a role or open a project to it. They are applied at each sign-in, with each change by the directory, and at once when a rule changes, to the groups that people brought last time.

- **The strongest role wins.** A role from a group goes with the group; a role given by hand stays until a group gives one.
- **Owners are touched only if a rule is about owners,** and never the last one. A rule for ordinary groups would otherwise take the owners away.
- **A project named in a rule belongs to its groups.** Whoever was added by hand is taken out. Projects without a rule are left alone.
- **Changes for thousands go in pieces,** see [database.md](database.md). Call `settle_everybody` after the transaction and before the answer.

## SCIM

The directory decides about name, address and whether somebody is active. Suspending somebody there closes sessions, keys and running answers here as in the console. Errors come in SCIM's own shape: the administrators read them in Okta or Entra and never see our console.

| Habit | Our answer in `ix/src/access/scim/change.blood` |
|---|---|
| Okta leaves out what it does not manage, even when it sends a whole person | What is missing stays as it is |
| Entra writes `Add`, `Replace` with a capital | Any case |
| Entra sends `"False"` as text, and wraps single values into a list or an object | Unwrapped |
| Entra removes members by naming them in the value | Only those go. By the standard a removal without a filter means everybody, and so it is read when no value comes |
| Entra wants no body after a change of a group | 204. Thousands of members would come back for each new one |
| Entra names a group in one place and numbers it in another | A rule matches the name or the number |
| Both send fields we do not keep | Passed over. An error would stop the whole directory |
| Many use the address as `userName` and send no other | It is taken from there |

Filters know `eq` and `and`. Anything else is an error, because a guess would hand out the wrong people.

**When the directory takes over a person who is here already, their old ways in close.** Until then anybody could have come in under that address, such as the admin who wrote the invitation, and would now inherit the role from the directory. So the password and all sessions go. If there was a password, the person's keys are turned off, and they turn on again those they know. One case waits: if this is an owner whose password is the last way any owner can sign in, nothing is taken over yet. Password, sessions and keys stay, or nobody could let them in again.

**The token of the directory lies in another system and outlives its maker.** So it cannot do two things. It lifts only suspensions that it has set itself, and it does not change the address of an owner or admin, because whoever has the address can sign in as them.

Deleting somebody frees the address and removes keys, sessions and memberships. The row stays, because requests and the audit log point to it.

## Sessions and tokens

| | Session | API token `ixa_…` | SCIM token |
|---|---|---|---|
| Opens | The console and its API | The API, not models | `/scim/v2` and nothing else |
| Ends | After 30 days without use, 90 in any case | At its date, when deleted, or when its maker is suspended or gone | At its date, or when deleted |
| In the database | SHA-256 | SHA-256 and the last four characters | The same |

- **Signing in always makes a new session.** A secret that was in the browser before could be known to somebody else.
- **With HTTPS the cookie is `__Host-ix_session`.** A neighbouring subdomain could plant the plain name `ix_session`, so that one counts only without HTTPS. It is HTTPS if the installation's address or the trusted proxy says so: a proxy that forgets to say it must not cost the cookie its protection.
- **A changing call without `Authorization` needs our `Origin`,** and a body has to be `application/json`. Other sites can make a browser send the cookie along, but not both of these. No browser sends a token by itself, so calls with one are exempt.
- **A wrong token never falls back to the cookie.** `Access.who` looks at the cookie only if there is no `Authorization`, or the call would run as somebody else. Calls about one's own session, such as `GET /api/session`, read the cookie themselves.
- **An API token can do no more than its own role and no more than its maker may now.** A viewer token stays one when an owner has made it, and it stops when they are suspended.
- **Only a person can make a token.** One made by a stolen token would survive its deletion.
- **A SCIM token goes on without its maker,** or the directory could not remove that very person. The overview asks the owners to replace it.

## Audit log

A change and its line are one transaction, so neither exists without the other. `ix.store.Diff` collects what was and what is. It never gets a secret: for those the line says only that it was replaced or erased.

Sign-ins, failed sign-ins, copied secrets, tests of an address and each look at a recorded text are written too. A failed sign-in of somebody unknown is left out if the last 50 lines already hold five of the past minute: any stranger can cause them, and the log is kept for ever.

Three changes leave no line, because they give nobody any right:

- which programs somebody chooses for a connection line;
- which programs a connected computer reports as set up;
- what somebody hides on their own overview.

## Checks

`blood test ix/src/access` plays whole sign-ins against made-up providers and directories. After a new path run `blood test ix/src/manage` too: it knocks on every one as an owner, a member and a stranger, and fails for a path it does not know.
