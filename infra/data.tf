# The password is made while Terraform runs, goes straight to AWS, and is written neither to the plan nor to the state.
ephemeral "random_password" "database" {
  length = 32
  # Signs would need escaping inside the connection address.
  special = false
}

locals {
  # Raise this number to make a new password. The containers must then be restarted.
  database_password_version = 1
}

resource "aws_db_subnet_group" "main" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "main" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.database.instance_class
  multi_az       = var.database.multi_az

  allocated_storage = var.database.storage_gb
  # Grows by itself up to this size, so a full disk does not stop the shop.
  max_allocated_storage = var.database.storage_gb * 5
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name             = "arada"
  username            = "arada"
  password_wo         = ephemeral.random_password.database.result
  password_wo_version = local.database_password_version

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.data.id]
  publicly_accessible    = false

  # Allows going back to any second of the last week.
  backup_retention_period   = 7
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${var.name}-last"
  apply_immediately         = false
}

resource "aws_elasticache_subnet_group" "main" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

# One small node is enough: when it is away, the API asks the database.
resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = var.name
  description                = "Cache of ${var.name}. Holds nothing that cannot be loaded again."
  engine                     = "valkey"
  node_type                  = "cache.t4g.micro"
  num_cache_clusters         = 1
  port                       = 6379
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.data.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
}

resource "aws_secretsmanager_secret" "app" {
  for_each = {
    DATABASE_URL         = "Connection address of the database. Written by Terraform."
    CHAPA_SECRET_KEY     = "Secret key from the Chapa dashboard. Fill it in by hand."
    CHAPA_WEBHOOK_SECRET = "Secret hash from the webhook page of the Chapa dashboard. Fill it in by hand."
  }
  name        = "${var.name}/${each.key}"
  description = each.value
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id = aws_secretsmanager_secret.app["DATABASE_URL"].id
  # verify-full: only talk to a server that can prove it is this database.
  secret_string_wo         = "postgres://arada:${ephemeral.random_password.database.result}@${aws_db_instance.main.endpoint}/arada?sslmode=verify-full&sslrootcert=/app/rds-ca.pem"
  secret_string_wo_version = local.database_password_version
}
