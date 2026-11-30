# E-signature provider configuration

CreatorsHQ keeps provider activation disabled by default:

```env
ESIGNATURE_PROVIDER=mock
ESIGNATURE_PROVIDER_URL=
ESIGNATURE_PROVIDER_TOKEN=
ESIGNATURE_WEBHOOK_SECRET=generate-a-random-secret
```

The mock adapter is suitable only for unit tests and disposable environments.
It stores uploaded PDFs in the private `signed_documents` Supabase bucket and
returns a five-minute signed URL to an authorized agreement participant.

For a reviewed provider adapter, set `ESIGNATURE_PROVIDER=http` and provide a
test-only HTTPS base URL and token. The adapter expects these provider-facing
operations:

- `POST /signature-requests` with `{ agreementId, documentVersion }`, returning `{ id, status }`.
- `POST /signature-requests/:id/document` with `{ filename, contentBase64 }`, returning `{ path }`.
- `GET /signature-requests/:id/document?path=...`, returning PDF bytes.

Configure the provider callback to `POST /api/esignatures/webhook`. The callback
body is verified with an HMAC-SHA256 hex digest in `x-esignature-signature`, and
`eventId` is stored as a unique event key so retries are harmless. The adapter
must be reviewed against the provider's actual API before activation; this
generic contract is not a claim of legal enforceability. Legal effect depends
on the signing provider, consent/audit requirements, and jurisdiction-specific
review.
