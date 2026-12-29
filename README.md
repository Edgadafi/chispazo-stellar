# Chispazo × Stellar

Cuentas por cobrar en MXN para el hackathon Orbit, track de pagos. El comercio registra la venta, un simulador local confirma el pago bancario y el contrato Soroban separa tesorería y reserva fiscal.

El pagador no instala wallet ni paga gas. La demo no mueve pesos reales y no finge un despliegue en Testnet.

## Qué incluye

- Contrato en `contracts/chispazo_stellar`
- Simulador bancario idempotente por `payment_ref`
- Cotización con respaldo `simulated_fallback`
- Adaptador Etherfuse `live` o `testnet_sim`
- Servidor local en `server/` y pantalla de demo en `public/`
- Enlace a Stellar Expert Testnet solo cuando hay contract id

## Comandos

```bash
cargo test -p chispazo_stellar
npm install
npm test
npm start
```

Luego abre `http://127.0.0.1:4177`. El servidor escucha solo en tu máquina porque el simulador no tiene autenticación.

Detalle de arquitectura, límites y pendientes: [`docs/orbit-stellar-mvp.md`](docs/orbit-stellar-mvp.md).

## Variables

Copia `.env.example`. No pongas secretos ni keypairs en el repositorio.

| Variable | Uso |
| --- | --- |
| `STELLAR_NETWORK` | `testnet` |
| `STELLAR_RPC_URL` | RPC de Stellar Testnet |
| `STELLAR_CONTRACT_ID` | Contract id, cuando exista |
| `STELLAR_RELAYER_SECRET` | Secreto del relayer, solo en el servidor |
| `STELLAR_QUOTE_URL` | Feed opcional de cotización |
| `ETHERFUSE_MODE` | `testnet_sim` o `live` |
| `ETHERFUSE_API_URL` | Endpoint live, si existe |
| `ETHERFUSE_API_KEY` | Credencial live, solo en el servidor |

Explorador: [Stellar Expert Testnet](https://stellar.expert/explorer/testnet).
