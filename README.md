# Chispazo × Stellar

Cuentas por cobrar en MXN para el hackathon Orbit, track de pagos. El comercio registra la venta, un simulador local confirma el pago bancario y el contrato en Stellar Testnet separa tesorería y reserva fiscal estimada.

El pagador no instala wallet ni paga gas. La demo no mueve pesos reales. En cadena solo se guardan hashes con sal, montos y estados.

## Qué incluye

- Contrato en `contracts/chispazo_stellar` con constructor, eventos tipados, hash de recibo y registro de gastos del agente
- Relayer en `server/relayer.ts` que firma, envía y confirma cada llamada
- Estado local en SQLite
- Simulador bancario idempotente por `payment_ref`
- Reserva fiscal estimada sobre el total con IVA incluido: `total * 16 / 116`
- Cotización con respaldo `simulated_fallback`
- Adaptador Etherfuse `live` o `testnet_sim`
- Panel único en `/` con las vistas Cliente, Comercio y ChIspA
- Bot de cobro, página `/pagar/:id` y adaptador de WhatsApp Cloud API
- Asistente del comercio con recibos verificables, CFDI de prueba y reportes
- Agente ChIspA con allowance de la tesorería, pago al proveedor de prueba y reporte de gastos

## Testnet de esta entrega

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

`/verificar/rx_69b4305adb06` recalcula el hash y lo compara con el contrato.

## Real y simulado

Real en Stellar Testnet: identidades, fondeo con Friendbot, contrato, issue, settle, recibo, allowance, `transfer-from` y registro del gasto.

Simulado: pago bancario, WhatsApp sin credenciales, CFDI demo sin validez fiscal, cotización `simulated_fallback` y Etherfuse `testnet_sim`. x402 y MPP no entran en esta demo.

## Comandos

```bash
cargo test -p chispazo_stellar
npm install
npm test
npm run setup:testnet
npm start
```

`npm run setup:testnet` crea y fondea `chispa-relayer`, `treasury`, `chispa` y `supplier-test`, despliega el contrato y escribe `.env` sin imprimir secretos. `npm run setup:agent` solo recrea las identidades del agente. Luego abre `http://127.0.0.1:4177`. El panel está en `/`. El QR abre `/pagar/:id`. Las escrituras de `/api/stellar/*` y la lectura `GET /api/stellar/receivables/:id` piden `Authorization: Bearer` con `CHISPAZO_WRITE_TOKEN`. En loopback el servidor imprime el token y el panel lo pide en el formulario. El `Host` tiene que ser loopback. Si `HOST` no es loopback, hacen falta token, certificado TLS y clave. Sin credenciales de WhatsApp el bot corre en modo demo. El PDF público de `/api/verificar/:id.pdf` es de solo lectura.

Detalle de arquitectura, límites y hashes: [`docs/orbit-stellar-mvp.md`](docs/orbit-stellar-mvp.md).

## Variables

Copia `.env.example`. No pongas secretos ni keypairs en el repositorio.

| Variable | Uso |
| --- | --- |
| `STELLAR_NETWORK` | `testnet` |
| `STELLAR_RPC_URL` | RPC de Stellar Testnet |
| `STELLAR_CONTRACT_ID` | Contract id, cuando exista |
| `STELLAR_RELAYER_SECRET` | Secreto del relayer, solo en el servidor |
| `CHISPAZO_WRITE_TOKEN` | Token de las escrituras HTTP. Obligatorio fuera de loopback |
| `CHISPAZO_SESSION_LIMIT` | Sesiones nuevas del simulador por IP en la ventana |
| `CHISPAZO_MESSAGE_LIMIT` | Mensajes por sesión en la ventana |
| `CHISPAZO_CHECKOUT_LIMIT` | Cobros por sesión en la ventana |
| `CHISPAZO_PUBLIC_RELAYER_MAX` | Escrituras públicas simultáneas en la cola del relayer |
| `CHISPAZO_AI_TIMEOUT_MS` | Tiempo máximo de una llamada al modelo |
| `CHISPAZO_AI_SESSION_LIMIT` | Llamadas al modelo por sesión en la ventana |
| `CHISPAZO_TLS_CERT` | Certificado TLS. Obligatorio fuera de loopback |
| `CHISPAZO_TLS_KEY` | Clave TLS. Obligatoria fuera de loopback |
| `CHISPAZO_ALLOWED_HOSTS` | Hosts extra permitidos. Obligatorio si `HOST` es `0.0.0.0` |
| `CHISPAZO_DB_PATH` | Ruta de SQLite. Vacío = `data/chispazo.sqlite` |
| `STELLAR_QUOTE_URL` | Feed opcional de cotización |
| `ETHERFUSE_MODE` | `testnet_sim` o `live` |
| `ETHERFUSE_API_URL` | Endpoint live, si existe |
| `ETHERFUSE_API_KEY` | Credencial live, solo en el servidor |
| `WHATSAPP_TOKEN` | Token de Cloud API. Vacío = modo demo |
| `WHATSAPP_PHONE_NUMBER_ID` | Número de prueba de Cloud API |
| `WHATSAPP_APP_SECRET` | Secreto para `X-Hub-Signature-256` |
| `WHATSAPP_VERIFY_TOKEN` | Token de verificación del webhook |
| `WHATSAPP_TEST_NUMBER` | Si existe, solo ese remitente entra al bot |
| `CHISPAZO_CHARGE_TTL_SECONDS` | Vencimiento del cobro. Vacío = 900 |
| `CHISPAZO_PUBLIC_URL` | Origen público del QR. Vacío = Host de la petición |
| `CHISPAZO_PUBLIC_RETENTION_MS` | Tiempo que se conservan sesiones inactivas, ids de mensaje y bandeja. Vacío = 86400000 |
| `CHISPAZO_MAX_INBOUND_PER_SESSION` | Ids de mensaje guardados por sesión. Vacío = 200 |
| `CHISPAZO_MAX_INBOUND_PER_CLIENT` | Ids de mensaje guardados por IP del simulador o teléfono de WhatsApp. Vacío = 800 |
| `CHISPAZO_MAX_SESSIONS_PER_CLIENT` | Sesiones guardadas por IP del simulador o teléfono de WhatsApp. Vacío = 20 |
| `CHISPAZO_CHECKOUT_CLIENT_LIMIT` | Cobros por cliente en la ventana. Vacío = 8 |

Explorador: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet).
