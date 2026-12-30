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

## Comandos

```bash
cargo test -p chispazo_stellar
npm install
npm test
npm run setup:testnet
npm start
```

`npm run setup:testnet` crea la identidad del relayer, la fondea con Friendbot y despliega el contrato. Luego abre `http://127.0.0.1:4177`. Las escrituras de `/api/stellar/*` piden `Authorization: Bearer` con `CHISPAZO_WRITE_TOKEN`. En loopback la página local recibe ese token. Si `HOST` no es loopback, el token de entorno es obligatorio.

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
| `CHISPAZO_DB_PATH` | Ruta de SQLite. Vacío = `data/chispazo.sqlite` |
| `STELLAR_QUOTE_URL` | Feed opcional de cotización |
| `ETHERFUSE_MODE` | `testnet_sim` o `live` |
| `ETHERFUSE_API_URL` | Endpoint live, si existe |
| `ETHERFUSE_API_KEY` | Credencial live, solo en el servidor |

Explorador: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet).
