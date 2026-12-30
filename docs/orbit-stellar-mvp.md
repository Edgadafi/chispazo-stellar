# Chispazo × Stellar — MVP Orbit

Cuentas por cobrar en MXN sobre Stellar Testnet. El pagador y el local no ven wallet ni gas. Un simulador local registra el pago bancario y el relayer del servidor es el único que firma en el contrato.

## Flujo

1. Se emite una cuenta por cobrar en centavos de MXN.
2. El simulador bancario liquida con un `payment_ref`. Repetir la misma referencia no vuelve a partir el monto.
3. El contrato separa la reserva fiscal estimada con `total * 16 / 116` y el resto como tesorería operativa. Es una estimación de demo sobre el total con IVA incluido, no un cálculo fiscal.
4. La tesorería se asigna con el adaptador Etherfuse.
5. Cada paso guarda un hash de auditoría. Si hay contrato y relayer, también guarda el hash de la transacción y el enlace a Stellar Expert.

## Contrato

`contracts/chispazo_stellar` expone:

- `__constructor`
- `issue_receivable`
- `settle_and_split`
- `allocate_to_etherfuse`
- `attach_receipt`
- `record_agent_spend`
- `get_receivable`
- `get_agent_spend`

El constructor corre una sola vez al desplegar. Los eventos usan `#[contractevent]`. En almacenamiento persistente solo entran hashes con sal, montos y estados. Nombres y teléfonos no van a la cadena. El TTL se extiende en cada escritura. Los montos usan `i128` con aritmética comprobada. La hora sale de `env.ledger().timestamp()`.

## Relayer y estado local

`server/relayer.ts` firma con el secreto del servidor, envía por RPC y espera la confirmación. Las escrituras se serializan. Si el SDK deja una transacción pendiente, el relayer extrae el hash del error y confirma ese hash antes de firmar otra. Cada operación confirmada guarda su hash y `https://stellar.expert/explorer/testnet/tx/...`.

El estado de la demo vive en SQLite local. El registro local se guarda antes de publicar en Testnet. La sal de los hashes también queda en SQLite y no se publica. Las escrituras HTTP y la lectura de una cuenta por cobrar piden `CHISPAZO_WRITE_TOKEN`. El servidor rechaza un `Host` que no esté permitido. Fuera de loopback solo escucha con TLS.

## Respaldos honestos

- Si `STELLAR_QUOTE_URL` no responde, la cotización queda marcada `simulated_fallback`. La referencia 1 no es un precio de mercado.
- Si `ETHERFUSE_MODE` no es `live`, o faltan URL y credencial, el adaptador usa `testnet_sim` y no llama a Etherfuse.
- Si no hay `STELLAR_CONTRACT_ID` o secreto de relayer, el registro queda `local_only` y no se inventa un hash de transacción.
- La reserva fiscal siempre se marca como estimación.

## Comandos

```bash
cargo test -p chispazo_stellar
npm test
npm run setup:testnet
```

La pantalla de demo se sirve en `/` con `npm start`.

## Bot de cobro

`server/bots/customer.ts` muestra un catálogo corto, arma el pedido y calcula el total en el servidor. El QR y la liga abren `/pagar/:id`. Esa página muestra el vencimiento y un botón para simular el pago. Al confirmarse, el bot avisa al cliente y manda el recibo.

`/cliente` es el simulador tipo WhatsApp. `/webhooks/whatsapp` atiende Cloud API cuando hay token, número, secreto y verify token. El webhook exige `X-Hub-Signature-256` y descarta mensajes repetidos. Sin credenciales la demo usa solo el simulador. Nombres y teléfonos no van a la cadena.

## Agente ChIspA

`server/agent/stellar-cli.ts` corre solo comandos permitidos de `stellar-cli` 30.1, sin shell y siempre con `--network testnet`. Lee saldo, decimales y allowance. La tesorería otorga a `chispa` un allowance con vencimiento mediante `stellar token approve`. ChIspA paga con `stellar token transfer-from`. El servidor aplica un tope por pago, una lista de proveedores y la conversión a la unidad mínima. Un pago grande se arma con `stellar tx new payment --build-only` y espera aprobación. El pago se reserva antes de enviarlo. Si un envío expira, se consulta el hash cuando existe y no se arma un segundo pago. La cotización de un gasto no puede pasar `CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN`. Cada gasto queda ligado a su hash y aparece en el reporte de `/chispa`.

## Pendiente después de esta base

- Asistente del comercio.
- Recibos verificables en `/verificar/:id`.
- Conectar un feed de cotización real si existe para testnet.
- Pasar Etherfuse a `live` solo con URL y credencial reales.
