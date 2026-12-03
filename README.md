# AMWEMARI

Mfumo wa usimamizi wa biashara wa EAM VENTURES. Frontend ya sasa inahudumiwa na Cloudflare Workers; Supabase inasimamia uthibitishaji, data na RPC za miamala.

## Production
- Cloudflare Worker: https://amwemari.eckson.workers.dev
- Supabase project: `eevexpjcyadcjjziwesb`
- Production branch: `main`

## Financial integrity
- Mauzo yanahifadhiwa kupitia RPC ya `create_sale` yenye `request_id` ya idempotency ili retry isirekodi mauzo au kupunguza stock mara mbili.
- Ununuzi wa bidhaa unapitia `record_purchase_with_funding`; UI huonyesha mafanikio baada ya kupokea uthibitisho wa server.
- Rekodi za mauzo zinazosubiri kusawazishwa hazifutwi kabla ya server kuthibitisha risiti.
- Ruhusa za biashara zinathibitishwa na database RPCs kwa mtumiaji na store husika.
- Usibadilishe kanuni za stock, gharama, mauzo au faida bila majaribio ya regression.

## Authentication and local session
- Logout husimamisha auto-refresh, hutumia local sign-out, huondoa session backup na kuweka signed-out marker ili session ya zamani isirejeshwe.
- Translation helper huitwa kwa optional chaining ili kutokuwepo kwake kusizuie workspace kufunguka.

## Regression checks
Run:
```bash
node --test scripts/center-activity.test.mjs scripts/auth-finance-smoke.test.mjs
```

The tests cover Center activity integration, local logout cleanup, sale idempotency, purchase confirmation and translation-helper safety.

## Secrets
Usiweke Supabase service-role keys, API secrets au nywila ndani ya GitHub source. Tumia Cloudflare/GitHub secrets na Supabase Edge Function secrets kwa taarifa za siri.
