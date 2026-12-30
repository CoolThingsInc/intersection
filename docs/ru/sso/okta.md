---
title: Вход через Okta
description: Настроить Okta по шагам, вместе с группами
keywords: sso oidc okta  вход группы
---

# Вход через Okta

Нужно быть администратором Okta.

1. **[Создайте приложение](https://help.okta.com/oie/en-us/content/topics/apps/apps_app_integration_wizard_oidc.htm)**: OIDC, затем Web Application.
2. **В Sign-in redirect URIs** впишите `https://ix.example.com/auth/okta/callback`.
3. **В Assignments** выберите, кому оно доступно.
4. **Скопируйте Client ID и секрет.**
5. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите Okta. Издатель — ваш адрес Okta, `https://acme.okta.com`. Впишите Client ID и секрет и нажмите **Continue**.
6. **Выберите роли** в разделе Groups: одну для **Everyone else** или свою для каждой группы. До этого отказ получают все.
7. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

## Группы {#groups}

[Добавьте приложению groups claim](https://developer.okta.com/docs/guides/customize-tokens-groups-claim/main/), назовите его `groups` и выберите, какие группы отправлять. Фильтр вроде «начинается с `llm-`» отсечёт лишние.

## Люди приходят и уходят сами {#scim}

Okta может и создавать, и приостанавливать людей здесь: [SCIM](../people.md#scim). Для приложения OpenID Connect это доступно, [только если вы создали его в Okta Integration Wizard](https://help.okta.com/en-us/content/topics/apps/apps_app_integration_wizard_scim.htm), а не в Classic experience.
