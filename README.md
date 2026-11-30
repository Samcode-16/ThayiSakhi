# ThayiSakhi (ತಾಯಿಸಖಿ)

A Kannada/English voice-first maternal and newborn care prototype for mothers and ASHA workers.
It is a workflow demo, not a medical diagnosis or an emergency-response service.

## Run the prototype

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). Docker creates a named volume for local records.
No `.env` file, cloud account, or API key is required.

Without Docker, use Node.js 20 or newer:

```bash
npm install
npm start
```

## Demo flow

- Sign in as an ASHA worker with `asha1` / `1234`.
- The ASHA worker can add a mother and privately share the generated user ID and password.
- Sign in through the mother portal with `lakshmi` / `1234`, or use the newly created account.
- A mother can submit a request for herself, her baby, or both; choose symptoms and a preferred facility; and use voice input or read-aloud prompts.
- The ASHA dashboard can record a visit against a request. The mother can call the worker after 10 hours without a visit and submit a complaint after 24 hours without a timely visit.
- Complaints are stored in the prototype only; they are not sent to the Gram Panchayat or any other recipient.

The demo accounts and passwords are public and must never be used for real personal or health data.
The mother portal has no self-registration or password-change feature.

## Storage and cloud services

By default, the server stores records in `data/thayisakhi.json`. Passwords are stored as salted Node.js `scrypt` hashes.
Browser sessions use HttpOnly cookies and expire after eight hours; the in-memory sessions reset when the server restarts.
Docker preserves the local JSON file in its `thayisakhi-data` volume.

An **already-created** DynamoDB table can be selected by setting `DYNAMODB_TABLE` and `AWS_REGION` (default `ap-south-1`).
The table must have string partition and sort keys named `PK` and `SK`. The server does not create AWS resources.
Provide AWS permissions through the standard AWS credential chain or an attached IAM role; do not put AWS access keys in `.env`.
For an ASHA account in DynamoDB mode, set `ASHA_BOOTSTRAP_USERNAME` and `ASHA_BOOTSTRAP_PASSWORD` before starting the server.
Keep `DYNAMODB_TABLE` unset to avoid all DynamoDB use and costs.

Copy `.env.example` to `.env` only when configuring optional voice or cloud settings. Sarvam speech services are called only
when `SARVAM_API_KEY` is configured; otherwise the app uses browser voice features where supported. The app does not require
AI services to start or demonstrate the main workflow.

## Health workflow and safety

Maternal requests do not show emergency or urgency labels. ASHA-only screening and visit tools use rule-based indicators,
not an AI model. The mother-facing confirmation explains follow-up, and advises contacting a nearby health centre or 108
if a problem becomes severe. This prototype does not send notifications or monitor whether a worker is available.

The local JSON file is not encrypted. Use fictional/demo data only; this project is not ready for production or real patient records.

## Tests

```bash
npm test
```
