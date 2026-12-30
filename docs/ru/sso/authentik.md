---
title: Вход через authentik
description: Настроить authentik по шагам, вместе с группами
keywords: sso oidc authentik  вход группы
---

# Вход через authentik

1. **[Создайте приложение](https://docs.goauthentik.io/add-secure-apps/applications/manage_apps/)** вместе с Provider типа OAuth2/OpenID.
2. **Адресом возврата** впишите `https://ix.example.com/auth/authentik/callback`.
3. **Скопируйте Client ID и секрет.**
4. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите Authentik. Издатель — `https://authentik.example.com/application/o/intersection/`, с косой чертой в конце. `intersection` здесь slug приложения. Впишите Client ID и секрет и нажмите **Continue**.
5. **Включите Trust its addresses,** если в вашем authentik люди не могут сами поменять себе почту. С версии 2025.10 он [сообщает о каждой почте, что она не подтверждена](https://docs.goauthentik.io/releases/2025.10/).
6. **Выберите роли** в разделе Groups: одну для **Everyone else** или свою для каждой группы. До этого отказ получают все.
7. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

## Группы {#groups}

authentik присылает их сам, [вместе с профилем](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/). Осталось [добавить правила](index.md#groups) с их именами.
