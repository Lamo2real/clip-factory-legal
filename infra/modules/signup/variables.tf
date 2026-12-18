variable "name" {
  type        = string
  description = "Resource name prefix (cf-prod)."
}

variable "lambda_zip_path" {
  type        = string
  description = "api/dist/lambda.zip, built before plan. Every function runs this one package."
}

variable "table_name" {
  type        = string
  description = "The DynamoDB table (cf-prod-data)."
}

variable "table_arn" {
  type        = string
  description = "The table's ARN. The role's grant is limited to the SIGNUP#*, TENANT, USER#* and MAILLIST partitions."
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
