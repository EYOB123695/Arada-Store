data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  zones = slice(data.aws_availability_zones.available.names, 0, 2)
}

resource "aws_vpc" "main" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = var.name }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
}

# The load balancer and the containers. The containers have public addresses only so that they can reach
# Chapa and AWS without a NAT gateway, which would cost more than the containers. Their firewall lets nobody in
# except the load balancer.
resource "aws_subnet" "public" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
  availability_zone = local.zones[count.index]
  tags              = { Name = "${var.name}-public-${count.index + 1}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# The database and the cache. There is no way from here to the internet or back.
resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index + 10)
  availability_zone = local.zones[count.index]
  tags              = { Name = "${var.name}-private-${count.index + 1}" }
}

# Firewalls. Each one names who may come in: internet -> load balancer -> containers -> data.
resource "aws_security_group" "load_balancer" {
  name_prefix = "${var.name}-lb-"
  description = "Open to everybody"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "web" {
  name_prefix = "${var.name}-web-"
  description = "The web app"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "api" {
  name_prefix = "${var.name}-api-"
  description = "The API"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "data" {
  name_prefix = "${var.name}-data-"
  description = "Database and cache"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "internet" {
  for_each          = toset(["80", "443"])
  security_group_id = aws_security_group.load_balancer.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}

locals {
  allowed = {
    "load balancer to web" = { from = aws_security_group.load_balancer.id, to = aws_security_group.web.id, port = 3000 }
    "load balancer to api" = { from = aws_security_group.load_balancer.id, to = aws_security_group.api.id, port = 4000 }
    "web to api"           = { from = aws_security_group.web.id, to = aws_security_group.api.id, port = 4000 }
    "api to database"      = { from = aws_security_group.api.id, to = aws_security_group.data.id, port = 5432 }
    "api to cache"         = { from = aws_security_group.api.id, to = aws_security_group.data.id, port = 6379 }
  }
}

resource "aws_vpc_security_group_ingress_rule" "inside" {
  for_each                     = local.allowed
  description                  = each.key
  security_group_id            = each.value.to
  referenced_security_group_id = each.value.from
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

resource "aws_vpc_security_group_egress_rule" "out" {
  for_each = {
    load_balancer = aws_security_group.load_balancer.id
    web           = aws_security_group.web.id
    api           = aws_security_group.api.id
  }
  security_group_id = each.value
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}
