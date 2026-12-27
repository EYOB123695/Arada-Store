variable "name" {
  description = "Start of the name of everything that is created."
  type        = string
  default     = "arada"
}

variable "region" {
  description = "Frankfurt has all services used here. Compare the delay from Addis Ababa before you decide."
  type        = string
  default     = "eu-central-1"
}

variable "domain_name" {
  description = "The address of the shop, for example shop.example.com."
  type        = string
}

variable "certificate_arn" {
  description = "A certificate for domain_name in AWS Certificate Manager, in the same region."
  type        = string
}

variable "image_tag" {
  description = "Which images to run. Use the git commit, so you always know what is live."
  type        = string
}

variable "alert_email" {
  description = "Gets the alarms and the budget warning."
  type        = string
}

variable "monthly_budget_usd" {
  description = "AWS sends an e-mail at 80% of this amount, and when it expects to pass it. It does not stop anything."
  type        = number
  default     = 150
}

variable "copies" {
  description = "How many containers of each app run at least, and at most when it is busy. Two survive the loss of one data centre."
  type = object({
    web = object({ min = number, max = number })
    api = object({ min = number, max = number })
  })
  default = {
    web = { min = 2, max = 6 }
    api = { min = 2, max = 4 }
  }
}

variable "database" {
  description = "multi_az keeps a second copy ready in another data centre, for twice the price."
  type        = object({ instance_class = string, storage_gb = number, multi_az = bool })
  default     = { instance_class = "db.t4g.micro", storage_gb = 20, multi_az = false }
}

variable "log_days" {
  description = "How long logs are kept."
  type        = number
  default     = 14
}
