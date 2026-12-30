---
title: Sign in with Google
description: Set up Google step by step, with groups
keywords: sso oidc google workspace gmail login groups
---

# Sign in with Google

You need access to a project in Google Cloud.

1. **Open Google Auth Platform.** If your company has Google Workspace, set the user type to [Internal](https://support.google.com/cloud/answer/15549945). Then only its people can sign in.
2. **[Create a client](https://support.google.com/cloud/answer/15549257)** of the type Web application. Under Authorized redirect URIs, enter `https://ix.example.com/auth/google/callback`. Google accepts only HTTPS there, except for localhost.
3. **Copy the client ID and the secret.** Google shows the secret only once.
4. **[Go back to Intersection](https://ix.example.com/#settings/sign-in),** press **Add connection** and choose Google. The issuer is `https://accounts.google.com`. Enter the client ID and the secret, and press **Continue**.
5. **Choose a role** for **Everyone else**, because Google sends no groups. Until you do, everybody is refused.
6. **Press Test sign-in,** look at the role you would get, and turn the switch on.

> [!WARNING]
> With the user type External, anybody with a Google account can try to sign in once the application is published. Until then its status is Testing, and [only the test users you list](https://support.google.com/cloud/answer/15549945) get in, 100 at most. Enter your domains in **Addresses at** before you turn it on. Without them nobody gets a role from **Everyone else**.

## Groups {#groups}

Google does not send groups when a person signs in. Set roles by hand in People, or give everybody the role of **Everyone else**.
