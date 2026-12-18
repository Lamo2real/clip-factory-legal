# Self sign-up's Cognito triggers (docs/CONTRACTS.md §111, ADR-178): PreSignUp refuses a sign-up unless the owner's switch
# is on, the consent words of today came with it and today's cap is not used up; PostConfirmation makes the member.
# Cognito's SignUp is a public API, so the checks live here and not in the web form. Any error refuses the sign-up.
#
# Everything here is new: a log group, a role and one function. The role reaches only the table, and only the partitions
# it needs (SIGNUP#*, TENANT, USER#*, MAILLIST): it cannot read a job, a clip or a platform token. No secrets, no media.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
  }
}

locals {
  tags          = { Component = "signup" }
  function_name = "${var.name}-signup"
  data_rw       = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:TransactWriteItems", "dynamodb:ConditionCheckItem"]
}

resource "aws_cloudwatch_log_group" "signup" {
  name              = "/aws/lambda/${local.function_name}"
  retention_in_days = var.log_retention_days
  tags              = local.tags
}

resource "aws_iam_role" "signup" {
  name                 = "${var.name}-fn-signup"
  permissions_boundary = var.permissions_boundary_arn == "" ? null : var.permissions_boundary_arn
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "signup" {
  name = "least-privilege"
  role = aws_iam_role.signup.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "Logs", Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.signup.arn}:*" },
      {
        Sid       = "Data"
        Effect    = "Allow"
        Action    = local.data_rw
        Resource  = [var.table_arn]
        Condition = { "ForAllValues:StringLike" = { "dynamodb:LeadingKeys" = ["SIGNUP#*", "TENANT", "USER#*", "MAILLIST"] } }
      },
    ]
  })
}

resource "aws_lambda_function" "signup" {
  function_name    = local.function_name
  role             = aws_iam_role.signup.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "clipfactory_api.signup.triggers.handler"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
  timeout          = 5 # Cognito waits at most 5 seconds for a trigger; past it the sign-up fails (closed)
  memory_size      = 256

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.signup.name
  }
  environment {
    variables = {
      TABLE_NAME = var.table_name
    }
  }

  tags       = local.tags
  depends_on = [aws_iam_role_policy.signup]
}
