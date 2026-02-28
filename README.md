# Wasabil Certificaciones

Sistema centralizado para gestionar el proceso de certificacion de Documentos Tributarios Electronicos (DTE) ante el Servicio de Impuestos Internos (SII) de Chile.

Este proyecto consolida la funcionalidad que anteriormente estaba distribuida en 6 repositorios separados (`wasabil-api`, `wasabil-sii-service`, `PACKAGE-SII-WASABIL`, `base-php-sii`, `wasabil-front`) en una sola aplicacion autocontenida.

---

## Stack Tecnologico

| Capa | Tecnologia |
|------|-----------|
| Backend | Laravel 12 (PHP 8.3) |
| Frontend | Vue 3 + Inertia.js + Tailwind CSS |
| Scraper SII | Node.js 20 + Puppeteer + Chromium |
| Base de Datos | MySQL 8.0 |
| Colas | Redis 7 + Laravel Queues |
| Auth | Laravel Breeze |
| Orquestacion | Docker Compose |

---

## Requisitos Previos

- Docker y Docker Compose
- (Opcional para desarrollo local sin Docker): PHP 8.2+, Composer, Node.js 18+, MySQL 8, Redis

---

## Inicio Rapido con Docker

```bash
# 1. Clonar el repositorio
git clone <url-del-repo> wasabil-certificaciones
cd wasabil-certificaciones

# 2. Copiar archivo de entorno
cp .env.example .env

# 3. Levantar todos los servicios
docker-compose up -d

# 4. Ejecutar migraciones y seeders dentro del contenedor
docker-compose exec app php artisan key:generate
docker-compose exec app php artisan migrate --seed

# 5. Acceder a la aplicacion
# http://localhost:8080
```

### Credenciales por defecto

| Campo | Valor |
|-------|-------|
| Email | `admin@wasabil.com` |
| Password | `password` |

---
CREACION DE LA EET
 docker-compose exec app php artisan migrate --seed

## Servicios Docker

El proyecto levanta 6 servicios con `docker-compose up`:

| Servicio | Puerto | Descripcion |
|----------|--------|-------------|
| **app** | `8080` | Laravel (backend + frontend Vue/Inertia) |
| **queue** | - | Worker para procesar certificaciones en background |
| **scheduler** | - | Cron jobs (certificaciones pendientes, expiracion PFX) |
| **scraper** | `3099` | Node.js + Puppeteer para automatizar el portal SII |
| **db** | `3306` | MySQL 8.0 |
| **redis** | `6379` | Colas de trabajo + cache + sesiones |

---

## Desarrollo Local (sin Docker)

```bash
# 1. Instalar dependencias PHP
composer install

# 2. Instalar dependencias frontend
npm install

# 3. Configurar .env
cp .env.example .env
# Editar .env con datos de MySQL, Redis, etc:
#   DB_CONNECTION=mysql
#   DB_HOST=127.0.0.1
#   DB_DATABASE=wasabil_certificaciones
#   REDIS_HOST=127.0.0.1
#   QUEUE_CONNECTION=redis
#   SCRAPER_URL=http://localhost:3099

# 4. Generar key y migrar
php artisan key:generate
php artisan migrate --seed

# 5. Levantar el scraper (en terminal separada)
cd scraper && npm install && node server.js

# 6. Levantar el worker de colas (en terminal separada)
php artisan queue:work --queue=certifications,default --tries=3 --timeout=300

# 7. Levantar el servidor de desarrollo
# Terminal 1: backend
php artisan serve --port=8080
# Terminal 2: frontend (hot reload)
npm run dev
```

---

## Variables de Entorno Principales

```env
# Aplicacion
APP_NAME="Wasabil Certificaciones"
APP_URL=http://localhost:8080

# Base de datos
DB_CONNECTION=mysql
DB_HOST=db              # 'db' en Docker, '127.0.0.1' en local
DB_PORT=3306
DB_DATABASE=wasabil_certificaciones
DB_USERNAME=wasabil
DB_PASSWORD=wasabil_secret

# Redis
REDIS_HOST=redis        # 'redis' en Docker, '127.0.0.1' en local
REDIS_PORT=6379
QUEUE_CONNECTION=redis
SESSION_DRIVER=redis
CACHE_STORE=redis

# Scraper
SCRAPER_URL=http://scraper:3099   # 'http://scraper:3099' en Docker, 'http://localhost:3099' en local
```

---

## Estructura del Proyecto

```
wasabil-certificaciones/
├── app/
│   ├── Console/Commands/               # Comandos Artisan
│   │   ├── RunPendingCertifications.php     # certifications:run-pending
│   │   └── CheckCertificateExpiration.php   # certifications:check-expiration
│   ├── Http/Controllers/               # Controllers Inertia
│   │   ├── DashboardController.php
│   │   ├── CompanyController.php
│   │   ├── CertificationController.php
│   │   ├── CertificateController.php
│   │   └── FolioController.php
│   ├── Jobs/
│   │   └── RunCertificationJob.php
│   ├── Models/                         # Modelos Eloquent
│   │   ├── Company.php
│   │   ├── Certificate.php
│   │   ├── Certification.php
│   │   ├── CertificationLog.php
│   │   └── Folio.php
│   ├── Services/                       # Logica de negocio
│   │   ├── CertificationStateMachine.php    # Maquina de estados principal
│   │   ├── CertificationRunner.php          # Ejecutor de pasos individuales
│   │   ├── PfxService.php                   # Gestion certificados PFX
│   │   ├── ScraperClient.php                # Cliente HTTP al scraper Node.js
│   │   └── FolioService.php                 # Gestion de folios CAF
│   └── SII/                            # Libreria SII (PHP 8.2+ nativo, reemplazo de LibreDTE)
│       ├── XmlSigner.php                    # Firma digital XML con OpenSSL
│       ├── TokenService.php                 # Autenticacion SOAP con SII
│       ├── DteBuilder.php                   # Constructor de DTEs y sobres EnvioDTE
│       ├── SiiApiClient.php                 # Upload DTE al SII + consultas SOAP
│       ├── FolioReader.php                  # Lector de CAF XML
│       ├── SiiEnvironment.php               # URLs y config por ambiente
│       ├── Certifications/                  # Builders de sets de prueba
│       │   ├── AbstractSetBuilder.php
│       │   ├── BasicSetBuilder.php          # Facturas (33) + NC (61) + ND (56)
│       │   ├── FdcSetBuilder.php            # Factura de compra (46)
│       │   ├── ExemptSetBuilder.php         # Factura exenta (34)
│       │   ├── GuideSetBuilder.php          # Guia de despacho (52)
│       │   ├── BoletaSetBuilder.php         # Boletas (39/41)
│       │   ├── InterchangeBuilder.php       # Intercambio DTE
│       │   ├── SalesBookBuilder.php         # Libro de ventas
│       │   └── PurchaseBookBuilder.php      # Libro de compras
│       └── Helpers/
│           ├── RutHelper.php                # Validacion/formato RUT chileno
│           ├── XmlHelper.php                # Utilidades XML
│           └── MontoHelper.php              # Calculos IVA/neto/total
├── resources/js/                       # Frontend Vue 3 + Inertia
│   ├── Layouts/
│   │   └── AuthenticatedLayout.vue
│   ├── Pages/
│   │   ├── Dashboard.vue                    # Estadisticas + certificaciones recientes
│   │   ├── Companies/
│   │   │   ├── Index.vue                    # Lista de empresas con busqueda
│   │   │   ├── Create.vue                   # Crear/editar empresa + PFX opcional
│   │   │   └── Show.vue                     # Detalle: info, PFX, certificaciones
│   │   ├── Certifications/
│   │   │   ├── Index.vue                    # Lista filtrable por estado/tipo
│   │   │   ├── Create.vue                   # Seleccion empresa + tipos
│   │   │   └── Show.vue                     # Timeline de pasos + logs
│   │   ├── Certificates/
│   │   │   ├── Index.vue                    # Lista certificados PFX activos
│   │   │   └── Upload.vue                   # Subir archivo PFX
│   │   └── Folios/
│   │       └── Index.vue                    # Lista de folios por empresa/tipo
│   └── Components/                          # Componentes reutilizables (Breeze)
├── scraper/                            # Microservicio Node.js + Puppeteer
│   ├── Dockerfile
│   ├── server.js                            # Express server puerto 3099
│   ├── routers/
│   │   └── sii-router.js                   # 30+ endpoints del SII
│   ├── services/
│   │   ├── certificationService.js          # Automatizacion certificaciones
│   │   ├── sii-auth-service.js              # Login SII (RUT + certificado)
│   │   ├── sii-service.js                   # Operaciones generales SII
│   │   ├── pup-service.js                   # Gestion browser Puppeteer
│   │   ├── folios-service.js                # Solicitud de folios
│   │   ├── onboarding-service.js            # Inscripcion empresas
│   │   ├── documents-collector-service.js
│   │   ├── documents-exchange-service.js
│   │   ├── issuer-service.js
│   │   └── queue-service.js
│   └── utils/
│       ├── crypto.js
│       ├── error-codes.js
│       ├── helpers.js
│       ├── log.js
│       ├── rut-helpers.js
│       ├── s3-bucket.js
│       └── scrapper-error.js
├── database/migrations/
│   ├── create_companies_table.php
│   ├── create_certificates_table.php
│   ├── create_certifications_table.php
│   ├── create_certification_logs_table.php
│   └── create_folios_table.php
├── docker-compose.yml                  # Orquestacion de 6 servicios
└── Dockerfile                          # PHP 8.3 + Apache + Composer + Node
```

---

## Base de Datos

### Tablas principales

| Tabla | Descripcion |
|-------|-------------|
| `companies` | Empresas: RUT, razon social, giro, datos SII, ambiente (certificacion/produccion) |
| `certificates` | Certificados digitales PFX: titular, RUT, vencimiento (password encriptado) |
| `certifications` | Procesos de certificacion: tipo, estado, paso actual, progreso, errores |
| `certification_logs` | Log detallado de cada paso de cada certificacion |
| `folios` | Folios CAF por empresa y tipo DTE: rango, estado, XML del CAF |

### Relaciones

```
companies ──┬── certificates (1:N)
             ├── certifications (1:N) ── certification_logs (1:N)
             └── folios (1:N)
```

---

## Tipos de Certificacion

| Codigo | Nombre | Tipos DTE involucrados |
|--------|--------|------------------------|
| `BASIC` | Set Basico | 33 (Factura), 56 (Nota Debito), 61 (Nota Credito) |
| `BASIC_EXC` | Set Basico Exento | 34 (Factura Exenta), 56, 61 |
| `FDC` | Factura de Compra | 46 (Factura Compra), 56, 61 |
| `EXC` | Set Exento con Libros | 34, 56, 61 |
| `GD` | Guia de Despacho | 52 (Guia Despacho) |
| `BE` | Boleta Electronica | 39 (Boleta) |
| `BE_EXC` | Boleta Exenta | 41 (Boleta Exenta) |

---

## Tipos de DTE Soportados

| Codigo | Documento |
|--------|-----------|
| 33 | Factura Electronica |
| 34 | Factura Electronica Exenta |
| 39 | Boleta Electronica |
| 41 | Boleta Electronica Exenta |
| 46 | Factura de Compra Electronica |
| 52 | Guia de Despacho Electronica |
| 56 | Nota de Debito Electronica |
| 61 | Nota de Credito Electronica |

---

## Flujo de Uso

### 1. Crear Empresa
- Navegar a **Empresas > Nueva Empresa**
- Ingresar RUT, razon social, giro, datos tributarios (fecha y numero de resolucion)
- Opcionalmente subir certificado PFX al momento de crear

### 2. Subir Certificado PFX
- En el detalle de la empresa, click en **Subir PFX**
- Seleccionar archivo `.pfx` o `.p12` e ingresar la contrasena
- El sistema extrae automaticamente: nombre del titular, RUT, fecha de vencimiento

### 3. Iniciar Certificacion
- Navegar a **Certificaciones > Nueva Certificacion**
- Seleccionar empresa (debe tener PFX activo y no expirado)
- Seleccionar uno o mas tipos de certificacion a ejecutar
- Click en **Iniciar Certificacion**
- Se crea un job por cada tipo seleccionado y se encola en Redis

### 4. Monitorear Progreso
- La certificacion se procesa en background via colas Redis
- Ver progreso en **Certificaciones > [click en certificacion]**
- Timeline visual con pasos completados, en proceso, pendientes y fallidos
- Logs detallados de cada operacion con timestamps

### 5. Reintentar si falla
- Si una certificacion falla, se muestra el error detallado
- Click en **Reintentar** para reencolar el proceso
- Continua desde el ultimo paso exitoso

---

## Maquina de Estados

Cada tipo de certificacion sigue una secuencia de pasos. Ejemplo para `BASIC` (14 pasos):

```
 1. Obtener folios de certificacion
 2. Construir set de prueba
 3. Enviar set al SII
 4. Declarar avance del set basico
 5. Construir set FDC
 6. Enviar set FDC
 7. Declarar avance FDC
 8. Declarar boton de confirmacion
 9. Solicitar set de intercambio
10. Construir archivos de intercambio
11. Subir archivos de intercambio
12. Subir muestras impresas
13. Declarar certificacion
14. Completar
```

Estados posibles de una certificacion:
- `pending` - Creada, esperando en cola
- `running` - En ejecucion
- `completed` - Finalizada exitosamente
- `failed` - Fallo en algun paso (reintentable)
- `cancelled` - Cancelada manualmente

---

## Paginas del Frontend

| Pagina | Ruta | Descripcion |
|--------|------|-------------|
| Login | `/login` | Autenticacion de administrador |
| Dashboard | `/dashboard` | Estadisticas generales + certificaciones recientes |
| Empresas | `/companies` | Lista con busqueda por razon social o RUT |
| Nueva Empresa | `/companies/create` | Formulario con datos SII + PFX opcional |
| Detalle Empresa | `/companies/{id}` | Info, certificado PFX activo, historial certificaciones |
| Certificaciones | `/certifications` | Lista filtrable por estado, tipo, empresa |
| Nueva Certificacion | `/certifications/create` | Seleccion de empresa y tipos |
| Detalle Certificacion | `/certifications/{id}` | Timeline de pasos + logs + error detail |
| Certificados PFX | `/certificates` | Lista de PFX activos con dias restantes |
| Subir PFX | `/companies/{id}/certificates/upload` | Upload de archivo PFX |
| Folios | `/folios` | Lista filtrable por empresa y tipo DTE |

---

## Comandos Artisan

```bash
# Procesar certificaciones pendientes manualmente
php artisan certifications:run-pending

# Verificar expiracion de certificados PFX (muestra tabla con alertas)
php artisan certifications:check-expiration
```

---

## Endpoints del Scraper

El microservicio Node.js (Puppeteer + Chromium) automatiza interacciones con el portal web del SII en `http://localhost:3099`:

| Metodo | Endpoint | Descripcion |
|--------|----------|-------------|
| GET | `/` | Health check |
| POST | `/createInscription` | Inscripcion empresa en SII |
| POST | `/obtainFoliosCertifications` | Solicitar folios para certificacion |
| POST | `/annulateFolios` | Anular rango de folios |
| POST | `/hasEnterpriseActive` | Verificar empresa activa en SII |
| POST | `/obtainTxtFdc` | Obtener TXT del set FDC |
| POST | `/declareAdvanceBasicSet` | Declarar avance set basico |
| POST | `/declareAdvanceFdcSet` | Declarar avance set FDC |
| POST | `/declareButtonForConfirmation` | Boton de confirmacion |
| POST | `/requestInterchangeSet` | Solicitar set de intercambio |
| POST | `/uploadInterchangeSet` | Subir archivos de intercambio |
| POST | `/uploadPrintedSamples` | Subir muestras impresas (PDF) |
| POST | `/declaringCertification` | Declarar certificacion completa |
| POST | `/requestElectronicBillSet` | Solicitar set de boletas |
| POST | `/sendElectronicBillSet` | Enviar set de boletas |
| POST | `/declareSetElectronicBill` | Declarar set de boletas |
| POST | `/completedDeclarationsBilling` | Completar declaracion de boletas |
| POST | `/verificationsBooks` | Verificar libros contables |
| POST | `/checkLogin` | Verificar credenciales SII |

---

## Libreria SII (PHP 8.2+ Nativo)

La libreria en `app/SII/` reemplaza completamente a LibreDTE (que requeria PHP 7.4) usando OpenSSL nativo:

| Clase | Funcion |
|-------|---------|
| `XmlSigner` | Firma digital XML. Lee PFX con `openssl_pkcs12_read`, genera firmas xmldsig. Extrae info del titular (nombre, RUT, vencimiento) |
| `TokenService` | Autenticacion con SII via SOAP: obtiene semilla (`getSeed`), la firma (`signSeed`), intercambia por token (`getToken`) |
| `DteBuilder` | Construye documentos DTE individuales y los empaqueta en sobres `EnvioDTE` con caratula para envio al SII |
| `FolioReader` | Parsea XML de CAF (Codigo de Autorizacion de Folios), extrae tipo DTE, rangos, llaves RSA para timbrado |
| `SiiApiClient` | Sube DTEs al SII via multipart, consulta estado de trackings y DTEs via SOAP |
| `SiiEnvironment` | Configuracion por ambiente: URLs de certificacion vs produccion, tasa IVA (19%) |

### Builders de sets de prueba (`app/SII/Certifications/`)

| Builder | Descripcion |
|---------|-------------|
| `BasicSetBuilder` | 4 casos: 2 facturas (33), 1 nota debito (56), 1 nota credito (61) |
| `FdcSetBuilder` | Factura de compra (46) con impuesto adicional codigo 15 |
| `ExemptSetBuilder` | Documentos exentos (34) con flag `IndExe=1` |
| `GuideSetBuilder` | Guias de despacho (52) con datos de transporte (patente, tipo traslado) |
| `BoletaSetBuilder` | Boletas electronicas (39) y exentas (41), receptor consumidor final `66666666-6` |
| `InterchangeBuilder` | XMLs de intercambio: RecepcionDTE, EnvioRecibos, ResultadoDTE |
| `SalesBookBuilder` | Libro de ventas (LibroCompraVenta tipo VENTA) |
| `PurchaseBookBuilder` | Libro de compras (LibroCompraVenta tipo COMPRA) |

---

## Notas Tecnicas

- Las contrasenas PFX se almacenan encriptadas usando el cast `encrypted` de Laravel
- Los archivos PFX se guardan en `storage/app/certificates/`
- IVA: 19% (configurable en `SiiEnvironment.php`)
- El scraper usa Chromium headless para automatizar el portal web del SII
- Cola `certifications`: 3 reintentos, timeout de 5 minutos por job
- RUT receptor SII para sets de prueba: `60803000-K`
- RUT consumidor final para boletas: `66666666-6`
- Ambiente default: `certification` (se cambia a `production` post-certificacion)
# certifications
