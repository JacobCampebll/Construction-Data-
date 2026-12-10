# Live Allen data and outside systems

## Live Allen data (Tools → Live Allen Data)

Read-only pages over data that already sits in Allen's Supabase project. TACCon never writes to these tables, and no grant, policy or schema was changed to show them. Each block on the page names its source table and how readable it is.

How readable each source is comes from a catalog check of grants, RLS policies and view options on 2026-12-09. It used plain SELECTs on `pg_class`, `pg_policies` and `information_schema` only:

| Page | Source | Readable by TACCon users? |
|---|---|---|
| Live ILS: tons to date by phase and mix | `field.v_plant_tickets` (TACCon's existing view over `public.fabric_ticket`) | **Yes**, every signed-in TACCon user |
| Live ILS: today and yesterday feed | `public.ils_app_recent_tickets` | **Only Microsoft sign-ins.** The view filters on `public.qc_is_allen_staff()`, which requires an Azure (Entra) identity on the Allen tenant with an @theallen.com address. TACCon signs in with Microsoft, so these rows show; a user on an old emailed-link session sees none until they sign out and back in. |
| (not shown) ILS tons by plant/mix/day | `public.ils_app_mix_daily` | Only Microsoft sign-ins (same filter) |
| Live QC Data: tests by job | `public.v_volumetric_summary` (security invoker over `volumetric_tests`, `mix_designs`, `locations`, …, all with `true` read policies) | **Yes** |
| Live QC Data: per plant per day | `public.v_qc_tests_daily` | **Yes** |
| Live QC Data: mix designs | `public.mix_designs` | **Yes** |
| Live QC Data: cores | `public.cores` | **Yes** |
| Purchase Orders | `public.po_orders`, `public.po_lines` (and `public.v_po_line_status`, security invoker over `po_lines`) | **No.** RLS is on and there is no policy for `authenticated`, so every query returns zero rows. The page shows an access note. |
| Purchase Orders: quote-tool POs | `public.qt_purchase_orders` / `qt_po_lines` | Only Microsoft sign-ins (`qc_is_allen_staff()` policy) |
| Plant Weather | `public.plant_weather_daily` (and `v_plant_weather_daily`) | **No.** No SELECT grant for `authenticated`, and the read policy is for `service_role` and `mcp_readonly` only. |
| Plant Weather: rainouts | `public.rainout` | Only Microsoft sign-ins (`qc_is_allen_staff()` policy) |
| Integrations → Motive card | `public.tw_vehicles` (fleet list with Motive vehicle ids) | **Yes** |
| (not shown) Motive tech vehicles | `public.qc_tech_vehicles` | No (service_role / mcp_readonly only) |
| (not shown) raw ILS tables | `public.fabric_*`, `haydon_ticket`, `nugent_ticket` | No grant for `authenticated`; TACCon already reads them through its own `field.v_*` views |

Notes:

- The `public` tables are read with `db.schema('public')`. If the Data API does not serve the `public` schema, each block says so instead of failing.
- To open the "Microsoft sign-ins only" sources to every TACCon user, the owner of those tables would have to change their policies. TACCon does not do this.
- The PO page shows only the PO header (number, date, vendor, project, CID, ordered by), never amounts, because foremen do not see dollar figures.

## Outside systems (Setup → Integrations)

None of these is connected. There are no credentials in the repository or the browser. When access is issued, credentials go in Netlify environment variables, read by a server function (the same pattern as `sync/connection.js`). Each card on the page has a status note an admin can fill in (stored in `field.setting` key `integrations`). Where a CSV template exists, the card can check a file's columns (nothing is stored), and it links to the existing Setup import when a table for the data exists.

| System | Feeds | Endpoint | Credentials needed |
|---|---|---|---|
| Vista JCJM | Job list, status, PM, job setup | Vista tables JCJM (job master), JCJP (job phases), through the Viewpoint client in `sync/connection.js` (hosted API or on-premises endpoint, IT to confirm) | Read-only Viewpoint service account limited to JC tables; JC company number(s); server address |
| Vista JC contract | Owner, contract amount, bid items | JCCM (contract master), JCCI (contract items) | Same account plus read on JCCM, JCCI |
| Vista job cost phases | Cost codes with budget qty and hours | JCJP, JCCH (cost header: estimated units, hours, UM) | Same account plus read on JCJP, JCCH. **CSV today:** Setup → Cost Codes |
| Vista PR craft class | Pay classes and rates | PRCC (already mapped in `sync/viewpoint.js`) and the craft class rate table (PRCP, to confirm) | The list sync account (see `viewpoint-sync.md`); PR company number(s). **CSV today:** Setup → Pay Classes |
| Vista HR skills | Certs and skills | HR resource master (HRRM) and the HR skills / cert tables (names to confirm) | Read-only account with HR read on cert / skill columns only; HR company |
| Vista push | Approved cards as a PR timecard batch | PR timecard batch (PRTB) through the Vista API, or the Vista timecard import | A separate account with write on PR timecard batches only; PRCo, PR group, pay period rules. The approval stage columns are in the database (2026-12-10); their screens come first |
| Dynamics 365 opportunities | Owner info, bid details | `GET https://<org>.crm.dynamics.com/api/data/v9.2/opportunities` (plus accounts, contacts) | Entra app registration (tenant id, client id, secret or certificate) added as a Dataverse application user with a read-only role; org URL |
| BuildWitt | Training records or a deep link | BuildWitt partner API if offered (ask the account rep); until then a Field Link | API key or SSO details from BuildWitt |
| Minds plant data | Plant data | Unknown. Ask Grant what Minds is and where its data lives | Unknown |
| Equipment telematics | Machine hours, location, faults | Each maker's fleet API, mostly ISO 15143-3 (AEMP 2.0): Cat VisionLink, John Deere JDLink, Komatsu Komtrax | Per maker: OAuth client id and secret for Allen's fleet account; serial-to-unit mapping |
| Motive live feed | Vehicle location, hours, inspections | Fleet ids already in `public.tw_vehicles`. Live: `GET https://api.gomotive.com/v1/vehicle_locations` and `/v1/vehicles` (confirm in Motive's developer docs) from a server function | Motive API key (`X-Api-Key`) or a Motive OAuth app, from a Motive fleet admin |

## Field Links (Tools → Field Links)

Quick Find Equipment Moves, Plans & Specs, BuildWitt and Motive. Admins set the addresses (stored in `field.setting` key `field_links`). Only `http(s)` addresses open. If the Equipment Moves address contains `{unit}`, the page asks for a unit number and puts it in the link. Plans & Specs also links to the job documents already in Photos & Docs.
