---
title: Вход через Microsoft Entra
description: Настроить Microsoft Entra по шагам, вместе с группами
keywords: sso oidc entra azure ad microsoft 365 вход группы
---

# Вход через Microsoft Entra

Нужно право регистрировать приложения в вашем каталоге.

1. **[Зарегистрируйте приложение](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)**: Entra ID, App registrations, New registration. В Supported account types выберите Single tenant only.
2. **Добавьте адрес возврата** с типом Web: `https://ix.example.com/auth/microsoft-entra/callback`.
3. **Создайте секрет** в [Certificates & secrets](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials), Client secrets. Скопируйте значение (Value), а не ID. Запишите, когда он истекает: в этот день никто не сможет войти.
4. **[Вернитесь в Intersection](https://ix.example.com/#settings/sign-in),** нажмите **Add connection** и выберите Microsoft Entra. Издатель — `https://login.microsoftonline.com/TENANT_ID/v2.0`, где вместо `TENANT_ID` номер вашего каталога. Client ID — это номер приложения. Впишите и секрет, потом нажмите **Continue**.
5. **Включите Trust its addresses.** Entra не сообщает, подтверждена ли почта. В собственном каталоге это безопасно. Не делайте так с приложением, которое открыто другим каталогам.
6. **Выберите роли** в разделе Groups: одну для **Everyone else** или свою для каждой группы. До этого отказ получают все.
7. **Нажмите Test sign-in,** посмотрите, какую роль вы бы получили, и включите переключатель.

## Группы {#groups}

В приложении, в Token configuration, [добавьте groups claim](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims). Выберите Groups assigned to the application.

Entra присылает номера групп, а не имена. Скопируйте Object ID группы в [правило](index.md#groups).

Если человек состоит больше чем в 200 группах, Entra списка не пришлёт. Поэтому лучше отправлять только назначенные приложению.
