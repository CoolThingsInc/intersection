---
title: Вход через ZITADEL
description: Настроить ZITADEL по шагам, вместе с группами
keywords: sso oidc zitadel  вход группы
---

# Вход через ZITADEL

1. **Создайте приложение** в своём проекте: тип Web, способ [Basic](https://zitadel.com/docs/guides/integrate/login/oidc/login-users). Вы получите Client ID и секрет.
2. **Добавьте адрес возврата** `https://ix.example.com/auth/zitadel/callback`.
3. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите ZITADEL. Издатель — адрес вашего ZITADEL, например `https://acme.zitadel.cloud`. Впишите Client ID и секрет и нажмите **Continue**.
4. **Выберите роли** в разделе Groups: одну для **Everyone else** или свою для каждой группы. До этого отказ получают все.
5. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

## Роли вместо групп {#groups}

В ZITADEL есть роли проекта, здесь они работают как группы.

1. Создайте в проекте роли, например `llm-admins`. Выдайте их людям в разделе **Role Assignments**.
2. В настройках проекта включите [Return user roles during authentication](https://zitadel.com/docs/guides/integrate/retrieve-user-roles).
3. В Intersection откройте **More** и впишите `urn:zitadel:iam:org:project:roles` в **Field with the groups**.
4. [Добавьте правила](index.md#groups) с именами этих ролей.

Если там же включить **Only authorized users can authenticate**, людей без роли не пустит сам ZITADEL. Они увидят только «Unknown error occurred».

## Несколько организаций {#organization}

Чтобы входили люди одной организации и видели её собственную страницу входа, откройте **More** и впишите в **Scopes** эту строку с [номером организации](https://zitadel.com/docs/apis/openidoauth/scopes) в конце:

```text
openid profile email urn:zitadel:iam:org:id:123456789012345678
```
