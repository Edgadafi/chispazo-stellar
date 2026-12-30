# Chispazo × Stellar — MVP Orbit

Cuentas por cobrar en MXN sobre Stellar Testnet. El pagador y el local no ven wallet ni gas. Un simulador local registra el pago bancario y el relayer del servidor es el único que firma en el contrato.

El panel de la demo está en `/` con tres vistas: Cliente, Comercio y ChIspA. Las rutas `/cliente`, `/comercio` y `/chispa` siguen disponibles.

## Flujo

1. El cliente pide en el simulador de WhatsApp. El servidor calcula el total y entrega el QR.
2. `/pagar/:id` simula el pago bancario con un `payment_ref`. Repetir la misma referencia no vuelve a partir el monto.
3. El contrato separa la reserva fiscal estimada con `total * 16 / 116` y el resto como tesorería operativa. Es una estimación de demo sobre el total con IVA incluido, no un cálculo fiscal.
4. La tesorería se asigna con el adaptador Etherfuse.
5. El recibo queda con hash y QR hacia `/verificar/:id`. Esa página recalcula el hash y lo compara con el contrato.
6. El comercio pide el recibo, el reporte y el CFDI de prueba. Cada venta se factura una sola vez.
7. Después de varias ventas, ChIspA propone reabastecer y paga al proveedor de prueba con un allowance que vence.

## Contrato de esta entrega

- Contract ID: `CASCMS4ONOUPCYOGTLVMOYI5PBGJX6XQHCD7YOKFSYKUEDGHIYDI2EBU`
- WASM: `a9f8528a19baa9d7f00b40a26f31b24a21ab1b3408a598b5b53c4e8ec6bfeec3`
- Deploy: `7d9050a8a13359686dc1dbae7d79f45dd93580cec265dcf87bff0f6e12fe85ff`
- Relayer: `GADYN4FB5IUSV6KXAKWY6HOIILGGSSB22DCILTEUHWM6OKRDMBTLCBGB`
- Tesorería: `GDZ2QVUKPOHBELPADWGVTNXTSVPYVOD3D2S6OILZJINGWZUNFHDNZIKB`
- ChIspA: `GCSRQ2YIND3U6SCJ6SYXKBLT45WAFRAMXJ7IWMI5GOQHTJGA26RCDQIC`
- Proveedor de prueba: `GDQD36ZP76BWUZLZJP5BUTMIUUQHMQLO34DW3AZNYN3U5DYBP4GHZPYC`

`contracts/chispazo_stellar` expone:

- `__constructor`
- `issue_receivable`
- `settle_and_split`
- `allocate_to_etherfuse`
- `attach_receipt`
- `record_agent_spend`
- `get_receivable`
- `get_agent_spend`

El constructor corre una sola vez al desplegar. Los eventos usan `#[contractevent]`. En almacenamiento persistente solo entran hashes con sal, montos y estados. Nombres, teléfonos y RFC no van a la cadena. El TTL se extiende en cada escritura. Los montos usan `i128` con aritmética comprobada. La hora sale de `env.ledger().timestamp()`.

## Hashes reales de la demo

Venta del panel `rx_69b4305adb06`, Café de olla, $35.00:

| Paso | Hash |
| --- | --- |
| Issue | `e53fa0350bde3046da5e3403f9ffc5d3b8f035a8ccb9b2fd9cdd2d67f3864f64` |
| Settle | `4cfbf992e4069b47c048c7ec2551942e9da0c0485afd25d8ee32985aa6586792` |
| Recibo | `3317380f96826bc885be60449936d600a66b0025d7d51182e1761c37d05bee06` |
| Hash del recibo | `a5d7c7bcf8806f4ec18ed937df57d41adb37b25d2ad2b543b513e7c9f4a8509f` |

`/verificar/rx_69b4305adb06` mostró el mismo hash recalculado, local y del contrato.

Pago de ChIspA `pay_bbf7fc22cc4a`, $80.00 al proveedor de prueba:

| Paso | Hash |
| --- | --- |
| Transfer-from | `802454e416918f64dd6e612edc4defd63be4bc546f47f5ea89d8b0bad6d05346` |
| Registro del gasto | `86c03a3a7e83fe131780f7463c486e3f66a8908e3197bba2f9ca102bc006d854` |
| Hash del gasto | `881a89da8001538292350f4ae5336a188b6ce915ef53f218dc1023b168abce19` |

## Qué es real y qué es simulado

Real:

- Identidades de Testnet, Friendbot y despliegue del contrato
- Issue, settle, attach_receipt y record_agent_spend en Testnet
- Allowance de la tesorería y `transfer-from` de ChIspA
- Lectura `get_receivable` por RPC para verificar el recibo

Simulado o de respaldo:

- El pago bancario de `/pagar/:id`
- WhatsApp, si no hay credenciales de Cloud API
- CFDI en modo `demo`, XML sin validez fiscal
- Cotización `simulated_fallback` cuando no hay feed
- Etherfuse en `testnet_sim`
- x402 y MPP quedan fuera de esta demo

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
npm start
```

`npm run setup:testnet` crea y fondea `chispa-relayer`, `treasury`, `chispa` y `supplier-test`, despliega el contrato y escribe `.env` sin imprimir secretos. La pantalla de demo se sirve en `/` con `npm start`.

## Bot de cobro

`server/bots/customer.ts` muestra un catálogo corto, arma el pedido y calcula el total en el servidor. El QR y la liga abren `/pagar/:id`. Esa página muestra el vencimiento y un botón para simular el pago. Al confirmarse, el bot avisa al cliente y manda el recibo.

La vista Cliente del panel y `/cliente` son el simulador tipo WhatsApp. `/webhooks/whatsapp` atiende Cloud API cuando hay token, número, secreto y verify token. El webhook exige `X-Hub-Signature-256` y descarta mensajes repetidos. Sin credenciales la demo usa solo el simulador. Nombres y teléfonos no van a la cadena.

## Asistente del comercio

`server/bots/merchant.ts` atiende la vista Comercio del panel y `/comercio`. El recibo PDF lleva un QR hacia `/verificar/:id`. El CFDI de prueba pide confirmación y cada venta se factura una sola vez. El reporte cubre ventas, IVA estimado, tesorería y gastos del agente, con exportación CSV. RFC y datos fiscales no van a la cadena. El PDF público de verificación es de solo lectura.

## Agente ChIspA

`server/agent/stellar-cli.ts` corre solo comandos permitidos de `stellar-cli` 30.1, sin shell y siempre con `--network testnet` y la passphrase de Testnet. Lee saldo, decimales y allowance. La tesorería otorga a `chispa` un allowance con vencimiento mediante `stellar token approve`. ChIspA paga con `stellar token transfer-from`. El servidor aplica un tope por pago, una lista de proveedores y la conversión a la unidad mínima. Un pago grande se arma con `stellar tx new payment --build-only` y espera aprobación. El pago se reserva antes de enviarlo. Si un envío expira, se consulta el hash cuando existe y no se arma un segundo pago. La cotización de un gasto no puede pasar `CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN`. Cada gasto queda ligado a su hash y aparece en el reporte de la vista ChIspA.

## Pendiente fuera de esta demo

- Conectar un feed de cotización real si existe para testnet.
- Pasar Etherfuse a `live` solo con URL y credencial reales.
- x402, si se activa, queda como recorte opcional.

## Guion de video, unos 2 minutos

1. 0:00–0:15 Abrir `http://127.0.0.1:4177`. Decir que es una demo en Stellar Testnet, sin wallet para el cliente, y que el pago bancario es simulado.
2. 0:15–0:40 En Cliente escribir `menú`, `1` y `pagar`. Abrir el QR o la liga, simular el pago y mostrar el recibo con el enlace a Stellar Expert.
3. 0:40–1:05 Pegar el token. En Comercio pedir `recibo rx_...`, abrir `/verificar/:id` y mostrar que el hash recalculado coincide con el contrato.
4. 1:05–1:25 Preparar y confirmar el CFDI de prueba. Abrir el reporte y decir que el IVA es una estimación y que el RFC no va a la cadena.
5. 1:25–1:50 En ChIspA actualizar estado, otorgar allowance, proponer reabasto y pagar al proveedor. Mostrar el hash del gasto.
6. 1:50–2:00 Cerrar con el contract ID `CASCMS4ONOUPCYOGTLVMOYI5PBGJX6XQHCD7YOKFSYKUEDGHIYDI2EBU` y repetir qué es real y qué es simulado.
