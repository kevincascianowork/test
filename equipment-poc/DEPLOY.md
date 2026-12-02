# Cloudflare deployment (free plan)

1. Create a dedicated D1 database named equipment-checkout-poc. Copy its ID into wrangler.jsonc. Never use Eastern Light's database.
2. From equipment-poc run `npx wrangler d1 execute equipment-checkout-poc --remote --file=schema.sql` then `npx wrangler deploy`.
3. Test the workers.dev URL before adding an unused custom hostname. In Cloudflare inspect DNS and existing Worker routes; do not replace existing records. Attach a dedicated subdomain as a Worker Custom Domain.
4. Verify HTTPS camera permission on physical iPhone and Android devices. Use only the five fictional demo serials. Select different fictional actors on two devices to verify shared state.

The demo uses public CDN-hosted open-source scanning libraries and local OCR; production must self-host dependencies and use approved hosting plus real authentication. No real military data. Public demo actor selection is not authentication. No production authorization is implied.
