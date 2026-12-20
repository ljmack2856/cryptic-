CRYPTOBITPESA ADMIN STARTER

1. Extract the admin folder into the ROOT of your existing CryptoBitPesa project.
2. Open admin/js/admin-config.js and confirm the Supabase URL and publishable key.
3. Open admin/index.html in your browser (preferably through your existing local development server).
4. Sign in using the email/password of the account registered in public.platform_admins.
5. The dashboard checks the signed-in account with supabase.rpc('is_super_admin').

IMPORTANT:
- This starter does not contain a service-role key.
- Do not add a service-role key to browser JavaScript.
- Deposits and withdrawals are intentionally READ-ONLY in this first pass. Approval/rejection controls should only be added after we make the existing deposit-credit triggers idempotent and implement safe server-side admin actions.
- The pages use the schema discussed so far. If a column name differs in your live database, tell me the exact error and we will adjust it.
- Your existing user-facing pages are not modified.
