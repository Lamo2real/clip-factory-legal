variable "name" {
  type        = string
  description = "Resource name prefix (cf-prod)."
}

variable "owner_email" {
  type        = string
  description = "The only login. Cognito emails this address a temporary password."
}

variable "app_url" {
  type        = string
  description = "The web app's HTTPS origin, linked from the invitation email."
}

variable "custom_message_lambda_arn" {
  type        = string
  default     = ""
  description = "The CustomMessage trigger (docs/CONTRACTS.md §107): the friendly invitation email. Empty: Cognito sends the template below. In-place on the pool; the Lambda needs its invoke permission for cognito-idp first."
}

variable "deletion_protection" {
  type        = bool
  default     = true
  description = "Set false (and apply) before terraform destroy."
}
