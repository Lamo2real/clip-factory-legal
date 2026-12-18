variable "name" {
  type        = string
  description = "Resource name prefix (cf-prod)."
}

variable "region" {
  type = string
}

variable "account_id" {
  type = string
}

variable "lambda_zip_path" {
  type        = string
  description = "api/dist/lambda.zip, built before plan. Every function runs this one package."
}

variable "app_url" {
  type        = string
  description = "The web app's HTTPS origin: the visible unsubscribe link in an email opens {app_url}/unsubscribe/{token}."
}

variable "api_url" {
  type        = string
  description = "The HTTP API's address: the one-tap unsubscribe address in every email's List-Unsubscribe header."
}

variable "table_name" {
  type = string
}

variable "table_arn" {
  type        = string
  description = "The table's ARN. The sender's grant is limited to MAILLIST, MAILCAMP#*, MAILCAMPS, USER#* and TENANT."
}

variable "ses_sender_domain" {
  type        = string
  default     = ""
  description = "The domain emails are sent from (one the owner owns). Empty (default): no SES identity, configuration set or topic is created and sending shows one setup card. Set it, then add the three DNS records the app shows and ask AWS for SES production access."
  validation {
    condition     = var.ses_sender_domain == "" || can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.ses_sender_domain))
    error_message = "ses_sender_domain must be a lower-case domain name like example.com, or empty."
  }
}

variable "ses_rate" {
  type        = number
  default     = 5
  description = "Sends a second for each running copy of the sender (at most two run), under SES's default of 14 a second."
  validation {
    condition     = var.ses_rate > 0 && var.ses_rate <= 7
    error_message = "ses_rate must be above 0 and at most 7 (two copies stay under SES's default 14 a second)."
  }
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "permissions_boundary_arn" {
  type        = string
  default     = ""
  description = "Permissions boundary for this module's IAM role (infra/bootstrap's cf-prod-role-boundary). Empty: none."
}
