---
title: Sign in with authentik
description: Set up authentik step by step, with groups
keywords: sso oidc authentik  login groups
---

# Sign in with authentik

1. **[Create an application](https://docs.goauthentik.io/add-secure-apps/applications/manage_apps/)** together with a provider of the type OAuth2/OpenID.
2. **As the redirect URI,** enter `https://ix.example.com/auth/authentik/callback`.
3. **Copy the client ID and the secret.**
4. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose Authentik. The issuer is `https://authentik.example.com/application/o/intersection/`, with the slash at the end. `intersection` is the application's slug. Enter the client ID and the secret, and press **Continue**.
5. **Turn on Trust its addresses,** if people cannot change their own address in your authentik. Since version 2025.10 it [reports every address as not confirmed](https://docs.goauthentik.io/releases/2025.10/).
6. **Choose the roles** under Groups: one for **Everyone else**, or one for each group. Until you do, everybody is refused.
7. **Press Test sign-in,** look at the role you would get, and turn the switch on.

## Groups {#groups}

authentik sends them by itself, as [part of the profile](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/). You only have to [add rules](index.md#groups) with their names.
