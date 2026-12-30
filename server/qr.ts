/**
 * QR del cobro. El contenido es la liga pública de /pagar, nunca un teléfono.
 */
import QRCode from "qrcode";

export async function qrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    type: "png",
    width: 320,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#0F172A", light: "#F8FAFC" },
  });
}
