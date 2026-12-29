# Scraper provisioning runbook

This runbook lists the accounts, secrets and checks that the hardware scraper needs. The design is in `docs/scraper-design.md`, and the coded defaults are in `docs/scraper-implementation-defaults.md`. You complete the steps that need your own accounts. The code is already in the repository.

## What exists now

| Item | Where | State on 2026-11-26 |
| --- | --- | --- |
| Worker | `https://sdk2.solarsizer.workers.dev` | Running the code of 2026-11-26, which holds the trust thresholds, the dashboard, the archive promotion and the image hash. Every push to `main` deploys it. |
| D1 database | `solar-sizer-sdk2`, id `5abe0992-246a-43a9-aaf1-06c89c3d5872` | Migrations `0001` to `0013` applied. `0013` was applied by hand on 2026-11-26, because the daily row write cap blocked the deploy workflow. The tables were measured on 2026-11-26: 3,796 offers, 1,239 candidates, 3,485 queued images, 32 price rows, 40 manual rows, 19 products and 54 devices. |
| `scraper-alert` label | `oraekene/Solar_Sizer_SDK2` | Created. |
| Kapso command line tool | This machine | Installed, not logged in. |
| FreeLLMAPI gateway | This machine | Running on `127.0.0.1:3001`. The task `FreeLLMAPI Router` starts it at every logon. The drainer reads the images through it. |
| Fly.io command line tool | This machine | Installed at `C:\Users\rotim\.fly\bin\flyctl.exe`. Not used. The owner cannot pay for a plan, so the host is this machine. |
| `fly.toml` | Repository root | Written and committed. It holds the app name, the region, the volume and the process. It is only for a future paid plan. |
| `Solar Sizer Jiji Scrape` task | This machine | Runs every day at 23:30 local time. It crawls Jiji and writes to the Worker. |
| `Solar Sizer Enrichment Drainer` task | This machine | Runs the image drainer at every logon. It reads the gateway key from the local gateway database and writes the result back to the Worker. It also runs the image hash script in Step 5. |
| Pillow 13.0.0 | This machine | Installed in Python 3.14 on 2026-11-17. `scraper/host/image_hash.py` uses it to compute the difference hash and the thumbnail of one picture. |
| Host secrets file | `C:\Users\rotim\AppData\Local\Temp\opencode\host-secrets.env` | Prepared on 2026-11-16 with `ENCRYPTION_KEY`, `FREEAPI_CONFIG_JSON`, `ADMIN_PASSWORD` and `WORKER_URL`. It stays outside the repository. |
| GitHub Actions secrets | `oraekene/Solar_Sizer_SDK2` | `WORKER_URL`, `ADMIN_PASSWORD`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. The deploy workflow passed on 2026-11-15. |
| Worker secrets | Cloudflare | `ADMIN_PASSWORD` holds the owner's value. `KAPSO_API_KEY`, `KAPSO_PHONE_NUMBER_ID` and `KAPSO_ALERT_TO` are set. `KAPSO_TEMPLATE_NAME` is deliberately unset until the owner connects a production number and Meta approves the template. |

## What is open now

1. WhatsApp alerts are disabled until the owner connects a production number, Meta approves the template and the `KAPSO_TEMPLATE_NAME` secret is set. The GitHub issue is the alert of record for now. See Step 6.
2. The host is this machine. The task `Solar Sizer Enrichment Drainer` starts the drainer at every logon, and it calls the local gateway on `127.0.0.1:3001`. It runs only while the owner is signed on, so the image queue grows when the PC is off. See Step 5.
3. The free D1 plan allows 100,000 rows written a day for the whole account, and `modelmap` alone used 130,564 rows in 18 hours on 2026-11-17. Its cron now runs once a day, so the scraper can write again after 00:00 UTC. The owner chose two or three daily batches inside that cap, so no paid plan is bought. See the plan below.
4. Jiji answers the GitHub runner with a Cloudflare challenge on every path, so the runner holds no Jiji offer. This machine reaches Jiji, so the Jiji crawl runs here. See Step 4b.
5. Migration `0013` was applied by hand on 2026-11-26, so it is no longer waiting on the cap. A future migration still waits for the cap to reset.
6. The four internet prices below were chosen from the catalogue and are not from a confirmed price list. Confirm them in the Hardware DB.
7. The full list of open and partly built items is in `docs/scraper-open-items.md`.

## The first live crawl

The live state on 2026-11-16: three GitHub discovery runs and one sweep passed, then a Jiji only run from this machine added 57 offers and a second added 291. The database held 533 offers, 139 candidates and 537 queued images. Nothing was published and the 40 manual rows are untouched. Every write then failed because the account used its daily D1 rows, so the drainer logged a queue error every 30 seconds and kept running.

## The first backfill batch

The first backfill batch ran on 2026-11-18 from this machine, because the Jiji paths refuse the GitHub runner. The script is `C:\Users\rotim\.local\solar-sizer-scraper\run-backfill.ps1` and the log is `C:\Users\rotim\.local\solar-sizer-scraper\backfill.log`. It runs one leg per source and each leg has its own request budget.

| Leg | Requests | Pages | New listings | Run status |
| --- | --- | --- | --- | --- |
| Jiji | 1,800 | 941 | 867 | partial, because the request budget ran out |
| Jumia | 358 | 188 | 170 | ok |
| SolarShopNigeria | 4 | 4 | 0 | ok, because the shop holds 13 products and every one of them was already in the pool |
| Total | | | 1,037 | |

The database holds 2,118 offers after the batch and the nightly Jiji job, with 645 candidates, 1,857 queued images and the 40 manual rows untouched.

## The second backfill batch

The daily backfill task ran the second batch on 2026-11-19. The task waits for the image queue to drain before it crawls, because the daily D1 row cap covers the crawl and the images together. The queue was empty at 12:03 local time, and the task crawled after that.

| Leg | Requests | Pages | New listings | Run status |
| --- | --- | --- | --- | --- |
| Jiji | 1,600 | 854 | 752 | partial, because the request budget ran out |
| Jumia | 84 | 51 | 33 | ok |
| SolarShopNigeria | 4 | 4 | 0 | ok, because the shop holds 13 products and every one of them was already in the pool |
| Total | | | 785 | |

The database holds 2,903 offers, 962 candidates, 2,898 queued images, 22 run reports and the 40 manual rows untouched. The image queue is empty and no row is left in the failed state.

The drainer reads about 3.6 images a minute, so a batch of 1,000 listings needs about 7 hours to drain fully. Of 1,155 attempts, 39 failed, which is 3.4 percent. The failures were image downloads that did not reach the source site, gateway errors with status 502, image reads that ran out of time, and a few results that the Worker refuses with status 400 because the model sent a field the validator does not allow. A failed row is tried again up to three times.

### The zero that the model gives for a hidden value

On 2026-11-19 the daily batch added 785 new listings, and 41 image reads failed with status 400. Every one of them had the same cause. The model writes zero for a value it cannot see in the picture, so a battery picture came back with zero watts and zero efficiency, and the Worker refused any zero. The drainer read the same picture three times and gave up, and 25 rows were left in the failed state.

The validator now drops a zero the way it drops a missing value, so the other readings of the answer are kept. The drainer also keeps the refusal message of the Worker in its log, so a refusal can be read instead of guessed. The 25 rows were put back to pending so the fixed Worker could read them again, and the queue drained to zero failed rows.

Run the next batch only when the queue holds no pending rows. The drain costs more rows than the crawl, so a batch that runs while the queue is full spends the day on images.

### The daily backfill task

The task `Solar Sizer Backfill` runs every day at 06:00 local time. It waits for the image queue to drain before it crawls, because the daily D1 row cap covers the crawl and the images together. The batch numbers are set in the task action, and the script takes them as parameters.

| Parameter | Default | The daily task |
| --- | --- | --- |
| `-JijiRequests` | 1800 | 1600 |
| `-JijiPages` | 2000 | 1600 |
| `-JijiProducts` | 300 | 700 |
| `-JumiaRequests` | 800 | 600 |
| `-JumiaPages` | 1000 | 800 |
| `-JumiaProducts` | 200 | 300 |
| `-SolarShopRequests` | 400 | 100 |
| `-SolarShopPages` | 600 | 100 |
| `-SolarShopProducts` | 150 | 50 |
| `-WaitMinutes` | 180 | 180 |

The first batch gave 867 Jiji listings from 1,800 requests, so the daily batch of 1,600 requests gives about 770 Jiji listings and about 280 Jumia listings, which is about 1,050 listings a day.

The count of pending images comes from the database through wrangler, because the Worker queue route claims the rows it returns. A count that cannot be read counts as not empty, so the batch waits rather than writing blind. The task skips the batch and sends an alert when the queue is still full after the wait.

On 2026-11-19 the task started at 10:17 instead of 06:00, because the PC was off while the drainer could not run. It waited for the queue, which fell from 704 pending images to 314 over the first hour.

```powershell
Get-ScheduledTask -TaskName 'Solar Sizer Backfill'
Get-ScheduledTaskInfo -TaskName 'Solar Sizer Backfill'
Get-Content 'C:\Users\rotim\.local\solar-sizer-scraper\backfill.log' -Tail 20
```

## A manual backfill run

The owner wants every new listing, not a sample. The weekly crawl keeps its normal ceilings, and a manual run raises them for one run. The run resumes where the last one stopped, because a listing that is already known is skipped by its exact URL.

Brand discovery uses several verified entry patterns per brand, such as the root Jumia brand store (`/jinko/`) and the category facet (`/solar-panels/jinko/`). The runner tries every pattern in `paths`, so one dead pattern does not hide a living brand store. Every category fetch also harvests brand facet slugs at no extra request cost. Slugs that are not yet in the watchlist are stored in the `discovered_brand_paths` setting and listed in the run report for promotion after a root-store check; they are never added to the watchlist automatically. Products of a new brand are still found through the ordinary category crawl, and existing products do not depend on discovery paths at all: the sweep rechecks each stored direct product URL. A repeated 404 is listed under `dead_paths` in the run report and is a watchlist data fix. Jumia search URLs stay excluded because the robots rules block them.

```powershell
gh workflow run scraper-discovery.yml `
  -f source_request_budget=8000 `
  -f page_budget=8000 `
  -f products_per_path=8000 `
  -f start_delay_ms=0
```

One request per second still applies, so 8000 requests per source takes about 2 hours 15 minutes. The job may run up to 350 minutes.

### The daily row budget

The free D1 plan allows 100,000 rows written a day for the whole account. The cap is shared by every database on the account, so `hermes`, `x-automation` and `modelmap` take part of it. Cloudflare counts one row for the table and one row for every index that the write touches. The index counts below were measured on the live schema.

| Write | Rows written |
| --- | --- |
| `hardware_offers` upsert | 10, which is 1 row and 9 index rows |
| `scraper_queue` insert | 4, which is 1 row and 3 index rows |
| `hardware_candidates` insert | 5, which is 1 row and 4 index rows, for about one candidate in four listings |
| `price_history` insert | 4, which is 1 row and 3 index rows, only when the price moved |
| Draining one queued image | 14, which is 4 for the queue row and 10 for the offer row |

So one new listing costs about 15 rows written, and about 29 rows over its life when the drainer reads the image.

Every run used to send every candidate to the Worker, and the upsert wrote the row again even when the values were the same. The free plan counts that as a write, so one candidate cost about 3.3 rows every time. With about six runs a day and about 600 candidates, that was about 12,000 rows a day, and it grew as the pool grew. The route now reads the stored rows first and writes only the candidates whose values changed, so an unchanged candidate costs nothing. A candidate that a human decided is kept, so a rejected, duplicate, approved or published row is not changed by a later run.

The number of batches per day does not raise the coverage. The daily row budget is the limit, so a day with three batches covers the same listings as a day with one. Three smaller batches waste less when one of them fails, so use three batches once the daily ceiling is known. The owner chose on 2026-11-17 to run three batches a day instead of buying a paid D1 plan.

### What the Jiji feed gives

The feed serves 20 adverts per page and answers at most 1,000 pages for one path, so one path gives at most 20,000 adverts. The `solar-energy-products` path holds 66,220 adverts, so the feed alone cannot reach all of them. The two battery paths hold 9,979 and 10,830 adverts, so the feed reaches all of them.

The feed answers with the sort order the Jiji web page uses. The adapter asks for `sort=new`, so the newest adverts are on the first pages and a new advert is always found there. Without that parameter the feed answers with the relevance order, which moves between requests.

### The batch settings

One batch of 1,500 listings costs about 22,500 rows for the crawl and the same again for the images, which leaves room for the sweep, the drainer and the other three databases. Split the batch across three runs a day, because the cap is per day and not per run.

```powershell
$env:SCRAPER_SOURCE_REQUEST_BUDGET = "3200"
$env:SCRAPER_PAGE_BUDGET = "1600"
$env:SCRAPER_PRODUCTS_PER_PATH = "1600"
```

The request budget must be twice the page budget, because every listing needs a product page and an image download.

The daily cap covers the crawl and the images together. After `modelmap` takes 39,833 rows and the daily Jiji job and sweep take about 9,000 more, about 51,000 rows are left, which is about 1,750 listings a day. The drainer must empty the queue in the same day because the cap resets at 00:00 UTC.

### Who uses the daily rows

The other databases were measured on 2026-11-17 with `npx wrangler d1 insights <name> --time-period 18h`, which counts the rows written by every query in that window.

| Database | Rows written in 18 hours | What writes them |
| --- | --- | --- |
| `modelmap` | 130,564 | Its sync runs every four hours and re-inserts the whole model catalog each time. The `offerings` table alone took 116,403 rows across 40,500 insert statements. After the cron change it wrote 39,833 rows in 24 hours. |
| `hermes` | 0 | Nothing. |
| `x-automation` | 0 | Nothing. |
| `solar-sizer-sdk2` | 0 | Every write failed because the account had already used its daily rows. |

So `modelmap` uses more than the whole daily budget by itself. No batch size works until its writes come down.

The first fix is already done. The `modelmap` Worker cron changed from every four hours to once a day, so its rows fell from 130,564 in 18 hours to 39,833 in the 24 hours after the change. The scraper can write again after 00:00 UTC.

```powershell
$token = (Select-String -Path "$env:USERPROFILE\.wrangler\config\default.toml" -Pattern 'oauth_token = "(.+)"').Matches[0].Groups[1].Value
$account = 'baadb8542499ad04ed9e0432215f3fb6'
$body = '[{"cron": "0 3 * * *"}]'
Invoke-RestMethod -Method Put -Uri "https://api.cloudflare.com/client/v4/accounts/$account/workers/scripts/modelmap/schedules" -Headers @{ Authorization = "Bearer $token"; 'content-type' = 'application/json' } -Body $body
```

The body must be a bare JSON array. Use `[{"cron": "0 */4 * * *"}]` to put the old schedule back and `[]` to turn the sync off.

The permanent cure is one of two fixes, and the first fix is the preferred one.

1. Make the `modelmap` sync write only the rows that changed. A row that is inserted with the same values still counts as a write. The sync can read the current value first and skip the write when it matches. This is a separate task in the `modelmap` session because its source is not on this machine.
2. Move the `modelmap` database, or move this scraper database, to the other Cloudflare account. Each account has its own daily rows, so the two projects never compete. The steps for that move are below.

Keep the cron and recovery commands above as the operating procedure until one of those two permanent fixes is done. Then check the result with the same command. The other three databases must stay below 30,000 rows a day, or the batch size must shrink.

```powershell
npx wrangler d1 insights modelmap --time-period 18h
```

### Move this project to a second Cloudflare account

The owner already has two accounts under the same login: Animated Snowman, id `1fdc43122126f8bded6d95bd9fe13356`, and Oraelosikenny@gmail.com's Account, id `baadb8542499ad04ed9e0432215f3fb6`. The second account currently holds `hermes`, `x-automation`, `modelmap` and `solar-sizer-sdk2`; the first holds `receiptguard-db`. Each account has its own 100,000 rows a day, so moving either project to the other account removes the competition. If a third account is wanted, create it at `dash.cloudflare.com` with a different email address. The steps below move the Solar Sizer database and Worker to the chosen account.

Switched on 2026-12-29: a fresh export of the old database was imported into a new `solar-sizer-sdk2` database in Animated Snowman with uuid `04fdc4ba-69bb-4469-8d5e-dfdca28e8601`, and the Worker was deployed there at `https://sdk2.animated-snowman.workers.dev` with the admin secret set and verified. GitHub secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (`1fdc43122126f8bded6d95bd9fe13356`) and `WORKER_URL` now point at Animated Snowman, and `wrangler.jsonc` uses the new database id. The old account database and Worker remain intact as the rollback copy. Kapso secrets are not copied; WhatsApp stays disabled until a production number and template exist.

Size check: when the offers pass 15,000, run `npx wrangler d1 info solar-sizer-sdk2 --json` and compare the database size with the 500 MB free limit. The size was 39,583,744 bytes on 2026-12-28.

1. Create the account. Open `dash.cloudflare.com`, sign up with a different email address, and confirm the address.

2. Create an API token in the new account. Open My Profile, then API Tokens, then Create Token, then Create Custom Token. Give it the account permissions `Workers Scripts Edit`, `D1 Edit` and `Account Settings Read`. Copy the token it shows.

3. Copy the database. Run the export from the old account and the import into the new one.

   ```powershell
   $env:CLOUDFLARE_ACCOUNT_ID = 'baadb8542499ad04ed9e0432215f3fb6'
   npx wrangler d1 export solar-sizer-sdk2 --remote --output solar-sizer-sdk2.sql
   $env:CLOUDFLARE_ACCOUNT_ID = '<the new account id>'
   npx wrangler d1 create solar-sizer-sdk2
   npx wrangler d1 execute solar-sizer-sdk2 --remote --file solar-sizer-sdk2.sql
   ```

4. Put the new database id in `wrangler.jsonc` in place of `5abe0992-246a-43a9-aaf1-06c89c3d5872`.

5. Store the new values in GitHub Actions.

   ```powershell
   gh secret set CLOUDFLARE_ACCOUNT_ID --repo oraekene/Solar_Sizer_SDK2
   gh secret set CLOUDFLARE_API_TOKEN --repo oraekene/Solar_Sizer_SDK2
   ```

6. Apply the migrations on the new database and push a commit, which deploys the Worker to the new account.

   ```powershell
   npx wrangler d1 migrations apply solar-sizer-sdk2 --remote
   ```

7. Update `WORKER_URL` in GitHub Actions and in `C:\Users\rotim\.local\solar-sizer-scraper\secrets.env` to the new Worker address, and update the `Solar Sizer Jiji Scrape` and `Solar Sizer Enrichment Drainer` tasks if the new address differs.

8. Leave the old database alone for a week, then delete it from the old account.

## Secret inventory

| Secret | Lives in | Used by | Notes |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | Worker, GitHub Actions, host | Scraper, drainer, watchdog | One value in all three places. The Worker checks it against the `x-admin-key` header. |
| `CLOUDFLARE_API_TOKEN` | GitHub Actions | Deploy workflow | Needs account-level Workers Scripts edit and D1 edit. |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions | Deploy workflow | The account id from the Cloudflare dashboard or `npx wrangler whoami`. |
| `WORKER_URL` | GitHub Actions, host | Scraper, drainer | `https://sdk2.solarsizer.workers.dev`. Already set in Actions. |
| `ENCRYPTION_KEY` | Fly.io Machine | FreeLLMAPI gateway | 32 random bytes as hex. Encrypts the provider keys at rest. It never leaves the host. The local gateway holds its own copy in `C:\Users\rotim\.local\freellmapi-data`. |
| `FREEAPI_CONFIG_JSON` | Fly.io Machine | FreeLLMAPI gateway | Provider keys, routing and the dashboard account. It holds plain secrets. The local gateway reads its own file. |
| `KAPSO_API_KEY` | Worker | Alert route | Sends the WhatsApp alert. Set on 2026-11-15. |
| `KAPSO_PHONE_NUMBER_ID` | Worker | Alert route | The WhatsApp number that sends the alert. Set on 2026-11-15 to the Sandbox number `597907523413541`. |
| `KAPSO_ALERT_TO` | Worker | Alert route | The owner number in international format, for example `2348012345678`. Set on 2026-11-16. |
| `KAPSO_TEMPLATE_NAME` | Worker, GitHub Actions | Alert route, watchdog | An approved Meta template with one named body parameter, `message`. Unset on purpose until the production number is connected. The watchdog skips the WhatsApp call while the GitHub Actions secret is unset. |

`FX_RATE_URL` is no longer read. The rate order is fixed in `scraper/fx.ts`: NairaDaily first, then open.er-api.com.

The unified FreeLLMAPI key never leaves the host. The drainer reads it from the gateway database at startup.

## Step 1: Rotate the Worker admin password

Done on 2026-11-15. The value the owner chose is stored in the Worker and in GitHub Actions. The host still needs the same value in Step 5.

The existing value cannot be read back, so replace it with a value you keep.

1. Generate a value locally. Do not paste it into the repository.

   ```powershell
   node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
   ```

2. Store it in the Worker. The command reads the value from standard input.

   ```powershell
   npx wrangler secret put ADMIN_PASSWORD
   ```

3. Store the same value in GitHub Actions.

   ```powershell
   gh secret set ADMIN_PASSWORD --repo oraekene/Solar_Sizer_SDK2
   ```

4. Keep the value in your password manager. The host needs it in Step 5.

## Step 2: Replace the Cloudflare token

Done on 2026-11-15. The new token and the account id are stored in GitHub Actions, and the deploy workflow passed with them.

1. Open `dash.cloudflare.com/profile/api-tokens` and create a token with these account permissions:
   - Workers Scripts: Edit.
   - D1: Edit.
   - Account Settings: Read, so the account id can be checked.

   No zone permission is needed, because the Worker uses the `workers.dev` address.

2. Copy the account id from the dashboard, or run:

   ```powershell
   npx wrangler whoami
   ```

3. Store both values in GitHub Actions.

   ```powershell
   gh secret set CLOUDFLARE_API_TOKEN --repo oraekene/Solar_Sizer_SDK2
   gh secret set CLOUDFLARE_ACCOUNT_ID --repo oraekene/Solar_Sizer_SDK2
   ```

4. Confirm the names. Values are never printed.

   ```powershell
   gh secret list --repo oraekene/Solar_Sizer_SDK2
   ```

The deploy workflow applies remote D1 migrations before it deploys the Worker, so a working token fixes both the migration gap and the Worker code in one run.

## Step 3: Apply the migrations and deploy the Worker

Done on 2026-11-15. The migrations were applied with the local Wrangler login, and the deploy workflow now applies them and deploys the Worker on every push to main with the stored token. The last deploy published the alert path from PR #16.

```powershell
npx wrangler d1 migrations apply solar-sizer-sdk2 --remote
npm run build
npx wrangler deploy
```

The four pending migrations are:

| Migration | What it adds |
| --- | --- |
| `0010_scraper_fx.sql` | `price_ngn`, `price_ngn_rounded`, `fx_rate`, `fx_rate_date` and `fx_source` on `hardware_offers`. |
| `0011_scraper_payload_retention.sql` | `raw_payload_at`, backfilled from `scraped_at` or `created_at`. |
| `0012_scraper_price_currency.sql` | A currency column on `price_history`, so an offer change keeps its quoted currency. |
| `0013_scraper_thresholds_and_images.sql` | The `image_phash` and `image_thumb` columns on `hardware_offers`, the `scraper_thresholds` row in the settings table, the four device prices below, and the deletion of the four duplicate seeded products. |

### The device prices migration 0013 writes

The owner chose these values on 2026-11-17. They come from the catalogue and not from a confirmed price list, so confirm them and edit them in the Hardware DB.

| Device | id | Price |
| --- | --- | --- |
| Wi-Fi Router | `d5` | 35,000 |
| Cudy LT700 | `d17` | 65,000 |
| Starlink Gen 2 | `d20` | 1,200,000 |
| Starlink Gen 3 | `d21` | 1,800,000 |

The migration also deletes the four duplicate internet products `p_int_1`, `p_int_4`, `p_h_7` and `p_h_8`. Their rows now live in the Internet Devices row of the Hardware DB, so a fresh database does not re-create them.

If the deploy workflow runs first, skip this step. The workflow does the same work.

## Step 4: Verify the Worker and run the scrapers

1. Check that the Worker answers.

   ```powershell
   curl.exe -i "https://sdk2.solarsizer.workers.dev/healthz"
   ```

   Expect `200`.

2. Check that the scraper route refuses a request without the key, then accepts it with the key.

   ```powershell
   curl.exe -i "https://sdk2.solarsizer.workers.dev/api/scraper/offers?limit=1"
   curl.exe -i -H "x-admin-key: $env:ADMIN_PASSWORD" "https://sdk2.solarsizer.workers.dev/api/scraper/offers?limit=1"
   ```

   The first call answers `401`. The second answers `200`.

3. Run one sweep by hand. Use `SCRAPER_START_DELAY_MS=0` so it starts at once.

   ```powershell
   $env:WORKER_URL = "https://sdk2.solarsizer.workers.dev"
   $env:ADMIN_PASSWORD = "<the value from Step 1>"
   $env:SCRAPER_START_DELAY_MS = "0"
   npm run scraper:sweep
   ```

4. Run one discovery crawl by hand after the sweep.

   ```powershell
   $env:SCRAPER_START_DELAY_MS = "0"
   npm run scraper:discovery
   ```

5. Read the run reports. The report shows pages, found offers, skips, candidates, publishes, exclusions, cross-posts, the FX rate, request counts per source, paused sources and their reasons, the number of purged payloads and any publish errors.

   ```powershell
   curl.exe -sS -H "x-admin-key: $env:ADMIN_PASSWORD" "https://sdk2.solarsizer.workers.dev/api/scraper/runs?limit=5"
   ```

6. Once the by-hand runs pass, start the workflows. They use the same secrets.

   ```powershell
   gh workflow run scraper-sweep.yml --repo oraekene/Solar_Sizer_SDK2
   gh workflow run scraper-discovery.yml --repo oraekene/Solar_Sizer_SDK2
   gh run list --repo oraekene/Solar_Sizer_SDK2 --limit 5
   ```

The first sweep checks nothing if the database has no offers yet. Run discovery first when the offers table is empty.

### The trust thresholds

The trust and review numbers live in the settings table under the key `scraper_thresholds`, so they change without a deploy. The Worker reads them and the runner reads them before a merge. A wrong value keeps the code default, so a bad setting cannot break a run.

| Number | Default | What it decides |
| --- | --- | --- |
| `price_band` | 0.15 | A price inside this share of the current price publishes itself. |
| `price_outlier_share` | 0.6 | A price below this share of the median is a bait price. |
| `not_found_strikes` | 3 | The not-found checks that remove a listing. |
| `unverified_after_days` | 14 | The days without a check after which an offer is unverified. |
| `perceptual_hash_distance` | 8 | The Hamming distance at which two image hashes are the same picture. |

```powershell
curl.exe -sS -H "x-admin-key: $env:ADMIN_PASSWORD" "https://sdk2.solarsizer.workers.dev/api/scraper/thresholds"
curl.exe -sS -X POST -H "x-admin-key: $env:ADMIN_PASSWORD" -H "content-type: application/json" `
  -d '{"price_band":0.2}' "https://sdk2.solarsizer.workers.dev/api/scraper/thresholds"
```

### The dashboard

The route reports the four-week gates without a manual query: coverage, freshness, the approval counts and a stratified audit sample.

```powershell
curl.exe -sS -H "x-admin-key: $env:ADMIN_PASSWORD" "https://sdk2.solarsizer.workers.dev/api/scraper/dashboard?sample=30"
```

### The archive promotion

An archived offer with an ambiguity code can become a candidate again without a new fetch.

```powershell
curl.exe -sS -X POST -H "x-admin-key: $env:ADMIN_PASSWORD" -H "content-type: application/json" `
  -d '{"offer_id":"<the offer id>"}' "https://sdk2.solarsizer.workers.dev/api/scraper/offers/promote"
```

## Step 4b: Crawl Jiji from this machine

Jiji answers the GitHub runner with a Cloudflare challenge on every path, including `robots.txt`, so the runner holds no Jiji offer. This machine reaches Jiji, so the Jiji paths run here. The runner keeps Jumia and SolarShopNigeria.

The split holds in three places. The runner workflows set `SCRAPER_SOURCES` to `jumia,solarshopnigeria`. The Windows task sets it to `jiji`. The watchdog reads the `sources` field of a run report and watches only the runner sweeps, so the Jiji job on this machine can neither hide a failed runner sweep nor raise a false alert.

1. Set the source filter. `SCRAPER_SOURCES` names the sites to crawl, separated by commas, for example `jiji`. An empty value means every site.

   ```powershell
   $env:SCRAPER_SOURCES = "jiji"
   ```

2. Run one Jiji crawl by hand.

   ```powershell
   $env:WORKER_URL = "https://sdk2.solarsizer.workers.dev"
   $env:ADMIN_PASSWORD = "<the value from Step 1>"
   $env:SCRAPER_SOURCES = "jiji"
   $env:SCRAPER_START_DELAY_MS = "0"
   $env:SCRAPER_SOURCE_REQUEST_BUDGET = "600"
   $env:SCRAPER_PAGE_BUDGET = "600"
   $env:SCRAPER_PRODUCTS_PER_PATH = "100"
   node --experimental-strip-types scraper/run-discovery.ts
   ```

3. The daily task runs the same crawl from this machine. The script and its secret file stay outside the repository.

   | File | Purpose |
   | --- | --- |
   | `C:\Users\rotim\.local\solar-sizer-scraper\run-jiji.ps1` | Runs discovery, then the sweep, then writes the log. It sends the Worker alert when a run fails. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\secrets.env` | Holds `WORKER_URL` and `ADMIN_PASSWORD`. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\worktree` | A Git worktree that holds the scraper code. The task moves it to the latest `main` before each run, so the job never runs a half finished branch from the development checkout. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\jiji-scrape.log` | The run log. |

4. The task runs at 23:30 local time, which is 22:30 UTC, so it finishes before the 01:00 UTC GitHub sweep. It runs as the signed in user, so it needs no administrator rights. It runs only while that user is logged on.

   ```powershell
   Get-ScheduledTask -TaskName "Solar Sizer Jiji Scrape"
   Start-ScheduledTask -TaskName "Solar Sizer Jiji Scrape"
   Get-Content "C:\Users\rotim\.local\solar-sizer-scraper\jiji-scrape.log" -Tail 40
   ```

   The Jiji category feed serves 20 adverts per page, and the runner walks the pages until the path product cap, the page budget or the end of the category stops it. Every run first scans the newest `SCRAPER_FRONT_PAGES` pages from page one (2 by default), then resumes the deeper backlog from the `discovery_page_cursor` setting. The cursor resets to page one when the feed ends. Known URLs are still skipped by exact `source_url`. A daily run with a 600 request budget reads about 30 feed pages per path, so it sees roughly 600 adverts on each Jiji path.

## Step 5: Run the always-on host on this machine

The host runs the enrichment drainer. It pulls work from the Worker over HTTPS, so it needs no tunnel and no public service. The FreeLLMAPI gateway already runs on this machine on `127.0.0.1:3001`, so the drainer has a vision model that reads the images. The owner cannot pay for a hosting plan, so this machine is the host.

1. The files live outside the repository.

   | File | Purpose |
   | --- | --- |
   | `C:\Users\rotim\.local\solar-sizer-scraper\run-drainer.ps1` | Reads the secret file, points the drainer at the local gateway and writes the log. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\start-drainer-hidden.vbs` | Starts the script without a console window. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\secrets.env` | Holds `WORKER_URL` and `ADMIN_PASSWORD`. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\drainer-worktree` | A Git worktree with the drainer code. The task moves it to the latest `main` before it starts. |
   | `C:\Users\rotim\.local\solar-sizer-scraper\drainer.log` | The run log. |

2. The task starts the drainer at every logon and restarts it when it stops.

   ```powershell
   Get-ScheduledTask -TaskName "Solar Sizer Enrichment Drainer"
   Start-ScheduledTask -TaskName "Solar Sizer Enrichment Drainer"
   Get-Content "C:\Users\rotim\.local\solar-sizer-scraper\drainer.log" -Tail 20
   ```

   The task runs as the signed in user, so it needs no administrator rights. It runs only while that user is logged on.

The drainer therefore stops when the PC is off or the owner signs out, and the image queue grows. The PC was switched off at 09:57 on 2026-11-19, and the queue grew by about 700 rows before the task started again at 10:18. The daily backfill task waits for the queue to drain, so it skipped the 06:00 run on that day and started waiting at 10:17 instead. A paid host that never sleeps removes this limit.

3. The drainer needs the gateway. The task `FreeLLMAPI Router` starts it at every logon on the same loopback port.

   ```powershell
   Get-NetTCPConnection -LocalPort 3001 -State Listen
   ```

4. Confirm the drainer loop. The Worker queue is drained every 30 seconds, and the five images of one poll are read at the same time. A queued image gets a result, or an error that names the gateway call. If the gateway rejects the unified key, the drainer refreshes it once.

### What the wrapper logs, and why each line is there

The task starts `start-drainer-hidden.vbs`, which waits for `run-drainer.ps1`, which waits for the drainer. A blocked step therefore blocks the whole chain, so the wrapper bounds every step that can block.

| Log line | Meaning |
| --- | --- |
| `[...] start` | The wrapper began. It is written before anything that can block. |
| `[...] running commit <short sha>` | The commit the drainer is about to run. When the fetch fails this is the line that shows the code is not the latest `main`. |
| `the fetch failed three times, the drainer keeps the code it has` | GitHub was unreachable after three attempts, so the worktree was not moved. The drainer still runs on the code it holds. |
| `... drainer exit <code>` | The drainer stopped, and the task restarts it. |

The fetch is bounded by `GIT_HTTP_LOW_SPEED_LIMIT` and `GIT_HTTP_LOW_SPEED_TIME`, so a connection that stops delivering bytes is abandoned after 30 seconds instead of holding the wrapper, and it is retried three times. The wrapper also names `utf8` on every write, because Windows PowerShell 5.1 writes UTF-16LE through a redirection and ANSI through `Add-Content`, which left half the log unreadable. Every drainer line carries an ISO timestamp, and a message longer than 200 characters is shortened, because the gateway returns a long error body.

### The semantic duplicate merge

The identity rules split one product into two ids whenever the model words differ, and a marketplace title spells the same words many ways, so the pool holds clusters of ids a human would call one product. The merge is decided by the model on this machine's gateway, the same gateway the enrichment drainer uses, and the decision is stored so every later run keeps it.

```
npm run scraper:dedupe
```

The runner reads the offer pool, groups the ids that share a brand and a family and differ only in the model words, and asks the model one question per member against the cluster reference, which carries brand, model words, title, volts, amp-hours and kilowatt-hours. A member joins the reference when the model says it is the same product and is confident, and the default confidence floor is 0.7. A refusal or a low confidence leaves the cluster exactly where the identity rules put it, which is what the design asks for: a weaker match is flagged, never merged on its own.

The job runs on the host and not on GitHub Actions, because the gateway that answers the question listens on the loopback interface and holds the unified key. It keeps one request per second, and `DEDUPE_MEMBERS` caps the members one run may ask about, which defaults to 40. The decisions are written to the `dedupe_merges` table through `POST /api/scraper/dedupe`, and every sweep and discovery reads them before the pool is grouped, so a merge survives a run.

```powershell
Get-ScheduledTask -TaskName "Solar Sizer Dedupe"
Start-ScheduledTask -TaskName "Solar Sizer Dedupe"
Get-Content "C:\Users\rotim\.local\solar-sizer-scraper\dedupe.log" -Tail 20
```

### The image hash and the thumbnail

Each drained image also gives the Worker a difference hash and a small JPEG thumbnail. The Worker stores them in `image_phash` and `image_thumb`. The hash lets the merge rules collapse a re-encoded copy of one photo, and the thumbnail lets the review screen show a picture of the offer. The merge collapses a copy only for the same seller on the same site, because two sellers often reuse a manufacturer photo.

The hash needs Python with Pillow on this machine. It was installed on 2026-11-17 with this command.

```powershell
python -m pip install pillow
```

Verify the script with any image file. The same picture saved again gives the same hash, and a different picture gives a different hash.

```powershell
python scraper\host\image_hash.py <image file>
```

The drainer runs the script for every drained image. A missing Pillow costs only the hash and the thumbnail, so the enrichment still runs and the log line names the failure.

### The paid alternative

Fly.io runs the same two programs on a small Machine. It is only worth it when the owner can pay for a plan.

1. Create the account at `fly.io/app/sign-up` and add a card. A personal organisation does not pay a bill under $5.

2. Install the Fly command line tool.

   ```powershell
   iwr https://fly.io/install.ps1 | iex
   ```

3. Log in.

   ```powershell
   fly auth login
   ```

4. Create the app and the volume from the repository root. The Dockerfile is `scraper/host/Dockerfile`.

   ```powershell
   fly launch --no-deploy --name solar-sizer-gateway --region jnb --dockerfile scraper/host/Dockerfile
   fly volumes create freellmapi_data --size 1 --region jnb
   ```

5. Check `fly.toml` at the repository root. It is committed with this content, so `fly launch` writes the same file.

   ```toml
   app = "solar-sizer-gateway"
   primary_region = "jnb"

   [build]
     dockerfile = "scraper/host/Dockerfile"

   [env]
     PORT = "3001"
     HOST = "127.0.0.1"

   [mounts]
     source = "freellmapi_data"
     destination = "/app/server/data"

   [[vm]]
     size = "shared-cpu-1x"
     memory = "512mb"

   [processes]
     app = "node /app/start.mjs"

   [deploy]
     strategy = "rolling"
   ```

   Do not add an `http_service` section. The gateway binds to the loopback interface.

6. The secrets file is already prepared on this machine at `C:\Users\rotim\AppData\Local\Temp\opencode\host-secrets.env`. It holds `ENCRYPTION_KEY`, `FREEAPI_CONFIG_JSON`, `ADMIN_PASSWORD` and `WORKER_URL`. It stays outside the repository.

   ```powershell
   fly secrets import -a solar-sizer-gateway -f "C:\Users\rotim\AppData\Local\Temp\opencode\host-secrets.env"
   ```

   To build the same file by hand, generate the encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, write the gateway configuration to `freellmapi.config.json` as one line of JSON with one `keys` entry for every provider, and import it.

   ```powershell
   @"
   ENCRYPTION_KEY=$env:ENCRYPTION_KEY
   FREEAPI_CONFIG_JSON=$(Get-Content -Raw freellmapi.config.json)
   ADMIN_PASSWORD=$env:ADMIN_PASSWORD
   WORKER_URL=$env:WORKER_URL
   "@ | fly secrets import -a solar-sizer-gateway
   ```

7. Deploy and check the Machine.

   ```powershell
   fly deploy
   fly scale count app=1 --region jnb
   fly status -a solar-sizer-gateway
   fly logs -a solar-sizer-gateway
   ```

   The Machine must show as `running`, and the logs must show the gateway and the drainer starting.

8. Remove the local configuration file.

    ```powershell
    Remove-Item freellmapi.config.json
    ```

9. Check that the gateway holds a unified key.

    ```powershell
    fly ssh console -a solar-sizer-gateway -C "node /app/print-unified-key.mjs"
    ```

    The command prints the key. The drainer reads the same value at startup, so this is a check rather than a setup step.

10. Confirm the drainer loop. The Worker queue is drained every 30 seconds. A queued image gets a result, or an error that names the gateway call. If the gateway rejects the unified key, the drainer refreshes it once.

## Step 6: Connect WhatsApp through Kapso

Decision on 2026-12-28: WhatsApp alerts are skipped until Path B is ready. The owner still needs to fix the Facebook/Meta login, connect a production number, get the template approved and set `KAPSO_TEMPLATE_NAME`. The watchdog keeps the GitHub issue as the alert of record and only calls WhatsApp when that secret is set. After the secret is set, the next task is to log the delivery state in D1.

The project `opportunities whatsapp` has one number. It is the Kapso Sandbox number `597907523413541`, and the API key, that number id and the owner number are stored as Worker secrets. Kapso does not issue `KAPSO_ALERT_TO`. That value is the owner number in international format, with the country code and no plus sign or spaces, for example `2348012345678`.

The Sandbox number cannot send templates. Kapso refuses every template endpoint on it with `Sandbox WhatsApp configurations only support messaging endpoints`. It can send plain text, but only to a number that has an active Sandbox session. Use one of the two paths below.

### Path A: Sandbox text, works today

1. In the Kapso dashboard open `WhatsApp` then `Sandbox` in the project, press `Add Test Number`, enter the owner WhatsApp number and press `Create`.
2. Send the six character activation code to the Sandbox number `+56 9 2040 3095` from that same WhatsApp number. The code expires after 15 minutes, so create a new session if it lapses.
3. Store the owner number as `KAPSO_ALERT_TO` and leave `KAPSO_TEMPLATE_NAME` unset.

   ```powershell
   npx wrangler secret put KAPSO_ALERT_TO
   ```

4. Send the test in step 5 below. The Worker sends plain text when no template name is set.

5. Keep the customer service window open. WhatsApp refuses a text message that the owner did not ask for when the owner has not replied to the Sandbox number in the last 24 hours. The refusal is error `131047`, called `Re-engagement message`. A reply to the Sandbox number opens the window again for 24 hours. A production number with an approved template does not have this limit, because Path B sends outside the window.

### Path B: Production number with a template

1. Connect a production number in Kapso with `Set up number` or `Manual setup` on the `Phone numbers` page.
2. Create the template with these values.

   | Field | Value |
   | --- | --- |
   | Name | `solar_sizer_alert` |
   | Category | `UTILITY` |
   | Language | `en`, the code the Worker sends |
   | Parameter format | `NAMED` |
   | Body | `Solar Sizer alert: {{message}}` |
   | Header, footer, buttons | None |

3. Wait for Meta to approve the template, then store the two remaining secrets.

   ```powershell
   npx wrangler secret put KAPSO_ALERT_TO
   npx wrangler secret put KAPSO_TEMPLATE_NAME
   ```

4. Send the test in step 5 below. The Worker sends the template with one named body parameter, `message`, so a template with two parameters will be refused.

### Step 5: Send a test

The route returns `{ "success": true }` when Kapso accepts the message.

```powershell
curl.exe -sS -X POST `
  -H "x-admin-key: $env:ADMIN_PASSWORD" `
  -H "content-type: application/json" `
  -d '{"message":"Solar Sizer scraper test"}' `
  "https://sdk2.solarsizer.workers.dev/api/scraper/alert"
```

If the route answers `503`, a Kapso value is missing. If it answers `502`, Kapso refused the message; the response detail carries the first part of the reason. The Sandbox refuses a send with `Active sandbox session required to send messages` when the `to` number has no active session, and with `Re-engagement message` when the 24 hour window is closed. The route reads the delivery status after the send, so it answers `502` when WhatsApp refuses a message that Kapso accepted.

## Step 7: Verify the review path

1. Open the app with `?admin=true`, unlock it with the admin password, open the Hardware DB tab and press `Scraper review`.
2. Open a candidate. The modal shows the offers, the risk flags and the provenance.
3. Approve the candidate, edit a missing field if the screen asks for one, and publish it.
4. Confirm that the published row appears in the hardware table with `price_source: scraped`, that the candidate becomes `published`, and that a price history row exists when the price changed.
5. Confirm that a manual row cannot be replaced until the screen asks you to accept the scraped median.

A candidate with no fresh qualified offer is refused with `stale-candidate`. Run the sweep again before publishing in that case.

The same Scraper review panel also carries the operating gates that used to be API-only: host-model merge decisions with a Remove button, recent runs with dead paths, the scraper thresholds form, archived offers with a Promote button, and the 30-offer spot-check scoring form. Brand candidates from facet harvesting are listed there read-only; promotion stays a watchlist edit after the root-store check. Semantic brand and model flags are resolved AI-first by the daily Solar Sizer Semantic Review task at 90 percent confidence or higher, with an image second pass, and only unresolved cases reach this queue.

The spot-check evidence for 2026-12-28 is in `docs/scraper-spot-check-2026-12-28.json`. The 30-offer draw matched price and source name on 30/30, brand on 24/30 and product type on 28/30, below the 90 percent accuracy gate. The rescore with the updated parser is brand 23/30 and classification 30/30.

## Step 8: Confirm the alert path

1. Run the watchdog by hand while the last sweep is fresh. It must pass without opening an issue.

   ```powershell
   gh workflow run scraper-watchdog.yml --repo oraekene/Solar_Sizer_SDK2
   gh run list --repo oraekene/Solar_Sizer_SDK2 --limit 3
   ```

2. Send the Worker alert once with the test in Step 6. This proves the Kapso path without waiting for a stale sweep.

3. If a real stale sweep happens, the watchdog creates one issue titled `Scraper sweep did not run`, adds a comment on later failures and exits red. A later healthy check closes the open issue with a comment. A partial sweep caused only by spending a source budget is a warning state, not stale. The watchdog reads the last 100 runs. It calls the WhatsApp alert only when the `KAPSO_TEMPLATE_NAME` secret is set, and then it captures and fails on the response body.

The watchdog failed on 2026-11-18 because the last sweep with the status `ok` was the one on 2026-11-16. It opened issue 25. The cause was one Jumia listing that had gone: its page answers with the category page, so the sweep skipped it and every later sweep was `partial`. The adapter now reports that page as status 404, which counts as a strike, and the sweep on 2026-11-19 finished with the status `ok`, so issue 25 was closed by hand.

## Rotating a secret

1. Set the new value in every place that holds it.
2. Restart the host when the value belongs to the host.

   ```powershell
   fly machine restart -a solar-sizer-gateway
   ```

3. If you rotate `ENCRYPTION_KEY`, run the rotation tool in the upstream project first. The key encrypts the provider keys at rest, so a plain change makes every provider key unreadable.

## When something fails

| Symptom | Check |
| --- | --- |
| Actions deploy says `Invalid access token [code: 9109]` | The token is revoked or lacks Workers Scripts edit and D1 edit. Create a new token and set both secrets. |
| Migrations still show as pending | Run the manual commands in Step 3. The Workers Builds deployment does not apply migrations. |
| A source is missing from a run | Read `requests.pause_reasons` in the run report. A spent budget, a 403 or a repeated 429 or 503 pauses that source for the rest of the run. |
| Sweep publishes nothing | Check that the offers are qualified, in stock, on a piece basis, new and inside the 15 percent band. A manual row always waits for review. |
| Discovery finds no new offers | Known URLs are skipped by exact `source_url`. Each paged path scans the newest front pages and resumes the deeper backlog from `discovery_page_cursor`. Clear that setting row to walk from page one. |
| The queue never drains | Check the drainer log. The drainer needs `WORKER_URL`, `ADMIN_PASSWORD` and a unified key in the gateway database. The gateway must listen on `127.0.0.1:3001`. |
| The Worker answers `D1_ERROR: Your account has exceeded D1's free tier daily row write limit` | The account used its 100,000 rows for the day. On 2026-11-17 the `modelmap` sync used them all. The cap resets at 00:00 UTC and is shared by every database on the account. See the daily row budget above. |
| The WhatsApp alert does not arrive | Check `KAPSO_ALERT_TO` and the Sandbox session for that number. A `502` carries Kapso's reason. `Re-engagement message` means the 24 hour window is closed. |
