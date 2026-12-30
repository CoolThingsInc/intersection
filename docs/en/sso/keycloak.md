---
title: Sign in with Keycloak
description: Set up Keycloak step by step, with groups
keywords: sso oidc keycloak red hat realm login groups
---

# Sign in with Keycloak

1. **Create a client** in your realm: type OpenID Connect, with Client authentication on and Standard flow on.
2. **Under Valid redirect URIs,** enter `https://ix.example.com/auth/keycloak/callback`.
3. **Copy the secret** from the Credentials tab.
4. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose Keycloak. The issuer is `https://keycloak.example.com/realms/REALM`, with the name of your realm in place of `REALM`. Enter the client ID and the secret, and press **Continue**.
5. **Choose the roles** under Groups: one for **Everyone else**, or one for each group. Until you do, everybody is refused.
6. **Press Test sign-in,** look at the role you would get, and turn the switch on.

If the test says that the address is not confirmed, set Email verified on the user in Keycloak, or [trust all its addresses](index.md#email).

## Groups {#groups}

Keycloak does not send groups until you tell it to. In the client's own scope, add a mapper of the type Group Membership. Name the claim `groups`, and turn off Full group path, or the group will arrive as `/llm-admins` with a slash in front.

## Keycloak with its own certificate {#ca}

If it uses a certificate from your company's authority, give Intersection that authority's certificate in `IX_CA_FILE`. [Security](../security.md#ca)
