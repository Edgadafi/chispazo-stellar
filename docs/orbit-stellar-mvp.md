# Chispazo × Stellar — MVP Orbit

Cuentas por cobrar en MXN sobre Stellar Testnet. El pagador y el local no ven wallet ni gas. Un simulador local registra el pago bancario y un relayer de servidor es el único que podría firmar en Soroban.

## Flujo

1. Se emite una cuenta por cobrar en centavos de MXN.
2. El simulador bancario liquida con un `payment_ref`. Repetir la misma referencia no vuelve a partir el monto.
3. El contrato separa 16% como reserva fiscal estimada y el resto como tesorería operativa. Es una estimación de demo, no un cálculo fiscal.
4. La tesorería se asigna con el adaptador Etherfuse.
5. Cada paso guarda un hash de auditoría y la hora.

## Contrato

`contracts/chispazo_stellar` expone:

- `issue_receivable`
- `settle_and_split`
- `allocate_to_etherfuse`
- `get_receivable`

Eventos: emisión, liquidación y asignación. El almacenamiento persistente extiende su TTL en cada escritura. Los montos usan `i128` con suma, resta, multiplicación y división comprobadas. Soroban también ofrece `I256` y `U256` para valores que no caben en 128 bits; este contrato no los usa porque el monto máximo es 50,000.00 MXN. La hora sale de `env.ledger().timestamp()`, la marca temporal del ledger.

## Respaldos honestos

- Si `STELLAR_QUOTE_URL` no responde, la cotización queda marcada `simulated_fallback`. La referencia 1 no es un precio de mercado.
- Si `ETHERFUSE_MODE` no es `live`, o faltan URL y credencial, el adaptador usa `testnet_sim` y no llama a Etherfuse.
- Si no hay `STELLAR_CONTRACT_ID`, no se inventa un enlace a Stellar Expert. La demo lo dice.
- Aunque existan contrato y secreto de relayer, este MVP todavía no envía la transacción firmada. El estado queda `local_only`.

## Comandos

```bash
cargo test -p chispazo_stellar
npm test
```

La pantalla de demo se sirve en `/` con `npm start`. El simulador y los adaptadores viven en `server/` y guardan el estado en memoria, así que se pierde al reiniciar.

## Pendiente para Testnet

- Desplegar el contrato en Stellar Testnet y guardar el contract id.
- Fondear la cuenta del relayer con Friendbot y firmar `issue`, `settle` y `allocate`.
- Publicar el hash de la transacción y el enlace `https://stellar.expert/explorer/testnet/tx/...`.
- Conectar un feed de cotización real si existe para testnet.
- Pasar Etherfuse a `live` solo con URL y credencial reales.
