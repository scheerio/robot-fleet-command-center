variable "region" {
  description = "AWS region. us-east-2 (Ohio) is the closest Lightsail region to Austin."
  type        = string
  default     = "us-east-2"
}

variable "name" {
  description = "Name for the instance and its static IP."
  type        = string
  default     = "rfcc"
}

variable "bundle_id" {
  description = "Lightsail plan: small_3_0 is 2 GB RAM, 2 vCPUs, 60 GB SSD, 3 TB transfer, $12/month with IPv4 (December 2026). List them with `aws lightsail get-bundles`."
  type        = string
  default     = "small_3_0"
}

variable "ssh_public_key_path" {
  description = "Your SSH public key (.pub). Only the public half is uploaded."
  type        = string
  default     = "~/.ssh/id_ed25519.pub"
}

variable "admin_cidr" {
  description = "Who may SSH in: your own address as x.x.x.x/32. Web ports are open to everyone."
  type        = string
  validation {
    condition     = can(cidrhost(var.admin_cidr, 0)) && var.admin_cidr != "0.0.0.0/0"
    error_message = "Give your own address as a /32, not the whole internet."
  }
}
