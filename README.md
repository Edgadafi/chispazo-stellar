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
- Servidor local en `server/` y pantalla de demo en `public/`
- Bot de cobro en `/cliente`, página `/pagar/:id` y adaptador de WhatsApp Cloud API
- Agente ChIspA en `/chispa`: allowance de la tesorería, pago al proveedor de prueba y reporte de gastos

## Comandos

```bash
cargo test -p chispazo_stellar
npm install
npm test
npm run setup:testnet
npm run setup:agent
npm start
```

`npm run setup:testnet` crea la identidad del relayer, la fondea con Friendbot y despliega el contrato. `npm run setup:agent` crea y fondea `treasury`, `chispa` y `supplier-test`. Luego abre `http://127.0.0.1:4177`. El cliente pide en `/cliente`. El QR abre `/pagar/:id`. ChIspA propone el reabasto en `/chispa`. Las escrituras de `/api/stellar/*` y la lectura `GET /api/stellar/receivables/:id` piden `Authorization: Bearer` con `CHISPAZO_WRITE_TOKEN`. En loopback el servidor imprime el token y la página lo pide en el formulario. El `Host` tiene que ser loopback. Si `HOST` no es loopback, hacen falta token, certificado TLS y clave. Sin credenciales de WhatsApp el bot corre en modo demo.

Detalle de arquitectura, límites y pendientes: [`docs/orbit-stellar-mvp.md`](docs/orbit-stellar-mvp.md).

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
| `CHISPAZO_SESSION_LIMIT` | Sesiones nuevas del simulador por IP en la ventana |
| `CHISPAZO_MESSAGE_LIMIT` | Mensajes por sesión en la ventana |
| `CHISPAZO_CHECKOUT_LIMIT` | Cobros por sesión en la ventana |
| `CHISPAZO_PUBLIC_RELAYER_MAX` | Escrituras públicas simultáneas en la cola del relayer |
| `CHISPAZO_AI_TIMEOUT_MS` | Tiempo máximo de una llamada al modelo |
| `CHISPAZO_AI_SESSION_LIMIT` | Llamadas al modelo por sesión en la ventana |
| `CHISPAZO_PUBLIC_RETENTION_MS` | Tiempo que se conservan sesiones inactivas, ids de mensaje y bandeja. Vacío = 86400000 |
| `CHISPAZO_MAX_INBOUND_PER_SESSION` | Ids de mensaje guardados por sesión. Vacío = 200 |
| `CHISPAZO_MAX_INBOUND_PER_CLIENT` | Ids de mensaje guardados por IP del simulador o teléfono de WhatsApp. Vacío = 800 |
| `CHISPAZO_MAX_SESSIONS_PER_CLIENT` | Sesiones guardadas por IP del simulador o teléfono de WhatsApp. Vacío = 20 |
| `CHISPAZO_CHECKOUT_CLIENT_LIMIT` | Cobros por cliente en la ventana. Vacío = 8 |

Explorador: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet).
