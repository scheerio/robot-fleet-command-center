# One small Lightsail instance running the production Docker Compose stack (SPEC §11).
# Lightsail rather than EC2 + RDS: RDS doesn't offer TimescaleDB, so the database runs on the
# instance, and Lightsail's flat price includes the IPv4 address and data transfer.

resource "aws_lightsail_key_pair" "admin" {
  name       = "${var.name}-admin"
  public_key = file(pathexpand(var.ssh_public_key_path))
}

resource "aws_lightsail_instance" "app" {
  name              = var.name
  availability_zone = "${var.region}a"
  blueprint_id      = "ubuntu_24_04"
  bundle_id         = var.bundle_id
  key_pair_name     = aws_lightsail_key_pair.admin.name
  # First boot: Docker, a swap file and unattended security updates (cloud-init.yaml).
  user_data = file("${path.module}/cloud-init.yaml")
  tags      = { project = "robot-fleet-command-center" }
}

# A fixed address, so the DNS record survives the instance being replaced.
resource "aws_lightsail_static_ip" "app" {
  name = "${var.name}-ip"
}

resource "aws_lightsail_static_ip_attachment" "app" {
  static_ip_name = aws_lightsail_static_ip.app.name
  instance_name  = aws_lightsail_instance.app.name
}

# The firewall. This replaces Lightsail's defaults, so anything not listed is closed: the
# database and MQTT broker are never reachable from outside (they don't publish ports either).
resource "aws_lightsail_instance_public_ports" "app" {
  instance_name = aws_lightsail_instance.app.name

  port_info {
    protocol  = "tcp"
    from_port = 22
    to_port   = 22
    cidrs     = [var.admin_cidr]
  }
  port_info {
    protocol  = "tcp"
    from_port = 80 # Let's Encrypt's HTTP challenge, then redirects to HTTPS
    to_port   = 80
    cidrs     = ["0.0.0.0/0"]
  }
  port_info {
    protocol  = "tcp"
    from_port = 443
    to_port   = 443
    cidrs     = ["0.0.0.0/0"]
  }
  port_info {
    protocol  = "udp"
    from_port = 443 # HTTP/3
    to_port   = 443
    cidrs     = ["0.0.0.0/0"]
  }
}
