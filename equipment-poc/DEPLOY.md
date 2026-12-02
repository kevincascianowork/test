# Equipment Desk test deployment

The public demo is an evaluation environment, not approved for government records.
The manager and member sign-in flows use demo-only accounts; inventory is initially
empty and no example assets are seeded.

## Recognition
- Pinned MediaPipe visual references are used to suggest known equipment models.
- SigLIP compares images locally with a small, equipment-specific vocabulary
  including negative prompts. Build-time text vectors are static; mobile downloads
  the quantized image encoder once and caches it when supported.
- Printed model markings and exact serial text/barcodes determine identification.
  Live recognition refuses unrelated generic guesses. Appearance alone never
  identifies an individual serialized object.
- Manager intake advances from the equipment view to the label automatically and
  prefills verified/repeated serial reads; the manager reviews before saving.
- Member checkout/return requires an exact registered serial and confirmation.
- Camera pixels stay on the device. Only numeric reference vectors and fields
  explicitly saved by a manager are sent to the app. Model files are downloaded
  from Hugging Face, runtime dependencies from pinned CDN versions.

## Deploy
The repository's equipment-demo workflow provisions/locates its dedicated D1
database, builds the pinned static runtime, executes isolated tests and deploys
the Worker. Never point this app at another application's database. Verify
HTTPS camera access on a physical iPhone and Android phone; browser tests
cannot replicate hardware focus, glare, or engraved label quality.

Production needs approved hosting/authentication, access control, authorization,
and a security review before actual government inventory is entered.
