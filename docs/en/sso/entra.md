---
title: Sign in with Microsoft Entra
description: Set up Microsoft Entra step by step, with groups
keywords: sso oidc entra azure ad microsoft 365 login groups
---

# Sign in with Microsoft Entra

You need the right to register applications in your tenant.

1. **[Register an application](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)** under Entra ID, App registrations, New registration. Under Supported account types, choose Single tenant only.
2. **Add a redirect URI** of the type Web: `https://ix.example.com/auth/microsoft-entra/callback`.
3. **Create a secret** under [Certificates & secrets](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials), Client secrets. Copy its value, not its ID. Write down when it expires: on that day nobody will be able to sign in.
4. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose Microsoft Entra. The issuer is `https://login.microsoftonline.com/TENANT_ID/v2.0`, with your directory's ID in place of `TENANT_ID`. The client ID is the application's ID. Enter the secret too, and press **Continue**.
5. **Turn on Trust its addresses.** Entra does not say whether an address is confirmed. In a directory of your own this is safe. Do not do it with an application open to other directories.
6. **Choose the roles** under Groups: one for **Everyone else**, or one for each group. Until you do, everybody is refused.
7. **Press Test sign-in,** look at the role you would get, and turn the switch on.

## Groups {#groups}

In the application, under Token configuration, [add a groups claim](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims). Choose Groups assigned to the application.

Entra sends the IDs of groups, not their names. Copy the Object ID of the group into the [rule](index.md#groups).

If a person is in more than 200 groups, Entra leaves the list out. That is why it is better to send only the assigned ones.
