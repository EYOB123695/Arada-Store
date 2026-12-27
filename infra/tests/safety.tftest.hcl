# Checks the plan with a pretend AWS. It needs no account and creates nothing: terraform test
mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["eu-central-1a", "eu-central-1b", "eu-central-1c"] }
  }
}
mock_provider "random" {}

variables {
  domain_name     = "shop.example.com"
  certificate_arn = "arn:aws:acm:eu-central-1:123456789012:certificate/00000000-0000-0000-0000-000000000000"
  image_tag       = "test"
  alert_email     = "test@example.com"
}

run "the_data_is_protected" {
  command = plan
  assert {
    condition     = !aws_db_instance.main.publicly_accessible && aws_db_instance.main.storage_encrypted
    error_message = "The database must be private and encrypted."
  }
  assert {
    condition     = aws_db_instance.main.deletion_protection && aws_db_instance.main.backup_retention_period >= 7
    error_message = "The database must be hard to delete and easy to restore."
  }
  assert {
    condition     = aws_elasticache_replication_group.main.transit_encryption_enabled
    error_message = "The cache must encrypt what travels to it."
  }
}

run "only_the_load_balancer_is_open" {
  command = plan
  assert {
    condition     = toset([for rule in aws_vpc_security_group_ingress_rule.internet : rule.from_port]) == toset([80, 443])
    error_message = "Only web traffic may come from the internet."
  }
  assert {
    condition     = alltrue([for rule in aws_vpc_security_group_ingress_rule.inside : rule.cidr_ipv4 == null])
    error_message = "Everything else must name the group that may come in, never an address."
  }
  assert {
    condition     = !contains([for rule in aws_vpc_security_group_ingress_rule.inside : rule.from_port], 9464)
    error_message = "The port with the metrics must stay closed."
  }
}

run "plain_http_is_sent_to_https" {
  command = plan
  assert {
    condition     = aws_lb_listener.http.default_action[0].redirect[0].protocol == "HTTPS"
    error_message = "Port 80 must only send visitors to the encrypted address."
  }
}

run "one_lost_data_centre_does_not_stop_the_shop" {
  command = plan
  assert {
    condition     = alltrue([for service in aws_ecs_service.app : service.desired_count >= 2]) && length(distinct(aws_subnet.public[*].availability_zone)) == 2
    error_message = "Each app needs two containers in two zones."
  }
}
