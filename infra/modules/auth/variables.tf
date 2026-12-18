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
  description = "The CustomMessage trigger (docs/CONTRACTS.md §109): the friendly invitation email. Empty: Cognito sends the template below. In-place on the pool; the Lambda needs its invoke permission for cognito-idp first."
}

variable "pre_sign_up_lambda_arn" {
  type        = string
  default     = ""
  description = "The PreSignUp trigger (docs/CONTRACTS.md §112): refuses a sign-up without today's consent words, while the owner's switch is off, or past the daily cap. Empty: none. Cognito needs its invoke permission first."
}

variable "post_confirmation_lambda_arn" {
  type        = string
  default     = ""
  description = "The PostConfirmation trigger (§112): makes the member when a person confirms their email. Empty: none."
}

variable "self_sign_up" {
  type        = bool
  default     = false
  description = "§112: let people sign up themselves (allow_admin_create_user_only = false). Needs pre_sign_up_lambda_arn: without the trigger the pool would accept anyone."
  validation {
    condition     = !var.self_sign_up || var.pre_sign_up_lambda_arn != ""
    error_message = "self_sign_up needs pre_sign_up_lambda_arn: the trigger is the only gate."
  }
}

variable "deletion_protection" {
  type        = bool
  default     = true
  description = "Set false (and apply) before terraform destroy."
}
