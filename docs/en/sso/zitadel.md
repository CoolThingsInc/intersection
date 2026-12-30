---
title: Sign in with ZITADEL
description: Set up ZITADEL step by step, with groups
keywords: sso oidc zitadel  login groups
---

# Sign in with ZITADEL

1. **Create an application** in your project: type Web, method [Basic](https://zitadel.com/docs/guides/integrate/login/oidc/login-users). You get a client ID and a secret.
2. **Add the redirect URI** `https://ix.example.com/auth/zitadel/callback`.
3. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose ZITADEL. The issuer is the address of your ZITADEL, for example `https://acme.zitadel.cloud`. Enter the client ID and the secret, and press **Continue**.
4. **Choose the roles** under Groups: one for **Everyone else**, or one for each group. Until you do, everybody is refused.
5. **Press Test sign-in,** look at the role you would get, and turn the switch on.

## Roles instead of groups {#groups}

ZITADEL has roles in a project, and they serve as groups here.

1. In the project, create roles such as `llm-admins`. Give them to people under **Role Assignments**.
2. In the project's settings, turn on [Return user roles during authentication](https://zitadel.com/docs/guides/integrate/retrieve-user-roles).
3. In Intersection, open **More** and enter `urn:zitadel:iam:org:project:roles` in **Field with the groups**.
4. [Add rules](index.md#groups) with the names of the roles.

With **Only authorized users can authenticate** in the same settings, ZITADEL itself refuses everybody without a role. They read only "Unknown error occurred" there.

## Several organizations {#organization}

To let in the people of one organization and show them its own sign-in page, open **More** and enter this under **Scopes**, with the [ID of the organization](https://zitadel.com/docs/apis/openidoauth/scopes) at the end:

```text
openid profile email urn:zitadel:iam:org:id:123456789012345678
```
