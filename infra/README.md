# AWS setup

Terraform files for running the shop on AWS. **They were never applied.** They were checked with `terraform validate` and with tests against a pretend AWS (`terraform test`). Expect to fix small things on the first real run.

```
visitor -> load balancer (HTTPS) -> /api/*  -> API containers -> PostgreSQL (RDS)
                                 -> the rest -> web containers     Redis (ElastiCache, Valkey)
                                                     |-> API containers
```

- Two containers of each app run in two data centres (ECS Fargate). More start when they are busy.
- The database and the cache have no way to or from the internet.
- The database password never appears in the Terraform state. The Chapa keys are filled in by hand.
- Logs go to CloudWatch. It counts errors, failed jobs, paid orders, refunds and failed events from them, shows a dashboard, and sends alarms by e-mail.
- The database is backed up for 7 days and is protected from deletion.

## What it costs

Computed from the public AWS price list for Frankfurt (`eu-central-1`), read in December 2026, with 730 hours per month and the smallest sizes. No tax, no free tier. Check the AWS calculator before you start: prices change.

| What | How it is counted | USD per month |
| --- | --- | ---: |
| Web containers | 2 × (0.5 CPU + 1 GB) | 33.16 |
| API containers | 2 × (0.25 CPU + 0.5 GB) | 16.58 |
| Load balancer | per hour, plus 1 capacity unit | 25.55 |
| Public addresses | 6 × 0.005 per hour | 21.90 |
| Database | db.t4g.micro and 20 GB disk | 16.61 |
| Cache | cache.t4g.micro | 10.51 |
| Secrets and alarms | 3 secrets, 7 alarms | 1.90 |
| **Together** | | **about 126** |

On top, by use: logs (0.63 per GB), traffic to visitors, backups larger than the database, and the space of the images.

**What makes the bill grow:**
1. **More containers.** Each extra web container is about 17 a month. `copies` sets the upper limit.
2. **A larger or doubled database.** `multi_az = true` doubles its price.
3. **Pictures and pages sent to visitors.** A CDN (CloudFront) in front would lower this and make the shop faster far from Frankfurt. It is not part of this setup.
4. **Logs**, if someone sets `LOG_LEVEL=debug` and forgets it.

**To pay less for a demo:** one container of each app (`copies`), and no cache. That saves about 43 a month, but then one failure stops the shop.

The budget sends an e-mail at 80% of `monthly_budget_usd`. It does not stop anything.

## Why this way

- **No NAT gateway.** The containers have public addresses, and their firewall only lets the load balancer in. A NAT gateway would be the stricter choice, but it is paid by the hour and by the gigabyte.
- **Fargate, not Kubernetes.** There are two small apps. Fargate has no servers to update, and no cluster that costs money by itself.
- **Backups, but one database.** If its data centre fails, the shop waits for a new one. Turn on `multi_az` when that costs more than the second copy.

## First start

This costs money from the first minute. You need an AWS account, a domain, and a certificate for it in AWS Certificate Manager.

1. Copy `terraform.tfvars.example` to `terraform.tfvars` and fill it in.
2. Create only the places for the images:
   ```bash
   terraform init
   terraform apply -target=aws_ecr_repository.app
   ```
3. Build and push both images. `web` is built from the main folder, `api` from `backend/`. Sign Docker in to ECR first. Use the address from `terraform output image_addresses` and your `image_tag`:
   ```bash
   docker buildx build --platform linux/arm64 --push --tag "<web address>:<image tag>" .
   docker buildx build --platform linux/arm64 --push --tag "<api address>:<image tag>" backend
   ```
4. Create the two Chapa secrets and fill them in, because the API does not start without them:
   ```bash
   terraform apply -target=aws_secretsmanager_secret.app
   ```
   Then set the values of `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` in the AWS console.
5. Create the rest with `terraform apply`. The API containers answer only after the next step.
6. Bring the database up to date with the command that `terraform output -raw migrate_command` prints.
7. Point your domain to `load_balancer_address`, and set `https://<your domain>/api/payments/chapa/webhook` in the Chapa dashboard.

For a new version: push new images, run the migration, then apply with the new `image_tag`.

## Check without an account

```bash
terraform init -backend=false
terraform validate
terraform test
```
