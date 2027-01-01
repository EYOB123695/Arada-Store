resource "aws_sns_topic" "alerts" {
  name = "${var.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Counts lines in the structured logs, so the apps need no extra program to send numbers to AWS.
locals {
  log_counts = {
    Errors     = "{ $.level = \"error\" }"
    JobsFailed = "{ $.msg = \"job failed\" }"
    OrdersPaid = "{ $.msg = \"order moves\" && $.to = \"paid\" }"
    RefundsDue = "{ $.msg = \"order moves\" && $.to = \"needs_refund\" }"
    EventsDead = "{ $.msg = \"event failed too often, a person must look at it\" }"
  }
}

resource "aws_cloudwatch_log_metric_filter" "api" {
  for_each       = local.log_counts
  name           = each.key
  log_group_name = aws_cloudwatch_log_group.app["api"].name
  pattern        = each.value
  metric_transformation {
    namespace     = var.name
    name          = each.key
    value         = "1"
    default_value = "0"
  }
}

locals {
  load_balancer = { LoadBalancer = aws_lb.main.arn_suffix }
  database      = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  alarms = {
    failed-requests = {
      text      = "More than 10 requests failed in 5 minutes. Search the logs for level=error.",
      namespace = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", dimensions = local.load_balancer,
      statistic = "Sum", above = 10, below = null, rounds = 1
    }
    slow = {
      text      = "Requests take more than half a second on average.",
      namespace = "AWS/ApplicationELB", metric = "TargetResponseTime", dimensions = local.load_balancer,
      statistic = "Average", above = 0.5, below = null, rounds = 3
    }
    jobs-fail = {
      text      = "Background jobs fail. Payments and expired orders depend on them.",
      namespace = var.name, metric = "JobsFailed", dimensions = {},
      statistic = "Sum", above = 3, below = null, rounds = 1
    }
    refund-due = {
      text      = "A customer paid for goods we cannot send. See Refunds on the orders page.",
      namespace = var.name, metric = "RefundsDue", dimensions = {},
      statistic = "Sum", above = 0, below = null, rounds = 1
    }
    event-failed = {
      text      = "A receipt or packing task could not be made. See Events on the team pages.",
      namespace = var.name, metric = "EventsDead", dimensions = {},
      statistic = "Sum", above = 0, below = null, rounds = 1
    }
    database-disk = {
      text      = "The database has less than 2 GB of free disk.",
      namespace = "AWS/RDS", metric = "FreeStorageSpace", dimensions = local.database,
      statistic = "Minimum", above = null, below = 2000000000, rounds = 1
    }
    database-busy = {
      text      = "The database has used its processor above 80% for 15 minutes.",
      namespace = "AWS/RDS", metric = "CPUUtilization", dimensions = local.database,
      statistic = "Average", above = 80, below = null, rounds = 3
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "alarm" {
  for_each            = local.alarms
  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.text
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = each.value.rounds
  comparison_operator = each.value.above != null ? "GreaterThanThreshold" : "LessThanThreshold"
  threshold           = coalesce(each.value.above, each.value.below)
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_dashboard" "shop" {
  dashboard_name = var.name
  dashboard_body = jsonencode({
    widgets = [for index, chart in [
      { title = "Requests", stat = "Sum", metrics = [
        ["AWS/ApplicationELB", "RequestCount", "LoadBalancer", aws_lb.main.arn_suffix, { label = "All" }],
        [".", "HTTPCode_Target_5XX_Count", ".", ".", { label = "Failed" }],
      ] },
      { title = "Seconds until the answer", stat = "p95", metrics = [
        ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", aws_lb.main.arn_suffix, { label = "95% are faster than" }],
        ["...", { label = "Half are faster than", stat = "p50" }],
      ] },
      { title = "Orders", stat = "Sum", metrics = [
        [var.name, "OrdersPaid", { label = "Paid" }],
        [".", "RefundsDue", { label = "Refund due" }],
      ] },
      { title = "Errors in the logs", stat = "Sum", metrics = [
        [var.name, "Errors", { label = "Error lines" }],
        [".", "JobsFailed", { label = "Failed jobs" }],
      ] },
      { title = "Processor of the containers, %", stat = "Average", metrics = [
        for name in ["web", "api"] : ["AWS/ECS", "CPUUtilization", "ServiceName", name, "ClusterName", aws_ecs_cluster.main.name, { label = name }]
      ] },
      { title = "Processor of the database, %", stat = "Average", metrics = [
        ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.main.identifier, { label = "Database" }],
      ] },
      ] : {
      type = "metric", width = 12, height = 6, x = index % 2 * 12, y = floor(index / 2) * 6
      properties = {
        title = chart.title, region = var.region, view = "timeSeries", period = 300, stat = chart.stat, metrics = chart.metrics
      }
    }]
  })
}

resource "aws_budgets_budget" "month" {
  name         = "${var.name}-month"
  budget_type  = "COST"
  time_unit    = "MONTHLY"
  limit_amount = var.monthly_budget_usd
  limit_unit   = "USD"
  notification {
    notification_type          = "ACTUAL"
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alert_email]
  }
  notification {
    notification_type          = "FORECASTED"
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alert_email]
  }
}
