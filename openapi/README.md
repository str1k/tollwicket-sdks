# Tollwicket OpenAPI Spec

`tollwicket.openapi.json` is a snapshot of the live OpenAPI 3.1 spec served at:

  https://auth.tollwicket.com/v1/openapi.json

The live endpoint is authoritative. This snapshot exists so you can:
- Generate clients offline (`openapi-generator`, `oapi-codegen`, etc.)
- Diff API changes across SDK releases
- Browse the schema without a network round-trip

The snapshot is refreshed manually for now. If you suspect drift, refetch:

```bash
curl -sS https://auth.tollwicket.com/v1/openapi.json -o openapi/tollwicket.openapi.json
```

For an interactive view, see [tollwicket.com/docs](https://tollwicket.com/docs).
