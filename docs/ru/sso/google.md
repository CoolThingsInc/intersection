---
title: Вход через Google
description: Настроить Google по шагам, вместе с группами
keywords: sso oidc google workspace gmail вход группы
---

# Вход через Google

Нужен доступ к проекту в Google Cloud.

1. **Откройте Google Auth Platform.** Если у компании есть Google Workspace, поставьте тип пользователей [Internal](https://support.google.com/cloud/answer/15549945). Тогда войти смогут только её люди.
2. **[Создайте клиент](https://support.google.com/cloud/answer/15549257)** с типом Web application. В Authorized redirect URIs впишите `https://ix.example.com/auth/google/callback`. Google принимает там только HTTPS, кроме localhost.
3. **Скопируйте Client ID и секрет.** Секрет Google показывает один раз.
4. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите Google. Издатель — `https://accounts.google.com`. Впишите Client ID и секрет и нажмите **Continue**.
5. **Выберите роль** для **Everyone else**: групп Google не присылает. До этого отказ получают все.
6. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

> [!WARNING]
> С типом External войти может попробовать кто угодно с учётной записью Google, как только приложение опубликовано. До этого у него статус Testing, и войдут [только тестовые пользователи из вашего списка](https://support.google.com/cloud/answer/15549945), не больше 100. Впишите свои домены в поле **Addresses at** раньше, чем включите. Без них роль из **Everyone else** не получит никто.

## Группы {#groups}

Google не присылает группы при входе. Роли задайте руками в People или дайте всем одну, из строки **Everyone else**.
