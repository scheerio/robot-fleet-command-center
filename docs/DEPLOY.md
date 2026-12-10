# Deploying RFCC

One small AWS Lightsail instance runs the whole production stack with Docker Compose: Caddy
(HTTPS and the web console), the Go fleet server, the simulator, Mosquitto and TimescaleDB.
Terraform creates the instance, a static IP and the firewall. Why this shape: SPEC §11.

**Cost:** the 2 GB plan (`small_3_0`) is $12/month with a public IPv4 address, 60 GB SSD and
3 TB of transfer (Lightsail pricing page, December 2026). A static IP is included while it's
attached. Lightsail bills stopped instances too, so to stop paying, destroy it (step 7).

## 0. What you need

- An AWS account, and the AWS CLI signed in with **your own** profile (for example
  `aws configure sso`, or an IAM user with Lightsail access). Credentials stay in `~/.aws`;
  nothing in this repo reads or stores them.
- An SSH key pair (`~/.ssh/id_ed25519.pub`). Only the public half is uploaded.
- A hostname for HTTPS. Either a domain you own, or no domain at all: `<ip>.sslip.io`
  resolves to that IP, and Let's Encrypt issues certificates for it.
- Terraform 1.17.3. This repo keeps a checksum-verified copy in `deploy/terraform/.bin/`
  (gitignored), or install your own.

## 1. Create the server (Terraform)

```sh
cd deploy/terraform
cp terraform.tfvars.example terraform.tfvars   # gitignored
# set admin_cidr to your own IP: curl -s https://checkip.amazonaws.com  →  "x.x.x.x/32"
export AWS_PROFILE=your-profile
./.bin/terraform init
./.bin/terraform plan      # read it: 1 key pair, 1 instance, 1 static IP + attachment, firewall
./.bin/terraform apply
./.bin/terraform output    # public_ip and the ssh command
```

SSH is open only to `admin_cidr`, and the web only on 80 and 443. The database and the MQTT
broker have no public ports. First boot (`first-boot.sh`) installs Docker and adds 2 GB of
swap: give it about two minutes, then check with `ssh ubuntu@<public_ip> cloud-init status`
(it should say `done`). If your IP changes, update `admin_cidr` and apply again.

Editing `first-boot.sh` replaces the instance on the next apply, because it only runs on first
boot; the static IP and firewall follow the new instance automatically.

## 2. Point a hostname at it

- **Own domain:** an `A` record for, say, `fleet.example.com` → `public_ip`.
- **No domain:** use `<public_ip>.sslip.io` (for example `3.14.15.92.sslip.io`). Fine for testing,
  but some networks' DNS filters block `sslip.io`, so use a real domain for a link you share.
- **Cloudflare DNS:** set the record to **DNS only** (grey cloud). Proxied, every visitor would
  reach the server as a Cloudflare address and share one rate-limit allowance.

To move to a new hostname later, change `SITE_ADDRESS` and `PUBLIC_HOST` in `.env.prod` and run
the `docker compose … up -d` line again: only the web and fleet containers restart, and Caddy
gets the new certificate by itself.

Wait until `dig +short <hostname>` returns the IP: Caddy needs it to get a certificate.

## 3. Start the stack

```sh
ssh ubuntu@<public_ip>
git clone https://github.com/<you>/robot-fleet-command-center.git
cd robot-fleet-command-center
deploy/init-secrets.sh                      # random secrets into .env.prod, never printed
cat >> .env.prod <<'EOF'
SITE_ADDRESS=fleet.example.com
PUBLIC_HOST=fleet.example.com
EOF
docker compose -f deploy/compose.prod.yaml --env-file .env.prod up -d --build
```

The first build takes a few minutes on a 2 GB instance. `SITE_ADDRESS` tells Caddy which
certificate to get, and `PUBLIC_HOST` is the only browser origin the WebSocket accepts.

## 4. Check it

```sh
curl -s https://fleet.example.com/health                     # {"status":"ok"}
curl -sI https://fleet.example.com/ | grep -i strict          # HSTS: served over HTTPS
docker compose -f deploy/compose.prod.yaml --env-file .env.prod ps
docker compose -f deploy/compose.prod.yaml --env-file .env.prod logs -f fleet
```

Open the site: the **Public demo** banner should show, with 30 robots moving. Every
30 seconds the server logs `history` (rows written) and `websocket` (consoles, fan-out) lines.

## 5. Update

```sh
git pull
docker compose -f deploy/compose.prod.yaml --env-file .env.prod up -d --build
```

The database volume and Caddy's certificates persist across rebuilds.

## 6. What the public demo does differently

`FLEET_PUBLIC=1` (set in `compose.prod.yaml`):

- Rate limits per visitor: 10 actions at once then 30 a minute, and 2 fault injections then
  3 a minute. Refusals answer `429` with `Retry-After`.
- Every 30 minutes, as operator "Demo reset": auto-dispatch resumes, the workload returns to
  1×, and paused or e-stopped robots are released. Injected faults heal on their own.
- A banner explains both.

## 7. Turn it off

```sh
cd deploy/terraform && ./.bin/terraform destroy
```

This deletes the instance, its disk (history included) and the static IP. Remove the DNS
record too. Running `apply` again later rebuilds everything from step 1.

## Secrets

`.env.prod` (on the server only, mode 600, gitignored) holds the database password and the two
broker passwords. The broker hashes its passwords inside its own container at startup, and
the server's log redacts the broker URL. Never copy `.env.prod` off the server; to rotate the
secrets, delete it, run `deploy/init-secrets.sh` again, and recreate the stack along with the
database volume (`down -v` deletes all history).
