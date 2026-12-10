terraform {
  required_version = "~> 1.17.3"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.75.0"
    }
  }
}

provider "aws" {
  region = var.region
  # Credentials come from your own AWS CLI profile (AWS_PROFILE), never from this repo.
}
