resource "aws_ecr_repository" "app" {
  for_each = toset(["web", "api"])
  name     = "${var.name}/${each.key}"
  # A tag never changes its meaning, so going back to an older version is safe.
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({ rules = [{
    rulePriority = 1
    description  = "Keep the last 20 images"
    selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 }
    action       = { type = "expire" }
  }] })
}

resource "aws_ecs_cluster" "main" {
  name = var.name
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = toset(["web", "api"])
  name              = "/${var.name}/${each.key}"
  retention_in_days = var.log_days
}

locals {
  assume_by_tasks = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs-tasks.amazonaws.com" } }]
  })
}

# Used by AWS to start a container: read the image, write logs, read exactly our secrets.
resource "aws_iam_role" "start" {
  name_prefix        = "${var.name}-start-"
  assume_role_policy = local.assume_by_tasks
}

resource "aws_iam_role_policy_attachment" "start" {
  role       = aws_iam_role.start.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "read_secrets" {
  name = "read-secrets"
  role = aws_iam_role.start.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "secretsmanager:GetSecretValue"
      Resource = [for secret in aws_secretsmanager_secret.app : secret.arn]
    }]
  })
}

# What our own code may do in AWS while it runs: nothing. It never calls AWS.
resource "aws_iam_role" "run" {
  name_prefix        = "${var.name}-run-"
  assume_role_policy = local.assume_by_tasks
}

locals {
  apps = {
    web = {
      cpu = 512, memory = 1024, port = 3000, security_group = aws_security_group.web.id
      # Pages are made on the server, which calls the API inside the network.
      environment = { API_URL = "http://api:4000" }
      secrets     = []
    }
    api = {
      cpu = 256, memory = 512, port = 4000, security_group = aws_security_group.api.id
      environment = {
        PORT       = "4000"
        WEB_ORIGIN = "https://${var.domain_name}"
        # The load balancer adds exactly one address to X-Forwarded-For.
        TRUST_PROXY_HOPS = "1"
        REDIS_URL        = "rediss://${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
      }
      secrets = keys(aws_secretsmanager_secret.app)
    }
  }

  containers = {
    for name, app in local.apps : name => {
      name         = name
      image        = "${aws_ecr_repository.app[name].repository_url}:${var.image_tag}"
      essential    = true
      portMappings = [{ containerPort = app.port, name = name }]
      environment  = [for key, value in app.environment : { name = key, value = value }]
      secrets      = [for key in app.secrets : { name = key, valueFrom = aws_secretsmanager_secret.app[key].arn }]
      # Nothing on the disk can be changed, also not by an attacker.
      readonlyRootFilesystem = name == "api"
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.app[name].name
          awslogs-region        = var.region
          awslogs-stream-prefix = name
        }
      }
    }
  }
}

resource "aws_ecs_task_definition" "app" {
  for_each                 = local.apps
  family                   = "${var.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = aws_iam_role.start.arn
  task_role_arn            = aws_iam_role.run.arn
  # ARM processors cost about 20% less. The images must be built for linux/arm64.
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([local.containers[each.key]])
}

# Runs once before each new version, to bring the database up to date. See README.md.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.start.arn
  task_role_arn            = aws_iam_role.run.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([merge(local.containers["api"], { command = ["node", "dist/cli/migrate.js"] })])
}

# Lets the web app find the API as http://api:4000.
resource "aws_service_discovery_http_namespace" "main" {
  name = var.name
}

resource "aws_ecs_service" "app" {
  for_each        = local.apps
  name            = each.key
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app[each.key].arn
  launch_type     = "FARGATE"
  desired_count   = var.copies[each.key].min

  # Starts the new containers first and stops the old ones after. If the new ones do not become healthy, it goes back by itself.
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [each.value.security_group]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app[each.key].arn
    container_name   = each.key
    container_port   = each.value.port
  }

  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.main.arn
    dynamic "service" {
      for_each = each.key == "api" ? [1] : []
      content {
        port_name = "api"
        client_alias {
          dns_name = "api"
          port     = 4000
        }
      }
    }
  }

  # The number changes with the traffic. Terraform must not set it back.
  lifecycle { ignore_changes = [desired_count] }
  depends_on = [aws_lb_listener.https, aws_lb_listener_rule.api]
}

resource "aws_appautoscaling_target" "app" {
  for_each           = local.apps
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app[each.key].name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.copies[each.key].min
  max_capacity       = var.copies[each.key].max
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each           = aws_appautoscaling_target.app
  name               = "cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = each.value.service_namespace
  resource_id        = each.value.resource_id
  scalable_dimension = each.value.scalable_dimension
  target_tracking_scaling_policy_configuration {
    # Our load test showed that the processor is what runs out first, and that pages get slow when it does.
    target_value = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
    scale_out_cooldown = 60
    scale_in_cooldown  = 300
  }
}
