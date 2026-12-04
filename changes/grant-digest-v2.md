- tafs cloud: an approval checks a connection's digest as the phone does, with `digest_v: 2` over the words shown,
  their language and the request; any other version, or v2 without its words, is refused, never read as v1. The
  grant list is read from the connection server in the app's own language. `vectors/grant-digest.json` holds the
  cases, planque's shared digest among them ([docs/secure-connection.md](../docs/secure-connection.md)).
