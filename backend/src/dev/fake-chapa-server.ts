import { createFakeChapa } from "./fake-chapa.js";

const port = Number(process.env.FAKE_CHAPA_PORT ?? 4200);
const { app } = createFakeChapa({
  publicUrl: process.env.FAKE_CHAPA_PUBLIC_URL ?? `http://localhost:${port}`,
  secretKey: process.env.CHAPA_SECRET_KEY ?? "CHASECK_TEST-local-fake",
  webhook: {
    url: process.env.FAKE_CHAPA_WEBHOOK_URL ?? "http://localhost:4000/api/payments/chapa/webhook",
    secret: process.env.CHAPA_WEBHOOK_SECRET ?? "local-webhook-secret",
  },
});
app.listen(port, () => console.log(`Practice payment service on port ${port}. No real money moves.`));
