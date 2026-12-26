resource "aws_lb" "main" {
  name            = var.name
  subnets         = aws_subnet.public[*].id
  security_groups = [aws_security_group.load_balancer.id]
  # Refuses requests that are written in a strange way, a known trick to slip past checks.
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "app" {
  # "live" and not the full health check: when the database is down, new containers would not help.
  for_each = {
    web = { port = 3000, health = "/icon.svg" }
    api = { port = 4000, health = "/api/health/live" }
  }
  name        = "${var.name}-${each.key}"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"
  protocol    = "HTTP"
  port        = each.value.port
  # Time for open requests to finish before an old container stops.
  deregistration_delay = 20

  health_check {
    path                = each.value.health
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      protocol    = "HTTPS"
      port        = "443"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["web"].arn
  }
}

# Browser calls go straight to the API. Both apps share one address, so the session cookie works for both.
resource "aws_lb_listener_rule" "api" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10
  condition {
    path_pattern { values = ["/api/*"] }
  }
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["api"].arn
  }
}
