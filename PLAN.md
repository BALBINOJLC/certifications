# Plan: wasabil-certificaciones

## Contexto

Sistema centralizado para certificaciones DTE ante el SII de Chile. Consolida 6 repos (wasabil-api, wasabil-sii-service, PACKAGE-SII-WASABIL, base-php-sii, wasabil-front) en un solo proyecto autocontenido.

---

## Estado de Implementacion

| Fase | Estado | Notas |
|------|--------|-------|
| Fase 1: Scaffolding | COMPLETADA | Laravel 12 + Inertia + Vue 3 + Docker |
| Fase 2: BD y Modelos | COMPLETADA | 5 migraciones + 5 modelos + seeder |
| Fase 3: Scraper Node.js | COMPLETADA | Copiado de wasabil-sii-service |
| Fase 4: Libreria SII PHP | COMPLETADA | Reescrita sin LibreDTE, PHP 8.4 nativo |
| Fase 5: Servicios Backend | COMPLETADA | StateMachine, Runner, PfxService, etc |
| Fase 6: Controllers + Rutas | COMPLETADA | 5 controllers Inertia + rutas web |
| Fase 7: Frontend Vue 3 | COMPLETADA | 10 paginas Vue + layout + flash messages |
| Fase 8: Testing | PENDIENTE | |

---

## Errores Encontrados y Fixes Aplicados

### 1. PHP version - Dockerfile
- **Problema**: `composer.lock` generado con PHP 8.5 local, tenia paquetes Symfony 8.x que requieren PHP 8.4+. Dockerfile usaba `php:8.3-apache`.
- **Fix**: Cambiar a `FROM php:8.4-apache` en Dockerfile.

### 2. OpenSSL legacy provider - PFX
- **Problema**: `openssl_pkcs12_read()` falla con `error:0308010C:digital envelope routines::unsupported`. OpenSSL 3.x no soporta RC2-40-CBC (algoritmo legacy de los PFX del SII).
- **Fix**: Agregar en Dockerfile la activacion del legacy provider de OpenSSL:
```dockerfile
RUN sed -i 's/^# activate = 1/activate = 1/' /etc/ssl/openssl.cnf && \
    sed -i '/^default = default_sect/a legacy = legacy_sect' /etc/ssl/openssl.cnf && \
    printf '\n[legacy_sect]\nactivate = 1\n' >> /etc/ssl/openssl.cnf
```

### 3. .env hosts para Docker
- **Problema**: `.env` tenia `DB_HOST=127.0.0.1`, `REDIS_HOST=127.0.0.1`, `SESSION_DRIVER=database`, `SCRAPER_URL=http://localhost:3099` - no funciona dentro de Docker.
- **Fix**: Cambiar a `DB_HOST=db`, `REDIS_HOST=redis`, `SESSION_DRIVER=redis`, `SCRAPER_URL=http://scraper:3099`.

### 4. npm ERESOLVE - Vite 7 + plugin-vue
- **Problema**: Vite 7.3.1 incompatible con `@vitejs/plugin-vue ^5.0.0`.
- **Fix**: Actualizar a `"@vitejs/plugin-vue": "^6.0.0"` en package.json.

### 5. Scraper file naming
- **Problema**: Archivos copiados con camelCase pero router requiere kebab-case (`../services/sii-service`).
- **Fix**: Renombrar archivos a nombres originales: `pup-service.js`, `sii-service.js`, etc.

### 6. docker-compose version warning
- **Problema**: `WARN: the attribute 'version' is obsolete`.
- **Pendiente**: Eliminar la linea `version: '3.8'` del docker-compose.yml.

### 7. APP_KEY encryption
- **Problema**: `Could not encrypt the data` al acceder a la app.
- **Fix**: Regenerar key con `docker-compose exec app php artisan key:generate --force` + `config:clear`.

---

## Pendientes / Mejoras

- [ ] Eliminar `version: '3.8'` de docker-compose.yml
- [ ] Agregar .dockerignore (vendor, node_modules, .git)
- [ ] Tests unitarios para SII builders
- [ ] Tests feature para flujos
- [ ] Validar que el scraper responde correctamente
- [ ] Probar flujo completo: crear empresa -> subir PFX -> iniciar certificacion
- [ ] Mejorar manejo de errores en PfxService (catch + flash message en vez de exception)

---

## Stack Tecnologico

| Capa | Tecnologia |
|------|-----------|
| Backend | Laravel 12 (PHP 8.4) |
| Frontend | Vue 3 + Inertia.js + Tailwind CSS |
| Scraper | Node.js 20 + Puppeteer + Chromium |
| Libreria SII | PHP 8.4 nativo (sin LibreDTE) |
| BD | MySQL 8.0 |
| Colas | Redis 7 + Laravel Queues |
| Auth | Laravel Breeze |
| Orquestacion | Docker Compose |

---

## Credenciales

| Campo | Valor |
|-------|-------|
| Email | `admin@wasabil.com` |
| Password | `password` |

---

## Comandos para Levantar

```bash
cd wasabil-certificaciones
docker-compose up -d
docker-compose exec app php artisan key:generate
docker-compose exec app php artisan migrate --seed
# Acceder: http://localhost:8080
```

---

## Archivos Clave del Proyecto

### Docker
- `Dockerfile` - PHP 8.4-apache + OpenSSL legacy provider + Composer + Node
- `docker-compose.yml` - 6 servicios: app(:8080), queue, scheduler, scraper(:3099), db(:3306), redis(:6379)
- `.dockerignore` - Excluye vendor, node_modules, .git
- `.env` - Config para Docker (DB_HOST=db, REDIS_HOST=redis, etc)

### Backend PHP
- `app/Http/Controllers/` - DashboardController, CompanyController, CertificationController, CertificateController, FolioController
- `app/Models/` - Company, Certificate, Certification, CertificationLog, Folio
- `app/Services/` - CertificationStateMachine, CertificationRunner, PfxService, ScraperClient, FolioService
- `app/SII/` - XmlSigner, TokenService, DteBuilder, SiiApiClient, FolioReader, SiiEnvironment
- `app/SII/Certifications/` - BasicSetBuilder, FdcSetBuilder, ExemptSetBuilder, GuideSetBuilder, BoletaSetBuilder, InterchangeBuilder, SalesBookBuilder, PurchaseBookBuilder
- `app/SII/Helpers/` - RutHelper, XmlHelper, MontoHelper
- `app/Jobs/RunCertificationJob.php` - Queue: certifications, tries: 3, timeout: 300s
- `app/Console/Commands/` - RunPendingCertifications, CheckCertificateExpiration

### Frontend Vue 3
- `resources/js/Pages/Dashboard.vue` - Stats + certifications recientes
- `resources/js/Pages/Companies/` - Index, Create, Show
- `resources/js/Pages/Certifications/` - Index, Create, Show (timeline + logs)
- `resources/js/Pages/Certificates/` - Index, Upload
- `resources/js/Pages/Folios/` - Index
- `resources/js/Layouts/AuthenticatedLayout.vue` - Nav + flash messages

### Scraper Node.js
- `scraper/server.js` - Express :3099
- `scraper/routers/sii-router.js` - 30+ endpoints
- `scraper/services/` - certificationService, sii-auth-service, sii-service, pup-service, folios-service, onboarding-service, etc
- `scraper/Dockerfile` - node:20-slim + Chromium

### Rutas Web (routes/web.php)
```
GET  /dashboard
GET  /companies                    (index)
POST /companies                    (store)
GET  /companies/create             (create)
GET  /companies/{company}          (show)
GET  /companies/{company}/edit     (edit)
PUT  /companies/{company}          (update)
DELETE /companies/{company}        (destroy)
GET  /certificates                 (index)
GET  /companies/{company}/certificates/upload  (upload form)
POST /companies/{company}/certificates         (store PFX)
GET  /certifications               (index)
POST /certifications               (store - dispatch jobs)
GET  /certifications/create        (create form)
GET  /certifications/{cert}        (show - timeline)
DELETE /certifications/{cert}      (destroy)
POST /certifications/{cert}/retry  (retry failed)
GET  /folios                       (index)
```
