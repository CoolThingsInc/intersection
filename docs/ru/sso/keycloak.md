---
title: Вход через Keycloak
description: Настроить Keycloak по шагам, вместе с группами
keywords: sso oidc keycloak red hat realm вход группы
---

# Вход через Keycloak

1. **Создайте клиент** в своём realm: тип OpenID Connect, Client authentication и Standard flow включены.
2. **В Valid redirect URIs** впишите `https://ix.example.com/auth/keycloak/callback`.
3. **Скопируйте секрет** с вкладки Credentials.
4. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите Keycloak. Издатель — `https://keycloak.example.com/realms/REALM`, где вместо `REALM` имя вашего realm. Впишите Client ID и секрет и нажмите **Continue**.
5. **Выберите роли** в разделе Groups: одну для **Everyone else** или свою для каждой группы. До этого отказ получают все.
6. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

Если проверка пишет, что почта не подтверждена, поставьте пользователю в Keycloak отметку Email verified или [доверяйте всем его адресам](index.md#email).

## Группы {#groups}

Keycloak не присылает группы, пока вы об этом не попросите. В собственный scope клиента добавьте mapper типа Group Membership. Назовите поле `groups` и выключите Full group path, иначе группа придёт как `/llm-admins`, с косой чертой впереди.

## Keycloak со своим сертификатом {#ca}

Если сертификат выдал удостоверяющий центр компании, дайте Intersection сертификат этого центра в `IX_CA_FILE`. [Безопасность](../security.md#ca)
