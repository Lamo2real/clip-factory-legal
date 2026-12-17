## Many users (CONTRACTS §107)

One Cognito pool, one table, one bucket. A person is their Cognito `sub`; every item is `USER#{sub}` and every file
`…/{sub}/…`, so people never share data. The owner is the item `TENANT` / `OWNER`. Platform tokens are per person
(`cf-prod/platforms/users/{sub}/…`), the developer app keys are the owner's one shared secret, and `ACCTOWNER` maps a
platform account to its person (also used by webhooks). Invites go through Cognito's email with the CustomMessage
Lambda `cf-prod-invite-email`; the person opens `/welcome`, signs in with the emailed code and picks a password.
