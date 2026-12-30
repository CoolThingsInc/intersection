---
title: Sign in with Okta
description: Set up Okta step by step, with groups
keywords: sso oidc okta  login groups
---

# Sign in with Okta

You need to be an Okta administrator.

1. **[Create an app integration](https://help.okta.com/oie/en-us/content/topics/apps/apps_app_integration_wizard_oidc.htm)**: OIDC, then Web Application.
2. **Under Sign-in redirect URIs,** enter `https://ix.example.com/auth/okta/callback`.
3. **Under Assignments,** choose who may use it.
4. **Copy the client ID and the secret.**
5. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose Okta. The issuer is your Okta address, `https://acme.okta.com`. Enter the client ID and the secret, and press **Continue**.
6. **Choose the roles** under Groups: one for **Everyone else**, or one for each group. Until you do, everybody is refused.
7. **Press Test sign-in,** look at the role you would get, and turn the switch on.

## Groups {#groups}

[Add a groups claim](https://developer.okta.com/docs/guides/customize-tokens-groups-claim/main/) to the application, name it `groups`, and choose which groups to send. A filter such as "starts with `llm-`" keeps the rest out.

## People come and go by themselves {#scim}

Okta can also create and suspend people here: [SCIM](../people.md#scim). For an OpenID Connect application it offers that [only if you created it in the Okta Integration Wizard](https://help.okta.com/en-us/content/topics/apps/apps_app_integration_wizard_scim.htm), not in the Classic experience.
