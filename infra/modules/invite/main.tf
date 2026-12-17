# The invitation email (docs/CONTRACTS.md §109, ADR-176). Cognito calls this Lambda just before it sends the invitation
# (and a forgot-password code) and it returns a friendly HTML email: a big button that opens the app with the password
# already in the link's fragment. Without it, or when the handler catches its own error, Cognito sends the pool's own
# plain template (kept in modules/auth). A timeout or crash instead fails the AdminCreateUser call, and the owner taps again.
#
# Everything here is new: a log group, a role with logs only, one function. It reads and writes nothing else (the
# event carries what it needs), and it never logs the event (the temporary password is in it).
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  tags          = { Component = "invite" }
  function_name = "${var.name}-invite"
}

resource "aws_cloudwatch_log_group" "invite" {
  name              = "/aws/lambda/${local.function_name}"
  retention_in_days = var.log_retention_days
  tags              = local.tags
}

resource "aws_iam_role" "invite" {
  name                 = "${var.name}-fn-invite"
  permissions_boundary = var.permissions_boundary_arn == "" ? null : var.permissions_boundary_arn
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
  function_name    = local.function_name
  role             = aws_iam_role.invite.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "clipfactory_api.invite_email.handler"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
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
