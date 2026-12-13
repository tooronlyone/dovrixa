import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { loadVerifiedQrPng, OFFICIAL_PAYMENT_QR } from "@/lib/payment-qr";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const pngBuffer = await loadVerifiedQrPng();

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(pngBuffer.length),
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "X-Content-Type-Options": "nosniff",
        "X-QR-SHA256": OFFICIAL_PAYMENT_QR.sha256,
        "X-QR-Receiver": OFFICIAL_PAYMENT_QR.raastId,
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    console.error("QR Integrity Verification Failure:", error);
    return NextResponse.json(
      { error: "Payment QR failed security integrity verification. Contact D-HAG support." },
      { status: 500 }
    );
  }
}
