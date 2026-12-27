output "load_balancer_address" {
  description = "Point your domain here with a CNAME or alias record."
  value       = aws_lb.main.dns_name
}

output "image_addresses" {
  description = "Push the images here."
  value       = { for name, repository in aws_ecr_repository.app : name => repository.repository_url }
}

output "migrate_command" {
  description = "Brings the database up to date. Run it before a new version of the API starts."
  value = join(" ", [
    "aws ecs run-task --region ${var.region} --cluster ${aws_ecs_cluster.main.name} --launch-type FARGATE",
    "--task-definition ${aws_ecs_task_definition.migrate.family}",
    "--network-configuration 'awsvpcConfiguration={subnets=[${join(",", aws_subnet.public[*].id)}],securityGroups=[${aws_security_group.api.id}],assignPublicIp=ENABLED}'",
  ])
}
