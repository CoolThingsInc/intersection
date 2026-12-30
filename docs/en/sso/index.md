---
title: Sign in with your company account
menu: Company sign-in
description: OpenID Connect in general, and which groups get which role
keywords: sso single sign-on oidc openid connect saml login identity provider groups role domain password
---

# Sign in with your company account

Intersection signs people in through any provider that speaks OpenID Connect. SAML is not supported, but the systems that offer it usually offer OpenID Connect too.

Step by step for [Google](google.md), [Microsoft Entra](entra.md), [Okta](okta.md), [Keycloak](keycloak.md), [ZITADEL](zitadel.md) and [authentik](authentik.md). For anything else:

1. **In [Settings, Sign-in](https://ix.example.com/#settings/sign-in), press Add connection and choose your service.** Copy the redirect address it shows. It looks like `https://ix.example.com/auth/okta/callback`.
2. **At your provider, register a web application** with that redirect address. You get a client ID and a client secret.
3. **Back in Intersection, enter** the issuer, the client ID and the secret, and press **Continue**. The issuer is the address in front of `/.well-known/openid-configuration`.
4. **Say who gets which role.** Under Groups, choose a role for **Everyone else** or add your groups. Until you do, everybody is refused, and so is the test.
5. **Press Test sign-in.** It goes through a real sign-in and shows what the provider sent and which role you would get.
6. **Turn it on** with the switch at the top. It stays locked until a test has worked.

Then connect it to your own account: open [your page in the console](https://ix.example.com/#me) and press **Connect** under How you sign in. Everybody who has a password here does the same, because a second way to sign in can be added only from there. After that you can turn passwords off.

You can remove a password or a connected sign-in on the same page. That takes your password and signs you out everywhere else. The last way to sign in always stays.

People who come through your company have no password here, so once you close their account there, they cannot sign in here again. **Their keys go on working,** and so does a console they have open, unless your directory reports it over [SCIM](../people.md#scim). Without SCIM, suspend them in [People](https://ix.example.com/#people) as well. If it is urgent, do that at once in any case, and check in [Requests](https://ix.example.com/#requests) that their keys are refused, with [`owner_suspended`](../errors/owner_suspended.md).

The server needs to reach the provider. The provider does not need to reach the server: only the person's browser goes back to the redirect address, so an installation inside your network works.

## Who may come in {#who}

Limit it to your domains, such as `example.com`, in **Addresses at**, or require a group. This matters most with Google, where anybody can have an account. The domains count for people you invite, too: somebody from another domain uses the invitation link and sets a password.

A new person gets the role of **Everyone else**. If that says **Is refused**, only people in a group with a rule get in. If you change it later, people who are here already keep their role.

## Groups {#groups}

A rule gives everyone in a group a role or opens a project to them:

| Group | Gets |
|---|---|
| `llm-admins` | The role Admin |
| `support-team` | Project `support` |

If several rules give a role, the highest one wins. If you change a rule, it takes effect at once for everybody in the group. If a person joins or leaves a group, it takes effect the next time they sign in, or without waiting with [SCIM](../people.md#scim).

A project that a rule opens is for its groups alone. People you added to it by hand lose it.

If you delete the last rule for a project, or the whole connection, the people in that project stay in it. From then on you choose them by hand on the project's page, so take out whoever should not be there.

The claim that lists the groups is usually called `groups`. You can change the name under **More**, **Field with the groups**.

Some providers, such as Okta and Dex, send the groups only when they are asked for the scope with the same name. If your provider offers it, Intersection asks for it by itself. If you enter your own list under **Scopes**, put it on that list. The test tells you when it is missing.

## The address is not confirmed {#email}

Intersection lets in only people whose email address the provider confirms. Some providers never say so, and the test will tell you. If your provider is run by your own company and people cannot enter any address they like, turn on **Trust its addresses**.

## Without a browser {#env}

For an installation nobody clicks through, set the first sign-in with variables:

```sh
IX_OWNER_EMAIL=alice@example.com
IX_OIDC_ISSUER=https://acme.okta.com
IX_OIDC_CLIENT_ID=…
IX_OIDC_CLIENT_SECRET=…
```

Whoever signs in first with that address becomes the owner. The redirect address to register is `https://ix.example.com/auth/sso/callback`. At every start these variables win over what the console says about this connection.
