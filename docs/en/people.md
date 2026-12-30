---
title: People and roles
description: Who can do what, how people join and how they leave
keywords: roles owner admin member viewer invite scim provisioning offboarding suspend password lost login audit log api token
---

# People and roles

## Roles {#roles}

| | Owner | Admin | Member | Viewer |
|---|---|---|---|---|
| Create keys and connect computers for themselves | Yes | Yes | Yes | |
| See everyone's keys, spending and requests | Yes | Yes | Only their own | Yes |
| Manage all keys, limits and projects | Yes | Yes | | |
| Manage providers, aliases and prices | Yes | Yes | | |
| Invite, suspend, change roles | Yes | Except owners | | |
| Manage notifications and telemetry | Yes | Except sending recorded text | | |
| Sign-in, API tokens, storage, backups | Yes | | | |
| Record a key's text and read it | Yes | | | |

Most people are members. Give your accountant the viewer role. The last owner cannot be suspended or made anything else.

All keys of a member can share [one monthly limit](limits.md#kinds). It belongs to the person, however many keys they make. So does [what they may use](keys.md#rules): only some providers, accounts and models. An owner sets both for all members in [Settings, Members](https://ix.example.com/#settings/members), and an owner or admin sets something else for one person on their page. Members cannot change either for themselves.

## Let someone in {#invite}

- **Through your company's sign-in.** The best way for a team: people come by themselves, and whoever leaves the company can no longer sign in. Without SCIM you [stop their keys](#leave) yourself. [Set it up](sso/index.md)
- **By invitation.** In [People](https://ix.example.com/#people), enter an email address and choose a role. You get a link that works for seven days. Send it yourself, because Intersection does not send email.

![The list of people: an open invitation, and for everybody the role, this month’s spend, the limit and when they were last here](../screens/people.webp)

## Someone leaves {#leave}

Suspend them in [People](https://ix.example.com/#people). Within a second they are signed out, their keys are refused and their running answers are cut. Their spending stays in the reports.

Before you do, check that no bot runs on their key. It would stop as well.

With SCIM you do nothing: suspend the person in Okta or Entra, and the same happens here.

## SCIM {#scim}

Your directory can create, change and suspend people here by itself. In [Settings, Sign-in](https://ix.example.com/#settings/sign-in), under **People from a directory**, press **Set up**. Enter the two things it shows in your directory:

- **Address:** `https://ix.example.com/scim/v2`
- **Token:** it is shown once

Users and groups come over, and groups follow the same [rules](sso/index.md#groups) as at sign-in. We test with Okta and Microsoft Entra. Entra sends changes about [every 40 minutes](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups), so if someone must stop now, suspend them here too.

Somebody who is here already comes under the directory by their email address. Their password and their open sessions stop working at that moment, so set up [your company's sign-in](sso/index.md) before you connect the directory.

**People who had a password also find their model keys switched off.** Until then an invitation was enough to use their address, so the directory cannot tell who made those keys. The person signs in through your company and switches on the keys they know, under [Keys](https://ix.example.com/#keys). An admin can do it for them. People who have always come through your company keep their keys and notice nothing.

Your directory decides about names, addresses and who may come in, with two exceptions:

- **It cannot lift a suspension that you set here.** You do that in [People](https://ix.example.com/#people).
- **It cannot give an owner or an admin another email address,** because whoever has the address can sign in as them. Take the role away first and give it back afterwards.

Your directory has to be able to reach this address. If Intersection is open only inside your network, cloud directories cannot. Without SCIM, a person removed from the directory can no longer sign in, but their keys work until you suspend them here.

## Nobody can sign in {#locked-out}

If your sign-in provider is down or an owner has forgotten the password, make a one-time link on the server:

```sh
docker exec intersection ix login alice@example.com
```

## API tokens {#tokens}

For scripts and Terraform, an owner creates a token in [Settings](https://ix.example.com/#settings/tokens). It starts with `ixa_`, has a role and an end date, and is shown once. A token cannot call models, and a model key cannot open the console. [API](api.md)

A token can never do more than the person who made it, and it stops when you suspend them. A SCIM token goes on without them, because your directory has to be able to remove that person too. When its maker has left, is suspended or is no longer an owner, the overview asks the owners to replace it.

## Audit log {#audit}

The [audit log](https://ix.example.com/#settings/audit) keeps who changed people, keys, limits, projects, providers, prices, sign-in, API tokens, notifications or settings, when, from which address, and what was there before. Sign-ins, failed sign-ins, connection lines, stopped requests and each look at recorded text are there too. Only which programs somebody chose for a connection line is not. It is kept for good. Download it as CSV, or send it on through [OpenTelemetry](telemetry.md#otel).
