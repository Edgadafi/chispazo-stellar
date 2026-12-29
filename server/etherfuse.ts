/**
 * Adaptador Etherfuse.
 * live solo se intenta si hay URL y credencial. Sin eso, el modo es testnet_sim
 * y no se finge una llamada real.
 */

export type EtherfuseMode = "live" | "testnet_sim";

export type EtherfuseAllocation = {
  mode: EtherfuseMode;
  accepted: boolean;
  reference: string;
  note: string;
};

export function etherfuseMode(): EtherfuseMode {
  const requested = (process.env.ETHERFUSE_MODE || "testnet_sim").trim();
  const url = process.env.ETHERFUSE_API_URL?.trim() || "";
  const key = process.env.ETHERFUSE_API_KEY?.trim() || "";
  if (requested === "live" && url && key.length >= 8) return "live";
  return "testnet_sim";
}

export async function allocateEtherfuse(input: {
  receivableId: string;
  treasuryCents: number;
}): Promise<EtherfuseAllocation> {
  const mode = etherfuseMode();
  if (mode === "testnet_sim") {
    return {
      mode,
      accepted: true,
      reference: `sim_${input.receivableId}`,
      note: "Simulación de testnet. No se llamó a Etherfuse porque no hay modo live con credenciales.",
    };
  }

  const url = process.env.ETHERFUSE_API_URL!.trim();
  const key = process.env.ETHERFUSE_API_KEY!.trim();
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      receivable_id: input.receivableId,
      treasury_cents: input.treasuryCents,
      currency: "MXN",
    }),
  });
  if (!res.ok) {
    return {
      mode,
      accepted: false,
      reference: "",
      note: `Etherfuse respondió ${res.status}. La cuenta por cobrar no se marcó como asignada.`,
    };
  }
  return {
    mode,
    accepted: true,
    reference: `live_${input.receivableId}`,
    note: "Asignación enviada al endpoint live configurado.",
  };
}
