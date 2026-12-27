terraform {
  # 1.11 brought write-only values, which keep passwords out of the state file.
  required_version = ">= 1.11"

  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }

  # For a team, keep the state in S3 so that everyone shares it and only one person can change things at a time:
  # backend "s3" {
  #   bucket       = "your-state-bucket"
  #   key          = "arada-store/terraform.tfstate"
  #   region       = "eu-central-1"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = var.name, ManagedBy = "terraform" }
  }
}
