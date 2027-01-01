# CHI$PAZ0 × Stellar

Para el comercio de calle en LATAM.

CHI$PAZ0 gamifica el comercio de cobro a nivel de calle. Es cuentas por cobrar en MXN para **Stellar Hacks: Full Orbit**. El comercio registra la venta, un simulador local confirma el pago bancario y el contrato en Stellar Testnet separa tesorería y reserva fiscal estimada.

Está pensado para un comercio en México que cobra en pesos: el cliente pide, paga y recibe un recibo verificable; el comercio ve recibos, CFDI de prueba y reportes; el agente ChIspA paga a un proveedor de prueba con un allowance que vence.

El pagador no instala wallet ni paga gas. La demo no mueve pesos reales. En cadena solo se guardan hashes con sal, montos y estados.

La demo pública corre en [https://chispazo-stellar.vercel.app](https://chispazo-stellar.vercel.app). El panel arranca en español y en tema oscuro, con selectores para la versión en inglés y el tema claro. Los jueces también pueden clonar el repositorio y correrla en local con la sección **How to run**.

## Prueba para el jurado en 60 segundos

Sin instalar nada y sin clave:

1. Abre la [demo](https://chispazo-stellar.vercel.app).
2. En **Cliente** toca **1. Ver menú**, **2. Agregar producto 1** y **3. Cobrar**.
3. Abre la liga de pago y toca **Simular pago**.
4. Toca **Verificar mi recibo**: la página compara el hash del recibo con el contrato en Stellar Testnet.

El pago bancario es simulado. Las transacciones de referencia están en [Testnet de esta entrega](#testnet-de-esta-entrega). Las vistas Comercio y Reabasto piden la clave del comercio.

## Qué incluye

- Contrato en `contracts/chispazo_stellar` con constructor, eventos tipados, hash de recibo y registro de gastos del agente
- Relayer en `server/relayer.ts` que firma, envía y confirma cada llamada
- Estado local en SQLite
- Simulador bancario idempotente por `payment_ref`
- Reserva fiscal estimada sobre el total con IVA incluido: `total * 16 / 116`
- Cotización con respaldo `simulated_fallback`
- Adaptador Etherfuse `live` o `testnet_sim`
- Panel único en `/` con las vistas Cliente, Comercio y ChIspA, selector de idioma español/inglés y selector de tema oscuro/claro
- Bot de cobro, página `/pagar/:id` y adaptador de WhatsApp Cloud API
- Asistente del comercio con recibos verificables, CFDI de prueba y reportes
- Agente ChIspA con allowance de la tesorería, pago al proveedor de prueba y reporte de gastos

## How to run

La demo se corre en local. Hace falta red hacia Friendbot y el RPC de Stellar Testnet. `npm start` es el comando que arranca el servidor.

### Requisitos

| Herramienta | Versión que exige el código | Cómo comprobarla |
| --- | --- | --- |
| Node.js | `>=22` (`package.json` → `engines.node`) | `node -v` |
| Stellar CLI | `30.1.x`. `setup:testnet` y el agente rechazan cualquier otra versión (`cli_version_required`) | `stellar --version` debe imprimir `stellar 30.1.` |
| Rust | `1.91.0` o superior para `soroban-sdk` 30, según la [guía oficial de setup](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup) | `rustc --version` |
| Target Wasm | `wasm32v1-none` | `rustup target list --installed` |

Instala Node.js 22 o superior. Instala Rust con [rustup](https://rustup.rs/), actualiza a stable y agrega el target:

```bash
rustup update stable
rustup target add wasm32v1-none
```

Instala Stellar CLI 30.1.x. La [instalación oficial](https://developers.stellar.org/docs/tools/cli/install-cli) cubre script, Homebrew, winget y cargo. El script de GitHub instala la última release; al 30 de diciembre de 2026 esa release es `30.1.0`. Si `stellar --version` no muestra `30.1.`, instala esa versión desde crates.io (hace falta un toolchain de Rust reciente; el crate `stellar-cli` 30.1.0 declara MSRV `1.93.0`):

```bash
cargo install --locked stellar-cli --version 30.1.0
stellar --version
```

En Debian o Ubuntu, `stellar contract build` y `cargo install` necesitan un compilador C: `sudo apt update && sudo apt install -y build-essential`.

### Pasos

```bash
git clone https://github.com/Edgadafi/chispazo-stellar.git
cd chispazo-stellar
npm install
npm run setup:testnet
npm start
```

1. `npm install` instala las dependencias de Node.
2. `npm run setup:testnet` exige Stellar CLI `30.1.x`. Crea y fondea con Friendbot las identidades `chispa-relayer`, `treasury`, `chispa` y `supplier-test`, corre `stellar contract build`, despliega un contrato nuevo en Testnet y escribe `.env` con permisos `0600`. Imprime las claves públicas y el contract ID. El secreto del relayer queda solo en `.env`.
3. `npm start` carga `.env` si existe y sirve la demo en [http://127.0.0.1:4177](http://127.0.0.1:4177). El panel está en `/`.

Copia opcional de la plantilla, sin secretos: `cp .env.example .env`. `setup:testnet` también crea `.env` si no existe. No subas `.env` ni keypairs al repositorio.

`npm run setup:agent` solo recrea y fondea `treasury`, `chispa` y `supplier-test`. El flujo completo de la demo usa `setup:testnet`.

### Arrancar la demo

Con el servidor en marcha:

1. Abre [http://127.0.0.1:4177](http://127.0.0.1:4177).
2. Copia el `Token de escritura` que imprime la consola y pégalo en el formulario del panel. Comercio y ChIspA lo envían como `Authorization: Bearer`.
3. En **Cliente** escribe `menú`, luego `1`, luego `pagar`. Abre el QR o la liga `/pagar/:id` y simula el pago bancario.
4. En **Comercio** pide el recibo, abre `/verificar/:id` y confirma que el hash recalculado coincide con el contrato. El CFDI de prueba pide confirmación.
5. En **ChIspA** actualiza el estado, otorga el allowance, propone reabasto y paga al proveedor de prueba.

El QR abre `/pagar/:id`. Las escrituras de `/api/stellar/*` y la lectura `GET /api/stellar/receivables/:id` piden el token. El `Host` tiene que ser loopback. Si `HOST` no es loopback, hacen falta token de al menos 16 caracteres, certificado TLS y clave. Sin credenciales de WhatsApp el bot corre en modo demo. El PDF público de `/api/verificar/:id.pdf` es de solo lectura.

Si faltan `STELLAR_CONTRACT_ID` o `STELLAR_RELAYER_SECRET`, el panel igual arranca y el registro queda `local_only` en SQLite. Esa corrida no publica hashes en Testnet.

Cada `setup:testnet` despliega un contrato nuevo y escribe su ID en `.env`. Los hashes de la sección siguiente corresponden a esta entrega. Un setup local posterior genera un contrato y hashes nuevos.

### Pruebas opcionales

```bash
cargo test -p chispazo_stellar
npm test
```

`cargo test` corre en nativo y no necesita el target Wasm. `npm test` cubre el servidor, los bots y el agente.

Detalle de arquitectura, límites y hashes: [`docs/orbit-stellar-mvp.md`](docs/orbit-stellar-mvp.md).

## Testnet de esta entrega

Estos identificadores son públicos. Los secretos de las identidades no están en el repositorio.

- Contract ID: `CASCMS4ONOUPCYOGTLVMOYI5PBGJX6XQHCD7YOKFSYKUEDGHIYDI2EBU`
- WASM: `a9f8528a19baa9d7f00b40a26f31b24a21ab1b3408a598b5b53c4e8ec6bfeec3`
- Deploy: [`7d9050a8a13359686dc1dbae7d79f45dd93580cec265dcf87bff0f6e12fe85ff`](https://stellar.expert/explorer/testnet/tx/7d9050a8a13359686dc1dbae7d79f45dd93580cec265dcf87bff0f6e12fe85ff)
- Relayer: `GADYN4FB5IUSV6KXAKWY6HOIILGGSSB22DCILTEUHWM6OKRDMBTLCBGB`
- Contrato: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet/contract/CASCMS4ONOUPCYOGTLVMOYI5PBGJX6XQHCD7YOKFSYKUEDGHIYDI2EBU)

Venta de la demo en el panel, `rx_69b4305adb06`:

| Paso | Hash |
| --- | --- |
| Issue | [`e53fa0350bde3046da5e3403f9ffc5d3b8f035a8ccb9b2fd9cdd2d67f3864f64`](https://stellar.expert/explorer/testnet/tx/e53fa0350bde3046da5e3403f9ffc5d3b8f035a8ccb9b2fd9cdd2d67f3864f64) |
| Settle | [`4cfbf992e4069b47c048c7ec2551942e9da0c0485afd25d8ee32985aa6586792`](https://stellar.expert/explorer/testnet/tx/4cfbf992e4069b47c048c7ec2551942e9da0c0485afd25d8ee32985aa6586792) |
| Recibo | [`3317380f96826bc885be60449936d600a66b0025d7d51182e1761c37d05bee06`](https://stellar.expert/explorer/testnet/tx/3317380f96826bc885be60449936d600a66b0025d7d51182e1761c37d05bee06) |
| Hash del recibo | `a5d7c7bcf8806f4ec18ed937df57d41adb37b25d2ad2b543b513e7c9f4a8509f` |

Pago de ChIspA al proveedor de prueba:

| Paso | Hash |
| --- | --- |
| Transfer-from | [`802454e416918f64dd6e612edc4defd63be4bc546f47f5ea89d8b0bad6d05346`](https://stellar.expert/explorer/testnet/tx/802454e416918f64dd6e612edc4defd63be4bc546f47f5ea89d8b0bad6d05346) |
| Registro del gasto | [`86c03a3a7e83fe131780f7463c486e3f66a8908e3197bba2f9ca102bc006d854`](https://stellar.expert/explorer/testnet/tx/86c03a3a7e83fe131780f7463c486e3f66a8908e3197bba2f9ca102bc006d854) |
| Hash del gasto | `881a89da8001538292350f4ae5336a188b6ce915ef53f218dc1023b168abce19` |

`/verificar/rx_69b4305adb06` recalcula el hash y lo compara con el contrato de esta entrega. Esa ruta lee el SQLite local de la corrida que emitió el recibo. En un clon nuevo, verifica el contrato y las transacciones en Stellar Expert, y usa `/verificar/:id` con el recibo de tu propia corrida.

## Real y simulado

Real en Stellar Testnet: identidades, fondeo con Friendbot, contrato, issue, settle, recibo, allowance, `transfer-from` y registro del gasto.

Simulado o incompleto: pago bancario, WhatsApp sin credenciales, CFDI demo sin validez fiscal, cotización `simulated_fallback` y Etherfuse `testnet_sim`. x402 y MPP no entran en esta demo. La reserva fiscal es una estimación, no un cálculo fiscal.

En Vercel la demo usa funciones serverless y guarda SQLite en Upstash Redis para que una venta sobreviva a un cambio de servidor (`UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`, o `KV_REST_API_URL` y `KV_REST_API_TOKEN`). Sin esas variables usa Vercel Blob. Los secretos viven solo en las variables de entorno del proyecto. WhatsApp y el CFDI siguen en modo demo si no hay credenciales. El pago bancario sigue simulado. El dinero en cadena sigue en Stellar Testnet. Proponer reabasto, otorgar allowance, pagar al proveedor y aprobar un pago grande usan Stellar SDK y RPC, así que la función de Vercel no necesita el binario `stellar`. En Vercel esas escrituras firman con `CHISPAZO_TREASURY_SECRET` y `CHISPAZO_AGENT_SECRET`.

## Variables

Copia `.env.example`. No pongas secretos ni keypairs en el repositorio. `setup:testnet` rellena las de Stellar y del agente. El resto puede quedar vacío para la demo local.

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP. Vacío = `4177` |
| `HOST` | Interfaz de escucha. Vacío = `127.0.0.1` |
| `STELLAR_NETWORK` | `testnet` |
| `STELLAR_RPC_URL` | RPC de Stellar Testnet. Vacío = `https://soroban-testnet.stellar.org`. También lee decimales, saldo y allowance del agente |
| `STELLAR_CONTRACT_ID` | Contract id del despliegue local |
| `STELLAR_RELAYER_SECRET` | Secreto del relayer, solo en el servidor |
| `STELLAR_CLI_BIN` | Ruta del binario `stellar`. Vacío = `stellar` en el `PATH` |
| `CHISPAZO_WRITE_TOKEN` | Token de las escrituras HTTP. En loopback, si está vacío, el servidor genera uno y lo imprime. Obligatorio fuera de loopback |
| `CHISPAZO_SESSION_LIMIT` | Sesiones nuevas del simulador por IP en la ventana |
| `CHISPAZO_MESSAGE_LIMIT` | Mensajes por sesión en la ventana |
| `CHISPAZO_CHECKOUT_LIMIT` | Cobros por sesión en la ventana |
| `CHISPAZO_PAY_LIMIT` | Intentos de pago por cliente en la ventana |
| `CHISPAZO_PUBLIC_RELAYER_MAX` | Escrituras públicas simultáneas en la cola del relayer |
| `CHISPAZO_PUBLIC_READ_LIMIT` | Lecturas públicas por IP en la ventana: health, páginas de cobro y sondeo |
| `CHISPAZO_AI_TIMEOUT_MS` | Tiempo máximo de una llamada al modelo |
| `CHISPAZO_AI_SESSION_LIMIT` | Llamadas al modelo por sesión en la ventana |
| `CHISPAZO_AI_GLOBAL_LIMIT` | Llamadas al modelo globales en la ventana |
| `CHISPAZO_AI_API_KEY` | Clave del modelo. Vacío = el bot responde a comandos |
| `CHISPAZO_AI_MODEL` | Modelo. Vacío = `gpt-4o-mini` |
| `OPENAI_API_KEY` | Alternativa a `CHISPAZO_AI_API_KEY` |
| `CHISPAZO_TLS_CERT` | Certificado TLS. Obligatorio fuera de loopback |
| `CHISPAZO_TLS_KEY` | Clave TLS. Obligatoria fuera de loopback |
| `CHISPAZO_ALLOWED_HOSTS` | Hosts extra permitidos. Obligatorio si `HOST` es `0.0.0.0` |
| `CHISPAZO_DB_PATH` | Ruta de SQLite. Vacío = `data/chispazo.sqlite` |
| `BLOB_READ_WRITE_TOKEN` | Persistencia en Vercel. El store de Blob inyecta este token. No pongas ese token en el repositorio |
| `STELLAR_QUOTE_URL` | Feed opcional de cotización. Vacío = `simulated_fallback` |
| `ETHERFUSE_MODE` | `testnet_sim` o `live` |
| `ETHERFUSE_API_URL` | Endpoint live, si existe |
| `ETHERFUSE_API_KEY` | Credencial live, solo en el servidor |
| `WHATSAPP_TOKEN` | Token de Cloud API. Vacío = modo demo |
| `WHATSAPP_PHONE_NUMBER_ID` | Número de prueba de Cloud API |
| `WHATSAPP_APP_SECRET` | Secreto para `X-Hub-Signature-256` |
| `WHATSAPP_VERIFY_TOKEN` | Token de verificación del webhook |
| `WHATSAPP_TEST_NUMBER` | Si existe, solo ese remitente entra al bot |
| `CHISPAZO_MERCHANT_NUMBER` | Número autorizado del comercio. Vacío = el asistente solo corre en `/comercio` y en la vista Comercio del panel |
| `CFDI_MODE` | `demo` = XML de ejemplo sin validez fiscal. `sandbox` = PAC de prueba |
| `FACTURAPI_API_KEY` | Credencial del PAC, solo en el servidor |
| `CHISPAZO_CHARGE_TTL_SECONDS` | Vencimiento del cobro. Vacío = 900 |
| `CHISPAZO_PUBLIC_URL` | Origen público del QR. Vacío = Host de la petición |
| `CHISPAZO_PUBLIC_RETENTION_MS` | Tiempo que se conservan sesiones inactivas, ids de mensaje y bandeja. Vacío = 86400000 |
| `CHISPAZO_MAX_INBOUND_PER_SESSION` | Ids de mensaje guardados por sesión. Vacío = 200 |
| `CHISPAZO_MAX_INBOUND_PER_CLIENT` | Ids de mensaje guardados por IP del simulador o teléfono de WhatsApp. Vacío = 800 |
| `CHISPAZO_MAX_SESSIONS_PER_CLIENT` | Sesiones guardadas por IP del simulador o teléfono de WhatsApp. Vacío = 20 |
| `CHISPAZO_CHECKOUT_CLIENT_LIMIT` | Cobros por cliente en la ventana. Vacío = 8 |
| `CHISPAZO_TREASURY_IDENTITY` | Identidad local de la tesorería. Vacío = `treasury` |
| `CHISPAZO_AGENT_IDENTITY` | Identidad local de ChIspA. Vacío = `chispa` |
| `CHISPAZO_SUPPLIER_IDENTITY` | Identidad local del proveedor. Vacío = `supplier-test` |
| `CHISPAZO_SUPPLIER_ALLOWLIST` | Proveedores permitidos, `nombre:G...` |
| `CHISPAZO_AGENT_TOKEN` | Activo del allowance. Vacío = `native` |
| `CHISPAZO_TREASURY_SECRET` | Secreto de la tesorería, solo en el servidor |
| `CHISPAZO_AGENT_SECRET` | Secreto de ChIspA, solo en el servidor |
| `CHISPAZO_TREASURY_ADDRESS` | Cuenta pública de la tesorería. Vacío = se deriva del secreto o de la identidad local |
| `CHISPAZO_AGENT_ADDRESS` | Cuenta pública de ChIspA. Vacío = se deriva del secreto o de la identidad local |

Explorador: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet).
