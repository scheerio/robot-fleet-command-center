#!/bin/sh
# First boot of the RFCC host (Ubuntu 24.04), run once as root.
# Lightsail prepends its own `#!/bin/sh` script to the launch script and runs the result with
# sh (dash). So this must be POSIX sh: a #cloud-config YAML file is run as shell and fails line
# by line, and bash-only options such as `set -o pipefail` stop it at once.
set -eux
export DEBIAN_FRONTEND=noninteractive

# Docker comes from Ubuntu's own packages; unattended-upgrades applies security updates.
apt-get update
apt-get install -y docker.io docker-compose-v2 git unattended-upgrades

# 2 GB of RAM is tight while building images next to a running database: add 2 GB of swap.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

usermod -aG docker ubuntu
systemctl enable --now docker
