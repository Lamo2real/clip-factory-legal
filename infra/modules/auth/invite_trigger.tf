# The invite email (docs/CONTRACTS.md §107, ADR-174): a Cognito CustomMessage trigger that swaps Cognito's plain
# invite for a clear, friendly one. All new resources: a function, its logs-only role, a log group and the permission
# Cognito needs to call it. Nothing here touches the user pool, its users, the table, the bucket or any secret.
#
# JOIN STEP (the pool lives in main.tf, which another builder owns):
#   1. in aws_cognito_user_pool.this add:
#        lambda_config { custom_message = aws_lambda_function.invite.arn }
#        depends_on    = [aws_lambda_permission.invite_from_cognito]
#      lambda_config is an in-place update (not ForceNew); the permission must exist first or Cognito refuses it.
#   2. pass invite_lambda_zip_path (the same zip as the API) and app_url (already a variable) from envs/prod.
# The role has no data access at all: the function only builds text from the event it is handed.

variable "invite_lambda_zip_path" {
  type        = string
  description = "The shared lambda.zip (same file as the API's); holds clipfactory_api.invite_email."
}

variable "invite_log_retention_days" {
  type        = number
  default     = 30
  description = "How long the invite function's logs are kept. It never logs the event (the event holds the password)."
}

variable "invite_permissions_boundary_arn" {
  type        = string
  default     = ""
  description = "Permissions boundary for the invite function's role, if the account uses one."
}

locals {
  invite_name = "${var.name}-invite-email"
}

resource "aws_cloudwatch_log_group" "invite" {
  name              = "/aws/lambda/${local.invite_name}"
  retention_in_days = var.invite_log_retention_days
  tags              = local.tags
}

resource "aws_iam_role" "invite" {
  name                 = "${var.name}-fn-invite-email"
  permissions_boundary = var.invite_permissions_boundary_arn == "" ? null : var.invite_permissions_boundary_arn
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "invite" {
  name = "least-privilege"
  role = aws_iam_role.invite.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "Logs", Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.invite.arn}:*" },
    ]
  })
}

resource "aws_lambda_function" "invite" {
  function_name    = local.invite_name
  role             = aws_iam_role.invite.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "clipfactory_api.invite_email.handler"
  filename         = var.invite_lambda_zip_path
  source_code_hash = filebase64sha256(var.invite_lambda_zip_path)
  timeout          = 5 # Cognito waits at most 5 seconds for a trigger
  memory_size      = 128

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.invite.name
  }
  environment {
    variables = {
      APP_URL = var.app_url
    }
  }

  tags       = local.tags
  depends_on = [aws_iam_role_policy.invite]
}

# Cognito calls the function. The source is a wildcard over this account's pools on purpose: naming the pool would make
# the pool depend on the permission and the permission on the pool (a cycle). The function holds no data, so any pool
# of this account calling it can only get a harmless email text back.
data "aws_caller_identity" "invite" {}
data "aws_region" "invite" {}

resource "aws_lambda_permission" "invite_from_cognito" {
  statement_id  = "AllowCognitoCustomMessage"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.invite.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = "arn:aws:cognito-idp:${data.aws_region.invite.region}:${data.aws_caller_identity.invite.account_id}:userpool/*"
}

output "invite_lambda_arn" {
  value = aws_lambda_function.invite.arn
}
