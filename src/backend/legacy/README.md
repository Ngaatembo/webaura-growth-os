# Legacy services

Written for Supabase and never reachable from the Worker. Not compiled, tested or deployed. Kept as reference while the useful parts are ported.

Do not copy as is: `workflow-service.ts` uses `eval` and approves steps by itself outside production, `e2e-workflow.ts` reports sends that never happened, and `integration-service.ts` uses an unsigned OAuth state.

Delete a file once its replacement works.
